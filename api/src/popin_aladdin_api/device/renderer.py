"""
popIn Aladdin の UPnP/DLNA MediaRenderer ("Aladdin 2"、Platinum 実装) を叩く async クライアント。

device description (``http://<host>:<port>/``) から各 service の controlURL を解決し、
SOAP でアクションを呼ぶ。UDN が機体ごとに異なるため controlURL は決め打ちしない。
認証は無い。並行呼び出しは直列化しないので、呼び出し側で制御する。
"""

import asyncio
import contextlib
import socket
from collections.abc import Mapping
from http import HTTPStatus
from typing import Self
from urllib.parse import urljoin

import httpx

from popin_aladdin_api.device.errors import (
    AladdinConnectionError,
    AladdinError,
    AladdinNotConnectedError,
)
from popin_aladdin_api.device.models import (
    DeviceDescription,
    DeviceInfo,
    MediaInfo,
    PlayMode,
    PositionInfo,
    ProtocolInfo,
    RendererStatus,
    TransportInfo,
    VolumeAdjustment,
)
from popin_aladdin_api.device.upnp import (
    SoapValue,
    build_didl_metadata,
    build_envelope,
    format_duration,
    parse_device_description,
    parse_duration,
    parse_response,
)

MAX_VOLUME = 100

AV_TRANSPORT = "AVTransport"
RENDERING_CONTROL = "RenderingControl"
CONNECTION_MANAGER = "ConnectionManager"

_INSTANCE = {"InstanceID": 0}
_MASTER = {"InstanceID": 0, "Channel": "Master"}

# Platinum は MediaRenderer のポートを指定されないと、起動のたびにこの範囲からランダムに選ぶ
# (plutinosoft/Platinum の Source/Core/PltHttpServer.cpp、PLT_HttpServer::Start)。
_PLATINUM_RANDOM_PORTS = range(1024, 2048)
# 走査で同時に開く TCP 接続の上限。コンテナのファイル記述子の上限 (1024 のことがある) に収める
_MAX_CONCURRENT_PROBES = 64


class RendererClient:
    def __init__(
        self,
        host: str,
        *,
        port: int | None,
        description_path: str,
        timeout: float,
    ) -> None:
        """``port`` が None なら、MediaRenderer のポートを ``_PLATINUM_RANDOM_PORTS`` から探す。"""
        self._host = host
        self._port = port
        self._description_path = description_path
        self._timeout = timeout
        # デバイスは同じ LAN にいるので、実行環境の proxy の設定 (HTTP_PROXY や macOS のシステム設定) を
        # 使わずに直接つなぐ。TCP / UDP の制御面も proxy を通らない。trust_env=False は CA の設定
        # (SSL_CERT_FILE など) も読まなくなるので使わず、transport を渡して proxy の検出だけを止める
        # (httpx 0.28 の挙動)。
        self._http = httpx.AsyncClient(
            timeout=timeout, follow_redirects=True, transport=httpx.AsyncHTTPTransport()
        )
        # 解析した device description と、取得した URL。UDN と controlURL は機体固有で変わらないので、
        # renderer のポートが変わるまで使い続ける。
        self._located: tuple[str, DeviceDescription] | None = None
        # 並行する呼び出し (status) がそれぞれポートを探しに行かないよう、取得を 1 つずつにする。
        self._located_lock = asyncio.Lock()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        await self._http.aclose()

    async def discover(self) -> DeviceDescription:
        """device description を取得する。取得した結果は、ポートが変わったと分かるまでキャッシュする。"""
        _, description = await self._locate()
        return description

    async def _locate(self) -> tuple[str, DeviceDescription]:
        """device description の URL と解析結果。"""
        async with self._located_lock:
            if self._located is None:
                if self._port is None:
                    self._located = await self._find_description()
                else:
                    url = self._url_at(self._port)
                    self._located = (url, await self._fetch_description(url))
            return self._located

    def _url_at(self, port: int) -> str:
        return urljoin(f"http://{self._host}:{port}/", self._description_path)

    async def _fetch_description(self, url: str) -> DeviceDescription:
        response = await self._request("GET", url=url)
        if response.is_error:
            raise AladdinError(
                f"device description at {url} returned HTTP {response.status_code}"
            )
        # 相対 controlURL の基準は、redirect を辿った後に description を返した URL (UPnP Device Architecture)
        return parse_device_description(response.text, base_url=str(response.url))

    async def _find_description(self) -> tuple[str, DeviceDescription]:
        # 1024 個の要求を HTTP client の接続プール (同時接続の上限付き) に並べると、拒否されるポートの
        # 順番待ちで、待ち受けているポートの要求までタイムアウトする。TCP で接続できたポートにだけ要求する。
        # デバイスごと届かないと各ポートの接続が拒否されずに待つので、探索全体を 1 回分のタイムアウトで打ち切る。
        try:
            async with asyncio.timeout(self._timeout):
                address = await self._resolve_host()
                probes = asyncio.Semaphore(_MAX_CONCURRENT_PROBES)
                tasks = [
                    asyncio.create_task(
                        self._probe_renderer(address, port=port, probes=probes)
                    )
                    for port in _PLATINUM_RANDOM_PORTS
                ]
                try:
                    # 応答しない候補を待たずに、見つかった時点で使う
                    for probe in asyncio.as_completed(tasks):
                        if (found := await probe) is not None:
                            return found
                finally:
                    for task in tasks:
                        task.cancel()
                    await asyncio.gather(*tasks, return_exceptions=True)
        except TimeoutError as err:
            raise AladdinConnectionError(
                f"no reply from popIn Aladdin {self._host} within {self._timeout}s "
                "while searching for the UPnP MediaRenderer port"
            ) from err
        raise AladdinConnectionError(
            f"no UPnP MediaRenderer found on {self._host} ports "
            f"{_PLATINUM_RANDOM_PORTS.start}-{_PLATINUM_RANDOM_PORTS.stop - 1}"
        )

    async def _resolve_host(self) -> str:
        # ポートごとに名前を解決し直さないよう、先に 1 回だけ解決する。デバイスは IPv4 だけで待ち受ける
        loop = asyncio.get_running_loop()
        try:
            infos = await loop.getaddrinfo(
                self._host, None, family=socket.AF_INET, type=socket.SOCK_STREAM
            )
        except OSError as err:
            raise AladdinConnectionError(
                f"cannot resolve popIn Aladdin host {self._host!r}: {err}"
            ) from err
        return str(infos[0][4][0])

    async def _probe_renderer(
        self, address: str, *, port: int, probes: asyncio.Semaphore
    ) -> tuple[str, DeviceDescription] | None:
        """
        ``port`` で MediaRenderer が待ち受けていれば、device description の URL と解析結果を返す。

        Raises:
            AladdinConnectionError: 拒否以外の理由 (経路が無い・ファイル記述子の不足等) で接続できないとき。
                閉じたポートと区別しないと、待ち受けているポートを見落とす。
        """
        async with probes:
            try:
                _, writer = await asyncio.open_connection(address, port)
            except ConnectionRefusedError:
                return None
            except OSError as err:
                raise AladdinConnectionError(
                    f"cannot reach popIn Aladdin at {address}:{port}: {err}"
                ) from err
            writer.close()
            # 接続できたことだけを確かめるので、閉じる途中で相手が切断しても結果は変わらない
            with contextlib.suppress(OSError):
                await writer.wait_closed()
            url = self._url_at(port)
            try:
                description = await self._fetch_description(url)
            except AladdinError:
                return None
        # ほかの HTTP サーバーの応答を解析できても、AVTransport を持たなければ MediaRenderer ではない
        return (url, description) if AV_TRANSPORT in description.services else None

    async def invoke(
        self, service: str, *, action: str, args: Mapping[str, SoapValue]
    ) -> dict[str, str]:
        """``service`` の SOAP ``action`` を呼び、出力引数を返す。"""
        description = await self.discover()
        try:
            return await self._invoke(
                description, service=service, action=action, args=args
            )
        except AladdinNotConnectedError:
            if self._port is not None:
                raise
            # renderer が起動し直してポートが変わった。要求はデバイスに届いていないので、
            # 探し直して送り直しても操作は二重に実行されない。
            relocated = await self._relocate(stale=description)
            if relocated is None:
                raise
            return await self._invoke(
                relocated, service=service, action=action, args=args
            )

    async def _relocate(self, *, stale: DeviceDescription) -> DeviceDescription | None:
        """
        ``stale`` のポートに接続できなかったので、ポートを探し直す。

        同じ古いポートで失敗した並行の呼び出し (status) は、先に探し直した結果を使う。先の探索が見つけられ
        なかったときは None を返し、探索を繰り返さない。
        """
        async with self._located_lock:
            if self._located is None:
                return None
            if self._located[1] is stale:
                self._located = None
                self._located = await self._find_description()
            return self._located[1]

    async def _invoke(
        self,
        description: DeviceDescription,
        *,
        service: str,
        action: str,
        args: Mapping[str, SoapValue],
    ) -> dict[str, str]:
        target = description.services.get(service)
        if target is None:
            raise AladdinError(
                f"renderer has no {service} service "
                f"(found: {sorted(description.services)})"
            )
        response = await self._request(
            "POST",
            url=target.control_url,
            content=build_envelope(target.service_type, action=action, args=args),
            headers={
                "Content-Type": 'text/xml; charset="utf-8"',
                "SOAPACTION": f'"{target.service_type}#{action}"',
            },
        )
        if response.is_success:
            return parse_response(response.text, action=action)
        if response.status_code == HTTPStatus.INTERNAL_SERVER_ERROR:
            # SOAP 1.1 と UPnP は fault を HTTP 500 で返す。fault なら AladdinSoapError が上がる
            parse_response(response.text, action=action)
        raise AladdinError(
            f"{action}: {response.url} returned HTTP {response.status_code}"
        )

    async def _request(
        self,
        method: str,
        *,
        url: str,
        content: str | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> httpx.Response:
        try:
            request = self._http.build_request(
                method, url, content=content, headers=headers
            )
        except httpx.InvalidURL as err:
            raise AladdinError(f"invalid URL in device description: {url!r}") from err
        try:
            # httpx の timeout は接続・送信・受信の各段の待ちを個別に区切るだけで、少しずつ届き続ける応答は
            # 打ち切らない。呼び出し側はデバイスのロックを持っているので、redirect を含む応答の受信完了までを区切る。
            async with asyncio.timeout(self._timeout):
                return await self._http.send(request)
        except TimeoutError as err:
            raise AladdinConnectionError(
                f"no complete reply from popIn Aladdin at {url} within {self._timeout}s"
            ) from err
        except httpx.ConnectError as err:
            # redirect の先に接続できなかったときは、元の要求はデバイスに届いている
            error = (
                AladdinNotConnectedError
                if err.request is request
                else AladdinConnectionError
            )
            raise error(
                f"cannot reach popIn Aladdin at {err.request.url}: {err}"
            ) from err
        except httpx.HTTPError as err:
            raise AladdinConnectionError(
                f"cannot reach popIn Aladdin at {url}: {err}"
            ) from err

    async def device_info(self) -> DeviceInfo:
        description_url, description = await self._locate()
        return DeviceInfo(
            **description.model_dump(exclude={"services"}),
            services=sorted(description.services),
            description_url=description_url,
        )

    async def transport_info(self) -> TransportInfo:
        result = await self.invoke(
            AV_TRANSPORT, action="GetTransportInfo", args=_INSTANCE
        )
        return TransportInfo(
            state=result.get("CurrentTransportState"),
            status=result.get("CurrentTransportStatus"),
            speed=result.get("CurrentSpeed"),
        )

    async def position_info(self) -> PositionInfo:
        result = await self.invoke(
            AV_TRANSPORT, action="GetPositionInfo", args=_INSTANCE
        )
        return PositionInfo(
            track=_int(result, name="Track"),
            track_duration=result.get("TrackDuration"),
            track_duration_seconds=parse_duration(result.get("TrackDuration")),
            track_uri=result.get("TrackURI") or None,
            track_metadata=result.get("TrackMetaData") or None,
            rel_time=result.get("RelTime"),
            rel_time_seconds=parse_duration(result.get("RelTime")),
            abs_time=result.get("AbsTime"),
        )

    async def media_info(self) -> MediaInfo:
        result = await self.invoke(AV_TRANSPORT, action="GetMediaInfo", args=_INSTANCE)
        return MediaInfo(
            nr_tracks=_int(result, name="NrTracks"),
            media_duration=result.get("MediaDuration"),
            current_uri=result.get("CurrentURI") or None,
            current_uri_metadata=result.get("CurrentURIMetaData") or None,
            play_medium=result.get("PlayMedium"),
        )

    async def protocol_info(self) -> ProtocolInfo:
        result = await self.invoke(
            CONNECTION_MANAGER, action="GetProtocolInfo", args={}
        )
        return ProtocolInfo(
            source=_csv(result.get("Source")), sink=_csv(result.get("Sink"))
        )

    async def get_volume(self) -> int:
        result = await self.invoke(RENDERING_CONTROL, action="GetVolume", args=_MASTER)
        volume = _int(result, name="CurrentVolume")
        if not 0 <= volume <= MAX_VOLUME:
            raise AladdinError(
                f"CurrentVolume is out of range 0..{MAX_VOLUME}: {volume}"
            )
        return volume

    async def get_mute(self) -> bool:
        result = await self.invoke(RENDERING_CONTROL, action="GetMute", args=_MASTER)
        return _bool(result, name="CurrentMute")

    async def adjust_volume(self, delta: int) -> VolumeAdjustment:
        """
        音量を ``delta`` だけ変える (0..MAX_VOLUME に収める)。

        取得から設定までの間に別の変更が入ると、その変更を上書きする。呼び出し側で、ほかの音量の操作と直列にする。
        """
        previous = await self.get_volume()
        volume = min(MAX_VOLUME, max(0, previous + delta))
        if volume != previous:
            await self.set_volume(volume)
        return VolumeAdjustment(previous=previous, volume=volume)

    async def status(self) -> RendererStatus:
        # 先に device description を取得する。見つからないときに、各呼び出しが順にポートを探し直さないため。
        await self.discover()
        tasks = (
            transport := asyncio.create_task(self.transport_info()),
            position := asyncio.create_task(self.position_info()),
            media := asyncio.create_task(self.media_info()),
            volume := asyncio.create_task(self.get_volume()),
            mute := asyncio.create_task(self.get_mute()),
        )
        # 1 つが失敗しても残りを取り消さず、全部の応答を待つ。送信済みのリクエストは取り消しても
        # デバイス側で処理が続くので、待たずに戻ると呼び出し側のロックを解いた後の操作と重なる。
        await asyncio.gather(*tasks, return_exceptions=True)
        # 複数が失敗したときは、到着順によらず呼び出し順で最初の失敗を投げる。
        for task in tasks:
            task.result()
        return RendererStatus(
            state=transport.result().state,
            status=transport.result().status,
            volume=volume.result(),
            mute=mute.result(),
            current_uri=media.result().current_uri,
            track_duration_seconds=position.result().track_duration_seconds,
            position_seconds=position.result().rel_time_seconds,
        )

    async def play(self, speed: str = "1") -> None:
        await self.invoke(
            AV_TRANSPORT, action="Play", args={**_INSTANCE, "Speed": speed}
        )

    async def pause(self) -> None:
        await self.invoke(AV_TRANSPORT, action="Pause", args=_INSTANCE)

    async def stop(self) -> None:
        await self.invoke(AV_TRANSPORT, action="Stop", args=_INSTANCE)

    async def next(self) -> None:
        await self.invoke(AV_TRANSPORT, action="Next", args=_INSTANCE)

    async def previous(self) -> None:
        await self.invoke(AV_TRANSPORT, action="Previous", args=_INSTANCE)

    async def seek(self, seconds: float) -> None:
        await self.invoke(
            AV_TRANSPORT,
            action="Seek",
            args={**_INSTANCE, "Unit": "REL_TIME", "Target": format_duration(seconds)},
        )

    async def set_play_mode(self, mode: PlayMode) -> None:
        await self.invoke(
            AV_TRANSPORT, action="SetPlayMode", args={**_INSTANCE, "NewPlayMode": mode}
        )

    async def cast(
        self,
        uri: str,
        *,
        title: str,
        upnp_class: str,
        metadata: str | None,
        autoplay: bool,
    ) -> None:
        """``uri`` を現在のメディアとして読み込み、``autoplay`` なら続けて再生する。"""
        if metadata is None:
            metadata = build_didl_metadata(uri, title=title, upnp_class=upnp_class)
        await self.invoke(
            AV_TRANSPORT,
            action="SetAVTransportURI",
            args={**_INSTANCE, "CurrentURI": uri, "CurrentURIMetaData": metadata},
        )
        if autoplay:
            await self.play()

    async def set_volume(self, volume: int) -> None:
        await self.invoke(
            RENDERING_CONTROL,
            action="SetVolume",
            args={**_MASTER, "DesiredVolume": volume},
        )

    async def set_mute(self, *, mute: bool) -> None:
        await self.invoke(
            RENDERING_CONTROL,
            action="SetMute",
            args={**_MASTER, "DesiredMute": mute},
        )


def _int(result: Mapping[str, str], *, name: str) -> int:
    try:
        return int(result[name])
    except (KeyError, ValueError) as err:
        raise AladdinError(
            f"{name} is missing or not an integer: {result.get(name)!r}"
        ) from err


def _bool(result: Mapping[str, str], *, name: str) -> bool:
    match result.get(name, "").strip().lower():
        case "1" | "true" | "yes":
            return True
        case "0" | "false" | "no":
            return False
        case value:
            raise AladdinError(f"{name} is missing or not a boolean: {value!r}")


def _csv(value: str | None) -> list[str]:
    return [item for item in (value or "").split(",") if item]
