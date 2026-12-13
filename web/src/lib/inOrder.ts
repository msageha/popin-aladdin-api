let last: Promise<unknown> = Promise.resolve();

/**
 * デバイスを操作するリクエストを、画面で操作した順に 1 つずつ送る。
 *
 * 「下」→「決定」→ 文字入力のように順で結果が変わるので、前の操作の応答を待ってから次を送る
 * (API はリクエストを受け付けた順に処理するが、ブラウザは並行して送ったリクエストの到着順を保証しない)。
 * 前の操作が失敗しても、次の操作は送る。
 */
export function inOrder<T>(send: () => Promise<T>): Promise<T> {
  const result = last.then(send, send);
  last = result.catch(() => undefined);
  return result;
}
