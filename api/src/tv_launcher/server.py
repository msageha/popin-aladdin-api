"""Xit AirBox の device description を返し、Pixela のアプリが接続してきたら設定した URL を開く HTTP サーバー。"""

import http.client
import json
import logging
import socket
import threading
import time
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import override

from tv_launcher.settings import settings

PORT = 50125
DESCRIPTION_PATH = "/description.xml"
DEVICE_TYPE = "urn:schemas-upnp-org:device:MediaServer:1"
UDN = "uuid:6a1d3f0e-5b8c-4e5a-9c2f-7d4b1e0a2c31"

# 「テレビ」アプリは friendlyName と modelName がこの値のときだけ Pixela のアプリを起動する
_DESCRIPTION = f"""<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0" xmlns:dlna="urn:schemas-dlna-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <device>
    <deviceType>{DEVICE_TYPE}</deviceType>
    <friendlyName>PIXELA Digital TV Tuner</friendlyName>
    <manufacturer>PIXELA CORPORATION</manufacturer>
    <modelName>XIT-AIR110W</modelName>
    <UDN>{UDN}</UDN>
    <dlna:X_DLNADOC>DMS-1.50</dlna:X_DLNADOC>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:ContentDirectory</serviceId>
        <controlURL>/upnp/control/ContentDirectory</controlURL>
        <eventSubURL>/upnp/event/ContentDirectory</eventSubURL>
        <SCPDURL>/ContentDirectory.xml</SCPDURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId>
        <controlURL>/upnp/control/ConnectionManager</controlURL>
        <eventSubURL>/upnp/event/ConnectionManager</eventSubURL>
        <SCPDURL>/ConnectionManager.xml</SCPDURL>
      </service>
    </serviceList>
  </device>
</root>
""".encode()

# Pixela のアプリが使う UPnP ライブラリ (libupnp) の User-Agent。「テレビ」アプリも
# device description を読むが、別のライブラリなので、これで Pixela のアプリの接続だけを見分ける
_PIXELA_USER_AGENT = "Portable SDK for UPnP devices"
_PIXELA_PACKAGE = "jp.pixela.popin.xit"
# Pixela のアプリが起動して、接続に失敗して「テレビ」アプリへ戻るまでを待つ上限
_PIXELA_EXIT_TIMEOUT = 30
# API サーバーは前面のアプリの照会と deeplink を、それぞれ TIMEOUT (既定 10 秒) 以内に終える
_API_TIMEOUT = 15
# LAN に公開するポートなので、送り終えない接続にスレッドを取られ続けない
_REQUEST_TIMEOUT = 10
# 同時に処理する接続の上限。接続を開いたままにする端末が多くても、スレッドを使い切らない
_MAX_CONNECTIONS = 16
# 応答が途中で切れたとき・JSON でないときの例外も含む
_API_ERRORS = (OSError, http.client.HTTPException, ValueError)

# Pixela のアプリは、前面から退くまで接続を繰り返すので、URL を開く処理を 1 つだけ動かす
_opening = threading.Lock()

_logger = logging.getLogger(__name__)


def _api(path: str, *, payload: object = None, timeout: float) -> object:
    # api_url は settings が http / https に限っている
    request = urllib.request.Request(  # noqa: S310
        f"{str(settings.api_url).rstrip('/')}{path}",
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310
        return json.load(response)


def _pixela_exited() -> bool:
    """Pixela のアプリが前面に出て、そこから退いたのを確かめたら True を返す。"""
    deadline = time.monotonic() + _PIXELA_EXIT_TIMEOUT
    seen = False
    last_error = None
    while (remaining := deadline - time.monotonic()) > 0:
        # API サーバーは前面のアプリを UDP で照会し、応答が失われると失敗する。
        # 1 回の失敗でやめると Pixela のアプリが退くのを見逃すので、期限まで照会を続ける
        try:
            device = _api("/remote/device", timeout=min(remaining, _API_TIMEOUT))
        except _API_ERRORS as error:
            last_error = error
        else:
            package = (
                device.get("foreground_package") if isinstance(device, dict) else None
            )
            if package == _PIXELA_PACKAGE:
                seen = True
            elif seen and package is not None:
                return True
        time.sleep(1)
    _logger.warning(
        "the URL was not opened: within %s seconds, the Pixela app was %s "
        "(last error querying the front app: %r)",
        _PIXELA_EXIT_TIMEOUT,
        "seen in front but did not leave" if seen else "never seen in front",
        last_error,
    )
    return False


def _open_url() -> None:
    try:
        # Pixela のアプリは接続に失敗すると「テレビ」アプリへ戻るので、それより先に開くと
        # 「テレビ」アプリの下に隠れる
        if _pixela_exited():
            _api("/deeplink", payload={"url": settings.url}, timeout=_API_TIMEOUT)
    except _API_ERRORS as error:
        _logger.warning("opening the URL on the projector failed: %r", error)
    finally:
        _opening.release()


class _Handler(BaseHTTPRequestHandler):
    timeout = _REQUEST_TIMEOUT

    def _handle(self) -> None:
        # LAN のほかの端末から、プロジェクターの画面を切り替えさせない
        from_pixela = self.client_address[0] == settings.projector_ip and (
            _PIXELA_USER_AGENT in self.headers.get("User-Agent", "")
        )
        if from_pixela and _opening.acquire(blocking=False):
            # Pixela のアプリが退くのを待つ間、その接続への応答を止めない
            threading.Thread(target=_open_url, daemon=True).start()
        if self.path != DESCRIPTION_PATH:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", 'text/xml; charset="utf-8"')
        self.send_header("Content-Length", str(len(_DESCRIPTION)))
        self.end_headers()
        self.wfile.write(_DESCRIPTION)

    do_GET = do_POST = _handle  # noqa: N815 - BaseHTTPRequestHandler が呼ぶメソッド名


# socketserver の request の型。TCP の server では socket だけが来る
type _Request = socket.socket | tuple[bytes, socket.socket]


class _Server(ThreadingHTTPServer):
    _slots = threading.BoundedSemaphore(_MAX_CONNECTIONS)

    @override
    def process_request(self, request: _Request, client_address: object) -> None:
        # 上限を超えた接続は、処理を待たせずに閉じる
        if not self._slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        super().process_request(request, client_address)

    @override
    def process_request_thread(self, request: _Request, client_address: object) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()


def bind() -> ThreadingHTTPServer:
    """全 interface の PORT で待ち受ける。要求の処理は呼び出し側が serve_forever で始める。"""
    return _Server(("", PORT), _Handler)
