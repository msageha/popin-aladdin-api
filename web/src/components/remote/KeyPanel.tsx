import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gamepad2,
  House,
  type LucideIcon,
  Menu,
  Undo2,
} from "lucide-react";

import { api, type Schemas, unwrap } from "@/api/client";
import { Button, Disclosure, Panel } from "@/components/ui";
import { useFlash } from "@/hooks/useFlash";
import { useRequest } from "@/hooks/useRequest";
import { inOrder } from "@/lib/inOrder";
import { entriesOf } from "@/lib/records";

/** dpad は十字キー、main と apps はいつも見せるボタン、more は「そのほかのボタン」に畳むボタン。 */
type KeyGroup = "dpad" | "main" | "apps" | "more";

const KEYS: Record<Schemas["ProjectorKey"], { label: string; group: KeyGroup; icon?: LucideIcon }> =
  {
    up: { label: "上", group: "dpad", icon: ChevronUp },
    left: { label: "左", group: "dpad", icon: ChevronLeft },
    ok: { label: "決定", group: "dpad" },
    right: { label: "右", group: "dpad", icon: ChevronRight },
    down: { label: "下", group: "dpad", icon: ChevronDown },
    back: { label: "戻る", group: "main", icon: Undo2 },
    home: { label: "ホーム", group: "main", icon: House },
    menu: { label: "メニュー", group: "main", icon: Menu },
    youtube: { label: "YouTube", group: "apps" },
    netflix: { label: "Netflix", group: "apps" },
    prime_video: { label: "Prime Video", group: "apps" },
    vol_down: { label: "音量を下げる", group: "more" },
    vol_up: { label: "音量を上げる", group: "more" },
    focus_minus: { label: "ピント −", group: "more" },
    focus_plus: { label: "ピント ＋", group: "more" },
    power: { label: "電源メニュー", group: "more" },
    settings: { label: "設定", group: "more" },
    home_long: { label: "ホームを長押し", group: "more" },
    menu_long: { label: "メニューを長押し", group: "more" },
    custom: { label: "カスタム", group: "more" },
    custom_long: { label: "カスタムを長押し", group: "more" },
  };

// 十字キーは、丸い台の上に十字に並べる。
const DPAD_POSITION: Partial<Record<Schemas["ProjectorKey"], string>> = {
  up: "col-start-2 row-start-1",
  left: "col-start-1 row-start-2",
  ok: "col-start-2 row-start-2",
  right: "col-start-3 row-start-2",
  down: "col-start-2 row-start-3",
};

const VOLUME_KEYS: ReadonlySet<Schemas["ProjectorKey"]> = new Set(["vol_up", "vol_down"]);

/** `onVolumeChanged` は、音量キーを送った後に呼ぶ (音量の表示を取得し直すため)。 */
export function KeyPanel({ onVolumeChanged }: { onVolumeChanged: () => void }) {
  // キーは続けて押せるようにし、送信中も無効にしない (2 回押すのは 2 回操作したいとき)。
  const request = useRequest<unknown>({ operations: true });
  const [notice, flash] = useFlash();
  const keys = entriesOf(KEYS);
  const inGroup = (group: KeyGroup) => keys.filter(([, key]) => key.group === group);

  const press = async (button: Schemas["ProjectorKey"]) => {
    const { label } = KEYS[button];
    const sent = await request.run(() =>
      inOrder(async () => {
        try {
          return await unwrap(api.POST("/api/key", { body: { button } }));
        } catch (cause) {
          // 続けて押したときに、どのキーを送れなかったかを伝える。
          const message = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`「${label}」を送れませんでした: ${message}`, { cause });
        }
      }),
    );
    flash(sent ? `「${label}」を送りました` : null);
    if (VOLUME_KEYS.has(button)) {
      onVolumeChanged();
    }
  };

  return (
    <Panel title="リモコン" icon={Gamepad2} error={request.error} notice={notice}>
      {/* 台は画面の幅に合わせて縮み、ボタンは格子の区画に対する割合で大きさを決める (文字を大きくしてもはみ出さない)。 */}
      <div className="mx-auto grid aspect-square w-full max-w-64 grid-cols-3 grid-rows-3 place-items-center rounded-full bg-neutral-100 p-3 dark:bg-neutral-800">
        {inGroup("dpad").map(([button, { label, icon }]) =>
          icon ? (
            <Button
              key={button}
              variant="raised"
              shape="circle"
              icon={icon}
              aria-label={label}
              title={label}
              className={`size-[85%] [&_svg]:size-8 ${DPAD_POSITION[button] ?? ""}`}
              onClick={() => void press(button)}
            />
          ) : (
            <Button
              key={button}
              variant="primary"
              shape="circle"
              className={`size-full text-lg ${DPAD_POSITION[button] ?? ""}`}
              onClick={() => void press(button)}
            >
              {label}
            </Button>
          ),
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {inGroup("main").map(([button, { label, icon }]) => (
          <Button key={button} icon={icon} shape="compact" onClick={() => void press(button)}>
            {label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {inGroup("apps").map(([button, { label }]) => (
          <Button key={button} shape="compact" onClick={() => void press(button)}>
            {label}
          </Button>
        ))}
      </div>
      <Disclosure label="そのほかのボタン">
        <div className="grid grid-cols-2 gap-2">
          {inGroup("more").map(([button, { label }]) => (
            <Button key={button} shape="compact" onClick={() => void press(button)}>
              {label}
            </Button>
          ))}
        </div>
      </Disclosure>
    </Panel>
  );
}
