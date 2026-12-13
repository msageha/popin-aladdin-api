import { Clock } from "lucide-react";
import { useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Field, INPUT_CLASS, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf, isKeyOf } from "@/lib/records";

const PLAY_MODE_LABEL: Record<Schemas["PlayMode"], string> = {
  NORMAL: "くり返さない",
  REPEAT_ONE: "1 曲をくり返す",
  REPEAT_ALL: "全部をくり返す",
  SHUFFLE: "シャッフル",
  SHUFFLE_NOREPEAT: "シャッフル (くり返さない)",
};

/** 再生位置の移動と、くり返し・シャッフルの設定。 */
export function PlaybackOptionsPanel({ onChanged }: { onChanged: () => void }) {
  const request = useRequest<unknown>({ operations: true });
  const [notice, flash] = useFlash();
  // 何も入れずに送って先頭へ戻らないよう、空欄から始めて入力を求める。
  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");
  const [mode, setMode] = useState<Schemas["PlayMode"]>("NORMAL");

  const send = async (call: () => Promise<unknown>, message: string) => {
    flash((await request.run(() => inOrder(call))) ? message : null);
    onChanged();
  };

  return (
    <Panel title="再生位置とくり返し" icon={Clock} level={3} error={request.error} notice={notice}>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const position = Number(minutes) * 60 + Number(seconds);
          void send(
            () => unwrap(api.POST("/api/seek", { body: { seconds: position } })),
            "再生位置を移動しました",
          );
        }}
      >
        <Field label="分" className="w-24">
          <input
            type="number"
            min={0}
            // 分か秒のどちらかが入っていれば送れる (空の方は 0 とみなす)。
            required={minutes === "" && seconds === ""}
            placeholder="0"
            value={minutes}
            className={INPUT_CLASS}
            onChange={(event) => setMinutes(event.currentTarget.value)}
          />
        </Field>
        <Field label="秒" className="w-24">
          <input
            type="number"
            min={0}
            max={59}
            step="any"
            // 分か秒のどちらかが入っていれば送れる (空の方は 0 とみなす)。
            required={minutes === "" && seconds === ""}
            placeholder="0"
            value={seconds}
            className={INPUT_CLASS}
            onChange={(event) => setSeconds(event.currentTarget.value)}
          />
        </Field>
        <Button type="submit">この位置へ移動</Button>
      </form>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send(
            () => unwrap(api.POST("/api/play-mode", { body: { mode } })),
            `「${PLAY_MODE_LABEL[mode]}」にしました`,
          );
        }}
      >
        <Field label="くり返し" className="min-w-0 flex-1">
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
            {entriesOf(PLAY_MODE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Button type="submit">設定する</Button>
      </form>
    </Panel>
  );
}
