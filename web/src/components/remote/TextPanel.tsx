import { Keyboard, Mic, Send } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, INPUT_CLASS, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

/** 選択中の入力欄へ文字を送るか、音声コマンドとして送る。 */
export function TextPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [notice, flash] = useFlash();
  const [text, setText] = useState("");

  const send = async (path: "/api/keyboard" | "/api/voice", message: string) => {
    const sent = text;
    if (await request.run(() => inOrder(() => unwrap(api.POST(path, { body: { text: sent } }))))) {
      // 応答を待つ間に書き足した文字は、まだ送っていないので残す。
      setText((current) => (current === sent ? "" : current));
      flash(message);
    } else {
      flash(null);
    }
  };

  return (
    <Panel
      title="文字を入力"
      icon={Keyboard}
      description="画面で選んでいる入力欄 (検索欄など) に、ここで書いた文字を送ります。"
      error={request.error}
      notice={notice}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send("/api/keyboard", "文字を送りました");
        }}
      >
        {/* 貼り付けた改行もそのまま送れるよう、1 行の input ではなく textarea にする。 */}
        <textarea
          required={true}
          rows={2}
          value={text}
          aria-label="送る文字"
          placeholder="例: 天気予報"
          className={INPUT_CLASS}
          onChange={(event) => setText(event.currentTarget.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" icon={Send} disabled={request.pending}>
            送る
          </Button>
          <Button
            icon={Mic}
            disabled={request.pending || text === ""}
            title="話しかけたときと同じように、書いた文字を音声の指示として送ります"
            onClick={() => send("/api/voice", "音声の指示として送りました")}
          >
            音声の指示として送る
          </Button>
        </div>
      </form>
    </Panel>
  );
}
