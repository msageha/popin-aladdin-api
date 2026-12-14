import { Keyboard, Mic, Send } from "lucide-react";
import { useState } from "react";

import { keyboardApiKeyboardPost, type TextRequest, voiceApiVoicePost } from "@/api/generated";
import { Button, Panel } from "@/components/ui";
import { useOperation } from "@/hooks/useOperation";
import { INPUT_CLASS } from "@/lib/styles";

/** 選択中の入力欄へ文字を送るか、音声コマンドとして送る。 */
export function TextPanel() {
  const operation = useOperation();
  const [text, setText] = useState("");

  const send = async (
    call: (body: TextRequest) => Promise<unknown>,
    message: string,
    label: string,
  ) => {
    const sent = text;
    if (await operation.send(() => call({ text: sent }), message, label)) {
      // 応答を待つ間に書き足した文字は、まだ送っていないので残す。
      setText((current) => (current === sent ? "" : current));
    }
  };

  return (
    <Panel
      title="文字を入力"
      icon={Keyboard}
      description="画面で選んでいる入力欄 (検索欄など) に、ここで書いた文字を送ります。"
      error={operation.error}
      notice={operation.notice}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          send(keyboardApiKeyboardPost, "文字を送りました", "送る");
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
          <Button type="submit" variant="primary" icon={Send} disabled={operation.pending}>
            送る
          </Button>
          <Button
            icon={Mic}
            disabled={operation.pending || text === ""}
            title="話しかけたときと同じように、書いた文字を音声の指示として送ります"
            onClick={() =>
              send(voiceApiVoicePost, "音声の指示として送りました", "音声の指示として送る")
            }
          >
            音声の指示として送る
          </Button>
        </div>
      </form>
    </Panel>
  );
}
