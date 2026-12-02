import { randomInt } from 'node:crypto';

/** Elige `n` elementos distintos de `arr` con Fisher-Yates parcial y aleatoriedad criptográfica. */
export function elegir<T>(arr: readonly T[], n: number): T[] {
  if (n > arr.length) throw new Error('No hay suficientes elementos para elegir');
  const a = arr.slice();
  for (let i = 0; i < n; i++) {
    const j = randomInt(i, a.length); // [i, length)
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}
