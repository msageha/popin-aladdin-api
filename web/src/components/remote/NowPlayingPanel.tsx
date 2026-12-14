import { MonitorPlay, Pause, Play, RefreshCw, SkipBack, SkipForward, Square } from "lucide-react";

import {
  nextTrackApiNextPost,
  pauseApiPausePost,
  playApiPlayPost,
  previousTrackApiPreviousPost,
  type RendererStatus,
  stopApiStopPost,
} from "@/api/generated";
import { VolumeControl } from "@/components/remote/VolumeControl";
import { Button, Disclosure, Panel } from "@/components/ui";
import { useOperation } from "@/hooks/useOperation";
import { isKeyOf } from "@/lib/records";

const NEUTRAL_BADGE_CLASS =
  "bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200";

// デバイスが返す再生状態のうち、言葉と色で見せるもの。ほかの名前はそのまま、中立の色で見せる。
const STATE_BADGE: Record<string, { label: string; className: string }> = {
  PLAYING: {
    label: "再生中",
    className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  PAUSED_PLAYBACK: {
    label: "一時停止中",
    className: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  },
  STOPPED: {
    label: "停止中",
    className: NEUTRAL_BADGE_CLASS,
  },
  TRANSITIONING: {
    label: "読み込み中",
    className: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  },
  NO_MEDIA_PRESENT: {
    label: "何も再生していません",
    className: NEUTRAL_BADGE_CLASS,
  },
};

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
// URL の query と fragment の始まり。
const QUERY_OR_FRAGMENT = /[?#]/u;

function formatSeconds(seconds: number): string {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const minutes = String(Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE)).padStart(
    2,
    "0",
  );
  const rest = String(whole % SECONDS_PER_MINUTE).padStart(2, "0");
  return hours > 0 ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}

/** メディアの URL から、見せる名前 (ファイル名) を取り出す。 */
function mediaName(uri: string | null): string | null {
  if (!uri) {
    return null;
  }
  const last =
    uri
      .split(QUERY_OR_FRAGMENT)[0]
      ?.split("/")
      .findLast((part) => part !== "") ?? uri;
  try {
    return decodeURIComponent(last);
  } catch {
    // % の並びが壊れた URL は、そのまま見せる。
    return last;
  }
}

const PLAYBACK_ACTIONS = [
  { call: playApiPlayPost, label: "再生", icon: Play },
  { call: pauseApiPausePost, label: "一時停止", icon: Pause },
  { call: stopApiStopPost, label: "停止", icon: Square },
] as const;

const TRACK_ACTIONS = [
  { call: previousTrackApiPreviousPost, label: "前へ", icon: SkipBack },
  { call: nextTrackApiNextPost, label: "次へ", icon: SkipForward },
] as const;

type TransportAction = (typeof PLAYBACK_ACTIONS)[number] | (typeof TRACK_ACTIONS)[number];

/**
 * 再生の状態と、再生・音量の操作をまとめたパネル。
 * 状態 (`status`) は親が取得し、操作の後は `onReload` で取得し直させる (`onReload` は取得し終えたら解決する)。
 * 再生と一時停止は、状態を取れないときも押せるよう、状態で切り替えずに両方を出す。
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: 数えているのは状態の欄の JSX の条件付きの描画で、分割しても画面の構造を追いにくくなるだけ。
export function NowPlayingPanel({
  status,
  error,
  pending,
  onReload,
}: {
  status: RendererStatus | undefined;
  error: string | null;
  pending: boolean;
  onReload: () => Promise<unknown>;
}) {
  const operation = useOperation();

  const send = async ({ call, label }: TransportAction) => {
    await operation.send(() => call(), `「${label}」を送りました`, label);
    await onReload();
  };

  const badge =
    status?.state && isKeyOf(STATE_BADGE, status.state) ? STATE_BADGE[status.state] : undefined;
  const name = mediaName(status?.current_uri ?? null);
  const duration = status?.track_duration_seconds ?? null;
  const position = status?.position_seconds ?? null;
  // 長さと位置の両方が分かるときだけ、進み具合を見せる (どちらかが無いと、割合を出せない)。
  const progress =
    duration !== null && duration > 0 && position !== null
      ? { duration, position: Math.min(position, duration) }
      : null;

  return (
    <Panel
      title="再生と音量"
      icon={MonitorPlay}
      error={operation.error}
      notice={operation.notice}
      actions={
        <Button
          icon={RefreshCw}
          disabled={pending}
          title="最新の状態を取り直します"
          onClick={() => onReload()}
        >
          {pending ? "確認中…" : "更新"}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          {status ? (
            <span
              className={`rounded-full px-3 py-1 font-medium ${badge?.className ?? NEUTRAL_BADGE_CLASS}`}
            >
              {badge?.label ?? status.state ?? "状態が分かりません"}
            </span>
          ) : (
            <span className="text-neutral-600 dark:text-neutral-400">
              {pending ? "状態を確認しています…" : "状態を確認できていません"}
            </span>
          )}
          {name ? <span className="min-w-0 truncate font-medium">{name}</span> : null}
        </div>
        {status?.current_uri ? (
          // 名前だけでは区別できないメディア (同じファイル名で問い合わせが違う URL など) を確かめられるよう、全体も見せる。
          <Disclosure label="アドレスを見る">
            <p className="break-all text-neutral-700 dark:text-neutral-300">{status.current_uri}</p>
          </Disclosure>
        ) : null}
        {error ? (
          // 操作の失敗 (パネルの下) と分けて、状態を確認できなかったことを状態の欄に出す。
          <p role="alert" className="text-red-800 dark:text-red-200">
            状態を確認できません: {error}
          </p>
        ) : null}
        {progress ? (
          <progress
            max={progress.duration}
            value={progress.position}
            aria-label="再生位置"
            className="h-2 w-full appearance-none overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700 [&::-moz-progress-bar]:bg-blue-600 [&::-webkit-progress-bar]:bg-neutral-200 dark:[&::-webkit-progress-bar]:bg-neutral-700 [&::-webkit-progress-value]:bg-blue-600"
          />
        ) : null}
        {position !== null || duration !== null ? (
          // 片方だけ分かるときも、分かる方を見せる (長さを返さない機器がある)。
          <p className="text-right text-neutral-600 tabular-nums dark:text-neutral-400">
            {position === null ? "--:--" : formatSeconds(position)} /{" "}
            {duration === null ? "--:--" : formatSeconds(duration)}
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {PLAYBACK_ACTIONS.map((action) => (
          <Button
            key={action.label}
            variant={action.call === playApiPlayPost ? "primary" : "default"}
            icon={action.icon}
            shape="compact"
            onClick={() => send(action)}
          >
            {action.label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {TRACK_ACTIONS.map((action) => (
          <Button
            key={action.label}
            icon={action.icon}
            shape="compact"
            onClick={() => send(action)}
          >
            {action.label}
          </Button>
        ))}
      </div>
      <VolumeControl
        status={status}
        statusPending={pending}
        operation={operation}
        onChanged={onReload}
      />
    </Panel>
  );
}
