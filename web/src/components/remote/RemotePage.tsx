import { useCallback, useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { CapturePanel } from "@/components/remote/CapturePanel";
import { CastPanel } from "@/components/remote/CastPanel";
import { DeeplinkPanel } from "@/components/remote/DeeplinkPanel";
import { KeyPanel } from "@/components/remote/KeyPanel";
import { LightPanel } from "@/components/remote/LightPanel";
import { NowPlayingPanel } from "@/components/remote/NowPlayingPanel";
import { PlaybackOptionsPanel } from "@/components/remote/PlaybackOptionsPanel";
import { PowerPanel } from "@/components/remote/PowerPanel";
import { TextPanel } from "@/components/remote/TextPanel";
import { useHydrated } from "@/hooks/useHydrated";
import { operationsSettled } from "@/hooks/useOperation";
import { useQuery } from "@/hooks/useQuery";

/**
 * よく使う操作 (リモコン・ライト・再生と音量・文字入力) を上に大きく置き、
 * めったに使わない操作は「そのほかの操作」として下にまとめる。
 */
export function RemotePage() {
  const moreActionsId = useId();
  // React が動き出すまでは操作させない (その間にフォームを送ると、ページが読み直されて入力が消える)。
  const hydrated = useHydrated();
  const status = useQuery<Schemas["RendererStatus"]>();
  const { run } = status;
  const scheduledReload = useRef<Promise<void> | null>(null);
  // 取り直しを予約してから結果を見せるまでの数。待っている間も、古い状態で操作させない (ミュートの切り替えなど)。
  const [reloading, setReloading] = useState(0);
  // 再生と音量の操作の後に、結果を見せるために取得し直す。取得し終えたら解決する。
  // 状態の照会は操作と同じくデバイスを占有するので、続けて操作したときは送信の列が空になってから 1 回だけ取る。
  const reloadStatus = useCallback(() => {
    scheduledReload.current ??= (async () => {
      setReloading((count) => count + 1);
      try {
        await operationsSettled();
        // ここから後に頼まれた取り直しは、この照会の後に終わった操作の結果を見せるため、別に取る。
        scheduledReload.current = null;
        await run((signal) => unwrap(api.GET("/api/status", { signal })));
      } finally {
        setReloading((count) => count - 1);
      }
    })();
    return scheduledReload.current;
  }, [run]);

  useEffect(() => {
    reloadStatus();
  }, [reloadStatus]);

  return (
    <div className="flex flex-col gap-10" inert={!hydrated}>
      {/* よく使う順 (リモコン・ライト・再生と音量・文字入力) に並べ、広い画面では 2 列にする。
          CSS の order で並べ替えると、Tab で移る順と見た目の順がずれるので、要素の順そのものを決める。 */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <KeyPanel onVolumeChanged={reloadStatus} />
        <LightPanel />
        <NowPlayingPanel
          status={status.data}
          error={status.error}
          pending={status.pending || reloading > 0}
          onReload={reloadStatus}
        />
        <TextPanel />
      </div>
      <section aria-labelledby={moreActionsId} className="flex flex-col gap-4">
        <div>
          <h2 id={moreActionsId} className="font-bold text-xl">
            そのほかの操作
          </h2>
          <p className="text-neutral-600 dark:text-neutral-400">ふだんはあまり使わない操作です。</p>
        </div>
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
          <PlaybackOptionsPanel onChanged={reloadStatus} />
          <DeeplinkPanel />
          <CastPanel onChanged={reloadStatus} />
          <CapturePanel />
          <PowerPanel />
        </div>
      </section>
    </div>
  );
}
