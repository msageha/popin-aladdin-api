import {
  getMuteApiMuteGet,
  getVolumeApiVolumeGet,
  healthApiHealthGet,
  infoApiInfoGet,
  mediaApiMediaGet,
  positionApiPositionGet,
  protocolInfoApiProtocolInfoGet,
  remoteAlbumApiRemoteAlbumGet,
  remoteButtonsApiRemoteButtonsGet,
  remoteDeviceApiRemoteDeviceGet,
  remoteVersionApiRemoteVersionGet,
  transportApiTransportGet,
} from "@/api/generated";
import { AppInfoPanel } from "@/components/device/AppInfoPanel";
import { DiscoverPanel } from "@/components/device/DiscoverPanel";
import { MaintenancePanel } from "@/components/device/MaintenancePanel";
import { QueryPanel } from "@/components/device/QueryPanel";
import { SoapPanel } from "@/components/device/SoapPanel";
import { useHydrated } from "@/hooks/useHydrated";

const QUERIES = [
  {
    title: "このサーバーの状態",
    load: (signal: AbortSignal) => healthApiHealthGet({ signal }),
  },
  {
    title: "機器の情報 (UPnP)",
    load: (signal: AbortSignal) => infoApiInfoGet({ signal }),
  },
  {
    title: "機種・OS・ストレージ",
    load: (signal: AbortSignal) => remoteVersionApiRemoteVersionGet({ signal }),
  },
  {
    title: "前面のアプリ",
    load: (signal: AbortSignal) => remoteDeviceApiRemoteDeviceGet({ signal }),
  },
  {
    title: "フォトメモリー",
    load: (signal: AbortSignal) => remoteAlbumApiRemoteAlbumGet({ signal }),
  },
  {
    title: "再生の状態 (AVTransport)",
    load: (signal: AbortSignal) => transportApiTransportGet({ signal }),
  },
  {
    title: "音量",
    load: (signal: AbortSignal) => getVolumeApiVolumeGet({ signal }),
  },
  {
    title: "ミュート",
    load: (signal: AbortSignal) => getMuteApiMuteGet({ signal }),
  },
  {
    title: "再生位置",
    load: (signal: AbortSignal) => positionApiPositionGet({ signal }),
  },
  {
    title: "読み込んでいるメディア",
    load: (signal: AbortSignal) => mediaApiMediaGet({ signal }),
  },
  {
    title: "再生できる形式 (protocolInfo)",
    load: (signal: AbortSignal) => protocolInfoApiProtocolInfoGet({ signal }),
  },
  {
    title: "API が受け付けるボタン名",
    load: (signal: AbortSignal) => remoteButtonsApiRemoteButtonsGet({ signal }),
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
