import { useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel, ResultTable } from "@/components/ui";
import { useQuery } from "@/hooks/useQuery";
import { INPUT_CLASS } from "@/lib/styles";

/** Android の package 名で、アプリがインストールされているかと版を調べる。 */
export function AppInfoPanel() {
  // 照会中に入力欄を書き換えても取り違えないよう、結果は照会した package 名と組で持つ。
  const query = useQuery<{ queried: string; info: Schemas["RemoteAppInfo"] }>();
  const [packageName, setPackageName] = useState("");

  return (
    <Panel
      title="アプリが入っているか調べる"
      description="Android の package 名で調べます。"
      error={query.error}
    >
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const queried = packageName;
          query.run(async (signal) => ({
            queried,
            info: await unwrap(
              api.GET("/api/remote/apps/{package}", {
                params: { path: { package: queried } },
                signal,
              }),
            ),
          }));
        }}
      >
        <input
          type="text"
          required={true}
          // API が受け付ける package 名 (ドット区切りの識別子) と同じ形。
          pattern="[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+"
          title="jp.co.tver.tvapp のような、ドットで区切った package 名を入力してください"
          value={packageName}
          aria-label="package 名"
          placeholder="jp.co.tver.tvapp"
          className={INPUT_CLASS}
          onChange={(event) => setPackageName(event.currentTarget.value)}
        />
        <Button type="submit" disabled={query.pending}>
          調べる
        </Button>
      </form>
      {query.data ? (
        <>
          <p className="font-medium">{query.data.queried} の結果</p>
          <ResultTable value={query.data.info} />
        </>
      ) : null}
    </Panel>
  );
}
