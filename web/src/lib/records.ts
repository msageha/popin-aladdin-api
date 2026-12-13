/** `key` が `record` のキーか。select の値など、文字列で受けた値を record のキーの型に絞る。 */
export function isKeyOf<T extends string>(record: Record<T, unknown>, key: string): key is T {
  return Object.hasOwn(record, key);
}

/** `Object.entries` と同じ順の組を、キーを record のキーの型にして返す。 */
export function entriesOf<T extends string, V>(record: Record<T, V>): [T, V][] {
  return Object.entries<V>(record).filter((entry): entry is [T, V] => isKeyOf(record, entry[0]));
}
