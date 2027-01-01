/** Some things under a key of each, the keys in the order in which they first come. Nothing here reads a browser. */
export function byKey<T, K>(all: Iterable<T>, keyOf: (each: T) => K): ReadonlyMap<K, readonly T[]> {
  const groups = new Map<K, T[]>();
  for (const each of all) {
    const key = keyOf(each);
    const own = groups.get(key);
    if (own === undefined) {
      groups.set(key, [each]);
    } else {
      own.push(each);
    }
  }
  return groups;
}
