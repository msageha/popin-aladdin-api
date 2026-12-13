import { AppWindow } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, Field, INPUT_CLASS, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

/** アプリの URL scheme や intent URL (deeplink) を開き、アプリを起動する。 */
export function DeeplinkPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [notice, flash] = useFlash();
  const [url, setUrl] = useState("");

  return (
    <Panel
      title="アプリを開く"
      icon={AppWindow}
      level={3}
      description="アプリ用のリンク (deeplink) をプロジェクターに送ります。開けるかどうかは、アプリがそのリンクに対応しているかによります。"
      error={request.error}
      notice={notice}
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await request.run(() =>
              inOrder(() => unwrap(api.POST("/api/deeplink", { body: { url } }))),
            )
          ) {
            flash("アプリを開く指示を送りました");
          } else {
            flash(null);
          }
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
        <Button type="submit" variant="primary" disabled={request.pending}>
          開く
        </Button>
      </form>
    </Panel>
  );
}
