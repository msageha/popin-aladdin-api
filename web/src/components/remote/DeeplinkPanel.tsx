import { AppWindow } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, Field, Panel } from "@/components/ui";
import { useOperation } from "@/hooks/useOperation";
import { INPUT_CLASS } from "@/lib/styles";

/** アプリの URL scheme や intent URL (deeplink) を開き、アプリを起動する。 */
export function DeeplinkPanel() {
  const operation = useOperation();
  const [url, setUrl] = useState("");

  return (
    <Panel
      title="アプリを開く"
      icon={AppWindow}
      level={3}
      description="アプリ用のリンク (deeplink) をプロジェクターに送ります。開けるかどうかは、アプリがそのリンクに対応しているかによります。"
      error={operation.error}
      notice={operation.notice}
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          operation.send(
            () => unwrap(api.POST("/api/deeplink", { body: { url } })),
            "アプリを開く指示を送りました",
          );
        }}
      >
        <Field label="アドレス" className="min-w-0 flex-1">
          <input
            type="text"
            required={true}
            value={url}
            placeholder="例: https://www.youtube.com/tv"
            className={INPUT_CLASS}
            onChange={(event) => setUrl(event.currentTarget.value)}
          />
        </Field>
        <Button type="submit" variant="primary" disabled={operation.pending}>
          開く
        </Button>
      </form>
    </Panel>
  );
}
