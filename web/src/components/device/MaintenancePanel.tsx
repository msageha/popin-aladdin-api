import { api, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

/** 制御チャネルの疎通確認と、デバイスのメモリの解放。 */
export function MaintenancePanel() {
  const request = useRequest<string>();

  return (
    <Panel title="接続の確認とメモリの解放" error={request.error}>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={request.pending}
          onClick={() =>
            request.run(async () => {
              await inOrder(() => unwrap(api.POST("/api/remote/ping")));
              return "デバイスが応答しました。";
            })
          }
        >
          接続を確認
        </Button>
        <Button
          disabled={request.pending}
          onClick={() =>
            request.run(async () => {
              await inOrder(() => unwrap(api.POST("/api/memory/free")));
              // メモリの解放はデバイスの応答を待たずに送る。
              return "メモリを解放する指示を送りました。";
            })
          }
        >
          メモリを解放
        </Button>
      </div>
      {request.data ? <p className="text-sm">{request.data}</p> : null}
    </Panel>
  );
}
