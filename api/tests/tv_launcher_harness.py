"""
tv_launcher の e2e テストの実行環境: `python -m tv_launcher` の subprocess と、それを探すプロジェクター。

「テレビ」アプリと Pixela のアプリが動くプロジェクターも、tv_launcher と同じ loopback に置く。
"""

import fcntl
import select
import socket
import sys
import tempfile
from collections.abc import Generator, Mapping
from contextlib import contextmanager
from pathlib import Path
from typing import NamedTuple

import httpx

from tests.harness import Server, run_server

_LOOPBACK = "127.0.0.1"
_SSDP_GROUP = ("239.255.255.250", 1900)
_MEMBERSHIP = socket.inet_aton(_SSDP_GROUP[0]) + socket.inet_aton(_LOOPBACK)
_FAULTY_TV_LAUNCHER = str(Path(__file__).with_name("faulty_tv_launcher.py"))


class SsdpMessage(NamedTuple):
    """SSDP のデータグラム。ヘッダの名前は大文字にそろえる。"""

    start_line: str
    headers: dict[str, str]


def _parse_ssdp(data: bytes) -> SsdpMessage:
    start_line, *lines = data.decode().removesuffix("\r\n\r\n").split("\r\n")
    headers = {}
    for line in lines:
        name, _, value = line.partition(":")
        headers[name.upper()] = value.strip()
    return SsdpMessage(start_line, headers)


def _ssdp_socket() -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(5)
    # Xit AirBox を探す検索を LAN に出さない。
    sock.setsockopt(
        socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(_LOOPBACK)
    )
    return sock


class TvLauncher:
    """`python -m tv_launcher` の subprocess と、同じ loopback からそれを探すプロジェクター。"""

    def __init__(
        self, server: Server, *, group: socket.socket, projector: socket.socket
    ) -> None:
        self._server = server
        self._group = group
        self._projector = projector

    def notifications(self, *, count: int) -> list[SsdpMessage]:
        """Multicast で届いた告知を、届いた順に count 個読む。"""
        return [_parse_ssdp(self._group.recv(4096)) for _ in range(count)]

    def search(
        self, request: bytes, *, count: int, multicast: bool = False
    ) -> list[SsdpMessage]:
        """
        プロジェクターから検索を送り、count 個の応答を待って、それより多く届いた分も含めて返す。

        multicast で送った後は、notifications で告知を読めるとは限らない。
        tv_launcher は MX の無いユニキャストの検索に届いた順ですぐに応答するので、後から別の socket で送った
        検索に応答した時点で、MX の無い request への応答は届き終えている。
        """
        if multicast:
            # Linux では、同じホストの別の socket が参加した group のデータグラムも tv_launcher に届くので、
            # tv_launcher 自身の参加だけで検索が届くよう、告知を受け取るための参加をやめる。
            self._group.setsockopt(
                socket.IPPROTO_IP, socket.IP_DROP_MEMBERSHIP, _MEMBERSHIP
            )
        address = _SSDP_GROUP if multicast else (_LOOPBACK, _SSDP_GROUP[1])
        self._projector.sendto(request, address)
        responses = [_parse_ssdp(self._projector.recv(4096)) for _ in range(count)]
        with _ssdp_socket() as marker:
            marker.bind((_LOOPBACK, 0))
            marker.sendto(
                b"M-SEARCH * HTTP/1.1\r\nHOST: 127.0.0.1:1900\r\n"
                b'MAN: "ssdp:discover"\r\nST: upnp:rootdevice\r\n\r\n',
                (_LOOPBACK, _SSDP_GROUP[1]),
            )
            marker.recv(4096)
        while not self.is_silent(seconds=0):
            responses.append(_parse_ssdp(self._projector.recv(4096)))
        return responses

    def send(self, request: bytes) -> None:
        """プロジェクターから検索を送り、応答を待たない。"""
        self._projector.sendto(request, (_LOOPBACK, _SSDP_GROUP[1]))

    def is_silent(self, *, seconds: float) -> bool:
        """プロジェクターの検索への応答が seconds 秒の間に届かなければ True を返す。"""
        ready, _, _ = select.select([self._projector], [], [], seconds)
        return not ready

    def get(self, url: str, *, user_agent: str) -> httpx.Response:
        """プロジェクターのアプリとして、tv_launcher の HTTP の URL を読む。"""
        # 実行環境の HTTP_PROXY などを使わず、loopback の tv_launcher へ直接つなぐ。
        return httpx.get(
            url, headers={"User-Agent": user_agent}, trust_env=False, timeout=5
        )

    def stop(self) -> None:
        """SIGTERM で終了させる。正常に終了しなければ失敗にする。"""
        self._server.stop()

    def wait(self) -> int:
        """自分で終了するまで待って、終了コードを返す。"""
        return self._server.wait()


@contextmanager
def run_tv_launcher(
    settings: Mapping[str, str],
    *,
    log_path: Path,
    faults: Mapping[str, str] | None = None,
) -> Generator[TvLauncher]:
    """
    `python -m tv_launcher` を subprocess として起動し、告知を始めるまで待つ。

    待ち受けるポートが固定なので、同じホストの中で (xdist の worker や別の pytest の実行を跨いで) 1 つずつ動かす。
    faults には tests/faulty_tv_launcher.py が起こす失敗を渡す。
    """
    command = ["-m", "tv_launcher"] if faults is None else [_FAULTY_TV_LAUNCHER]
    env = {
        "PYTHONPATH": "src",
        "TV_LAUNCHER_HOST_IP": _LOOPBACK,
        # 既定の 8000 番では、手元で動かしている API サーバーを通して実機を操作しうるので、つながらないポートにする。
        "TV_LAUNCHER_API_URL": f"http://{_LOOPBACK}:9/api",
        "POPIN_ALADDIN_HOST": _LOOPBACK,
        **settings,
        **(faults or {}),
    }
    lock_path = Path(tempfile.gettempdir()) / "popin-aladdin-api-tv-launcher.lock"
    with (
        lock_path.open("w", encoding="utf-8") as lock,
        _ssdp_socket() as group,
        _ssdp_socket() as projector,
    ):
        fcntl.flock(lock, fcntl.LOCK_EX)
        # tv_launcher は全 interface の 1900 番に bind するので、group のアドレスに bind して並べて待ち受ける。
        group.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        group.bind(_SSDP_GROUP)
        # Linux では、同じホストの別のプロセスが参加した interface に届く、LAN の機器の告知も受け取るので、送信元を絞る。
        group.connect((_LOOPBACK, _SSDP_GROUP[1]))
        group.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, _MEMBERSHIP)
        projector.bind((_LOOPBACK, 0))
        with run_server(
            [sys.executable, *command], settings=env, log_path=log_path
        ) as server:
            # 告知はテストが読むので、ここでは届いたことだけを確かめる。
            server.wait_until_started(
                lambda: select.select([group], [], [], 0)[0] or None
            )
            yield TvLauncher(server, group=group, projector=projector)
