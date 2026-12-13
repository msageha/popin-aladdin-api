import { api, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";

/** 制御チャネルの疎通確認と、デバイスのメモリの解放。 */
export function MaintenancePanel() {
  const request = useRequest<unknown>();
  const [notice, flash] = useFlash();

  const send = async (path: "/api/remote/ping" | "/api/memory/free", message: string) => {
    const sent = await request.run(() => inOrder(() => unwrap(api.POST(path))));
    flash(sent ? message : null);
  };

  return (
    <Panel title="接続の確認とメモリの解放" error={request.error} notice={notice}>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={request.pending}
          onClick={() => void send("/api/remote/ping", "デバイスが応答しました")}
        >
          接続を確認
        </Button>
        <Button
          disabled={request.pending}
          // メモリの解放はデバイスの応答を待たずに送るので、送ったことだけを伝える。
          onClick={() => void send("/api/memory/free", "メモリを解放する指示を送りました")}
        >
          メモリを解放
        </Button>
      </div>
    </Panel>
  );
}
