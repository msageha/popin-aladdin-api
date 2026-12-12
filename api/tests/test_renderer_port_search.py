"""UPNP_PORT を省いたときの MediaRenderer のポートの探索と、ポートが変わったときの探し直し (README「設定」)。"""

import fcntl
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest

from tests.harness import FakeAladdin, SoapCall, run_api, serve_stack


@pytest.fixture(autouse=True)
def _platinum_ports() -> Iterator[None]:
    # API サーバーは 127.0.0.1 の 1024〜2047 番を全部探すので、ほかのテスト (別の xdist worker や、同じホストで
    # 同時に走る別の pytest) が同時にその範囲で待ち受けると、そちらの fake に操作を送りうる。範囲を使うテストを
    # ホストの中で 1 つずつ走らせる。
    lock_path = Path(tempfile.gettempdir()) / "popin-aladdin-api-platinum-ports.lock"
    with lock_path.open("w", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def test_renderer_declaring_av_transport_is_used_when_upnp_port_is_omitted(
    tmp_path: Path,
) -> None:
    # 範囲内のほかの UPnP サーバーは、AVTransport を宣言しないので MediaRenderer として使わない。
    with (
        FakeAladdin(
            platinum_port=True, services=["RenderingControl", "ConnectionManager"]
        ) as other,
        serve_stack(
            tmp_path / "uvicorn.log", device=FakeAladdin(platinum_port=True)
        ) as stack,
    ):
        stack.device.stop_upnp()
        only_other = stack.api.get("/api/info")
        stack.device.restart_upnp()
        info = stack.api.get("/api/info")
        volume = stack.api.get("/api/volume")

    assert only_other.status_code == 504
    assert other.description_requests > 0
    assert info.status_code == 200
    assert info.json()["description_url"] == (
        f"http://127.0.0.1:{stack.device.upnp_port}/"
    )
    assert volume.status_code == 200
    assert stack.device.actions == ["GetVolume"]
    assert other.soap_calls == []


def test_configured_upnp_port_is_not_searched_for_again_when_the_port_changes(
    tmp_path: Path,
) -> None:
    with FakeAladdin(platinum_port=True) as renderer:
        settings = renderer.api_env() | {"UPNP_PORT": str(renderer.upnp_port)}
        with run_api(settings, log_path=tmp_path / "uvicorn.log") as api:
            before = api.get("/api/volume")
            renderer.restart_upnp()
            after = api.get("/api/volume")

    assert before.status_code == 200
    assert after.status_code == 504


def test_operation_after_renderer_changes_port_reaches_new_port_once(
    tmp_path: Path,
) -> None:
    with serve_stack(
        tmp_path / "uvicorn.log", device=FakeAladdin(platinum_port=True)
    ) as stack:
        assert stack.api.post("/api/volume", json={"volume": 10}).status_code == 200
        stack.device.restart_upnp()
        stack.device.reset()

        response = stack.api.post("/api/volume", json={"volume": 20})
        info = stack.api.get("/api/info")

    assert response.status_code == 200
    assert stack.device.soap_calls == [
        SoapCall(
            "RenderingControl",
            "SetVolume",
            {"InstanceID": "0", "Channel": "Master", "DesiredVolume": "20"},
        )
    ]
    assert info.json()["description_url"] == (
        f"http://127.0.0.1:{stack.device.upnp_port}/"
    )


def test_status_after_renderer_changes_port_reads_each_value_once(
    tmp_path: Path,
) -> None:
    with serve_stack(
        tmp_path / "uvicorn.log", device=FakeAladdin(platinum_port=True)
    ) as stack:
        assert stack.api.get("/api/status").status_code == 200
        stack.device.restart_upnp()
        stack.device.reset()

        response = stack.api.get("/api/status")

    assert response.status_code == 200
    assert sorted(stack.device.actions) == [
        "GetMediaInfo",
        "GetMute",
        "GetPositionInfo",
        "GetTransportInfo",
        "GetVolume",
    ]


def test_missing_renderer_is_504_until_it_listens_again(tmp_path: Path) -> None:
    with serve_stack(
        tmp_path / "uvicorn.log", device=FakeAladdin(platinum_port=True)
    ) as stack:
        assert stack.api.get("/api/volume").status_code == 200
        stack.device.stop_upnp()
        missing = stack.api.get("/api/volume")
        stack.device.restart_upnp()
        found = stack.api.get("/api/volume")

    assert missing.status_code == 504
    assert found.status_code == 200
