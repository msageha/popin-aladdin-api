import {
  BedDouble,
  Flame,
  Leaf,
  Lightbulb,
  LightbulbOff,
  type LucideIcon,
  Moon,
  RefreshCw,
  Snowflake,
  Sparkles,
  Sun,
  SunDim,
} from "lucide-react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf } from "@/lib/records";

type LightGroup = "power" | "brightness" | "color" | "mode";

const LIGHT_BUTTONS: Record<
  Schemas["LightButton"],
  { label: string; group: LightGroup; icon: LucideIcon }
> = {
  on: { label: "点ける", group: "power", icon: Lightbulb },
  off: { label: "消す", group: "power", icon: LightbulbOff },
  darker: { label: "暗く", group: "brightness", icon: SunDim },
  brighter: { label: "明るく", group: "brightness", icon: Sun },
  warmer: { label: "暖かい色", group: "color", icon: Flame },
  cooler: { label: "白い色", group: "color", icon: Snowflake },
  full: { label: "全灯", group: "mode", icon: Sparkles },
  night: { label: "常夜灯", group: "mode", icon: Moon },
  eco: { label: "エコ", group: "mode", icon: Leaf },
  sleep: { label: "おやすみ", group: "mode", icon: BedDouble },
  switch: { label: "切り替え", group: "mode", icon: RefreshCw },
};

const GROUP_LABEL: Record<Exclude<LightGroup, "power">, string> = {
  brightness: "明るさ",
  color: "光の色",
  mode: "モード",
};

export function LightPanel() {
  const request = useRequest<unknown>({ operations: true });
  const [notice, flash] = useFlash();
  const buttons = entriesOf(LIGHT_BUTTONS);

  const press = async (button: Schemas["LightButton"]) => {
    const sent = await request.run(() =>
      inOrder(() => unwrap(api.POST("/api/light", { body: { button } }))),
    );
    flash(sent ? `「${LIGHT_BUTTONS[button].label}」を送りました` : null);
  };

  return (
    <Panel title="ライト" icon={Lightbulb} error={request.error} notice={notice}>
      <div className="grid grid-cols-2 gap-3">
        {buttons
          .filter(([, { group }]) => group === "power")
          .map(([button, { label, icon }]) => (
            <Button
              key={button}
              variant={button === "on" ? "primary" : "default"}
              icon={icon}
              shape="large"
              onClick={() => void press(button)}
            >
              {label}
            </Button>
          ))}
      </div>
      {entriesOf(GROUP_LABEL).map(([group, groupLabel]) => (
        <div key={group} className="flex flex-col gap-2">
          <h3 className="font-medium text-neutral-600 dark:text-neutral-400">{groupLabel}</h3>
          <div
            className={`grid gap-2 ${group === "mode" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2"}`}
          >
            {buttons
              .filter(([, light]) => light.group === group)
              .map(([button, { label, icon }]) => (
                <Button key={button} icon={icon} shape="compact" onClick={() => void press(button)}>
                  {label}
                </Button>
              ))}
          </div>
        </div>
      ))}
    </Panel>
  );
}
