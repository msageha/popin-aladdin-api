import { useCallback, useEffect, useRef, useState } from "react";

interface QueryState<T> {
  data: T | undefined;
  error: string | null;
  pending: boolean;
}

/**
 * 状態を変えない照会の結果・失敗・送信中かを持つ。デバイスを操作するリクエストには `useOperation` を使う。
 *
 * 最後に送った照会の結果だけを見せる (先に送った照会の応答が後から届いても、成功・失敗とも捨てる)。
 * 最後に送った照会が失敗したら前の結果を消し、古い結果を今の結果と取り違えないようにする。
 * 照会は、画面を離れたら `signal` で打ち切る。
 * `run` は、その照会か、後から送った照会の結果を state に入れたら解決する (先に送った照会の応答を待たない)。
 */
export function useQuery<T>(): QueryState<T> & {
  run: (load: (signal: AbortSignal) => Promise<T>) => Promise<void>;
} {
  const [state, setState] = useState<QueryState<T>>({
    data: undefined,
    error: null,
    pending: false,
  });
  const latest = useRef(0);
  // 結果を画面に出すのを待っている run の解決。最後の照会が終わったときと画面を離れたときに、まとめて解決する。
  const waiting = useRef<(() => void)[]>([]);
  const controller = useRef(new AbortController());

  useEffect(() => {
    // StrictMode の開発時の再マウントでも使えるよう、マウントのたびに作り直す。
    controller.current = new AbortController();
    return () => {
      controller.current.abort();
      for (const resolve of waiting.current) {
        resolve();
      }
      waiting.current = [];
    };
  }, []);

  const run = useCallback((load: (signal: AbortSignal) => Promise<T>) => {
    const { signal } = controller.current;
    // 画面を離れた後に頼まれた照会 (操作の後の取り直しなど) は、見せる先が無いので送らない。
    if (signal.aborted) {
      return Promise.resolve();
    }
    latest.current += 1;
    const id = latest.current;
    const shown = new Promise<void>((resolve) => waiting.current.push(resolve));
    setState((previous) => ({ ...previous, error: null, pending: true }));
    void (async () => {
      let next: QueryState<T>;
      try {
        next = { data: await load(signal), error: null, pending: false };
      } catch (cause) {
        next = {
          data: undefined,
          error: cause instanceof Error ? cause.message : String(cause),
          pending: false,
        };
      }
      // 打ち切った照会の待機分は、画面を離れたときに解決済み。再マウント後の待機分には触れない。
      if (!signal.aborted && id === latest.current) {
        setState(next);
        for (const resolve of waiting.current) {
          resolve();
        }
        waiting.current = [];
      }
    })();
    return shown;
  }, []);

  return { ...state, run };
}
