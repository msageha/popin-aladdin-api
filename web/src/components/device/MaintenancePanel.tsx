import { freeMemoryApiMemoryFreePost, remotePingApiRemotePingPost } from "@/api/generated";
import { Button, Panel } from "@/components/ui";
import { useOperation } from "@/hooks/useOperation";

/** 制御チャネルの疎通確認と、デバイスのメモリの解放。 */
export function MaintenancePanel() {
  const operation = useOperation();

  const send = (call: () => Promise<unknown>, message: string, label: string) =>
    operation.send(() => call(), message, label);

  return (
    <Panel title="接続の確認とメモリの解放" error={operation.error} notice={operation.notice}>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={operation.pending}
          onClick={() => send(remotePingApiRemotePingPost, "デバイスが応答しました", "接続を確認")}
        >
          接続を確認
        </Button>
        <Button
          disabled={operation.pending}
          // メモリの解放はデバイスの応答を待たずに送るので、送ったことだけを伝える。
          onClick={() =>
            send(freeMemoryApiMemoryFreePost, "メモリを解放する指示を送りました", "メモリを解放")
          }
        >
          メモリを解放
        </Button>
      </div>
    </Panel>
  );
}
