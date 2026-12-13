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
      // デバイスは撮影のたびに同じ URL を返しうるので、撮影ごとに別の URL にしてブラウザのキャッシュを使わせない。
      const url = new URL(captured);
      // 画像とリンクに使うので、デバイスが返した値でも http(s) 以外は開かない。
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error(`画像の URL が http(s) ではありません: ${captured}`);
      }
      url.searchParams.set("captured", String(Date.now()));
      return url.href;
    });

  return (
    <Panel
      title="スクリーンショット"
      error={request.error}
      actions={
        <Button disabled={request.pending} onClick={capture}>
          {request.pending ? "撮影中…" : "撮影"}
        </Button>
      }
    >
      {imageUrl ? (
        // 画像はデバイスが LAN に配信するので、このブラウザがデバイスと同じ LAN にあるときだけ表示できる。
        <>
          <a href={imageUrl} target="_blank" rel="noreferrer">
            <img
              src={imageUrl}
              alt="デバイスの画面のスクリーンショット"
              width={1920}
              height={1080}
              className="aspect-video h-auto w-full rounded-md border border-neutral-200 object-contain dark:border-neutral-700"
              onError={() => setBrokenUrl(imageUrl)}
            />
          </a>
          {brokenUrl === imageUrl ? (
            <p role="alert" className="text-red-700 text-sm dark:text-red-400">
              撮影はできましたが、画像を読み込めませんでした。このブラウザがデバイスと同じ LAN
              にあるか確かめてください。
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-neutral-500 text-sm dark:text-neutral-400">
          「撮影」で、デバイスに映っている画面を撮影して表示します。
        </p>
      )}
    </Panel>
  );
}
