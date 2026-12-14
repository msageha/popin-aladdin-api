import json
import re
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StringConstraints,
    model_validator,
)
from pydantic_core import PydanticCustomError

from aladdin.models import LightButton, PlayMode, ProjectorKey
from aladdin.renderer import MAX_VOLUME
from aladdin.upnp import SoapValue

# SOAP の action / 引数名はそのまま XML 要素名になるので、XML の名前として妥当な文字列に限る。
type XmlName = Annotated[str, StringConstraints(pattern=r"^[A-Za-z_][A-Za-z0-9_.-]*$")]


def _reject_non_number(value: object) -> object:
    if isinstance(value, bool | str):
        raise PydanticCustomError("int_type", "Input should be a valid integer")
    return value


# JSON Schema の integer は 35.0 のように小数部が 0 の数も含むので、それを拒否する StrictInt ではなく、
# int の変換が受け付ける値から boolean と文字列だけを除く。type 文で定義すると、Field の ge / le が
# JSON Schema の minimum / maximum にならない (pydantic 2.14) ので代入で定義する。
JsonInt = Annotated[int, BeforeValidator(_reject_non_number)]

# XML 1.0 の Char に含まれない文字。文字参照 (&#0; など) にしても XML として不正になる。孤立した surrogate は
# _Request が拒む。
_XML_INVALID_CHARS = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]")


def _reject_xml_invalid_chars[T](value: T) -> T:
    if isinstance(value, str) and _XML_INVALID_CHARS.search(value):
        raise PydanticCustomError(
            "xml_char", "String should not contain characters that XML 1.0 forbids"
        )
    return value


# デバイスへ送る XML (SOAP・DIDL-Lite) に入る文字列。type 文で定義すると、併せて指定する Field の pattern が
# JSON Schema に出ないので代入で定義する。
XmlText = Annotated[str, AfterValidator(_reject_xml_invalid_chars)]


class _Request(BaseModel):
    """API への要求の本文。"""

    @model_validator(mode="before")
    @classmethod
    def _require_json_values(cls, data: object) -> object:
        # 本文の parser は孤立した surrogate (U+D800 など) と NaN・Infinity も通すが、前者は UTF-8 で
        # 表せず、後者は JSON の値ではないので、デバイスへ送る前に拒否する。JSON の object でない本文は
        # モデルの検証に任せる。
        if isinstance(data, dict):
            try:
                json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
            except ValueError as err:
                raise ValueError(
                    "request must not contain NaN, Infinity or unpaired surrogates"
                ) from err
        return data


class Volume(_Request):
    volume: JsonInt = Field(
        ge=0,
        le=MAX_VOLUME,
        description=f"マスター音量 (0..{MAX_VOLUME})",
        examples=[35],
    )


class VolumeAdjustRequest(_Request):
    delta: JsonInt = Field(
        ge=-MAX_VOLUME,
        le=MAX_VOLUME,
        description=f"今の音量に足す量。結果は 0..{MAX_VOLUME} に収める",
        examples=[5, -5],
    )


class Mute(_Request):
    mute: StrictBool = Field(
        description="true でミュート、false で解除", examples=[True]
    )


class SeekRequest(_Request):
    seconds: StrictFloat = Field(
        ge=0,
        allow_inf_nan=False,
        description="先頭からの絶対位置 (秒、REL_TIME)",
        examples=[90],
    )


class PlayModeRequest(_Request):
    mode: PlayMode = Field(description="AVTransport の再生モード", examples=["NORMAL"])


class PlayRequest(_Request):
    speed: XmlText = Field(
        default="1", description="再生速度 (UPnP の Speed)", examples=["1"]
    )


class CastRequest(_Request):
    uri: XmlText = Field(
        pattern=r"^[A-Za-z][A-Za-z0-9+.-]*://",
        description="デバイスの LAN から到達できるメディアの絶対 URL",
        examples=["http://192.168.1.50:8200/video/sample.mp4"],
    )
    title: XmlText = Field(
        default="popin-aladdin-api", description="生成する DIDL-Lite に入れる dc:title"
    )
    upnp_class: XmlText = Field(
        default="object.item.videoItem",
        description="DIDL-Lite の upnp:class",
        examples=[
            "object.item.videoItem",
            "object.item.audioItem",
            "object.item.imageItem",
        ],
    )
    metadata: XmlText | None = Field(
        default=None,
        description="DIDL-Lite XML を明示する場合に指定。省略時は title / upnp_class から生成",
    )
    autoplay: StrictBool = Field(default=True, description="読み込み直後に Play を送る")


class LightRequest(_Request):
    button: LightButton = Field(
        description="シーリングライトのボタン", examples=["on", "off", "brighter"]
    )
    repeat: JsonInt = Field(
        default=1,
        ge=1,
        le=50,
        description="押す回数 (brighter / darker などの段階操作用)",
    )


class KeyRequest(_Request):
    button: ProjectorKey = Field(
        description="方向キー (up / down / left / right / ok / home)、フォーカス調整 "
        "(focus_plus / focus_minus)、長押し (home_long / menu_long)、ハードキー "
        "(back / menu / vol_up / vol_down / power / settings / netflix / youtube / "
        "prime_video / custom / custom_long)",
        examples=["down", "ok", "back", "youtube"],
    )
    repeat: JsonInt = Field(default=1, ge=1, le=50, description="押す回数")


class TextRequest(_Request):
    text: str = Field(description="送信する文字列", examples=["hello world"])


class DeeplinkRequest(_Request):
    url: str = Field(
        min_length=1,
        description="デバイスで開く deeplink (アプリの URL scheme / intent URL)",
        examples=["https://www.youtube.com/tv", "tver://"],
    )


class PowerOffRequest(_Request):
    confirm: StrictBool = Field(
        default=False,
        description="電源を切るには true が必須。切った後はこの API から再点灯できない",
    )


class SoapRequest(_Request):
    model_config = ConfigDict(extra="forbid")

    service: XmlName = Field(
        description="service の短縮名",
        examples=["AVTransport", "RenderingControl", "ConnectionManager"],
    )
    action: XmlName = Field(
        description="SOAP アクション名", examples=["GetTransportInfo"]
    )
    # str 以外も受けるので XmlText は使えない。union の検証の後で文字列の値だけを検査する。
    args: dict[
        XmlName, Annotated[SoapValue, AfterValidator(_reject_xml_invalid_chars)]
    ] = Field(
        default_factory=dict,
        description="アクション引数。この順に送る。boolean は 0 / 1、null は空文字列で送る",
        examples=[{"InstanceID": 0}],
    )
    confirm: StrictBool = Field(
        default=False,
        description="読み取り専用と分かっているアクション以外を送るには true が必須",
    )


class CaptureResult(BaseModel):
    action: Literal["capture"]
    image_url: str
