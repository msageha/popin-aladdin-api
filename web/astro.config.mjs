// @ts-check
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  // ビルドした静的ファイルは、API と同じ origin の `/static/` の下で配信される (`api/src/main.py` の mount)。
  base: "/static",
  // Astro がビルド時に、インラインの script と style の hash を計算して、各ページの <meta http-equiv> に出す。
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        // スクリーンショットは、デバイスが LAN に配信する画像を直接表示する。デバイスの origin は実行時の設定で決まるので、scheme で許す。
        "img-src 'self' http: https:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      scriptDirective: { resources: ["'self'"] },
    },
  },
  // astro dev が返す HTML にも、API サーバー (main.py) と同じく操作画面を別の origin のページに埋め込ませないヘッダーを付ける。
  server: {
    // astro dev は、文書で案内する URL (http://127.0.0.1:4321/static/) で開けるよう、IPv4 の loopback で待ち受ける。
    // 既定の localhost は、IPv6 を優先する環境で ::1 だけを待ち受ける。
    host: "127.0.0.1",
    headers: { "Content-Security-Policy": "frame-ancestors 'none'" },
  },
  // Markdown は使わない。既定のコードの色付け (Shiki) はインラインの style を出すので、CSP を有効にするとビルドが警告する。
  markdown: { syntaxHighlight: false },
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    server: {
      // astro dev だけ API と origin が分かれるので proxy を使う。API は状態を変える要求の Origin を Host と
      // 照合するので、Host をブラウザが送ったまま転送する (文字列だけの指定は Host を転送先に書き換える)。
      proxy: { "/api": { target: "http://127.0.0.1:8000", changeOrigin: false } },
    },
  },
});
