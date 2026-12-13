import { api, unwrap } from "@/api/client";
import { AppInfoPanel } from "@/components/device/AppInfoPanel";
import { DiscoverPanel } from "@/components/device/DiscoverPanel";
import { MaintenancePanel } from "@/components/device/MaintenancePanel";
import { QueryPanel } from "@/components/device/QueryPanel";
import { SoapPanel } from "@/components/device/SoapPanel";

const QUERIES = [
  {
    title: "API サーバー",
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
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-4">
        {QUERIES.map(({ title, load }) => (
          <QueryPanel key={title} title={title} load={load} />
        ))}
      </div>
      <div className="flex flex-col gap-4">
        <MaintenancePanel />
        <AppInfoPanel />
        <DiscoverPanel />
        <SoapPanel />
      </div>
    </div>
  );
}
