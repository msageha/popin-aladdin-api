import { Button, Panel, ResultTable } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";

/** 「取得」で値を取りに行き、項目の表で見せる。デバイスに問い合わせるので、開いただけでは取りに行かない。 */
export function QueryPanel({
  title,
  load,
}: {
  title: string;
  load: (signal: AbortSignal) => Promise<object>;
}) {
  const request = useRequest<object>();

  return (
    <Panel
      title={title}
      error={request.error}
      actions={
        <Button disabled={request.pending} onClick={() => request.run(load)}>
          {request.pending ? "取得中…" : "取得"}
        </Button>
      }
    >
      {request.data ? <ResultTable value={request.data} /> : null}
    </Panel>
  );
}
