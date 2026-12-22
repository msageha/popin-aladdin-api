"""tv_launcher の環境変数の設定。import 時に検証し、不正なら起動前に失敗する。"""

from ipaddress import IPv4Address
from urllib.parse import urlsplit

from pydantic import AnyHttpUrl, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _hostname(popin_aladdin_host: str) -> str:
    return urlsplit(popin_aladdin_host).hostname or popin_aladdin_host


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="TV_LAUNCHER_")

    url: str = Field(
        min_length=1,
        description=(
            "「テレビ」アプリのサーバーの一覧で Xit AirBox を選んだときに、プロジェクターで開く URL。"
            "/api/deeplink と同じく、Web ページの URL のほか、アプリの URL scheme や intent も渡せる"
        ),
    )
    host_ip: IPv4Address = Field(
        description=(
            "このプロセスが動くホストの、プロジェクターから届く IPv4 アドレス。"
            "SSDP の multicast を送受信する interface と、告知する device description の URL に使う"
        )
    )
    api_url: AnyHttpUrl = Field(
        default=AnyHttpUrl("http://127.0.0.1:8000/api"),
        description="popin-aladdin-api の URL (/api まで)",
    )
    popin_aladdin_host: str = Field(
        validation_alias="POPIN_ALADDIN_HOST",
        description=(
            "API サーバーと同じ接続先のデバイス。SSDP の検索と device description の取得をこのアドレスからだけ受け付けるので、"
            "ホスト名ではなく IPv4 アドレス (と、それを含む URL) に限る"
        ),
    )

    @field_validator("popin_aladdin_host")
    @classmethod
    def _require_ipv4(cls, value: str) -> str:
        IPv4Address(_hostname(value))
        return value

    @property
    def projector_ip(self) -> str:
        return _hostname(self.popin_aladdin_host)


settings = Settings()
