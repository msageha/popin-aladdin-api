import { useEffect, useState } from "react";

/**
 * React が動き出したか。サーバーで作った HTML は動き出す前から操作できる見た目なので、それまでの間の操作
 * (フォームを送るとブラウザが既定の送信でページを読み直し、入力が消える) を止めるのに使う。
 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}
