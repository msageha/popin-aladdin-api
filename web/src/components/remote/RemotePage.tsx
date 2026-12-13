import { useCallback, useEffect } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { CapturePanel } from "@/components/remote/CapturePanel";
import { CastPanel } from "@/components/remote/CastPanel";
import { DeeplinkPanel } from "@/components/remote/DeeplinkPanel";
import { KeyPanel } from "@/components/remote/KeyPanel";
import { LightPanel } from "@/components/remote/LightPanel";
import { PlaybackPanel } from "@/components/remote/PlaybackPanel";
import { PowerPanel } from "@/components/remote/PowerPanel";
import { StatusPanel } from "@/components/remote/StatusPanel";
import { TextPanel } from "@/components/remote/TextPanel";
import { VolumePanel } from "@/components/remote/VolumePanel";
import { useRequest } from "@/hooks/useRequest";

export function RemotePage() {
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
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-4">
        <KeyPanel onVolumeChanged={reloadStatus} />
        <LightPanel />
        <TextPanel />
        <DeeplinkPanel />
      </div>
      <div className="flex flex-col gap-4">
        <StatusPanel
          status={status.data}
          error={status.error}
          pending={status.pending}
          onReload={reloadStatus}
        />
        <VolumePanel status={status.data} statusPending={status.pending} onChanged={reloadStatus} />
        <PlaybackPanel onChanged={reloadStatus} />
        <CastPanel onChanged={reloadStatus} />
        <CapturePanel />
        <PowerPanel />
      </div>
    </div>
  );
}
