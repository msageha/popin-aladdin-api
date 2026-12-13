import { useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, INPUT_CLASS, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { isKeyOf } from "@/lib/records";

const PLAY_MODE_LABEL: Record<Schemas["PlayMode"], string> = {
  NORMAL: "通常",
  REPEAT_ONE: "1 曲リピート",
  REPEAT_ALL: "全曲リピート",
  SHUFFLE: "シャッフル",
  SHUFFLE_NOREPEAT: "シャッフル (リピートなし)",
};

const TRANSPORT_ACTIONS = [
  { path: "/api/previous", label: "前へ" },
  { path: "/api/play", label: "再生" },
  { path: "/api/pause", label: "一時停止" },
  { path: "/api/stop", label: "停止" },
  { path: "/api/next", label: "次へ" },
] as const;

export function PlaybackPanel({ onChanged }: { onChanged: () => void }) {
  const request = useRequest<unknown>({ operations: true });
  const [seconds, setSeconds] = useState("");
  const [mode, setMode] = useState<Schemas["PlayMode"]>("NORMAL");

  const send = async (call: () => Promise<unknown>) => {
    await request.run(() => inOrder(call));
    onChanged();
  };

  return (
    <Panel title="再生" error={request.error}>
      <div className="flex flex-wrap gap-2">
        {TRANSPORT_ACTIONS.map(({ path, label }) => (
          <Button key={path} onClick={() => send(() => unwrap(api.POST(path)))}>
            {label}
          </Button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send(() => unwrap(api.POST("/api/seek", { body: { seconds: Number(seconds) } })));
        }}
      >
        <label className="flex flex-1 items-center gap-2 text-sm">
          <span className="shrink-0">位置 (秒)</span>
          <input
            type="number"
            min={0}
            step="any"
            required={true}
            value={seconds}
            className={INPUT_CLASS}
            onChange={(event) => setSeconds(event.currentTarget.value)}
          />
        </label>
        <Button type="submit">移動</Button>
      </form>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send(() => unwrap(api.POST("/api/play-mode", { body: { mode } })));
        }}
      >
        <label className="flex flex-1 items-center gap-2 text-sm">
          <span className="shrink-0">再生モード</span>
          <select
            value={mode}
            className={INPUT_CLASS}
            onChange={(event) => {
              const { value } = event.currentTarget;
              if (isKeyOf(PLAY_MODE_LABEL, value)) {
                setMode(value);
              }
            }}
          >
            {Object.entries(PLAY_MODE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">設定</Button>
      </form>
    </Panel>
  );
}
