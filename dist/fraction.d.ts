/** Exact rational number `[numerator, denominator]`, always reduced with a positive denominator. */
export type Fraction = readonly [number, number];
export declare function frac(n: number, d?: number): Fraction;
export declare const add: (a: Fraction, b: Fraction) => Fraction;
export declare const mul: (a: Fraction, b: Fraction) => Fraction;
export declare const compare: (a: Fraction, b: Fraction) => number;
export declare const toNumber: (a: Fraction) => number;
