"""「テレビ」アプリから設定した URL を開くプロセス: `python -m tv_launcher` (README「「テレビ」アプリから URL を開く」)。"""

import contextlib
import re
import time
from collections.abc import Collection, Iterable
from pathlib import Path
from xml.etree import ElementTree as ET

import httpx
import pytest
from hypothesis import Phase, example, given, settings, strategies as st

from tests.harness import API_HOST, DEEPLINK, DEVICE_INFO, FakeAladdin, Frame, Stack
from tests.tv_launcher_harness import SsdpMessage, run_tv_launcher

_URL = "https://example.com/tv"
_SETTINGS = {"TV_LAUNCHER_URL": _URL}
_LOG = "tv_launcher.log"
# Pixela のアプリは libupnp で、「テレビ」アプリは別のライブラリで device description を読む。
_PIXELA_USER_AGENT = "Linux/4.9, UPnP/1.0, Portable SDK for UPnP devices/1.6.19"
_TV_APP_USER_AGENT = "UPnP/1.0 DLNADOC/1.50"
_PIXELA_PACKAGE = "jp.pixela.popin.xit"
_TV_APP_PACKAGE = "cc.popin.aladdin.dixim"
# 告知と検索の対象: root device・UUID・device type と、宣言した 2 つの service。
_TARGET_COUNT = 5
# 応答が届かない入力は受信の期限まで待つので、縮小まで行うと 1 つの失敗に数分かかる。
_without_shrinking = settings(phases=(Phase.explicit, Phase.reuse, Phase.generate))
_DISCOVER = {"HOST": "127.0.0.1:1900", "MAN": '"ssdp:discover"'}


def _with_api(stack: Stack) -> dict[str, str]:
    """`stack` の API サーバーと、同じデバイスを使う設定。"""
    return _SETTINGS | {
        "TV_LAUNCHER_API_URL": str(stack.api.base_url.join("/api")),
        "POPIN_ALADDIN_HOST": API_HOST,
    }


def _usns(description: bytes) -> dict[str, str]:
    """Device description が宣言する、告知と検索の対象ごとの USN (UPnP Device Architecture 1.0 の 1.1.2)。"""
    namespace = "{urn:schemas-upnp-org:device-1-0}"
    root = ET.fromstring(description)
    [udn] = [element.text or "" for element in root.iter(f"{namespace}UDN")]
    types = [
        element.text or ""
        for tag in ("deviceType", "serviceType")
        for element in root.iter(f"{namespace}{tag}")
    ]
    return {udn: udn} | {
        target: f"{udn}::{target}" for target in ["upnp:rootdevice", *types]
    }


def _usns_by(header: str, *, messages: Iterable[SsdpMessage]) -> dict[str, str]:
    return {message.headers[header]: message.headers["USN"] for message in messages}


def _request(headers: Iterable[tuple[str, str]], *, method: str = "M-SEARCH") -> bytes:
    lines = [f"{name}: {value}" for name, value in headers]
    return "\r\n".join([f"{method} * HTTP/1.1", *lines, "", ""]).encode()


def _any_case(name: str) -> st.SearchStrategy[str]:
    return st.tuples(*(st.sampled_from([c.lower(), c.upper()]) for c in name)).map(
        "".join
    )


def _requests(
    headers: dict[str, str], *, method: str = "M-SEARCH"
) -> st.SearchStrategy[bytes]:
    """ヘッダの順序と、名前の大文字・小文字を変えた要求。"""
    return (
        st.permutations(list(headers.items()))
        .flatmap(
            lambda items: st.tuples(
                *(st.tuples(_any_case(name), st.just(value)) for name, value in items)
            )
        )
        .map(lambda items: _request(items, method=method))
    )


_header_values = st.text(
    alphabet=st.characters(exclude_categories=["Cs"], exclude_characters="\r\n")
)


def _ignored_requests(targets: Collection[str]) -> st.SearchStrategy[bytes]:
    """targets を持つ機器が応答しない要求。"""
    unknown_targets = (
        st.sampled_from(
            [
                "urn:schemas-upnp-org:device:MediaRenderer:1",
                "urn:schemas-upnp-org:device:MediaServer:2",
                "uuid:00000000-0000-0000-0000-000000000000",
            ]
        )
        # Hypothesis はこのファイルに書いた文字列 (ssdp:all 等) も生成に使うので、持つ対象を除く。
        | _header_values.filter(
            lambda value: value.strip() not in {"ssdp:all", *targets}
        )
    )
    return (
        unknown_targets.flatmap(lambda target: _requests(_DISCOVER | {"ST": target}))
        | _requests(_DISCOVER)
        # 検索ではない要求と、仕様に合わない検索。
        | _requests(_DISCOVER | {"ST": "ssdp:all"}, method="NOTIFY")
        | _requests({"HOST": _DISCOVER["HOST"], "ST": "ssdp:all"})
        | st.sampled_from(["ssdp:discover", '"ssdp:alive"', ""]).flatmap(
            lambda man: _requests({"MAN": man, "ST": "ssdp:all"})
        )
        | st.sampled_from(["soon", "-1", "1.5", ""]).flatmap(
            lambda mx: _requests(_DISCOVER | {"ST": "ssdp:all", "MX": mx})
        )
        | st.binary(max_size=1024)
    )


def _front_app(device: FakeAladdin, *, package: str) -> None:
    """前面のアプリを変え、それを tv_launcher が照会するまで待つ。"""
    device.command_replies[DEVICE_INFO] = [{"action": 30410, "packageApp": package}]
    device.wait_for_commands(count=len(device.received_commands()) + 1)


def test_tuner_is_announced_from_start_until_stop(
    *, stack: Stack, tmp_path: Path
) -> None:
    stack.device.reset()

    with run_tv_launcher(_with_api(stack), log_path=tmp_path / _LOG) as launcher:
        announced = launcher.notifications(count=_TARGET_COUNT)
        [location] = {message.headers["LOCATION"] for message in announced}
        description = launcher.get(location, user_agent=_TV_APP_USER_AGENT)
        launcher.stop()
        withdrawn = launcher.notifications(count=_TARGET_COUNT)

    assert description.status_code == 200
    # 「テレビ」アプリは、friendlyName と modelName がこの値のサーバーを選んだときだけ Pixela のアプリを起動する。
    assert (
        b"<friendlyName>PIXELA Digital TV Tuner</friendlyName>" in description.content
    )
    assert b"<modelName>XIT-AIR110W</modelName>" in description.content
    usns = _usns(description.content)
    assert {message.headers["NTS"] for message in announced} == {"ssdp:alive"}
    # 取り消しが届かなくても、告知はこの期限で消える。
    assert all(
        re.fullmatch(r"max-age=[1-9]\d*", message.headers["CACHE-CONTROL"])
        for message in announced
    )
    assert _usns_by("NT", messages=announced) == usns
    assert {message.headers["NTS"] for message in withdrawn} == {"ssdp:byebye"}
    assert _usns_by("NT", messages=withdrawn) == usns


def test_search_for_the_tuner_is_answered_with_its_location(tmp_path: Path) -> None:
    with run_tv_launcher(_SETTINGS, log_path=tmp_path / _LOG) as launcher:
        [announced] = launcher.notifications(count=1)
        location = announced.headers["LOCATION"]
        description = launcher.get(location, user_agent=_TV_APP_USER_AGENT)
        usns = _usns(description.content)

        @_without_shrinking
        @given(
            search=st.sampled_from(["ssdp:all", *usns]).flatmap(
                lambda target: st.tuples(
                    st.just(target), _requests(_DISCOVER | {"ST": target})
                )
            )
        )
        def answers_each_matching_target(search: tuple[str, bytes]) -> None:
            target, request = search
            expected = usns if target == "ssdp:all" else {target: usns[target]}

            responses = launcher.search(request, count=len(expected))

            assert {response.start_line for response in responses} == {
                "HTTP/1.1 200 OK"
            }
            assert {response.headers["LOCATION"] for response in responses} == {
                location
            }
            assert len(responses) == len(expected)
            assert _usns_by("ST", messages=responses) == expected

        answers_each_matching_target()


def test_multicast_search_is_answered_within_mx_seconds(tmp_path: Path) -> None:
    multicast = {"HOST": "239.255.255.250:1900", "MX": "1", "ST": "ssdp:all"}
    request = _request((_DISCOVER | multicast).items())

    with run_tv_launcher(_SETTINGS, log_path=tmp_path / _LOG) as launcher:
        started = time.monotonic()
        responses = launcher.search(request, count=_TARGET_COUNT, multicast=True)
        elapsed = time.monotonic() - started

    assert len(_usns_by("ST", messages=responses)) == _TARGET_COUNT
    # 並列に走るテストの負荷による遅れの分だけ、MX より長く許す。
    assert elapsed < 2.5


def test_other_requests_are_not_answered_and_do_not_stop_the_search(
    tmp_path: Path,
) -> None:
    with run_tv_launcher(_SETTINGS, log_path=tmp_path / _LOG) as launcher:
        announced = launcher.notifications(count=_TARGET_COUNT)
        targets = {message.headers["NT"] for message in announced}

        @_without_shrinking
        @given(request=_ignored_requests(targets))
        @example(request=b"")
        @example(request=b"M-SEARCH ")
        def ignores(request: bytes) -> None:
            assert launcher.search(request, count=0) == []

        ignores()
        # 不正な MX を秒数とみなす実装は、その秒数までの間に遅れて応答する。
        assert launcher.is_silent(seconds=1.5)


def test_hosts_other_than_the_projector_cannot_use_the_tuner(
    *, stack: Stack, tmp_path: Path
) -> None:
    stack.device.reset()
    other_projector = _with_api(stack) | {"POPIN_ALADDIN_HOST": "192.0.2.1"}

    with run_tv_launcher(other_projector, log_path=tmp_path / _LOG) as launcher:
        [announced] = launcher.notifications(count=1)
        launcher.send(_request([*_DISCOVER.items(), ("ST", "ssdp:all")]))
        searched_in_vain = launcher.is_silent(seconds=0.5)
        with pytest.raises((httpx.RemoteProtocolError, httpx.ReadError)):
            launcher.get(announced.headers["LOCATION"], user_agent=_PIXELA_USER_AGENT)

    assert searched_in_vain
    assert stack.device.received_commands() == []


def test_url_is_opened_once_after_the_pixela_app_leaves_the_front(
    *, stack: Stack, tmp_path: Path
) -> None:
    device = stack.device
    device.reset()

    with run_tv_launcher(_with_api(stack), log_path=tmp_path / _LOG) as launcher:
        [announced] = launcher.notifications(count=1)
        location = httpx.URL(announced.headers["LOCATION"])

        # 「テレビ」アプリが description を読んだだけでは、前面のアプリを照会しない。
        launcher.get(str(location), user_agent=_TV_APP_USER_AGENT)
        time.sleep(0.3)
        assert device.received_commands() == []

        # Pixela のアプリは、起動してから前面を退くまで接続を繰り返す。
        launcher.get(str(location), user_agent=_PIXELA_USER_AGENT)
        _front_app(device, package=_TV_APP_PACKAGE)
        _front_app(device, package=_PIXELA_PACKAGE)
        for path in ("/ContentDirectory.xml", location.path):
            launcher.get(str(location.join(path)), user_agent=_PIXELA_USER_AGENT)
        # デバイスは UDP で応答するので、応答が失われて照会が失敗することがある。
        device.command_replies[DEVICE_INFO] = []
        device.wait_for_commands(count=len(device.received_commands()) + 1)
        assert device.received_frames() == []

        _front_app(device, package=_TV_APP_PACKAGE)
        device.wait_for_frames(count=1)
        # 重ねて開くなら、次に前面のアプリを照会する 1 秒後までに届く。
        time.sleep(1.5)

    assert device.received_frames() == [Frame(*DEEPLINK, {"deepLink": _URL})]


def test_url_is_opened_on_the_next_connection_after_a_thread_cannot_start(
    *, stack: Stack, tmp_path: Path
) -> None:
    device = stack.device
    device.reset()
    thread_start = tmp_path / "thread-start"

    with run_tv_launcher(
        _with_api(stack),
        log_path=tmp_path / _LOG,
        faults={"FAULT_THREAD_START": str(thread_start)},
    ) as launcher:
        [announced] = launcher.notifications(count=1)
        location = announced.headers["LOCATION"]
        thread_start.touch()
        # 起動できなかったときの接続に応答するかは問わない。
        with contextlib.suppress(httpx.TransportError):
            launcher.get(location, user_agent=_PIXELA_USER_AGENT)
        assert not thread_start.exists()
        assert device.received_commands() == []

        launcher.get(location, user_agent=_PIXELA_USER_AGENT)
        _front_app(device, package=_PIXELA_PACKAGE)
        _front_app(device, package=_TV_APP_PACKAGE)
        device.wait_for_frames(count=1)

    assert device.received_frames() == [Frame(*DEEPLINK, {"deepLink": _URL})]


def test_exits_with_the_cause_when_it_cannot_announce(tmp_path: Path) -> None:
    network_down = tmp_path / "network-down"
    hour_later = tmp_path / "hour-later"

    with run_tv_launcher(
        _SETTINGS,
        log_path=tmp_path / _LOG,
        faults={
            "FAULT_NETWORK_DOWN": str(network_down),
            "FAULT_HOUR_LATER": str(hour_later),
        },
    ) as launcher:
        launcher.notifications(count=_TARGET_COUNT)
        network_down.touch()
        hour_later.touch()
        # tv_launcher は次の告知の時刻まで受信を待っているので、データグラムを送って時計を見直させる。
        launcher.send(b"")
        returncode = launcher.wait()

    assert returncode != 0
    # 終了の原因は traceback の最後の行に出る。
    log = (tmp_path / _LOG).read_text(encoding="utf-8")
    assert re.search(r"\nOSError: \[Errno \d+\] Network is unreachable\n$", log)


def test_stops_normally_while_the_network_is_down(tmp_path: Path) -> None:
    network_down = tmp_path / "network-down"

    with run_tv_launcher(
        _SETTINGS,
        log_path=tmp_path / _LOG,
        faults={"FAULT_NETWORK_DOWN": str(network_down)},
    ) as launcher:
        # 告知を送り終える前に切断すると、停止ではなく告知の失敗で終了する。
        launcher.notifications(count=_TARGET_COUNT)
        network_down.touch()

        launcher.stop()
