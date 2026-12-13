import { useCallback, useState } from "react";

import { ApiError } from "@/api/client";
import { useFlash } from "@/hooks/useFlash";

// ページ内のすべての操作が共有する送信の列。
// 前の操作の失敗は各 send が受け取るので、列そのものは失敗で終わらない。
let queue: Promise<unknown> = Promise.resolve();

function failureMessage(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  return cause instanceof ApiError && cause.status === undefined
    ? `${message}。操作が実行されたかは分からないので、状態を確かめてから操作し直してください`
    : message;
}

/**
 * デバイスを操作するリクエストを送り、失敗・送信中か・届いたことの短い知らせを持つ。状態を変えない照会には `useQuery` を使う。
 *
 * 操作は、ページ内のすべてのパネルを通して、画面で操作した順に 1 つずつ送る。「下」→「決定」→ 文字入力のように順で
 * 結果が変わるので、前の操作の応答を待ってから次を送る (API はリクエストを受け付けた順に処理するが、ブラウザは並行して
 * 送ったリクエストの到着順を保証しない)。前の操作が失敗しても、次の操作は送る。
 *
 * どの操作も実行されるので、失敗は、次にこのパネルから操作を送るまで出し続ける (後から届いた別の操作の成功では消さない)。
 * 成功したら `success` の文言 (結果から作る関数でもよい) を `notice` で知らせ、失敗したら知らせを消して、前の操作の成功と取り違えさせない。
 * 失敗の文言には操作の名前 `label` を前に付ける (同じパネルで続けて操作したときに、どの操作の失敗かを伝える)。
 * 送信中も次の操作を送れるので、2 回送ると困る操作では、呼び出し側で `pending` の間はボタンを無効にする。
 * `send` は、操作が成功したときに true を返す。
 */
export function useOperation() {
  const [error, setError] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [notice, flash] = useFlash();

  const send = useCallback(
    async <T>(
      call: () => Promise<T>,
      success?: string | ((result: T) => string),
      label?: string,
    ) => {
      setError(null);
      setInFlight((count) => count + 1);
      const result = queue.then(call);
      queue = result.catch(() => undefined);
      try {
        const value = await result;
        if (success !== undefined) {
          flash(typeof success === "string" ? success : success(value));
        }
        return true;
      } catch (cause) {
        const message = failureMessage(cause);
        setError(label === undefined ? message : `「${label}」: ${message}`);
        flash(null);
        return false;
      } finally {
        setInFlight((count) => count - 1);
      }
    },
    [flash],
  );

  return { error, pending: inFlight > 0, notice, send };
}

export type Operation = ReturnType<typeof useOperation>;

/** 送信の列が空になったら解決する。続けて操作したときに、最後の操作の後で状態を取り直すのに使う。 */
export async function operationsSettled(): Promise<void> {
  let current: Promise<unknown>;
  do {
    current = queue;
    // biome-ignore lint/performance/noAwaitInLoops: 待つ間に積まれた操作も待つので、次に待つ Promise は前の await の後でしか決まらない。
    await current;
  } while (current !== queue);
}
