import { Power } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, ConfirmDialog, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

export function PowerPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [confirming, setConfirming] = useState(false);
  const [notice, flash] = useFlash();

  return (
    <Panel
      title="電源"
      icon={Power}
      level={3}
      description="電源を切ると、この画面からは入れられません。"
      error={request.error}
      notice={notice}
    >
      <Button
        variant="danger-outline"
        icon={Power}
        disabled={request.pending}
        className="self-start"
        onClick={() => setConfirming(true)}
      >
        電源を切る
      </Button>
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
            // 電源断はデバイスの応答を待たずに送るので、送ったことだけを伝える。
            .then((sent) => flash(sent ? "電源を切る指示を送りました" : null));
        }}
      >
        プロジェクターの電源が切れます。電源を切ると、この画面からは入れられません。
      </ConfirmDialog>
    </Panel>
  );
}
