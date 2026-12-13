import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, INPUT_CLASS, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf, isKeyOf } from "@/lib/records";

const MEDIA_CLASS_LABEL = {
  "object.item.videoItem": "動画",
  "object.item.audioItem": "音声",
  "object.item.imageItem": "画像",
};

/** デバイスの LAN から届く URL のメディアを再生させる。 */
export function CastPanel({ onChanged }: { onChanged: () => void }) {
  const request = useRequest<unknown>({ operations: true });
  const [uri, setUri] = useState("");
  const [title, setTitle] = useState("");
  const [mediaClass, setMediaClass] =
    useState<keyof typeof MEDIA_CLASS_LABEL>("object.item.videoItem");
  const [metadata, setMetadata] = useState("");
  const [autoplay, setAutoplay] = useState(true);

  return (
    <Panel title="URL を再生 (キャスト)" error={request.error}>
      <form
        className="flex flex-col gap-2 text-sm"
        onSubmit={async (event) => {
          event.preventDefault();
          await request.run(() =>
            inOrder(() =>
              unwrap(
                api.POST("/api/cast", {
                  body: {
                    uri,
                    upnp_class: mediaClass,
                    autoplay,
                    // 空欄は省き、API の既定値 (既定のタイトルと、タイトルと種類から作るメタデータ) を使う。
                    ...(title === "" ? {} : { title }),
                    ...(metadata === "" ? {} : { metadata }),
                  },
                }),
              ),
            ),
          );
          onChanged();
        }}
      >
        <input
          type="url"
          required={true}
          value={uri}
          aria-label="メディアの URL"
          placeholder="http://192.168.1.50:8200/video/sample.mp4"
          className={INPUT_CLASS}
          onChange={(event) => setUri(event.currentTarget.value)}
        />
        <div className="flex gap-2">
          <input
            type="text"
            value={title}
            aria-label="タイトル"
            placeholder="タイトル (省略可)"
            className={INPUT_CLASS}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
          <select
            value={mediaClass}
            aria-label="メディアの種類"
            className={`${INPUT_CLASS} w-auto`}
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
        </div>
        <details>
          <summary className="cursor-pointer py-2 text-neutral-500 dark:text-neutral-400">
            メタデータ (DIDL-Lite) を指定する
          </summary>
          <textarea
            value={metadata}
            aria-label="DIDL-Lite のメタデータ"
            placeholder="省略すると、タイトルと種類から作ります"
            rows={4}
            className={`${INPUT_CLASS} mt-2 font-mono`}
            onChange={(event) => setMetadata(event.currentTarget.value)}
          />
        </details>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={autoplay}
            onChange={(event) => setAutoplay(event.currentTarget.checked)}
          />
          読み込んだらすぐ再生する
        </label>
        <Button type="submit" variant="primary" disabled={request.pending}>
          {request.pending ? "送信中…" : "再生"}
        </Button>
      </form>
    </Panel>
  );
}
