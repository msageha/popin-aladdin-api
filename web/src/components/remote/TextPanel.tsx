import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, INPUT_CLASS, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

/** 選択中の入力欄へ文字を送るか、音声コマンドとして送る。 */
export function TextPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [text, setText] = useState("");

  const send = async (path: "/api/keyboard" | "/api/voice") => {
    const sent = text;
    if (await request.run(() => inOrder(() => unwrap(api.POST(path, { body: { text: sent } }))))) {
      // 応答を待つ間に書き足した文字は、まだ送っていないので残す。
      setText((current) => (current === sent ? "" : current));
    }
  };

  return (
    <Panel title="文字入力・音声コマンド" error={request.error}>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send("/api/keyboard");
        }}
      >
        {/* 貼り付けた改行もそのまま送れるよう、1 行の input ではなく textarea にする。 */}
        <textarea
          required={true}
          rows={2}
          value={text}
          aria-label="送る文字"
          placeholder="デバイスの入力欄に送る文字"
          className={INPUT_CLASS}
          onChange={(event) => setText(event.currentTarget.value)}
        />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={request.pending}>
            文字を入力
          </Button>
          <Button
            disabled={request.pending || text === ""}
            title="アシスタントに話しかけたときと同じように、文字を音声コマンドとして送ります"
            onClick={() => send("/api/voice")}
          >
            音声コマンドとして送る
          </Button>
        </div>
      </form>
    </Panel>
  );
}
