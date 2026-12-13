import { useCallback, useEffect } from "react";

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
import { useRequest } from "@/hooks/useRequest";

/**
 * よく使う操作 (リモコン・ライト・再生と音量・文字入力) を上に大きく置き、
 * めったに使わない操作は「そのほかの操作」として下にまとめる。
 */
export function RemotePage() {
  // React が動き出すまでは操作させない (その間にフォームを送ると、ページが読み直されて入力が消える)。
  const hydrated = useHydrated();
  const status = useRequest<Schemas["RendererStatus"]>();
  const { run } = status;
  // 再生と音量の操作の後に、結果を見せるために取得し直す。取得し終えたら解決する。
  const reloadStatus = useCallback(
    () => run((signal) => unwrap(api.GET("/api/status", { signal }))),
    [run],
  );

  useEffect(() => {
    void reloadStatus();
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
          pending={status.pending}
          onReload={reloadStatus}
        />
        <TextPanel />
      </div>
      <section aria-labelledby="more-actions" className="flex flex-col gap-4">
        <div>
          <h2 id="more-actions" className="font-bold text-xl">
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
