import { api, unwrap } from "@/api/client";
import { AppInfoPanel } from "@/components/device/AppInfoPanel";
import { DiscoverPanel } from "@/components/device/DiscoverPanel";
import { MaintenancePanel } from "@/components/device/MaintenancePanel";
import { QueryPanel } from "@/components/device/QueryPanel";
import { SoapPanel } from "@/components/device/SoapPanel";
import { useHydrated } from "@/hooks/useHydrated";

const QUERIES = [
  {
    title: "このサーバーの状態",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/health", { signal })),
  },
  {
    title: "機器の情報 (UPnP)",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/info", { signal })),
  },
  {
    title: "機種・OS・ストレージ",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/remote/version", { signal })),
  },
  {
    title: "前面のアプリ",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/remote/device", { signal })),
  },
  {
    title: "フォトメモリー",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/remote/album", { signal })),
  },
  {
    title: "再生の状態 (AVTransport)",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/transport", { signal })),
  },
  {
    title: "音量",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/volume", { signal })),
  },
  {
    title: "ミュート",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/mute", { signal })),
  },
  {
    title: "再生位置",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/position", { signal })),
  },
  {
    title: "読み込んでいるメディア",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/media", { signal })),
  },
  {
    title: "再生できる形式 (protocolInfo)",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/protocol-info", { signal })),
  },
  {
    title: "API が受け付けるボタン名",
    load: (signal: AbortSignal) => unwrap(api.GET("/api/remote/buttons", { signal })),
  },
];

export function DevicePage() {
  // React が動き出すまでは操作させない (その間にフォームを送ると、ページが読み直されて入力が消える)。
  const hydrated = useHydrated();
  return (
    <div className="flex flex-col gap-6" inert={!hydrated}>
      <p className="rounded-2xl bg-blue-50 p-4 text-blue-900 dark:bg-blue-950 dark:text-blue-100">
        つながり具合の確認や、くわしい情報を見るための画面です。ふだんの操作は「リモコン」の画面で行えます。
      </p>
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <MaintenancePanel />
          {QUERIES.map(({ title, load }) => (
            <QueryPanel key={title} title={title} load={load} />
          ))}
        </div>
        <div className="flex flex-col gap-4">
          <AppInfoPanel />
          <DiscoverPanel />
          <SoapPanel />
        </div>
      </div>
    </div>
  );
}
