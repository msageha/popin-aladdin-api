import { useCallback, useEffect, useRef, useState } from "react";

interface RequestState<T> {
  data: T | undefined;
  error: string | null;
  pending: boolean;
}

/**
 * API への 1 種類のリクエストの結果・失敗・送信中かを持つ。
 *
 * 結果は、最後に送ったリクエストのものだけを画面に出す (先に送ったリクエストの応答が後から届いても上書きしない)。
 * 最後に送ったリクエストが失敗したら前の結果を消し、古い結果を今の結果と取り違えないようにする。
 * 先に送ったリクエストの失敗は、照会では古いので出さない。個別の操作 (`operations: true`) では、
 * どの操作も実行されるので、次にリクエストを送るまで出し続ける (後の成功で消さない)。
 * 送信中も次のリクエストを送れるので、2 回送ると困る操作では、呼び出し側で `pending` の間はボタンを無効にする。
 * `run` は、送ったリクエストが成功したときに true を返す。
 */
export function useRequest<T>({
  operations = false,
}: {
  operations?: boolean;
} = {}): RequestState<T> & {
  run: (send: (signal: AbortSignal) => Promise<T>) => Promise<boolean>;
} {
  const [state, setState] = useState<RequestState<T>>({
    data: undefined,
    error: null,
    pending: false,
  });
  const latest = useRef(0);
  const inFlight = useRef(0);
  const controller = useRef(new AbortController());

  useEffect(() => {
    // StrictMode の開発時の再マウントでも使えるよう、マウントのたびに作り直す。
    controller.current = new AbortController();
    return () => controller.current.abort();
  }, []);

  const run = useCallback(
    async (send: (signal: AbortSignal) => Promise<T>) => {
      latest.current += 1;
      inFlight.current += 1;
      const id = latest.current;
      const { signal } = controller.current;
      setState((previous) => ({ ...previous, error: null, pending: true }));
      let succeeded = false;
      let outcome: { data: T } | { error: string };
      try {
        outcome = { data: await send(signal) };
        succeeded = true;
      } catch (cause) {
        outcome = { error: cause instanceof Error ? cause.message : String(cause) };
      }
      inFlight.current -= 1;
      if (!signal.aborted) {
        const isLatest = id === latest.current;
        const pending = inFlight.current > 0;
        setState((previous) => {
          if ("data" in outcome) {
            return isLatest
              ? { ...previous, data: outcome.data, pending }
              : { ...previous, pending };
          }
          if (isLatest) {
            return { data: undefined, error: outcome.error, pending };
          }
          return { ...previous, error: operations ? outcome.error : previous.error, pending };
        });
      }
      return succeeded;
    },
    [operations],
  );

  return { ...state, run };
}
