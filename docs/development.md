# 開発

セットアップと起動は [README](../README.md)、`mise run` のタスクは README の「タスク」にあります。

## 構成

API サーバーの Python のプロジェクトは `api/`、Web UI は `web/` の下にあり、Docker イメージの定義 (`Dockerfile`・`.dockerignore`) はルートにあります。Python を扱う `mise run` のタスクは mise が `api/` を作業ディレクトリにして実行し、この文書のコマンドはリポジトリのルートから実行します。
`api/` の節で `api/` を付けないパス (`pyproject.toml`・`uv.lock`・`.python-version`・`src/`・`tests/`) は `api/` からの相対パスです。

```
api/
  pyproject.toml       依存とツール (ruff・ty・import-linter・pytest・coverage) の設定
  uv.lock
  .python-version      Python の minor
  src/               トップレベルの名前で import する (`from aladdin import ...`。`src.` は付けない)。パッケージとしてはビルドしない
    settings.py        環境変数の設定 (pydantic-settings)
    main.py            FastAPI アプリ、lifespan、別の origin からの書き込みの拒否・Host の検査・セキュリティヘッダの middleware、aladdin 層の例外 → HTTP status
    api/               FastAPI ルーター
      renderer.py      再生・音量・キャスト・SOAP パススルー
      remote.py        ライト・キー・文字入力・音声・deeplink・デバイス情報・スクリーンショット・電源・発見
      system.py        /health
      schemas.py       リクエストモデル
      deps.py          依存性注入と直列化ロック
      web.py           Web UI の build の結果 (static/) の配信
      static/          mise run build-web が置く Web UI の build の結果 (追跡しない)
    aladdin/           デバイス制御層 (FastAPI に依存しない async のクライアント)
      renderer.py      UPnP/DLNA MediaRenderer クライアント (httpx)
      remote.py        独自プロトコルのクライアント (asyncio の TCP / UDP、発見のブロードキャスト)
      upnp.py          SOAP / device description / DIDL-Lite の純粋関数
      models.py        列挙型 (PlayMode / LightButton / ProjectorKey) と応答モデル
      errors.py        AladdinError / AladdinConnectionError / AladdinSoapError
    tv_launcher/       「テレビ」アプリから URL を開く、API サーバーとは別のプロセス (`python -m tv_launcher`)
      server.py        Xit AirBox の device description の配信と、Pixela のアプリの接続を合図に URL を開く処理
      ssdp.py          SSDP の告知と検索への応答
      settings.py      このプロセスの環境変数の設定 (pydantic-settings)
  tests/               機能ごとの e2e テストと、fake のデバイス・API サーバーの起動 (harness.py)、tv_launcher の起動 (tv_launcher_harness.py)
```

```mermaid
flowchart LR
    client([HTTP client]) --> api
    browser([ブラウザ]) -- "/static/" --> main

    subgraph app [api/src]
        api[api/*<br/>ルーター + 直列化ロック] --> renderer[aladdin/renderer.py<br/>RendererClient]
        api --> remote[aladdin/remote.py<br/>RemoteClient]
        renderer --> upnp[aladdin/upnp.py<br/>SOAP / description]
        renderer & remote & upnp --> models[aladdin/models.py]
        main[main.py] -. lifespan .-> renderer & remote
        main -.-> settings[settings.py]
    end

    renderer -- "HTTP 1024〜2047 (SOAP)" --> dev[(popIn Aladdin)]
    remote -- "TCP 30913 / UDP 16735・16750・8100" --> dev
    dev -. "UDP 16751 (コマンドの応答)" .-> remote
```

各ポートの形式は [プロトコルの詳細](protocol.md) にあります。

### 層の依存

`pyproject.toml` の `[tool.importlinter]` が、次の向きの依存だけを許します (`mise run lint` で検査)。

| 範囲                        | 上の層 → 下の層                                                   |
| --------------------------- | ----------------------------------------------------------------- |
| `api`・`aladdin` (src 直下) | `api` → `aladdin`                                                 |
| `api`                       | `remote` \| `renderer` \| `system` \| `web` → `deps` \| `schemas` |
| `aladdin`                   | `remote` \| `renderer` → `upnp` → `errors` \| `models`            |
| `tv_launcher`               | `__main__` → `ssdp` → `server` → `settings`                       |

- 上の層は途中の層を飛ばして import でき、`|` で並べた同じ層のモジュールどうしは import できません。
- `aladdin` は `main`・`settings` を、`api` は `main` を import しません。`tv_launcher` は別のプロセスで、デバイスへは API サーバーの HTTP を通して触るので、`api`・`aladdin`・`main`・`settings` を import しません。`main.py` と `settings.py` は package ではないので、それ自身の import は検査されません。
- `api`・`aladdin`・`tv_launcher` の直下にモジュールを足したら、契約の `layers` にも足します (`exhaustive = true` なので、足さないと失敗します)。
- 外部パッケージを直接 import できるのは、fastapi・starlette が `api` (と検査の外の `main`)、httpx が `aladdin.renderer` と `tv_launcher.server`、pydantic_settings が `tv_launcher.settings` (と検査の外の `settings`) だけです。

### 直列化

デバイスに触るリクエストは、プロセス内の 1 つの `asyncio.Lock` で 1 つずつ実行します。
複数の SOAP 呼び出しから成る操作 (cast・status) に別のリクエストが割り込まず、方向キーの押下 → 離上の列も崩れません。
ロックはプロセスの中でだけ効くので、uvicorn は 1 プロセス (`--workers 1`) で動かします。

## Web UI

`web/` は [Astro](https://astro.build/) のページに React のコンポーネントを載せた静的サイトです。API サーバーと同じ origin の `/static/` で配信し、`/` は `/static/` へ redirect します。

```
web/
  astro.config.mjs     base (/static)・CSP・dev サーバーの /api の proxy
  biome.jsonc          lint と整形 (biome)。JSON・YAML は dprint が整形する
  src/
    pages/             index.astro (リモコン)・device.astro (くわしい情報: 接続の確認と診断)と、API の /docs (Swagger UI) が読む swagger-ui-dist の配布物 (swagger-ui/[file].ts)
    layouts/           共通のヘッダー
    components/        remote/・device/ がページごとのパネル、ui.tsx が共通の部品
    hooks/useQuery.ts  状態を変えない照会の結果・失敗・送信中の状態
    hooks/useOperation.ts  デバイスを操作するリクエストを操作した順に送り、失敗・送信中・届いた知らせを持つ
    hooks/useFlash.ts  操作が届いたことを数秒だけ見せる知らせ
    lib/records.ts     API の列挙型をキーにした Record のキーと組を、キーの型のまま取り出す
    api/client.ts      生成した関数が要求を送る fetch (期限・中断) と、失敗を画面の文言にする処理
    api/generated.ts   mise run openapi-client が API の OpenAPI から orval で生成する、API を呼ぶ関数と型 (追跡しない)
```

```mermaid
flowchart LR
    src[web/src] -- "mise run build-web<br/>(astro build)" --> static[api/src/api/static]
    static -- "/static/ で配信" --> browser([ブラウザ])
    browser -- "/api/*" --> api[API サーバー]
    openapi[API の OpenAPI] -- "mise run openapi-client<br/>(orval)" --> generated[web/src/api/generated.ts]
```

- API を呼ぶ関数と要求・応答の型は OpenAPI から [orval](https://orval.dev/) で生成し (Docker の build も `builder` stage が出した OpenAPI から同じ設定 `web/orval.config.ts` で生成する)、ボタンのラベルなどは API の列挙型 (`LightButton`・`ProjectorKey`・`PlayMode`) をキーにした `Record` で持ちます。API の変更で web UI が合わなくなると、`mise run lint-web` (関数と型を生成し直してから検査する) が失敗します。
- デバイスを操作するリクエストは `useOperation` が、ページ内のすべてのパネルを通して操作した順に 1 つずつ送ります。API はリクエストを受け付けた順に処理しますが、ブラウザは並行して送ったリクエストの到着順を保証しないので、「下」→「決定」のような操作の順が入れ替わらないようにします。
- 開発中は `mise run dev` (API サーバー) と `mise run dev-web` を並べて起動し、`http://127.0.0.1:4321/static/` を開きます。dev サーバーは `/api` を API サーバーへ転送し、コードの変更をすぐ反映します。
- Docker のイメージは、`mise.lock` の node・pnpm を mise で入れた stage で `web/` を build し、`/app/src/api/static/` に入れます。手元の `mise run build-web` の結果は使いません。

## テスト

テストは、利用者と同じく HTTP で API を呼ぶ e2e テストです。実機には接続しません。

```mermaid
flowchart LR
    subgraph worker [pytest の xdist worker ごと]
        test[テスト] -- HTTP --> server[uvicorn<br/>main:app<br/>subprocess]
        server -- "UPnP / TCP / UDP<br/>(127.0.0.1 の空きポート)" --> fake[fake のデバイス<br/>tests/harness.py]
        server -- "発見のブロードキャスト<br/>(255.255.255.255。LAN にも出る)" --> fake
        test -. 届いた操作を確かめる .-> fake
    end
```

- API サーバーは本番と同じコマンドで起動し、fake の接続先だけを環境変数で渡します。
- fake は [プロトコルの詳細](protocol.md) の各ポートを受け付け、届いた操作を記録します。
- `UPNP_PORT` を省いたときのポートの探索は、fake が 1024〜2047 番で待ち受けて確かめます。API サーバーはこの範囲をすべて探すので、これらのテストは同じホストの中で (xdist の worker や別の pytest の実行を跨いで) 1 つずつ走ります。
- `tv_launcher` は `python -m tv_launcher` で起動し、SSDP の検索と HTTP の接続をプロジェクターとして送って確かめます (`tests/tv_launcher_harness.py`)。multicast は loopback の中だけで送受信し、LAN には告知しません。1900/udp と 50125/tcp で待ち受けるので、これらのテストも同じホストの中で 1 つずつ走ります。
- ネットワークの切断のようにテストの権限では起こせない OS の失敗と、次の告知までの時間の経過は、標準ライブラリの呼び出しを差し替えて起こします (`tests/faulty_tv_launcher.py`)。
- どんな入力でも成り立つべき契約 (文字列がそのままデバイスに届く、範囲外の値を拒否する等) は、Hypothesis で入力を生成して確かめます。
- coverage は API サーバーと `tv_launcher` の subprocess も計測します。API サーバーの計測が欠けると `mise run test` は失敗します。

## Docker イメージ

| 項目         | 内容                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| ランナー     | `gcr.io/distroless/cc-debian13:nonroot` (shell とパッケージマネージャが無い)                                                                |
| Python       | distroless に Python 3.14 のイメージが無いので、ビルダで uv が配布する Python を入れ、使わないファイル (tcl/tk・pip・ヘッダ等) を除いて写す |
| 中身         | その Python と依存を入れた `.venv`、`api/src` のソース、build した Web UI                                                                   |
| 実行ユーザー | UID 65532 (非 root)                                                                                                                         |

root filesystem を read-only にし、capability をすべて外しても動きます。`mise run run-image` はその設定で起動します。

| `docker run`                       | docker compose                           |
| ---------------------------------- | ---------------------------------------- |
| `--read-only`                      | `read_only: true`                        |
| `--cap-drop ALL`                   | `cap_drop: [ALL]`                        |
| `--security-opt no-new-privileges` | `security_opt: [no-new-privileges:true]` |

shell が無いので、`docker exec <container> sh` で入れず、shell を前提にしたコマンド (compose の healthcheck の `CMD-SHELL`、`command` の中のパイプや変数展開等) も動きません。
中を調べるときは `docker run --rm --entrypoint python popin-aladdin-api:latest -c '<code>'` で起動します。

## ツールと依存

| 対象                                                                                                    | 固定する場所                                                                                        | 変えたとき                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| ツール (uv / node / pnpm / prek / dprint / arbitre / shellcheck / hadolint / typos / zizmor / gitleaks) | `mise.toml` の `[tools]` (exact version)、`mise.lock` (プラットフォームごとの URL / checksum)       | `mise lock` で `mise.lock` を追従させ、同じ commit に含める (古いか無いと、CI のツールの導入が失敗する)                                            |
| Python 本体                                                                                             | `.python-version` (3.14 の minor)                                                                   | uv が手元・CI・Docker の build で同じ minor を取得する。上げる前に依存とツールの対応を確かめる (Renovate の対象外)                                 |
| Python の依存                                                                                           | `pyproject.toml`、`uv.lock`                                                                         | `mise exec -- uv lock --project api` で `uv.lock` を更新し、同じ commit に含める                                                                   |
| Web UI の依存                                                                                           | `web/package.json`、`web/pnpm-lock.yaml`                                                            | `mise exec -- pnpm --dir web add <package>` で更新する。`web/pnpm-workspace.yaml` の `minimumReleaseAge` で、公開から 7 日経っていない版は入れない |
| CI の mise 本体                                                                                         | `.github/workflows/*.yaml` の `jdx/mise-action` の `version` と reusable workflow の `mise-version` | Renovate が preset の設定 (`# renovate: depName=jdx/mise`) で更新する                                                                              |

CI もローカルも同じ `mise.lock` からツールを解決するので、CI の検査をローカルで再現できます。

Python の依存は、`pyproject.toml` の `[[tool.uv.index]]` で既定にした `https://pypi.flatt.tech/simple/` から取得します。
`UV_INDEX_URL` やユーザー設定の `index-url` はこの宣言に負けますが、次を設定して `uv lock` を実行すると `uv.lock` の取得元が変わりえます。

- `UV_DEFAULT_INDEX` (この宣言より優先される)
- `UV_INDEX` やユーザー設定の、`explicit` でない追加の index (既定の index より先に参照される)

`.gitignore` はホワイトリスト方式 (`*` ですべて無視し、`!` の行で許可したものだけを追跡する) です。新しいファイルを追跡するときは `!` の行を足します。

## pre-commit hooks

`mise install` がツールを入れたあと、`uv sync`・`pnpm install` で `api/.venv`・`web/node_modules` を用意し、`prek install` で `pre-commit`・`commit-msg`・`pre-push` の git hook を登録します (CI では登録しない)。
`.pre-commit-config.yaml` を変えたら `mise exec -- prek install` で登録し直します。
commit が `.git/hooks/pre-commit.legacy` から失敗するときは、以前に別の仕組みで登録した hook が残っています。中身を確かめてから `mise exec -- prek install --force` で置き換えます。

| hook                                                        | commit 時  | push 時 | 対象                                               | 内容                                                                                                  |
| ----------------------------------------------------------- | :--------: | :-----: | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| trailing-whitespace / end-of-file-fixer / mixed-line-ending |    修正    |    -    | 全ファイル                                         | 空白と改行を直す                                                                                      |
| check-yaml / check-json / check-toml                        |     ✓      |    -    | YAML / JSON / TOML                                 | 構文を検査する                                                                                        |
| check-added-large-files                                     |     ✓      |    -    | 渡したファイルすべて                               | 大きなファイルを止める                                                                                |
| check-merge-conflict                                        |     ✓      |    -    | 全ファイル (merge・rebase の途中でなくても)        | conflict の印を検査する                                                                               |
| no-commit-to-branch                                         |     ✓      |    -    | -                                                  | main を checkout しているときの commit を止める                                                       |
| mise-task-docs                                              |    修正    |    -    | `mise.toml`・`README.md`                           | README のタスク一覧を同期する (`mise run docs`)                                                       |
| dprint-fmt                                                  |    修正    |    -    | json / yaml / markdown / toml / Dockerfile         | 整形する                                                                                              |
| ruff-isort / ruff-format                                    |    修正    |    -    | Python のファイル                                  | commit するファイルの import を並べ替えて整形する                                                     |
| lint                                                        |     ✓      |    -    | Python のファイル・Python の設定 (\*)              | 作業ツリー全体に `mise run lint` を実行する                                                           |
| test                                                        |     -      |    ✓    | Python のファイル・Python の設定 (\*)              | `mise run test` を実行する                                                                            |
| format-web                                                  |    修正    |    -    | `web/`                                             | commit するファイルを biome で整形する                                                                |
| lint-web                                                    |     ✓      |    -    | `web/`・`api/src/`・Python と mise の設定          | `mise run lint-web` を実行する (型は API の OpenAPI から生成するので、API のコードの変更でも実行する) |
| arbitre                                                     |     ✓      |    -    | workflow                                           | workflow の静的検査                                                                                   |
| zizmor                                                      |     ✓      |    -    | `.github/`・`.pre-commit-config.yaml`・`mise.toml` | workflow と hook の設定のセキュリティ監査 (offline の audit だけ)                                     |
| hadolint                                                    |     ✓      |    -    | Dockerfile                                         | Dockerfile の静的検査                                                                                 |
| typos                                                       |     ✓      |    -    | 全ファイル                                         | 英単語の typo を検査する                                                                              |
| gitleaks                                                    |     ✓      |    -    | staged の差分                                      | secret を検出する                                                                                     |
| commitlint                                                  | commit-msg |    -    | commit message                                     | Conventional Commits (`type(scope): subject`) か検査する                                              |

(\*) `api/` の下の `.py`・`.pyi`、`api/pyproject.toml`・`api/uv.lock`・`api/.python-version`・`mise.toml`・`mise.lock` の変更か削除。

- `lint`・`lint-web`・`test` は手元の事前検査で、push した変更の最終的な判定は PR の CI が行います。`test` は push 時の hook で、push する commit ではなく作業ツリーを検査します。
- `mise run pre-commit` は検証用なので、main を checkout したままでも使えるよう `no-commit-to-branch` を除きます。

### 各ツールの設定

| ツール                                                                  | 設定                                   | 要点                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ruff](https://docs.astral.sh/ruff/) / [ty](https://docs.astral.sh/ty/) | `pyproject.toml`                       | strict。2 引数目以降は keyword-only、相対 import と `from __future__ import annotations` の禁止、上書きするメソッドへの `@override` の強制。`uv.lock` の版を `uv run --locked` で使うので、`uv.lock` が `pyproject.toml` に追従していないと失敗する |
| [import-linter](https://import-linter.readthedocs.io/)                  | `pyproject.toml`                       | 「層の依存」を検査する                                                                                                                                                                                                                              |
| [dprint](https://dprint.dev/)                                           | `.config/dprint.json`                  | plugin の WASM は `url@sha256` で checksum ごと pin する。`uv.lock`・`mise.lock`・`pnpm-lock.yaml` は対象外                                                                                                                                         |
| [biome](https://biomejs.dev/) / astro check                             | `web/biome.jsonc`・`web/tsconfig.json` | biome は安定版の全規則 (合わないものだけを理由付きで外す。`mise run lint-web` は `info` の所見も失敗にする) と整形 (TypeScript・Astro・CSS)、astro check は Astro の strictest の設定での型検査                                                     |
| [arbitre](https://arbitre.jdx.dev/) (actionlint の fork)                | `.github/arbitre.yaml`                 | 全規則を有効にする `pedantic` profile。`warn`・`info` の所見も失敗にし、使える action と required checks の job 名も検査し、`run:` を [shellcheck](https://github.com/koalaman/shellcheck) で検査する                                               |
| [hadolint](https://github.com/hadolint/hadolint)                        | `.hadolint.yaml`                       | style を含む全 severity を失敗にする。ベースイメージの registry を docker.io / gcr.io に限り、OCI label (`org.opencontainers.image.source` / `licenses`) を必須にする                                                                               |
| [typos](https://github.com/crate-ci/typos)                              | `typos.toml`                           | 綴りを米国英語に揃える。lock file (`uv.lock`・`mise.lock`・`pnpm-lock.yaml`) は対象外                                                                                                                                                               |
| [zizmor](https://docs.zizmor.sh/)                                       | `.pre-commit-config.yaml` の引数       | `--persona auditor` で false positive を含む全 finding を、`--strict-collection` で解析できない入力を失敗にする。hook は offline の audit だけを行い、online audit は CI の `actions-lint` job が token を渡して行う                                |
| [gitleaks](https://github.com/gitleaks/gitleaks)                        | -                                      | hook は staged の差分、CI の `gitleaks / gitleaks` job はコミット履歴全体を検査する                                                                                                                                                                 |
| [commitlint](https://commitlint.js.org/)                                | `.config/commitlint.config.mjs`        | prek が hook の `language: node` の隔離環境に入れる (npm の `min-release-age` で公開から 7 日未満の版を入れない)。CI の `pr-title / pr-title` job が PR タイトルを同じ規則で検査する                                                                |

lint の指摘を抑制するときの書き方です。設定を緩めず、誤検知と外部の仕様のために直せない箇所だけを、理由のコメントを添えて除外します。

| ツール          | 書き方                                                                | 無効な書き方                                  |
| --------------- | --------------------------------------------------------------------- | --------------------------------------------- |
| ruff            | 該当行の `# noqa: <code>`                                             | -                                             |
| ty              | 該当行の `# ty: ignore[<rule>]`                                       | `# type: ignore`、規則名の無い `# ty: ignore` |
| hadolint        | `.hadolint.yaml` の `ignored`。label は `label-schema` に足す         | Dockerfile の中の `# hadolint ignore=`        |
| typos           | `typos.toml` の `extend-identifiers` (識別子) / `extend-words` (単語) | -                                             |
| arbitre・zizmor | 理由を添えた ignore コメントか `.github/arbitre.yaml`                 | -                                             |

zizmor の online audit (impostor-commit 等) は GitHub の token があるときだけ走ります。ローカルで CI と同じ範囲を監査するには次を実行します。

```sh
ZIZMOR_GITHUB_TOKEN=$(gh auth token) mise exec zizmor -- zizmor --persona auditor --strict-collection .
```

## 依存関係の更新 (Renovate)

`.github/renovate.json` は [msageha/.github の preset](https://github.com/msageha/.github/blob/main/renovate-preset.json) を版を固定して参照し、このリポジトリ固有の設定だけを足しています。共通の挙動 (PR を作る時間帯・公開から 7 日の猶予・自動 merge の範囲) は [msageha/.github の README](https://github.com/msageha/.github#renovate-preset) にあります。

更新の PR は毎週日曜 9 時から月曜 9 時 (Asia/Tokyo) に作られ、版の更新は公開から 7 日たってから PR になります。major 以外の版の更新 (node・pnpm と Docker Hub のイメージを含む) は 1 つの PR にまとめ、CI が通れば Renovate が自動で merge します (`platformAutomerge: false`。GitHub の auto-merge は使いません)。脆弱性の alert による更新は 7 日を待たずに PR になり、人手でレビューして merge します。major は個別の PR で人手でレビューします。

このリポジトリで足している設定です。

- `api/uv.lock` と `web/pnpm-lock.yaml` の間接依存の作り直し (`lockFileMaintenance`)。7 日の猶予は `api/pyproject.toml` の `exclude-newer` と `web/pnpm-workspace.yaml` の `minimumReleaseAge` が守り、CI が通れば自動で merge します。
- 人手でレビューする PR (`non-major dependencies to review`) に分ける更新:
  - 版の変わらない digest の更新と pin。tag を別の commit や image に付け替えたとき (乗っ取られた action やイメージの公開を含む) にも起きるため。
  - GCR のベースイメージ (distroless)。Renovate の docker datasource が公開日時を取得できず、7 日の猶予を置けないため。
  - GitHub の tag で版を判定する更新 (workflow の action)。release も annotated tag も無い tag では tag が指す commit の日時を公開日時とみなし、古い commit に後から付けた tag が 7 日の猶予を満たしたとみなされるため。
- workflow の runner (`ubuntu-<版>` と `ubuntu-<版>-arm`) を x64 と arm64 で同じ版にそろえて更新する `customManagers`。
- `typescript` を 7 未満に留める (`astro check` が typescript 7 に対応していないため)。

次は Renovate の対象外で、手で書き換えます。

- Python の minor version (`api/.python-version`)。依存とツールが新しい minor に対応したのを確かめてから上げます (pyenv manager を無効にしています)。
- distroless の Debian の世代 (`Dockerfile` の `cc-debian13` のイメージ名)。

## CI

`.github/workflows/ci.yaml` と `pr-title.yaml` は pull request で次の job を並列に実行します。job の `name` が required status check の名前になり、[msageha/.github](https://github.com/msageha/.github) の reusable workflow を呼ぶ job は `<呼び出し側の job の name> / <本体の job の name>` になります。

- `prek`: `mise run pre-commit` で全ファイルに commit 時の hook (commit message と `no-commit-to-branch` を除く) を実行します。`lint` hook は `uv run --locked` で動くため、`api/uv.lock` と `api/pyproject.toml` の不整合もここで失敗します。
- `actions-lint / zizmor`・`actions-lint / arbitre`: zizmor と arbitre を online の検査込みで実行します (`reusable-actions-lint.yaml`)。
- `gitleaks / gitleaks`: コミット履歴全体のシークレットスキャン (`reusable-gitleaks.yaml`)。
- `pr-title / pr-title`: PR タイトルと、squash merge で付く ` (#<番号>)` を足したタイトルを、`.config/commitlint.config.mjs` の規則で検査します (`reusable-pr-title.yaml`)。
- `verify`: `mise run test` でテストを実行します。
- `image (amd64)` / `image (arm64)`: 各 arch の runner で `mise run check-image` を実行し、Docker イメージを build して read-only・capability なしで起動し、`/api/health` と web UI (`/static/`) が応答することを確かめます。

main への push では実行しません (main は PR 必須で、変更は PR の CI で検証してから merge されます)。workflow の外部依存 (`uses:`) は commit SHA で固定し、バージョンをコメントで併記します。CI が使う mise 本体の版は、各 job の `jdx/mise-action` の `version` (と reusable workflow の `mise-version`) で固定し、直前の `# renovate: depName=jdx/mise` を目印に Renovate が更新します。mise は `mise.toml` の `[tool_config] locked = true` により、`mise.lock` に無い版を入れません。

`.github/workflows/claude.yaml` (`@claude` のメンションへの応答) と `claude-sweep.yaml` (週次の差分レビュー) は、リポジトリの secret `CLAUDE_CODE_OAUTH_TOKEN` を使います。`claude setup-token` で発行した token を `gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo msageha/popin-aladdin-api` で設定します (token は発行から 1 年で失効します)。

## GitHub リポジトリ設定

ファイルで管理できない設定で、[dope-corp/template の README](https://github.com/dope-corp/template#github-リポジトリ設定) の設定に、このリポジトリの job を足したものです。リポジトリの管理者が最初に一度だけ実行します (ruleset の `POST` は新規作成なので、既存の ruleset を変えるときは GitHub の画面か ruleset の ID を指定した `PUT` で行う)。issue・PR の雛形と `SECURITY.md` は、PR の雛形と `SECURITY.md` をアカウントの既定 ([msageha/.github](https://github.com/msageha/.github)) から使い、issue の雛形はこのリポジトリの `.github/ISSUE_TEMPLATE/` に置いています。

CI の job を足したり名前を変えたりしたら、ruleset の required status check と `.github/arbitre.yaml` の `required-checks` を job の名前に追従させます。登録は、その job を足した PR で check が成功したのを見てから、その PR を merge する前に行います (GitHub は、直近 7 日にリポジトリで成功した check を required checks の条件にする)。

```sh
REPO=msageha/popin-aladdin-api

# merge 方式: squash のみ / squash の commit title は PR タイトル / merge 後にブランチを削除 / wiki off
gh api -X PATCH "repos/$REPO" --input - <<'JSON'
{
  "allow_merge_commit": false,
  "allow_rebase_merge": false,
  "allow_squash_merge": true,
  "squash_merge_commit_title": "PR_TITLE",
  "squash_merge_commit_message": "COMMIT_MESSAGES",
  "delete_branch_on_merge": true,
  "has_wiki": false
}
JSON

# main を PR 必須・CI 必須・squash merge 限定・force push / 削除禁止・linear history にする。
# リポジトリの管理者 (actor_id 5) は、PR の merge に限って条件を bypass できる
gh api -X POST "repos/$REPO/rulesets" --input - <<'JSON'
{
  "name": "Protect main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "pull_request"}],
  "conditions": {"ref_name": {"include": ["refs/heads/main"], "exclude": []}},
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {"type": "required_linear_history"},
    {"type": "pull_request", "parameters": {
      "required_approving_review_count": 0,
      "dismiss_stale_reviews_on_push": false,
      "require_code_owner_review": false,
      "require_last_push_approval": false,
      "required_review_thread_resolution": false,
      "allowed_merge_methods": ["squash"]
    }},
    {"type": "required_status_checks", "parameters": {
      "do_not_enforce_on_create": false,
      "strict_required_status_checks_policy": false,
      "required_status_checks": [
        {"context": "prek", "integration_id": 15368},
        {"context": "actions-lint / zizmor", "integration_id": 15368},
        {"context": "actions-lint / arbitre", "integration_id": 15368},
        {"context": "gitleaks / gitleaks", "integration_id": 15368},
        {"context": "pr-title / pr-title", "integration_id": 15368},
        {"context": "verify", "integration_id": 15368},
        {"context": "image (amd64)", "integration_id": 15368},
        {"context": "image (arm64)", "integration_id": 15368}
      ]
    }}
  ]
}
JSON

# secret scanning と push protection を有効にし、脆弱性を非公開で報告してもらう
gh api -X PATCH "repos/$REPO" --input - <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": {"status": "enabled"},
    "secret_scanning_push_protection": {"status": "enabled"}
  }
}
JSON
gh api -X PUT "repos/$REPO/private-vulnerability-reporting"

# Actions: GitHub 公式・verified creator と、jdx/mise-action・anthropics/claude-code-action・msageha/.github の reusable workflow だけを許可し、SHA pin を必須にする
gh api -X PUT "repos/$REPO/actions/permissions" --input - <<'JSON'
{"enabled": true, "allowed_actions": "selected", "sha_pinning_required": true}
JSON
gh api -X PUT "repos/$REPO/actions/permissions/selected-actions" --input - <<'JSON'
{"github_owned_allowed": true, "verified_allowed": true, "patterns_allowed": ["jdx/mise-action@*", "anthropics/claude-code-action@*", "msageha/.github/.github/workflows/reusable-*@*"]}
JSON

# Dependabot: 脆弱性の alert だけを有効にする (Renovate が alert から 7 日を待たずに更新の PR を作る。security updates は使わない)
gh api -X PUT "repos/$REPO/vulnerability-alerts"
gh api -X DELETE "repos/$REPO/automated-security-fixes"
```
