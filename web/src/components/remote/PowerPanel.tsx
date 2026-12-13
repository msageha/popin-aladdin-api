import { Power } from "lucide-react";
import { useState } from "react";

import { api, unwrap } from "@/api/client";
import { Button, ConfirmDialog, Panel } from "@/components/ui";
import { useOperation } from "@/hooks/useOperation";

export function PowerPanel() {
  const operation = useOperation();
  const [confirming, setConfirming] = useState(false);

  return (
    <Panel
      title="電源"
      icon={Power}
      level={3}
      description="電源を切ると、この画面からは入れられません。"
      error={operation.error}
      notice={operation.notice}
    >
      <Button
        variant="danger-outline"
        icon={Power}
        disabled={operation.pending}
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
          void operation.send(
            () => unwrap(api.POST("/api/power/off", { body: { confirm: true } })),
            // 電源断はデバイスの応答を待たずに送るので、送ったことだけを伝える。
            "電源を切る指示を送りました",
          );
        }}
      >
        プロジェクターの電源が切れます。電源を切ると、この画面からは入れられません。
      </ConfirmDialog>
    </Panel>
  );
}
