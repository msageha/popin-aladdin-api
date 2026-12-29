"""環境変数から読む設定。import 時に検証し、不正なら起動前に失敗する。"""

from typing import Annotated
from urllib.parse import urlsplit

from pydantic import Field, StringConstraints, field_validator
from pydantic_settings import BaseSettings, NoDecode

# port や scheme を付けた値は Host のホスト名と一致しえないので、設定の誤りとして起動時に拒む。
type HostName = Annotated[
    str, StringConstraints(to_lower=True, pattern=r"^[A-Za-z0-9._-]+$")
]


class Settings(BaseSettings):
    popin_aladdin_host: str = Field(
        min_length=1,
        description="デバイスの URL またはホスト名 / IP。ポートは各 *_PORT で指定する",
    )
    upnp_port: int | None = Field(
        default=None,
        description=(
            "UPnP/DLNA MediaRenderer のポート。省略すると、デバイスが起動のたびに選ぶ"
            " 1024〜2047 番から探し、ポートが変わったら探し直す"
        ),
    )
    description_path: str = Field(
        default="/", description="UPnP device description のパス"
    )
    control_tcp_port: int = Field(
        default=30913,
        description="独自プロトコル TCP (ライト・文字入力・音声・deeplink・照会)",
    )
    control_udp_port: int = Field(
        default=16735,
        description="独自プロトコル UDP (方向キー・ハードキー)",
    )
    control_cmd_udp_port: int = Field(
        default=16750,
        description="独自プロトコル UDP JSON コマンド (スクリーンショット・メモリ解放・実行時情報・電源断)",
    )
    control_reply_udp_port: int = Field(
        default=16751,
        description="UDP JSON コマンドの応答を受け取るこのサーバー側のポート",
    )
    discovery_udp_port: int = Field(
        default=8100,
        description="デバイス発見のブロードキャスト先ポート",
    )
    timeout: float = Field(
        default=10.0, description="デバイスへの各リクエストのタイムアウト (秒)"
    )
    allowed_hosts: Annotated[list[HostName], NoDecode] = Field(
        default=[],
        description=(
            "IP アドレスと localhost のほかに受け付ける、このサーバーの URL のホスト名 (`,` 区切り、port と scheme を除く)。"
            "reverse proxy の公開名や、ほかのコンテナから呼ぶときのコンテナ名を書く"
        ),
    )

    @field_validator("allowed_hosts", mode="before")
    @classmethod
    def _split_hosts(cls, value: object) -> object:
        if isinstance(value, str):
            return [host.strip() for host in value.split(",") if host.strip()]
        return value

    @property
    def hostname(self) -> str:
        """``popin_aladdin_host`` から scheme とポートを除いたホスト名。"""
        return urlsplit(self.popin_aladdin_host).hostname or self.popin_aladdin_host


settings = Settings()
