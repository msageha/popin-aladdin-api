import type { Schemas } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { isKeyOf } from "@/lib/records";

// デバイスが返す状態の名前のうち、日本語で見せるもの。ほかの名前はそのまま見せる。
const TRANSPORT_STATE_LABEL: Record<string, string> = {
  PLAYING: "再生中",
  PAUSED_PLAYBACK: "一時停止",
  STOPPED: "停止",
  TRANSITIONING: "読み込み中",
  NO_MEDIA_PRESENT: "メディアなし",
};

function formatSeconds(seconds: number | null): string {
  if (seconds === null) {
    return "--:--";
  }
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = String(Math.floor((whole % 3600) / 60)).padStart(2, "0");
  const rest = String(whole % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}

export function StatusPanel({
  status,
  error,
  pending,
  onReload,
}: {
  status: Schemas["RendererStatus"] | undefined;
  error: string | null;
  pending: boolean;
  onReload: () => void;
}) {
  return (
    <Panel
      title="再生の状態"
      error={error}
      actions={
        <Button onClick={onReload} disabled={pending}>
          {pending ? "取得中…" : "更新"}
        </Button>
      }
    >
      {status ? (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-neutral-500 dark:text-neutral-400">状態</dt>
          <dd>
            {status.state && isKeyOf(TRANSPORT_STATE_LABEL, status.state)
              ? TRANSPORT_STATE_LABEL[status.state]
              : (status.state ?? "—")}
          </dd>
          <dt className="text-neutral-500 dark:text-neutral-400">位置</dt>
          <dd>
            {formatSeconds(status.position_seconds)} /{" "}
            {formatSeconds(status.track_duration_seconds)}
          </dd>
          <dt className="text-neutral-500 dark:text-neutral-400">音量</dt>
          <dd>
            {status.volume}
            {status.mute ? " (ミュート中)" : ""}
          </dd>
          <dt className="text-neutral-500 dark:text-neutral-400">メディア</dt>
          <dd className="break-all">{status.current_uri || "—"}</dd>
        </dl>
      ) : (
        <p className="text-neutral-500 text-sm dark:text-neutral-400">
          {pending ? "取得中…" : "状態を取得できていません。「更新」で取得し直してください。"}
        </p>
      )}
    </Panel>
  );
}
