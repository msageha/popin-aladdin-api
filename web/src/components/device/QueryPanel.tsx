import { Button, Panel, ResultTable } from "@/components/ui";
import { useQuery } from "@/hooks/useQuery";

/** 「見る」で値を取りに行き、項目の表で見せる。デバイスに問い合わせるので、開いただけでは取りに行かない。 */
export function QueryPanel({
  title,
  load,
}: {
  title: string;
  load: (signal: AbortSignal) => Promise<object>;
}) {
  const query = useQuery<object>();

  return (
    <Panel
      title={title}
      error={query.error}
      actions={
        <Button disabled={query.pending} onClick={() => query.run(load)}>
          {query.pending ? "確認中…" : "見る"}
        </Button>
      }
    >
      {query.data ? <ResultTable value={query.data} /> : null}
    </Panel>
  );
}
