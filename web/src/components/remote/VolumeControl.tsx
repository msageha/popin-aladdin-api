import { Minus, Plus, Volume2, VolumeX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button } from "@/components/ui";
import type { Operation } from "@/hooks/useOperation";

// API の Volume の上限 (device/renderer.py の MAX_VOLUME)。OpenAPI の型には範囲が出ないので、ここに書く。
const MAX_VOLUME = 100;
// 「下げる」「上げる」で変える量。
const VOLUME_STEP = 5;

/**
 * 音量とミュートは、再生の状態 (`status`) の値を見せる。値の出どころを 1 つにし、別々に取得した値の食い違いを起こさない。
 * 操作の後は `onChanged` で再生の状態を取得し直させる (`onChanged` は取得し終えたら解決する)。
 * 操作は、このコントロールを置いたパネルの `operation` で送り、失敗と知らせはそのパネルに出す。
 */
export function VolumeControl({
  status,
  statusPending,
  operation,
  onChanged,
}: {
  status: Schemas["RendererStatus"] | undefined;
  statusPending: boolean;
  operation: Operation;
  onChanged: () => Promise<unknown>;
}) {
  const labelId = useId();
  // つまみで動かした音量と、その編集の番号。送った値を取得し直すまで見せる。
  // 値ではなく番号で区別し、先に送った操作が終わっても、後から動かした値 (同じ値でも) を消さない。
  const [draft, setDraft] = useState<{ volume: number; edit: number } | null>(null);
  const editCount = useRef(0);
  // 送っている最中の編集の番号。同じ編集を送り直さない。
  const sendingEdit = useRef<number | null>(null);
  const slider = useRef<HTMLInputElement>(null);
  // change を受けたときに最新の props (onChanged など) で送るため、描画のたびに差し替える。
  const commitRef = useRef<(volume: number) => Promise<void>>(async () => undefined);

  const commit = async (volume: number) => {
    const edit = editCount.current;
    if (edit === sendingEdit.current) {
      return;
    }
    sendingEdit.current = edit;
    if (
      await operation.send(
        () => unwrap(api.POST("/api/volume", { body: { volume } })),
        `音量を ${volume} にしました`,
        `音量を ${volume} にする`,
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

  useEffect(() => {
    commitRef.current = commit;
  });

  // 値を確定したとき (指やキーを離した・支援技術が値を変えた) に送る。React の onChange は動かしている間ずっと
  // 出る input イベントなので使わず、ネイティブの change イベントを受ける。値は state ではなく要素から読む
  // (change は input の直後に来るので、state がまだ更新されていないことがある)。
  useEffect(() => {
    const element = slider.current;
    if (!element) {
      return;
    }
    const onCommit = () => void commitRef.current(element.valueAsNumber);
    element.addEventListener("change", onCommit);
    return () => element.removeEventListener("change", onCommit);
  }, []);

  // 先に押したほかの操作 (リモコンの音量キーなど) の結果に足し引きするよう、順番が来てから今の音量を取り直す。
  // 上限・下限で変わらないときは送らず、そう伝える。今の音量を読み直すので、再生の状態を取れなくても使える。
  const step = async (delta: number) => {
    await operation.send(
      async () => {
        let volume: number;
        try {
          ({ volume } = await unwrap(api.GET("/api/volume")));
        } catch (cause) {
          // 変更はまだ送っていないので、結果が分からないとは伝えない。
          const message = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`今の音量を取得できなかったので、音量は変えていません (${message})`, {
            cause,
          });
        }
        const next = Math.min(MAX_VOLUME, Math.max(0, volume + delta));
        if (next === volume) {
          return false;
        }
        await unwrap(api.POST("/api/volume", { body: { volume: next } }));
        return true;
      },
      (changed) => {
        if (delta > 0) {
          return changed ? "音量を上げました" : "音量は最大です";
        }
        return changed ? "音量を下げました" : "音量は最小です";
      },
      delta > 0 ? "音量を上げる" : "音量を下げる",
    );
    await onChanged();
  };

  const toggleMute = async (next: boolean) => {
    await operation.send(
      () => unwrap(api.POST("/api/mute", { body: { mute: next } })),
      next ? "ミュートにしました" : "ミュートを解除しました",
      next ? "ミュート" : "ミュートの解除",
    );
    await onChanged();
  };

  const shownVolume = draft?.volume ?? status?.volume;
  const muted = status?.mute ?? false;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span id={labelId} className="font-medium">
          音量{muted ? " (ミュート中)" : ""}
        </span>
        <output aria-labelledby={labelId} className="font-bold text-2xl tabular-nums">
          {shownVolume ?? "—"}
        </output>
      </div>
      <input
        ref={slider}
        type="range"
        min={0}
        max={MAX_VOLUME}
        value={shownVolume ?? 0}
        disabled={shownVolume === undefined}
        aria-labelledby={labelId}
        className="h-12 w-full accent-blue-600"
        onChange={(event) => {
          editCount.current += 1;
          setDraft({ volume: event.currentTarget.valueAsNumber, edit: editCount.current });
        }}
      />
      <div className="grid grid-cols-3 gap-2">
        <Button
          shape="compact"
          icon={muted ? VolumeX : Volume2}
          aria-pressed={muted}
          variant={muted ? "primary" : "default"}
          // 再生の状態を取得し直すまでは、ミュートの表示と送る値が古いので押させない。
          disabled={status === undefined || statusPending || operation.pending}
          onClick={() => void toggleMute(!muted)}
        >
          ミュート
        </Button>
        <Button
          shape="compact"
          icon={Minus}
          aria-label="音量を下げる"
          onClick={() => void step(-VOLUME_STEP)}
        >
          下げる
        </Button>
        <Button
          shape="compact"
          icon={Plus}
          aria-label="音量を上げる"
          onClick={() => void step(VOLUME_STEP)}
        >
          上げる
        </Button>
      </div>
    </div>
  );
}
