import { useId, useState } from "react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel, ResultTable } from "@/components/ui";
import { useOperation } from "@/hooks/useOperation";
import { INPUT_CLASS } from "@/lib/styles";

const SERVICES = ["AVTransport", "RenderingControl", "ConnectionManager"];

type SoapArgs = Schemas["SoapRequest"]["args"];
type SoapValue = NonNullable<SoapArgs>[string];

function isSoapValue(value: unknown): value is SoapValue {
  // 1e400 は JSON.parse で Infinity になり、送るときの JSON.stringify で null に変わるので、有限の数に限る。
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    Number.isFinite(value)
  );
}

/** 引数の JSON を読む。値が文字列・数・真偽値・null の JSON の object でなければ、直し方を添えた文言を返す。 */
function parseArgs(text: string): { args: Record<string, SoapValue> } | { error: string } {
  if (text.trim() === "") {
    return { args: {} };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed);
      if (entries.every(([, value]) => isSoapValue(value))) {
        return { args: Object.fromEntries(entries) };
      }
    }
  } catch {
    // 下の文言で、JSON として読めないことを伝える。
  }
  return {
    error:
      '{"InstanceID": 0} のような、値が文字列・数・true / false・null の JSON の object で書いてください',
  };
}

/** 任意の SOAP アクションを送る。状態を変えうるアクションは、API が confirm を求める。 */
export function SoapPanel() {
  const servicesListId = useId();
  const operation = useOperation();
  // 応答には引数が入らないので、送った引数と組で持ち、結果と一緒に見せる。
  const [sent, setSent] = useState<{
    args: Record<string, SoapValue>;
    result: Record<string, unknown>;
  } | null>(null);
  const [service, setService] = useState("AVTransport");
  const [action, setAction] = useState("");
  const [argsText, setArgsText] = useState('{"InstanceID": 0}');
  const [confirm, setConfirm] = useState(false);
  const [argsError, setArgsError] = useState<string | null>(null);

  return (
    <Panel
      title="SOAP アクションを送る"
      description="くわしい人向け: UPnP の SOAP アクションを直接送ります。"
      // 引数の誤りを見せている間は、前の送信の失敗を重ねて見せない。
      error={argsError ? null : operation.error}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const parsed = parseArgs(argsText);
          if ("error" in parsed) {
            setArgsError(parsed.error);
            return;
          }
          setArgsError(null);
          const { args } = parsed;
          // 状態を変えるアクションの確認は、この送信だけに使い、次の送信に持ち越さない。
          setConfirm(false);
          const succeeded = await operation.send(async () => {
            const result = await unwrap(
              api.POST("/api/soap", { body: { service, action, args, confirm } }),
            );
            setSent({ args, result });
          });
          if (!succeeded) {
            setSent(null);
          }
        }}
      >
        <div className="flex gap-2">
          <input
            type="text"
            list={servicesListId}
            required={true}
            value={service}
            aria-label="service"
            className={INPUT_CLASS}
            onChange={(event) => setService(event.currentTarget.value)}
          />
          <datalist id={servicesListId}>
            {SERVICES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <input
            type="text"
            required={true}
            value={action}
            aria-label="action"
            placeholder="GetTransportInfo"
            className={INPUT_CLASS}
            onChange={(event) => setAction(event.currentTarget.value)}
          />
        </div>
        <label className="flex flex-col gap-1">
          引数 (JSON)
          <textarea
            value={argsText}
            rows={3}
            aria-invalid={argsError !== null}
            className={`${INPUT_CLASS} font-mono`}
            onChange={(event) => setArgsText(event.currentTarget.value)}
          />
        </label>
        {argsError ? <p className="text-red-700 dark:text-red-400">{argsError}</p> : null}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={confirm}
            onChange={(event) => setConfirm(event.currentTarget.checked)}
          />
          状態を変えるアクションも送る
        </label>
        <Button type="submit" variant="primary" disabled={operation.pending}>
          送る
        </Button>
      </form>
      {sent ? <ResultTable value={{ ...sent.result, args: sent.args }} /> : null}
    </Panel>
  );
}
