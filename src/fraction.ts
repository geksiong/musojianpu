/** Exact rational number `[numerator, denominator]`, always reduced with a positive denominator. */
export type Fraction = readonly [number, number];

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

export function frac(n: number, d = 1): Fraction {
  const g = gcd(n, d) || 1;
  return [n / g, d / g];
}
export const add = (a: Fraction, b: Fraction): Fraction => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
export const mul = (a: Fraction, b: Fraction): Fraction => frac(a[0] * b[0], a[1] * b[1]);
export const compare = (a: Fraction, b: Fraction): number => a[0] * b[1] - b[0] * a[1];
export const toNumber = (a: Fraction): number => a[0] / a[1];
