"""FastAPI アプリ。デバイスクライアントの生成 / 破棄、別のサイトのページからの操作の拒否、device 層の例外から HTTP status への変換、web UI の配信を行う。"""

import asyncio
import ipaddress
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response

from aladdin.errors import AladdinConnectionError, AladdinError
from aladdin.remote import RemoteClient
from aladdin.renderer import RendererClient
from api import WebFiles, router
from settings import settings


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    async with RendererClient(
        settings.hostname,
        port=settings.upnp_port,
        description_path=settings.description_path,
        timeout=settings.timeout,
    ) as renderer:
        app.state.renderer = renderer
        app.state.remote = RemoteClient(
            settings.hostname,
            tcp_port=settings.control_tcp_port,
            udp_port=settings.control_udp_port,
            cmd_udp_port=settings.control_cmd_udp_port,
            reply_udp_port=settings.control_reply_udp_port,
            discovery_udp_port=settings.discovery_udp_port,
            timeout=settings.timeout,
        )
        app.state.device_lock = asyncio.Lock()
        yield


app = FastAPI(
    title="popIn Aladdin API",
    version="0.1.0",
    description=(
        "popIn Aladdin をローカル LAN から監視 / 操作する API。"
        "UPnP/DLNA MediaRenderer (再生・音量・キャスト) と"
        "独自制御プロトコル (ライト・リモコンキー・文字入力・音声・deeplink・デバイス情報・スクリーンショット) をラップする。"
    ),
    lifespan=lifespan,
    # 既定の /docs と /redoc は、版も中身も固定しない CDN の script を API と同じ origin で動かすので使わない。
    # /docs は下の swagger_ui が返し、web UI のビルドに含めた Swagger UI を読む。
    docs_url=None,
    redoc_url=None,
)
app.include_router(router)


_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


@app.middleware("http")
async def reject_cross_origin_writes(  # noqa: PLR0917 - Starlette が位置引数で呼ぶ
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    # 本文の無い POST (/api/stop など) は CORS の preflight を経ないので、ブラウザは別のサイトのページからも送り、
    # 認証が無いのでそれだけでデバイスを操作できる (CSRF。JSON の本文は Content-Type が JSON でないと受け付けない
    # ので preflight で止まる)。ブラウザは GET・HEAD 以外の要求に Origin を付けるので、要求先 (Host) と違う
    # origin からの状態を変える要求を拒む。Sec-Fetch-Site は平文 HTTP の LAN のアドレスへは付かないので使わない。
    # curl などのブラウザ以外の client は Origin を付けないので影響しない。
    origin = request.headers.get("origin")
    if (
        request.method not in _SAFE_METHODS
        and origin is not None
        # Origin は scheme://host[:port] だけの形なので、解析せずに host[:port] を取り出して比べる
        # (解析できない値も一致しないものとして拒む)。
        and origin.partition("://")[2] != request.headers.get("host")
    ):
        return JSONResponse(
            status_code=403,
            content={
                "detail": f"requests from origin {origin!r} that change state are not allowed"
            },
        )
    return await call_next(request)


def _is_allowed_host(host: str) -> bool:
    try:
        name = urlsplit(f"//{host}").hostname or ""
    except ValueError:
        return False
    if name == "localhost" or name in settings.allowed_hosts:
        return True
    try:
        ipaddress.ip_address(name)
    except ValueError:
        return False
    return True


@app.middleware("http")
async def reject_unknown_hosts(  # noqa: PLR0917 - Starlette が位置引数で呼ぶ
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    # DNS rebinding (攻撃者のドメインをこのサーバーの IP アドレスに向ける) では、攻撃者のページがこのサーバーと同じ origin に
    # なり、ブラウザの同一 origin policy も Origin と Host の照合も効かずにデバイスを操作できる。このとき Host は攻撃者の
    # ドメインになるので、知らない名前を拒む。IP アドレスで開いたページの origin は攻撃者が作れないので、設定なしで受け付ける。
    # Starlette の TrustedHostMiddleware は、IP アドレスをまとめて許可できないので使わない。
    # request.url は、Host が不正なときに server の IP アドレスで組み立てられるので使わない。
    host = request.headers.get("host", "")
    if not _is_allowed_host(host):
        return JSONResponse(
            status_code=400,
            content={
                "detail": f"host {host!r} is not an IP address, localhost or a name in ALLOWED_HOSTS"
            },
        )
    return await call_next(request)


@app.middleware("http")
async def add_security_headers(  # noqa: PLR0917 - Starlette が位置引数で呼ぶ
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    # web UI と /docs の Swagger UI からはデバイスを操作できるので、別のサイトのページに埋め込ませない (clickjacking の防止)。
    # web UI の <meta> の CSP では frame-ancestors を指定できないので、ヘッダで付ける。
    # nosniff は、応答を Content-Type と違う種類 (JSON を script など) としてブラウザに解釈させない。
    # Starlette は後に登録した middleware を外側で動かすので、最後に登録し、ほかの middleware が返す応答にも付ける。
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # 既定の応答は各エラーに入力値を付けるが、NaN や孤立した surrogate のように JSON の応答に
    # 書けない値では応答の生成が失敗して 500 になるので除く。
    errors = [
        {key: value for key, value in error.items() if key != "input"}
        for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})


@app.exception_handler(AladdinConnectionError)
async def connection_error(_: Request, exc: AladdinConnectionError) -> JSONResponse:
    return JSONResponse(status_code=504, content={"detail": str(exc)})


@app.exception_handler(AladdinError)
async def device_error(_: Request, exc: AladdinError) -> JSONResponse:
    return JSONResponse(
        status_code=502,
        content={
            "detail": str(exc),
            "fault_code": exc.fault_code,
            "upnp_error_code": exc.upnp_error_code,
        },
    )


app.mount("/static", WebFiles())


@app.get("/", include_in_schema=False)
async def root() -> RedirectResponse:
    return RedirectResponse("/static/")


# FastAPI の既定の /docs と同じく HEAD も受ける。
@app.api_route("/docs", methods=["GET", "HEAD"], include_in_schema=False)
async def swagger_ui() -> HTMLResponse:
    return get_swagger_ui_html(
        openapi_url="/openapi.json",
        title=f"{app.title} - Swagger UI",
        swagger_js_url="/static/swagger-ui/swagger-ui-bundle.js",
        swagger_css_url="/static/swagger-ui/swagger-ui.css",
        swagger_favicon_url="/static/favicon.svg",
    )
