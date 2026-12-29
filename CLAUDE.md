# CLAUDE.md

popIn Aladdin (天井照明付きプロジェクター) を同一 LAN から操作する REST サーバー (FastAPI + pydantic、Python 3.14、uv)。
UPnP/DLNA MediaRenderer (SOAP) と独自制御プロトコル (TCP / UDP) をラップする。
使い方とエンドポイントは README.md、開発の手順・CI・リポジトリ設定は docs/development.md、プロトコルの詳細は docs/protocol.md を参照する。
API サーバーの Python のプロジェクト (`pyproject.toml`・`uv.lock`・`.python-version`・`src/`・`tests/`) は `api/` の下にある。以下でこれらと `.venv` を指すパスは `api/` からの相対パス。
ブラウザで操作する Web UI (Astro + React、pnpm) は `web/` の下にあり、build した静的ファイルを API サーバーが `/static/` で配信する (`/` は `/static/` へ redirect する)。`/docs` の Swagger UI も、CDN からではなく、web の build が `static/swagger-ui/` に置く `swagger-ui-dist` のファイルを読む。
Python を扱う mise task (`dev`・`test`・`lint`・`format`・`clean`) は mise が `api/` を作業ディレクトリにして実行する。以下のコマンドはリポジトリのルートから実行する (`--project api` はルートからの相対パス)。

## セットアップと検証

- `mise trust` (新しい clone で 1 回) と `mise install`: ツールのインストール、`uv sync --locked --project api` (`.venv` の作成)、`pnpm --dir web install --frozen-lockfile` (`web/node_modules`)、git hooks (pre-commit / commit-msg / pre-push) の登録 (CI では行わない)。`.pre-commit-config.yaml` を変えたら `mise exec -- prek install` で hook を登録し直す。
- `mise run lint`: ファイルを書き換えない検査 (ruff check / ruff format --check / lint-imports / ty check)。1 つが失敗しても全部を回してから失敗を返す。
- `mise run format`: `api/` 全体の import の並べ替えと ruff format (ファイルを書き換える)。
- `mise run lint-web` / `mise run format-web`: Web UI の型検査 (astro check)・lint と整形の検査 (biome) / 整形。`lint-web` (と `build-web`・`dev-web`) は先に `mise run openapi-client` で API の OpenAPI から API を呼ぶ関数と型 (`web/src/api/generated.ts`。追跡しない) を orval で生成し直すので、API の要求・応答の変更で Web UI が合わなくなると失敗する。
- `mise run build-web`: Web UI を build して `src/api/static/` (`.gitkeep` 以外は追跡しない) に置く。`mise run dev-web` は `/api` を `mise run dev` の API サーバーへ転送する開発サーバー。Web UI の動作は、`tests/harness.py` の fake のデバイスにつないだ API サーバーで確かめる (`mise.toml` の接続先は実機)。
- `mise run test`: coverage 付き pytest (xdist で並列)。テストは機能ごとの e2e で、worker ごとに `uvicorn main:app --app-dir src` を subprocess で起動し、localhost の fake のデバイス (`tests/harness.py`) につなぐ。`tv_launcher` は `python -m tv_launcher` を起動し、プロジェクターとして検索・接続する (`tests/tv_launcher_harness.py`)。実機には触れない。入力の全域で成り立つ契約は Hypothesis の property で書き、src の内部を直接 import・patch しない。
- `mise run pre-commit`: commit 時の hook (dprint・arbitre・zizmor・hadolint・typos・ruff の整形・lint・gitleaks 等) を全追跡ファイルに実行する (CI の `actions-lint` job は zizmor と arbitre を online の検査込みでも、`gitleaks / gitleaks` job は gitleaks を履歴全体にも実行する)。整形の hook はファイルを書き換える。
- `mise run check-image`: Docker イメージを `popin-aladdin-api:latest` として build し、ダミーの設定・read-only・capability なしで起動して `/api/health` と Web UI (HTML と、それが読む JS・CSS と、JS が `"./<name>.js"` で import するファイル) の応答と、HTML が別のサイトのページへの埋め込みを禁じるヘッダ (`frame-ancestors 'none'`) と毎回の検証を求めるヘッダ (`no-cache`)、`_astro/` のファイルが検証なしのキャッシュを許すヘッダ (`immutable`) を返すことを確かめる (CI の `image` job が amd64 / arm64 で同じ task を実行する)。image の build の入力 (`Dockerfile`・`.dockerignore`・`mise.toml`・`mise.lock`・`api/.python-version`・`api/pyproject.toml`・`api/uv.lock`・`api/src/`・`web/`) か、この task を変えたら実行する。Docker を使えない環境では、その変更を含む commit で走った PR の `image` job の結果で確かめ、無ければ未検証と報告する。ランナーは distroless で shell が無いので、中は `docker run --rm --entrypoint python popin-aladdin-api:latest -c '<code>'` で調べる。
- `mise run docs`: `mise.toml` の tasks を変更したあと README のタスク一覧を同期する。
- git hook: commit 時は整形の hook と lint、push 時は test が走る (対象のファイルが変わったときだけ。docs/development.md「pre-commit hooks」)。main を checkout しているときの commit は `no-commit-to-branch` hook が止める (`mise run pre-commit` はこの hook を除く)。commit 時の hook がファイルを書き換えると、その commit は失敗する。書き換えた差分を見直し、stage し直してから commit し直す。

## 規約

- commit message は Conventional Commits (`type(scope): subject`)。commit-msg hook の commitlint (prek が `language: node` の隔離環境に入れ、規則は `.config/commitlint.config.mjs`) が検査し、CI の `pr-title / pr-title` が PR タイトルを同じ規則で検査する。
- python は ruff (format / lint)・ty・import-linter、Web UI (ts / tsx / astro / css) は biome と astro check、json / yaml / markdown / toml / Dockerfile は dprint で検査・整形する。手で整えず、`mise run format` (python)・`mise run format-web` (Web UI)・`mise run pre-commit` (全種類) に任せる。
- ruff・ty は strict に設定している (例: 2 引数目以降は keyword-only、相対 import と `from __future__ import annotations` の禁止、ty は全規則を error)。
- lint の指摘は原因を直し、設定 (規則・severity・hook の option) を緩めて通さない。誤検知と、外部の仕様 (呼び出し規約・プロトコル) のために直せない指摘だけを、理由のコメントを添えて最小の範囲で除外する。
  - python: 該当行に規則名付きの `# noqa: <code>`・`# ty: ignore[<rule>]` (`# type: ignore` と、規則名の無い `# ty: ignore` は無効)。
  - hadolint: `.hadolint.yaml` の `ignored` (Dockerfile 内の `# hadolint ignore=` は無効)。Dockerfile の `LABEL` を足すときは `.hadolint.yaml` の `label-schema` にも足す (schema に無い label は拒否される)。
  - typos: `typos.toml` の `extend-identifiers` / `extend-words`。
  - arbitre・zizmor: 指摘は workflow を直して解消し、直せない誤検知だけを理由を添えた ignore コメントか `.github/arbitre.yaml` で除外する。
- `src/` の下は flat な構成で、`api` (FastAPI 層)・`aladdin` (デバイス制御層)・`main.py`・`settings.py` と、API サーバーとは別のプロセスの `tv_launcher` (「テレビ」アプリから URL を開く。README) をトップレベルの名前で import する (`src.` は付けない。パッケージとしてはビルドしない)。層の依存は `pyproject.toml` の `[tool.importlinter]` が検査する。`api` → `aladdin` の向きにだけ依存し、`aladdin` は `main`・`settings` を、`api` は `main` を import しない。`tv_launcher` はデバイスへ API サーバーの HTTP を通して触り、`api`・`aladdin`・`main`・`settings` を import しない (`api`・`aladdin`・`tv_launcher` の中の層は契約の `layers` を見る。途中の層は飛ばしてよく、`|` で並べた同じ層のモジュールどうしは import できない)。fastapi・starlette は `api` (と検査の外の `main`)、httpx は `aladdin.renderer` と `tv_launcher.server`、pydantic_settings は `tv_launcher.settings` (と検査の外の `settings`) だけが直接 import できる。`api`・`aladdin`・`tv_launcher` の直下にモジュールを足したら、`exhaustive = true` の契約の `layers` にも足す (足さないと lint-imports が失敗する)。
- `.gitignore` はホワイトリスト方式。新しいファイルを追跡するときは対応する `!` の行を追記する。
- ツールは `mise.toml` に exact version で pin し、変更したら `mise lock` で `mise.lock` を追従させる。Python パッケージは `pyproject.toml` と `uv.lock` で固定し、`uv run --locked` で実行する。依存を変えたら `mise exec -- uv lock --project api` で `uv.lock` を更新し、同じ commit に含める。`uv.lock` の取得元は `pyproject.toml` の `[[tool.uv.index]]` (`pypi.flatt.tech`) で、`UV_DEFAULT_INDEX`・`UV_INDEX` を設定した環境では変わりうるので、更新後に `uv.lock` の `registry` が変わっていないことを確かめる。Python 本体は `.python-version` (3.14) を uv が取得し、手元・CI・Docker の build で同じ minor を使う。minor は Renovate の対象外で、依存とツールの対応を確かめてから手で上げる。
- Web UI の依存は `web/package.json` と `web/pnpm-lock.yaml` で固定し (`mise exec -- pnpm --dir web add <package>` で更新)、`web/pnpm-workspace.yaml` の `minimumReleaseAge` で公開から 7 日未満の版を入れない。`Dockerfile` は node・pnpm・uv を `mise.lock` から入れるので、版は `mise.toml` だけで決まる。
- workflow の `uses:` は commit SHA で固定し、バージョンをコメントで併記する。
- コメント・ドキュメントは日本語で書き、技術用語・識別子は原語のまま使う。例外メッセージ・ログは英語。

## 設計上の制約

- デバイスに触るリクエストはプロセス内の 1 つの `asyncio.Lock` で直列化する (複数 SOAP 呼び出しから成る操作や D-pad の押下 → 離上列を崩さない)。uvicorn は単一プロセスで運用する。
- 認証は無く、LAN 内からの利用を前提にする。別のサイトのページからの書き込みは、`main.py` の middleware が `Origin` と `Host` を比べて断る。攻撃者のドメインをこのサーバーに向けて同じ origin にする DNS rebinding にはこれが効かないので、`Host` が IP アドレス・`localhost`・`ALLOWED_HOSTS` のどれでもない要求も 400 で断る。
- `aladdin/` は FastAPI 非依存のまま保つ (import-linter の契約が検査する)。aladdin 層の例外から HTTP status への変換は `main.py` の exception handler で行う。
- 設定は `settings.py` (pydantic-settings) で環境変数から読み、`.env` は読まない。必須は `POPIN_ALADDIN_HOST` (接続先のデバイス) だけで、`mise run` のタスクには `mise.toml` の `[env]` が渡す。
  mise の `[env]` はシェルの同名の変数より優先されるので、接続先を変えるときは git 管理外の `mise.local.toml` の `[env]` に書く。
