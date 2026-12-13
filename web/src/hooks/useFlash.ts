import { useCallback, useEffect, useRef, useState } from "react";

const SHOW_MS = 2500;

/**
 * 操作が届いたことを、数秒だけ見せる短い知らせ。
 * 見せている間に同じ知らせが続いたら回数を添え、文言を変えて読み上げにも届くようにする。
 * 操作が失敗したときは null を渡して消す (前の操作の成功を、今の結果と取り違えさせない)。
 */
export function useFlash(): [string | null, (message: string | null) => void] {
  const [shown, setShown] = useState<{ message: string; count: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const flash = useCallback((message: string | null) => {
    clearTimeout(timer.current);
    if (message === null) {
      setShown(null);
      return;
    }
    setShown((previous) => ({
      message,
      count: previous?.message === message ? previous.count + 1 : 1,
    }));
    timer.current = setTimeout(() => setShown(null), SHOW_MS);
  }, []);

  const text = shown && (shown.count > 1 ? `${shown.message} (${shown.count} 回)` : shown.message);
  return [text, flash];
}
