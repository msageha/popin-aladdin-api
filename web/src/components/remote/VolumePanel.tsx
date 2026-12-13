import { useRef, useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

// API の Volume の上限 (device/renderer.py の MAX_VOLUME)。OpenAPI の型には範囲が出ないので、ここに書く。
const MAX_VOLUME = 100;

/**
 * 音量とミュートは、再生の状態 (`status`) の値を見せる。値の出どころを 1 つにし、別々に取得した値の食い違いを起こさない。
 * 操作の後は `onChanged` で再生の状態を取得し直させる (`onChanged` は取得し終えたら解決する)。
 */
export function VolumePanel({
  status,
  statusPending,
  onChanged,
}: {
  status: Schemas["RendererStatus"] | undefined;
  statusPending: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const request = useRequest<unknown>({ operations: true });
  // つまみで動かした値と、その編集の番号。送った値を取得し直すまで見せる。
  // 値ではなく番号で区別し、先に送った操作が終わっても、後から動かした値 (同じ値でも) を消さない。
  const [draft, setDraft] = useState<{ volume: number; edit: number } | null>(null);
  const editCount = useRef(0);
  // 送っている最中の編集の番号。離した後にフォーカスが外れても、同じ編集を送り直さない。
  const sendingEdit = useRef<number | null>(null);

  const commitVolume = async () => {
    if (draft === null || draft.edit === sendingEdit.current) {
      return;
    }
    const { volume: sent, edit } = draft;
    sendingEdit.current = edit;
    if (
      await request.run(() =>
        inOrder(() => unwrap(api.POST("/api/volume", { body: { volume: sent } }))),
      )
    ) {
      // 取得し直すまでは送った値を見せ、次の操作を変更前の値から始めさせない。
      await onChanged();
    }
    if (sendingEdit.current === edit) {
      sendingEdit.current = null;
    }
    setDraft((previous) => (previous?.edit === edit ? null : previous));
  };

  const toggleMute = async (next: boolean) => {
    await request.run(() => inOrder(() => unwrap(api.POST("/api/mute", { body: { mute: next } }))));
    await onChanged();
  };

  const shownVolume = draft?.volume ?? status?.volume;

  return (
    <Panel title="音量" error={request.error}>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={MAX_VOLUME}
          value={shownVolume ?? 0}
          disabled={shownVolume === undefined}
          aria-label="音量"
          className="h-8 flex-1"
          onChange={(event) => {
            editCount.current += 1;
            setDraft({ volume: event.currentTarget.valueAsNumber, edit: editCount.current });
          }}
          // キーやポインタを離す前にフォーカスが外れたときも、動かした値を送る。
          onPointerUp={() => void commitVolume()}
          onKeyUp={() => void commitVolume()}
          onBlur={() => void commitVolume()}
        />
        <output className="w-8 text-right tabular-nums">{shownVolume ?? "—"}</output>
      </div>
      <Button
        // 再生の状態を取得し直すまでは、ミュートの表示と送る値が古いので押させない。
        disabled={status === undefined || statusPending || request.pending}
        onClick={() => status && void toggleMute(!status.mute)}
      >
        {status?.mute ? "ミュートを解除" : "ミュート"}
      </Button>
    </Panel>
  );
}
