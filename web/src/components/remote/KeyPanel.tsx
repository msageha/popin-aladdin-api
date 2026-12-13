import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Panel } from "@/components/ui";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf } from "@/lib/records";

type KeyGroup = "dpad" | "navigation" | "volume" | "focus" | "apps" | "other";

const KEYS: Record<Schemas["ProjectorKey"], { label: string; group: KeyGroup }> = {
  up: { label: "上", group: "dpad" },
  left: { label: "左", group: "dpad" },
  ok: { label: "決定", group: "dpad" },
  right: { label: "右", group: "dpad" },
  down: { label: "下", group: "dpad" },
  back: { label: "戻る", group: "navigation" },
  home: { label: "ホーム", group: "navigation" },
  menu: { label: "メニュー", group: "navigation" },
  home_long: { label: "ホーム (長押し)", group: "navigation" },
  menu_long: { label: "メニュー (長押し)", group: "navigation" },
  vol_down: { label: "音量 −", group: "volume" },
  vol_up: { label: "音量 ＋", group: "volume" },
  focus_minus: { label: "フォーカス −", group: "focus" },
  focus_plus: { label: "フォーカス ＋", group: "focus" },
  youtube: { label: "YouTube", group: "apps" },
  netflix: { label: "Netflix", group: "apps" },
  prime_video: { label: "Prime Video", group: "apps" },
  power: { label: "電源メニュー", group: "other" },
  settings: { label: "設定", group: "other" },
  custom: { label: "カスタム", group: "other" },
  custom_long: { label: "カスタム (長押し)", group: "other" },
};

// D-pad は十字に並べる。
const DPAD_POSITION: Partial<Record<Schemas["ProjectorKey"], string>> = {
  up: "col-start-2 row-start-1",
  left: "col-start-1 row-start-2",
  ok: "col-start-2 row-start-2",
  right: "col-start-3 row-start-2",
  down: "col-start-2 row-start-3",
};

const GROUP_ORDER: Exclude<KeyGroup, "dpad">[] = ["navigation", "volume", "focus", "apps", "other"];

const VOLUME_KEYS: ReadonlySet<Schemas["ProjectorKey"]> = new Set(["vol_up", "vol_down"]);

/** `onVolumeChanged` は、音量キーを送った後に呼ぶ (音量の表示を取得し直すため)。 */
export function KeyPanel({ onVolumeChanged }: { onVolumeChanged: () => void }) {
  // キーは続けて押せるようにし、送信中も無効にしない (2 回押すのは 2 回操作したいとき)。
  const request = useRequest<unknown>({ operations: true });
  const keys = entriesOf(KEYS);
  const press = async (button: Schemas["ProjectorKey"]) => {
    await request.run(() =>
      inOrder(async () => {
        try {
          return await unwrap(api.POST("/api/key", { body: { button } }));
        } catch (cause) {
          // 続けて押したときに、どのキーを送れなかったかを伝える。
          const message = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`「${KEYS[button].label}」を送れませんでした: ${message}`, { cause });
        }
      }),
    );
    if (VOLUME_KEYS.has(button)) {
      onVolumeChanged();
    }
  };

  return (
    <Panel title="リモコン" error={request.error}>
      <div className="mx-auto grid w-56 grid-cols-3 grid-rows-3 gap-2">
        {keys
          .filter(([, { group }]) => group === "dpad")
          .map(([button, { label }]) => (
            <Button
              key={button}
              className={`h-14 ${DPAD_POSITION[button] ?? ""}`}
              onClick={() => void press(button)}
            >
              {label}
            </Button>
          ))}
      </div>
      {GROUP_ORDER.map((group) => (
        <div key={group} className="flex flex-wrap gap-2">
          {keys
            .filter(([, key]) => key.group === group)
            .map(([button, { label }]) => (
              <Button key={button} onClick={() => void press(button)}>
                {label}
              </Button>
            ))}
        </div>
      ))}
    </Panel>
  );
}
