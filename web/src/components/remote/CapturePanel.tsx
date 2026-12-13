import { Camera } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

export function CapturePanel() {
  const request = useRequest<string>();
  const imageUrl = request.data;
  // 撮影は成功しても、ブラウザから画像を取れないことがある (デバイスと別の LAN にいるなど)。
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  const capture = () =>
    request.run(async () => {
      const { image_url: captured } = await inOrder(() => unwrap(api.POST("/api/capture")));
      if (captured === undefined) {
        throw new Error("API の応答に image_url がありません");
      }
      // 画像とリンクに使うので、デバイスが返した値でも http(s) 以外は開かない。
      const { protocol } = new URL(captured);
      if (protocol !== "http:" && protocol !== "https:") {
        throw new Error(`画像の URL が http(s) ではありません: ${captured}`);
      }
      // デバイスは撮影のたびに同じ URL を返しうるので、撮影ごとに別の URL にしてブラウザのキャッシュを使わせない。
      // URL の searchParams で足すとクエリ全体を書き直す (%20 が + になる等) ので、元の文字列の末尾 (# の前) に足す。
      const [base = captured, fragment] = captured.split("#", 2);
      const marked = `${base}${base.includes("?") ? "&" : "?"}captured=${Date.now()}`;
      return fragment === undefined ? marked : `${marked}#${fragment}`;
    });

  return (
    <Panel
      title="画面を撮影"
      icon={Camera}
      level={3}
      description="プロジェクターに映っている画面を撮影して、ここに表示します。"
      error={request.error}
    >
      <Button icon={Camera} disabled={request.pending} onClick={capture} className="self-start">
        {request.pending ? "撮影しています…" : "撮影する"}
      </Button>
      {imageUrl ? (
        // 画像はデバイスが LAN に配信するので、このブラウザがデバイスと同じ LAN にあるときだけ表示できる。
        <>
          <a href={imageUrl} target="_blank" rel="noreferrer">
            <img
              src={imageUrl}
              alt="デバイスの画面のスクリーンショット"
              width={1920}
              height={1080}
              className="aspect-video h-auto w-full rounded-xl bg-neutral-100 object-contain ring-1 ring-neutral-200 dark:bg-neutral-800 dark:ring-neutral-700"
              onError={() => setBrokenUrl(imageUrl)}
            />
          </a>
          {brokenUrl === imageUrl ? (
            <p role="alert" className="text-red-800 dark:text-red-200">
              撮影はできましたが、画像を表示できませんでした。この端末がプロジェクターと同じネットワーク
              (Wi-Fi) につながっているか確かめてください。
            </p>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}
