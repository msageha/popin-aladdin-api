"""server の Xit AirBox を SSDP で LAN へ告知し、検索に応答する。"""

import heapq
import logging
import random
import socket
import struct
import time

from tv_launcher import server
from tv_launcher.settings import settings

_GROUP = ("239.255.255.250", 1900)
_MAX_AGE = 1800
_SERVER = "Linux/6 UPnP/1.0 popin-aladdin-api-tv-launcher/1"
# M-SEARCH の MX (応答を散らす秒数の上限) の上限。UPnP Device Architecture 1.1 が 5 を超える値を 5 とみなす
_MAX_MX = 5
# 応答を待たせる検索の上限。送信元を偽った検索を送り続けられても、保留する応答でメモリを使い切らない
_MAX_PENDING = 64
# 告知と検索の対象 (NT / ST) ごとの USN。UPnP Device Architecture 1.0 が root device に求める 3 種と、
# description に宣言した service ごとの 1 種
_USNS = {
    "upnp:rootdevice": f"{server.UDN}::upnp:rootdevice",
    server.UDN: server.UDN,
    server.DEVICE_TYPE: f"{server.UDN}::{server.DEVICE_TYPE}",
    server.CONTENT_DIRECTORY: f"{server.UDN}::{server.CONTENT_DIRECTORY}",
    server.CONNECTION_MANAGER: f"{server.UDN}::{server.CONNECTION_MANAGER}",
}

_logger = logging.getLogger(__name__)


def _location() -> str:
    return f"http://{settings.host_ip}:{server.PORT}{server.DESCRIPTION_PATH}"


def _notify(sock: socket.socket, *, nts: str) -> None:
    # 取り消し (ssdp:byebye) には、有効期限と description の URL を付けない
    alive_headers = (
        f"CACHE-CONTROL: max-age={_MAX_AGE}\r\nLOCATION: {_location()}\r\n"
        if nts == "ssdp:alive"
        else ""
    )
    for nt, usn in _USNS.items():
        message = (
            "NOTIFY * HTTP/1.1\r\n"
            "HOST: 239.255.255.250:1900\r\n"
            f"{alive_headers}"
            f"NT: {nt}\r\n"
            f"NTS: {nts}\r\n"
            f"SERVER: {_SERVER}\r\n"
            f"USN: {usn}\r\n\r\n"
        )
        sock.sendto(message.encode(), _GROUP)


def _search(message: bytes) -> tuple[list[str], int]:
    """M-SEARCH なら、応答する ST と、応答を散らす秒数の上限を返す。"""
    lines = message.decode(errors="replace").split("\r\n")
    if not lines[0].startswith("M-SEARCH "):
        return [], 0
    headers = {}
    for line in lines[1:]:
        name, _, value = line.partition(":")
        headers[name.strip().upper()] = value.strip()
    if headers.get("MAN") != '"ssdp:discover"':
        return [], 0
    # MX は multicast の検索に必須で、ユニキャストの検索には付かない。受けたソケットでは
    # 宛先を区別できないので、MX が無ければユニキャストの検索として、すぐに応答する
    mx = headers.get("MX", "0")
    if not mx.isdecimal():
        return [], 0
    st = headers.get("ST", "")
    targets = list(_USNS) if st == "ssdp:all" else [st] if st in _USNS else []
    return targets, min(int(mx), _MAX_MX)


def _respond(sock: socket.socket, *, st: str, address: tuple[str, int]) -> None:
    message = (
        "HTTP/1.1 200 OK\r\n"
        f"CACHE-CONTROL: max-age={_MAX_AGE}\r\n"
        "EXT:\r\n"
        f"LOCATION: {_location()}\r\n"
        f"SERVER: {_SERVER}\r\n"
        f"ST: {st}\r\n"
        f"USN: {_USNS[st]}\r\n\r\n"
    )
    sock.sendto(message.encode(), address)


def serve_forever() -> None:
    """
    告知と検索への応答を続け、抜けるとき (SystemExit 等) に告知を取り消す。

    Raises:
        OSError: host_ip の interface で待ち受けられないか、告知を送れないとき。送れないまま続けると、
            interface が作り直されたときに multicast の group への参加が失われ、検索が届かないまま動き続ける。
    """
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    # ホストのほかの SSDP の待ち受けと同じポートを共有する
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("", _GROUP[1]))
    interface = settings.host_ip.packed
    sock.setsockopt(
        socket.IPPROTO_IP,
        socket.IP_ADD_MEMBERSHIP,
        struct.pack("4s4s", socket.inet_aton(_GROUP[0]), interface),
    )
    sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, interface)
    # 送る時刻・ST・宛先の順の、保留中の応答
    pending: list[tuple[float, str, tuple[str, int]]] = []
    try:
        # 1 回届かなくても有効期限 (max-age) が切れる前に次が届くよう、その半分より短い間隔で告知し直す
        next_notify = time.monotonic()
        while True:
            now = time.monotonic()
            if now >= next_notify:
                _notify(sock, nts="ssdp:alive")
                next_notify = now + _MAX_AGE / 3
            while pending and pending[0][0] <= now:
                _, st, address = heapq.heappop(pending)
                try:
                    _respond(sock, st=st, address=address)
                except OSError as error:
                    # 宛先は検索を送った LAN の端末が決めるので、送れない宛先 (ポート 0 等) でも告知と応答を続ける
                    _logger.warning("SSDP response to %s failed: %r", address, error)
            wake = min(next_notify, pending[0][0]) if pending else next_notify
            sock.settimeout(max(wake - time.monotonic(), 0.001))
            try:
                data, address = sock.recvfrom(4096)
            except TimeoutError:
                continue
            # Xit AirBox を見せるのはプロジェクターだけにし、ほかの端末の検索には応答しない
            if address[0] != settings.projector_ip:
                continue
            targets, mx = _search(data)
            for st in targets[: _MAX_PENDING - len(pending)]:
                # 多数の機器の応答が同時に届かないよう、MX の範囲で散らして応答する
                delay = random.uniform(0, mx)  # noqa: S311 - 応答の時刻を散らすだけで、予測されても害が無い
                heapq.heappush(pending, (time.monotonic() + delay, st, address))
    finally:
        try:
            _notify(sock, nts="ssdp:byebye")
        except OSError as error:
            # 終了の理由をこの失敗で置き換えない。取り消せなかった告知も、有効期限 (max-age) が切れれば消える
            _logger.warning("withdrawing the SSDP announcement failed: %r", error)
