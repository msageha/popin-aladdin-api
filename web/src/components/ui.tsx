import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";

export function Panel({
  title,
  error,
  actions,
  children,
}: {
  title: string;
  error?: string | null;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {actions}
      </header>
      {children}
      {error ? (
        <p role="alert" className="text-red-700 text-sm dark:text-red-400">
          {error}
        </p>
      ) : null}
    </section>
  );
}

const VARIANT_CLASS = {
  default:
    "border-neutral-300 bg-neutral-50 hover:bg-neutral-100 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:bg-neutral-700",
  primary: "border-blue-700 bg-blue-600 text-white hover:bg-blue-700",
  danger: "border-red-700 bg-red-600 text-white hover:bg-red-700",
} as const;

export function Button({
  variant = "default",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT_CLASS }) {
  return (
    <button
      type={type}
      className={`whitespace-nowrap rounded-md border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASS[variant]} ${className}`}
      {...props}
    />
  );
}

export const INPUT_CLASS =
  "w-full rounded-md border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800";

function formatValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value === "object") {
    return JSON.stringify(value, null, 2);
  }
  return String(value);
}

/** API が返したオブジェクトの項目を、名前と値の表で見せる。入れ子の値は JSON で見せる。 */
export function ResultTable({ value }: { value: object }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {Object.entries(value).map(([key, item]) => (
        <div key={key} className="contents">
          <dt className="text-neutral-500 dark:text-neutral-400">{key}</dt>
          <dd className="whitespace-pre-wrap break-all font-mono">{formatValue(item)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * 取り消せない操作の前に、何が起きるかを見せて確かめる。`open` の間はモーダルで開き、Esc か「やめる」で `onCancel` を呼ぶ。
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
    } else {
      dialog.current?.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={onCancel}
      className="m-auto max-w-sm rounded-lg border border-neutral-300 bg-white p-4 text-neutral-900 backdrop:bg-black/40 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <h2 id={titleId} className="mb-2 font-semibold">
        {title}
      </h2>
      <div className="mb-4 text-sm">{children}</div>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>やめる</Button>
        <Button variant="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
