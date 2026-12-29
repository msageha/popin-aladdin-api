"""別のサイトのページからの操作を防ぐ: 認証が無いので、攻撃者が開かせたページからデバイスを操作させない。"""

from pathlib import Path

import pytest
from hypothesis import given, strategies as st

from tests.harness import API_HOST, Stack, run_api

_ip_hosts = st.builds(
    lambda address, port: address + port,
    st.ip_addresses(v=4).map(str) | st.ip_addresses(v=6).map("[{}]".format),
    st.just("") | st.integers(0, 65535).map(":{}".format),
)


@pytest.mark.parametrize(
    ("host", "origin"),
    [
        ("192.168.1.10:8000", "http://attacker.example"),
        # Host で始まる名前のサイト。
        ("192.168.1.10", "http://192.168.1.10.attacker.example"),
        # 同じ機器で動く別のサービスのページ。80 番の port は Host にも Origin にも付かない。
        ("192.168.1.10:8000", "http://192.168.1.10"),
        ("192.168.1.10", "http://192.168.1.10:3000"),
        # sandbox 付きの iframe など、origin を持たないページ。
        ("192.168.1.10:8000", "null"),
    ],
)
def test_page_on_another_origin_cannot_operate(
    stack: Stack, *, host: str, origin: str
) -> None:
    stack.device.reset()

    # 本文の無い POST は preflight を経ないので、ブラウザは別のサイトのページからも送る。
    response = stack.api.post("/api/stop", headers={"Host": host, "Origin": origin})

    assert response.status_code == 403
    assert stack.device.soap_calls == []


@pytest.mark.parametrize(
    ("host", "origin"),
    [
        ("192.168.1.10:8000", "http://192.168.1.10:8000"),
        # TLS を終端する reverse proxy の後ろでは、ページの origin だけが https になる。
        ("192.168.1.10", "https://192.168.1.10"),
    ],
)
def test_page_on_the_same_origin_can_operate(
    stack: Stack, *, host: str, origin: str
) -> None:
    stack.device.reset()

    response = stack.api.post("/api/stop", headers={"Host": host, "Origin": origin})

    assert response.status_code == 200
    assert stack.device.actions == ["Stop"]


@pytest.mark.parametrize(
    "host",
    [
        "rebinding.example",
        "rebinding.example:8000",
        "127.0.0.1.rebinding.example",
        "localhost.rebinding.example",
    ],
)
def test_page_on_unknown_host_name_cannot_read_or_operate(
    stack: Stack, *, host: str
) -> None:
    stack.device.reset()
    # DNS rebinding では、ページの origin と要求先の Host がどちらも攻撃者のドメインになる。
    headers = {"Host": host, "Origin": f"http://{host}"}

    read = stack.api.get("/api/health", headers=headers)
    operation = stack.api.post("/api/stop", headers=headers)

    assert read.status_code == 400
    assert operation.status_code == 400
    assert host in operation.json()["detail"]
    assert stack.device.soap_calls == []


@given(host=_ip_hosts)
def test_ip_address_is_accepted_without_settings(stack: Stack, *, host: str) -> None:
    response = stack.api.get("/api/health", headers={"Host": host})

    assert response.status_code == 200


@pytest.mark.parametrize("host", ["localhost", "localhost:8000"])
def test_localhost_is_accepted_without_settings(stack: Stack, *, host: str) -> None:
    response = stack.api.get("/api/health", headers={"Host": host})

    assert response.status_code == 200


def test_only_names_in_allowed_hosts_are_accepted(tmp_path: Path) -> None:
    settings = {
        "POPIN_ALADDIN_HOST": API_HOST,
        "ALLOWED_HOSTS": "aladdin.local,popin-aladdin-api",
    }
    # ホスト名は大文字と小文字を区別しない (RFC 9110 4.2.3)。
    expected = {
        "aladdin.local": 200,
        "Aladdin.Local:8000": 200,
        "popin-aladdin-api:8000": 200,
        "127.0.0.1:8000": 200,
        "other.local": 400,
        "sub.aladdin.local": 400,
    }

    with run_api(settings, log_path=tmp_path / "uvicorn.log") as api:
        actual = {
            host: api.get("/api/health", headers={"Host": host}).status_code
            for host in expected
        }

    assert actual == expected
