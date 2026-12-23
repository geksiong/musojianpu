const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));
export function frac(n, d = 1) {
    const g = gcd(n, d) || 1;
    return [n / g, d / g];
}
export const add = (a, b) => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
export const mul = (a, b) => frac(a[0] * b[0], a[1] * b[1]);
export const compare = (a, b) => a[0] * b[1] - b[0] * a[1];
export const toNumber = (a) => a[0] / a[1];
//# sourceMappingURL=fraction.js.map