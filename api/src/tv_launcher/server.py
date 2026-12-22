"""Xit AirBox の device description を返し、Pixela のアプリが接続してきたら設定した URL を開く HTTP サーバー。"""

import logging
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import override

import httpx

from tv_launcher.settings import settings

PORT = 50125
DESCRIPTION_PATH = "/description.xml"
DEVICE_TYPE = "urn:schemas-upnp-org:device:MediaServer:1"
UDN = "uuid:6a1d3f0e-5b8c-4e5a-9c2f-7d4b1e0a2c31"
CONTENT_DIRECTORY = "urn:schemas-upnp-org:service:ContentDirectory:1"
CONNECTION_MANAGER = "urn:schemas-upnp-org:service:ConnectionManager:1"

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
        <serviceType>{CONTENT_DIRECTORY}</serviceType>
        <serviceId>urn:upnp-org:serviceId:ContentDirectory</serviceId>
        <controlURL>/upnp/control/ContentDirectory</controlURL>
        <eventSubURL>/upnp/event/ContentDirectory</eventSubURL>
        <SCPDURL>/ContentDirectory.xml</SCPDURL>
      </service>
      <service>
        <serviceType>{CONNECTION_MANAGER}</serviceType>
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
# 送り終えない接続にスレッドを取られ続けない
_REQUEST_TIMEOUT = 10
# ValueError は応答が JSON でないとき
_API_ERRORS = (httpx.HTTPError, ValueError)

# Pixela のアプリは、前面から退くまで接続を繰り返すので、URL を開く処理を 1 つだけ動かす
_opening = threading.Lock()

# API サーバーへは実行環境の proxy の設定 (HTTP_PROXY など) を使わずに直接つなぐ。trust_env=False は
# CA の設定 (SSL_CERT_FILE など) も読まなくなるので使わず、transport を渡して proxy の検出だけを止める
# (httpx 0.29 で確かめた挙動)
_api_client = httpx.Client(
    base_url=str(settings.api_url), transport=httpx.HTTPTransport()
)

_logger = logging.getLogger(__name__)


def _api(path: str, *, payload: object = None, timeout: float) -> object:
    response = _api_client.request(
        "GET" if payload is None else "POST", path, json=payload, timeout=timeout
    )
    return response.raise_for_status().json()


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
        from_pixela = _PIXELA_USER_AGENT in self.headers.get("User-Agent", "")
        if from_pixela and _opening.acquire(blocking=False):
            # Pixela のアプリが退くのを待つ間、その接続への応答を止めない
            try:
                threading.Thread(target=_open_url, daemon=True).start()
            except RuntimeError:
                # lock を解放するのは起動した _open_url なので、起動できなければここで解放する。
                # 解放しないと、以後の接続で URL を開かなくなる
                _opening.release()
                raise
        if self.path != DESCRIPTION_PATH:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", 'text/xml; charset="utf-8"')
        self.send_header("Content-Length", str(len(_DESCRIPTION)))
        self.end_headers()
        self.wfile.write(_DESCRIPTION)

    do_GET = do_POST = _handle  # noqa: N815 - BaseHTTPRequestHandler が呼ぶメソッド名


class _Server(ThreadingHTTPServer):
    @override
    def verify_request(self, request: object, client_address: tuple[str, int]) -> bool:
        # description を読むのは「テレビ」アプリと Pixela のアプリで、どちらもプロジェクターで動く。
        # ほかの端末の接続は処理せずに閉じ、スレッドを取られず、画面も切り替えさせない
        return client_address[0] == settings.projector_ip


def bind() -> ThreadingHTTPServer:
    """host_ip の PORT で待ち受ける。要求の処理は呼び出し側が serve_forever で始める。"""
    return _Server((str(settings.host_ip), PORT), _Handler)
