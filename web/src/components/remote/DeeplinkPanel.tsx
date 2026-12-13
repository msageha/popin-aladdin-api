import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, INPUT_CLASS, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

/** アプリの URL scheme や intent URL を開き、アプリを起動する。 */
export function DeeplinkPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [url, setUrl] = useState("");

  return (
    <Panel title="アプリを開く (deeplink)" error={request.error}>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void request.run(() =>
            inOrder(() => unwrap(api.POST("/api/deeplink", { body: { url } }))),
          );
        }}
      >
        <input
          type="text"
          required={true}
          value={url}
          aria-label="deeplink"
          placeholder="https://www.youtube.com/tv"
          className={INPUT_CLASS}
          onChange={(event) => setUrl(event.currentTarget.value)}
        />
        <Button type="submit" variant="primary" disabled={request.pending}>
          開く
        </Button>
      </form>
    </Panel>
  );
}
