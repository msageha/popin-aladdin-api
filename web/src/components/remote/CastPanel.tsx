import { Film } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, Disclosure, Field, INPUT_CLASS, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf, isKeyOf } from "@/lib/records";

const MEDIA_CLASS_LABEL = {
  "object.item.videoItem": "動画",
  "object.item.audioItem": "音楽・音声",
  "object.item.imageItem": "画像",
};

/** デバイスの LAN から届く URL のメディアを再生させる (キャスト)。 */
export function CastPanel({ onChanged }: { onChanged: () => void }) {
  const request = useRequest<unknown>({ operations: true });
  const [notice, flash] = useFlash();
  const [uri, setUri] = useState("");
  const [title, setTitle] = useState("");
  const [mediaClass, setMediaClass] =
    useState<keyof typeof MEDIA_CLASS_LABEL>("object.item.videoItem");
  const [metadata, setMetadata] = useState("");
  const [autoplay, setAutoplay] = useState(true);

  return (
    <Panel
      title="動画・音楽・画像を再生"
      icon={Film}
      level={3}
      description="プロジェクターから見られるファイルのアドレス (URL) を入れて、プロジェクターで再生します。"
      error={request.error}
      notice={notice}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          // 「すぐに再生する」を外すと、読み込むだけで再生は始めない。
          const playNow = autoplay;
          const sent = await request.run(() =>
            inOrder(async () => {
              try {
                return await unwrap(
                  api.POST("/api/cast", {
                    body: {
                      uri,
                      upnp_class: mediaClass,
                      autoplay: playNow,
                      // 空欄は省き、API の既定値 (既定のタイトルと、タイトルと種類から作るメタデータ) を使う。
                      ...(title === "" ? {} : { title }),
                      ...(metadata === "" ? {} : { metadata }),
                    },
                  }),
                );
              } catch (cause) {
                if (!playNow) {
                  throw cause;
                }
                // API は読み込み (SetAVTransportURI) の後に再生 (Play) を送るので、再生だけが失敗しても失敗を返す。
                const message = cause instanceof Error ? cause.message : String(cause);
                throw new Error(
                  `${message}。読み込みは済んでいることがあるので、「再生と音量」で状態を確かめてください`,
                  { cause },
                );
              }
            }),
          );
          flash(sent ? (playNow ? "再生する指示を送りました" : "読み込む指示を送りました") : null);
          onChanged();
        }}
      >
        <Field label="ファイルのアドレス">
          <input
            type="url"
            required={true}
            value={uri}
            placeholder="例: http://192.168.1.50:8200/video/sample.mp4"
            className={INPUT_CLASS}
            onChange={(event) => setUri(event.currentTarget.value)}
          />
        </Field>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Field label="種類" className="sm:w-40">
            <select
              value={mediaClass}
              className={INPUT_CLASS}
              onChange={(event) => {
                const { value } = event.currentTarget;
                if (isKeyOf(MEDIA_CLASS_LABEL, value)) {
                  setMediaClass(value);
                }
              }}
            >
              {entriesOf(MEDIA_CLASS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="タイトル" optional={true} className="min-w-0 flex-1">
            <input
              type="text"
              value={title}
              className={INPUT_CLASS}
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
          </Field>
        </div>
        <label className="flex min-h-12 items-center gap-3">
          <input
            type="checkbox"
            checked={autoplay}
            className="size-5 accent-blue-600"
            onChange={(event) => setAutoplay(event.currentTarget.checked)}
          />
          すぐに再生する
        </label>
        <Disclosure label="くわしい人向けの設定">
          <Field label="メタデータ (DIDL-Lite の XML)" optional={true}>
            <textarea
              value={metadata}
              placeholder="省略すると、タイトルと種類から作ります"
              rows={4}
              className={`${INPUT_CLASS} font-mono`}
              onChange={(event) => setMetadata(event.currentTarget.value)}
            />
          </Field>
        </Disclosure>
        <Button type="submit" variant="primary" disabled={request.pending}>
          {request.pending ? "送っています…" : autoplay ? "再生する" : "読み込む"}
        </Button>
      </form>
    </Panel>
  );
}
