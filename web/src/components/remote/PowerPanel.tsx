import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, ConfirmDialog, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

export function PowerPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState(false);

  return (
    <Panel title="電源" error={request.error}>
      <Button variant="danger" disabled={request.pending} onClick={() => setConfirming(true)}>
        電源を切る
      </Button>
      {sent ? (
        // 電源断はデバイスの応答を待たずに送るので、送ったことだけを伝える。
        <p className="text-sm">電源を切る指示を送りました。</p>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="電源を切りますか？"
        confirmLabel="電源を切る"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          void request
            .run(() =>
              inOrder(() => unwrap(api.POST("/api/power/off", { body: { confirm: true } }))),
            )
            .then(setSent);
        }}
      >
        電源を切ると、この画面からは電源を入れられません。
      </ConfirmDialog>
    </Panel>
  );
}
