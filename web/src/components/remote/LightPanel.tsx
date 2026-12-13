import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf } from "@/lib/records";

const LIGHT_BUTTON_LABEL: Record<Schemas["LightButton"], string> = {
  on: "点灯",
  off: "消灯",
  switch: "切り替え",
  brighter: "明るく",
  darker: "暗く",
  cooler: "白っぽく",
  warmer: "暖かく",
  full: "全光",
  night: "常夜灯",
  eco: "エコ",
  sleep: "おやすみ",
};

export function LightPanel() {
  const request = useRequest<unknown>({ operations: true });

  return (
    <Panel title="ライト" error={request.error}>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {entriesOf(LIGHT_BUTTON_LABEL).map(([button, label]) => (
          <Button
            key={button}
            onClick={() =>
              request.run(() => inOrder(() => unwrap(api.POST("/api/light", { body: { button } }))))
            }
          >
            {label}
          </Button>
        ))}
      </div>
    </Panel>
  );
}
