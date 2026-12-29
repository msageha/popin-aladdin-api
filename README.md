# popIn Aladdin API

[![CI](https://github.com/msageha/popin-aladdin-api/actions/workflows/ci.yaml/badge.svg?event=pull_request)](https://github.com/msageha/popin-aladdin-api/actions/workflows/ci.yaml)

天井照明付きプロジェクター popIn Aladdin を、同じ LAN から HTTP で操作する非公式の REST サーバーです。
クラウドを介さず、デバイスに直接つなぎます。ブラウザで操作する Web UI も配信します。

```mermaid
flowchart LR
    client([HTTP client]) -- "HTTP (REST)" --> api[popin-aladdin-api]
    browser([ブラウザ]) -- "HTTP (Web UI)" --> api
    api -- "UPnP/DLNA (SOAP)<br/>独自の TCP / UDP" --> dev[(popIn Aladdin)]
```

できること:

- 再生の操作・音量・ミュート、任意のメディア URL の再生 (キャスト)
- シーリングライトの点灯・消灯・明るさ・色温度
- リモコンのキー入力、文字入力、音声コマンド、アプリの起動
- デバイス情報の取得、スクリーンショット、電源断、LAN 内のデバイスの発見
- 上の操作をブラウザから行う Web UI
- ホーム画面の「テレビ」アプリから、設定した URL を開く ([「テレビ」アプリから URL を開く](#テレビアプリから-url-を開く))

> [!WARNING]
> 認証はありません。LAN 内の誰でも操作できる前提で運用してください。

## セットアップ

[mise](https://mise.jdx.dev/) を使います。

1. clone したリポジトリのルートでツールを入れます。`mise install` は、ツールに続けて Python の依存 (`api/.venv`) と Web UI の依存 (`web/node_modules`) を入れ、git hooks を登録します。

   ```bash
   mise trust
   mise install
   ```

2. 接続先のデバイスの IP アドレスかホスト名を、git 管理外の `mise.local.toml` に書きます。
   `mise.toml` には作者の環境の接続先があり、シェルの環境変数より優先されるので、シェルではなくこのファイルで上書きします。

   ```toml
   [env]
   POPIN_ALADDIN_HOST = "192.168.1.20"
   ```

## 起動

Web UI を build してから、API サーバーを起動します。Web UI と Swagger UI (`/docs`) を使わないなら `mise run build-web` は要りません。

```bash
mise run build-web
mise run dev
```

| URL                                | 内容                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| `http://127.0.0.1:8000/`           | Web UI (`/static/` へ移る)。「リモコン」と「くわしい情報」(接続の確認・診断) のページ |
| `http://127.0.0.1:8000/api/health` | 応答の `host` で接続先を確かめる (デバイスには触れない)                               |
| `http://127.0.0.1:8000/docs`       | Swagger UI。リクエストとレスポンスの形を確かめ、試せる                                |

Web UI のコードを変えたら、`mise run build-web` で build し直します。

### 設定

設定は環境変数で渡します。必須は `POPIN_ALADDIN_HOST` だけで、ほかは機種やファームウェアで既定値と違うときだけ変えます。

| 変数                     | 既定値  | 説明                                                                                                                                                                |
| ------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POPIN_ALADDIN_HOST`     | (必須)  | デバイスの URL またはホスト名 / IP (ポートは含めない)                                                                                                               |
| `UPNP_PORT`              | (自動)  | UPnP/DLNA MediaRenderer のポート (下記)                                                                                                                             |
| `DESCRIPTION_PATH`       | `/`     | UPnP device description のパス                                                                                                                                      |
| `CONTROL_TCP_PORT`       | `30913` | 制御用 TCP (ライト・文字入力・音声・アプリ起動・情報の照会)                                                                                                         |
| `CONTROL_UDP_PORT`       | `16735` | キー入力の UDP                                                                                                                                                      |
| `CONTROL_CMD_UDP_PORT`   | `16750` | コマンドの UDP (スクリーンショット・メモリ解放・電源断 等)                                                                                                          |
| `CONTROL_REPLY_UDP_PORT` | `16751` | コマンドの応答をこのサーバーが受け取る UDP ポート                                                                                                                   |
| `DISCOVERY_UDP_PORT`     | `8100`  | デバイスの発見でブロードキャストを送るポート                                                                                                                        |
| `TIMEOUT`                | `10`    | デバイスへの各リクエストのタイムアウト (秒)                                                                                                                         |
| `ALLOWED_HOSTS`          | (なし)  | IP アドレスと `localhost` のほかに受け付ける、このサーバーの URL のホスト名 (例: `aladdin.local`)。`,` で区切り、port と scheme は付けない。「[制約](#制約)」を参照 |

MediaRenderer のポートはデバイスが起動のたびに 1024〜2047 番から選ぶので、`UPNP_PORT` を省くと、この範囲から device description を返すポートを探し、接続を拒否されたら探し直します。探す間はほかの操作も待ちます。`UPNP_PORT` を指定すると、そのポートだけを使います。

デバイスへは proxy の設定 (`HTTP_PROXY` 等) を使わずに直接つなぎます。

### Docker

```bash
mise run run-image
```

Docker のイメージは Web UI を含みます。Docker で動かすときの注意です。`mise run run-image` は表の 1・2 行目を設定済みです。

| 項目                                                           | 理由・方法                                                                                                                                                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POPIN_ALADDIN_HOST` を環境変数で渡す                          | イメージに接続先は含まれない                                                                                                                                                                                              |
| bridge ネットワークでは `CONTROL_REPLY_UDP_PORT` を UDP で公開 | `/api/capture` と `/api/remote/device` の応答はデバイスから UDP で届く (例: `-p 16751:16751/udp`)                                                                                                                         |
| healthcheck は exec 形式で書く                                 | イメージは shell の無い distroless (下の例)                                                                                                                                                                               |
| `/api/discover` を使うなら `--network host`                    | ブロードキャストは Docker の既定の bridge ネットワークから LAN に届かない (`--network host` は Linux の Docker Engine で使える)。ホストで直接起動してもよい。host ネットワークではポートの公開 (`-p`・`ports`) は要らない |

```yaml
healthcheck:
  test: [
    "CMD",
    "python",
    "-c",
    "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')",
  ]
```

## API

パスはすべて `/api` から始まります。

| 用途             | エンドポイント                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------- |
| サーバーの状態   | `GET /health` (デバイスには触れない)                                                                            |
| 再生状態の取得   | `GET /status` (まとめて取得) `/info` `/transport` `/position` `/media` `/protocol-info`                         |
| 再生の操作       | `POST /play` `/pause` `/stop` `/next` `/previous` `/seek` `/play-mode` `/cast`                                  |
| 音量・ミュート   | `GET` / `POST /volume` `/mute`、`POST /volume/adjust` (今の音量から相対的に変える)                              |
| ライト           | `POST /light`                                                                                                   |
| キー・文字入力   | `POST /key` `/keyboard` `/voice`、`GET /remote/buttons` (使えるボタン名の一覧)                                  |
| アプリの起動     | `POST /deeplink`                                                                                                |
| デバイスの情報   | `GET /remote/version` `/remote/album` `/remote/apps/{package}` `/remote/device`、`POST /remote/ping` (疎通確認) |
| デバイスの操作   | `POST /capture` (スクリーンショット) `/memory/free` `/power/off`                                                |
| デバイスの発見   | `GET /discover`                                                                                                 |
| 任意の SOAP 呼出 | `POST /soap`                                                                                                    |

`/api/cast` の URL はデバイスから取得できる必要があります。`/api/capture` が返す `image_url` も、デバイスと同じ LAN から取得します。
`/api/power/off` と `/api/soap` には、誤操作を防ぐため `"confirm": true` が要ります。`/api/soap` で省けるのは、`GetVolume`・`GetTransportInfo` など、この API が読み取り専用として登録したアクションだけです。
電源を切ると、この API からは再び電源を入れられません。

### 使用例

```bash
# 再生状態をまとめて取得する
curl http://127.0.0.1:8000/api/status

# 音量を 40 にする
curl -X POST http://127.0.0.1:8000/api/volume -H 'Content-Type: application/json' -d '{"volume": 40}'

# LAN 上の動画を再生する
curl -X POST http://127.0.0.1:8000/api/cast -H 'Content-Type: application/json' \
  -d '{"uri": "http://192.168.1.50:8200/video/sample.mp4", "upnp_class": "object.item.videoItem"}'

# ライトを点けて、明るさを 10 段階上げる
curl -X POST http://127.0.0.1:8000/api/light -H 'Content-Type: application/json' -d '{"button": "on"}'
curl -X POST http://127.0.0.1:8000/api/light -H 'Content-Type: application/json' -d '{"button": "brighter", "repeat": 10}'

# リモコンでカーソルを下へ動かして決定する
curl -X POST http://127.0.0.1:8000/api/key -H 'Content-Type: application/json' -d '{"button": "down"}'
curl -X POST http://127.0.0.1:8000/api/key -H 'Content-Type: application/json' -d '{"button": "ok"}'

# YouTube を開く (実機では未確認の操作。docs/protocol.md「動作の確認状況」)
curl -X POST http://127.0.0.1:8000/api/deeplink -H 'Content-Type: application/json' -d '{"url": "https://www.youtube.com/tv"}'
```

### エラー

| Status | 意味                                                                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | `confirm: true` が要る操作に付いていない。または、URL のホスト名が IP アドレス・`localhost`・`ALLOWED_HOSTS` のどれでもない                                                    |
| 403    | ブラウザが別の origin のページから送った、状態を変えるリクエスト (`Origin` のホストとポートが `Host` と違う)                                                                   |
| 422    | リクエストが不正 (未知のボタン名・範囲外の音量・`"35"` や `true` を数値の項目に送るなどの型の違い・デバイスへ送る XML に入れられない制御文字)。`detail` には送った値を含めない |
| 502    | デバイスがエラーや想定外の応答を返した。SOAP fault なら body に `fault_code` (SOAP faultcode) と `upnp_error_code` (UPnPError errorCode) を含む                                |
| 504    | デバイスに接続できない・通信が途中で切れた・タイムアウトした。`/api/capture`・`/api/remote/device` では、UDP の応答が `TIMEOUT` 秒以内に届かない                               |

## 「テレビ」アプリから URL を開く

API サーバーとは別のプロセス `tv_launcher` を動かすと、popIn Aladdin のホーム画面の「テレビ」アプリから、設定した URL (Web ページ・アプリの deeplink) を開けます。

「テレビ」アプリを開き、サーバーの一覧で「PIXELA Digital TV Tuner」を選びます。Pixela のアプリが起動して「アプリの起動に失敗しました」と出た後、数秒で設定した URL が開きます。

「テレビ」アプリは、ピクセラのワイヤレスチューナー Xit AirBox を選ぶと Pixela のアプリを起動します。`tv_launcher` は Xit AirBox を装って LAN に告知し (SSDP)、Pixela のアプリが接続してきたら、そのアプリが前面に出てから退くのを API サーバーの `/api/remote/device` で確かめ、`/api/deeplink` で URL を開きます。Pixela のアプリは Xit AirBox との pairing に失敗して終わり、その後に URL が前面に出ます。30 秒たっても Pixela のアプリが退かなければ、URL は開きません (開いても Pixela のアプリが終わった後に隠れるため)。

```mermaid
sequenceDiagram
    participant tv as 「テレビ」アプリ
    participant px as Pixela のアプリ
    participant l as tv_launcher
    participant api as API サーバー
    l -->> tv: SSDP で Xit AirBox を告知・検索に応答
    tv ->> px: Xit AirBox を選ぶと起動
    px ->> l: device description を取得
    loop Pixela のアプリが前面から退くまで (最長 30 秒)
        l ->> api: GET /api/remote/device
    end
    px -->> tv: pairing に失敗して戻る
    l ->> api: POST /api/deeplink (TV_LAUNCHER_URL)
```

SSDP の multicast を送受信するので、`tv_launcher` はホストの network で動かします。API サーバーと同じイメージを、コマンドを変えて起動します。

```yaml
services:
  popin-aladdin-tv-launcher:
    image: popin-aladdin-api:latest
    command: [python, -m, tv_launcher]
    network_mode: host
    environment:
      TV_LAUNCHER_URL: https://example.com/
      TV_LAUNCHER_HOST_IP: 192.168.1.10
      TV_LAUNCHER_API_URL: http://127.0.0.1:8000/api
      POPIN_ALADDIN_HOST: 192.168.1.20
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
```

| 変数                  | 既定値                      | 説明                                                                                                                                                                |
| --------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TV_LAUNCHER_URL`     | (必須)                      | 開く URL。`/api/deeplink` の `url` と同じく、アプリの URL scheme や intent も渡せる                                                                                 |
| `TV_LAUNCHER_HOST_IP` | (必須)                      | `tv_launcher` が動くホストの、プロジェクターから届く IPv4 アドレス。SSDP を送受信する interface と、告知する device description の URL に使う                       |
| `TV_LAUNCHER_API_URL` | `http://127.0.0.1:8000/api` | API サーバーの URL (`/api` まで)。ホストの network から届くアドレスにする                                                                                           |
| `POPIN_ALADDIN_HOST`  | (必須)                      | API サーバーと同じデバイス。SSDP の検索と device description の取得をこのアドレスからだけ受け付けるので、ホスト名ではなく IPv4 アドレス (と、それを含む URL) に限る |

プロジェクターから `tv_launcher` への SSDP の検索 (1900/udp) と device description の取得 (50125/tcp) を、ホストの firewall で許可しておきます。
`tv_launcher` は SSDP の検索への応答と device description をプロジェクターの IP アドレスにだけ返すので、LAN のほかの端末からは Xit AirBox として見えず、画面も切り替えられません。

## 制約

- 制御の多くは公式アプリの解析で復元した非公開のプロトコルによるもので、一部は実機で動作を確かめていません ([プロトコルの詳細](docs/protocol.md))。
  ファームウェアの更新で動かなくなることがあります。
- UDP で送るだけの操作 (`/api/key`・`/api/memory/free`・`/api/power/off`) は、デバイスが応答しなくても 200 を返します。
- デバイスへの操作は 1 つずつ順に実行します。この直列化はプロセスの中でだけ効くので、uvicorn は 1 プロセス (`--workers 1`) で動かしてください。
- 状態を変えるリクエストは、ブラウザが付ける `Origin` が `Host` と違うと 403 にします (別のサイトのページからの操作を防ぐため)。
- ホスト名が IP アドレス・`localhost`・`ALLOWED_HOSTS` のどれでもない URL への要求は 400 で断ります。DNS rebinding (攻撃者のドメインをこのサーバーの IP アドレスに向け、LAN 内のブラウザで開いた攻撃者のページから、このサーバーを同じ origin として操作する攻撃) を防ぐためです。名前 (`aladdin.local` や、ほかのコンテナから見たコンテナ名等) で接続するなら、その名前を環境変数 `ALLOWED_HOSTS` に書きます。リバースプロキシを置くときは、`Host` をブラウザが送ったまま転送し (nginx なら `proxy_set_header Host $http_host;`)、その公開名を書いてください。
- デバイスの UPnP の情報は起動中キャッシュします。デバイスを入れ替えたらサーバーを再起動してください。

## 開発

| 文書                                       | 内容                                             |
| ------------------------------------------ | ------------------------------------------------ |
| [docs/development.md](docs/development.md) | コードの構成・テスト・検査・CI・リポジトリの設定 |
| [docs/protocol.md](docs/protocol.md)       | デバイスの各ポートのプロトコルと、動作の確認状況 |

## 免責 / Disclaimer

本プロジェクトは popIn Aladdin の**非公式**のソフトウェアで、メーカーとは関係ありません。
自分が管理する機器にだけ使ってください。本ソフトウェアは現状有姿 (AS IS) で提供され、いかなる保証もありません。

## ライセンス / License

Copyright (C) 2026 Mizuki Sango (msageha)

[AGPL-3.0-only](LICENSE) で公開しています。配布するときは、著作権表示 (Web UI の権利の表示を含む) を残し、受け取る人にソースコードを同じライセンスで提供する必要があります。改変版をネットワーク越しに使わせるときも、使う人にソースコードを同じように提供する必要があります。

## タスク

`mise run <task>` で実行します。

<!-- dprint-ignore-start -->
<!-- mise-tasks -->
## `build-image`

- **Usage:** `build-image`

Docker イメージ popin-aladdin-api:latest を build する

## `build-web`

- Depends: openapi-client

- **Usage:** `build-web`

web UI をビルドし、API が /static/ で配信する api/src/api/static に置く

## `check-image`

- Depends: build-image

- **Usage:** `check-image`

Docker イメージを build し、read-only・capability なしで起動して /api/health と web UI が応答するかを確かめる (CI の image job と同じ)。デバイスには接続しない

## `clean`

- **Usage:** `clean`

キャッシュと coverage の生成物を削除する

## `dev`

- **Usage:** `dev`

API の開発サーバーを http://127.0.0.1:8000 で起動する。ソースを変えると自動で再起動する

## `dev-web`

- Depends: openapi-client

- **Usage:** `dev-web`

web UI の開発サーバーを http://127.0.0.1:4321/static/ で起動する。/api への要求は mise run dev のサーバーへ送る

## `docs`

- **Usage:** `docs`

README.md のタスク一覧を mise.toml から生成し直す

## `format`

- **Usage:** `format`

API の Python のファイルを整形し、import を並べ替える

## `format-web`

- Depends: install-web

- **Usage:** `format-web`

web UI のファイルを整形し、import と CSS のプロパティを並べ替える

## `install-web`

- **Usage:** `install-web`

web UI の依存を web/pnpm-lock.yaml どおりに入れる。web UI のタスクが先に実行する

## `lint`

- **Usage:** `lint`

API の Python の lint と整形 (ruff)、モジュール間の依存の向き (import-linter)、型 (ty) を検査する

## `lint-web`

- Depends: openapi-client

- **Usage:** `lint-web`

web UI の型 (astro check)、lint と整形 (biome) を検査する

## `openapi-client`

- Depends: install-web

- **Usage:** `openapi-client`

API の OpenAPI から、web UI が API を呼ぶ関数と型 (web/src/api/generated.ts) を orval で生成する。web UI の検査・build・開発サーバーが先に実行する

## `pre-commit`

- **Usage:** `pre-commit`

全ファイルに pre-commit の hook を実行する (CI の prek job と同じ検査)

## `run-image`

- Depends: build-image

- **Usage:** `run-image`

Docker イメージを build し、root filesystem を read-only にして capability をすべて外した状態で port 8000 で起動する。設定の環境変数をそのまま渡し、デバイスからの UDP の応答を受ける CONTROL_REPLY_UDP_PORT (既定 16751) も UDP で公開する

## `test`

- **Usage:** `test`

API のテストを並列に実行し、coverage を表示する。実機には接続しない
<!-- /mise-tasks -->
<!-- dprint-ignore-end -->
