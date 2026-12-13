import { useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel, ResultTable } from "@/components/ui";
import { useQuery } from "@/hooks/useQuery";
import { INPUT_CLASS } from "@/lib/styles";

/** 応答を待つ秒数の初期値。 */
const DEFAULT_WAIT_SECONDS = 3;

/** API サーバーの LAN にブロードキャストして、応答した Aladdin を一覧する。接続先の設定には依存しない。 */
export function DiscoverPanel() {
  const query = useQuery<Schemas["DiscoveredDevice"][]>();
  const [wait, setWait] = useState(DEFAULT_WAIT_SECONDS);

  return (
    <Panel
      title="ネットワーク上のプロジェクターを探す"
      description="このサーバーと同じネットワーク (LAN) にある popIn Aladdin を探します。"
      error={query.error}
    >
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          query.run((signal) =>
            unwrap(api.GET("/api/discover", { params: { query: { wait } }, signal })),
          );
        }}
      >
        <label className="flex items-center gap-2 whitespace-nowrap">
          待つ秒数
          <input
            type="number"
            min={0.5}
            max={15}
            step="any"
            required={true}
            value={wait}
            className={`${INPUT_CLASS} w-20`}
            onChange={(event) => setWait(event.currentTarget.valueAsNumber)}
          />
        </label>
        <Button type="submit" disabled={query.pending}>
          {query.pending ? "探しています…" : "探す"}
        </Button>
      </form>
      {query.data?.length === 0 ? (
        <p className="text-neutral-600 dark:text-neutral-400">
          応答した Aladdin はありませんでした。電源が入っているかと、API サーバーと同じ LAN
          にあるかを確かめてください。
        </p>
      ) : null}
      {query.data?.map((device, index) => (
        // API は IP アドレス (返さない機器は応答の送信元) で重複を除いて返す。IP アドレスを返さなかった (空文字列を含む) 機器は、応答の順 (並べ替えない) の位置で区別する。
        <ResultTable key={device.ip_address || `#${index}`} value={device} />
      ))}
    </Panel>
  );
}
