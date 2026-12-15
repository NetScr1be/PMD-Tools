/**
 * @module @pmd-tools/core/formula/rational
 *
 * Exact-fraction arithmetic for PMD 0.1 table formulas (`SPEC.md` §3.5):
 * "every value is a fraction, so `1 / 3 * 3` is exactly 1 ... written in
 * lowest terms, the numerator and the denominator of every value are
 * below 10^18, the values in the middle of a formula included."
 */

/** The spec's exact bound: numerator and denominator both strictly below 10^18, at every step. */
const BOUND = 10n ** 18n;

export interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

export type RationalResult = { readonly ok: true; readonly value: Rational } | { readonly ok: false };

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x === 0n ? 1n : x;
}

function inBounds(r: Rational): boolean {
  const n = r.num < 0n ? -r.num : r.num;
  return n < BOUND && r.den < BOUND;
}

/**
 * Reduces a numerator/denominator pair to lowest terms with a positive
 * denominator, failing if either exceeds the spec's bound afterward.
 */
export function makeRational(num: bigint, den: bigint): RationalResult {
  if (den === 0n) {
    return { ok: false };
  }
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcd(n, d);
  const reduced: Rational = { num: n / g, den: d / g };
  return inBounds(reduced) ? { ok: true, value: reduced } : { ok: false };
}

export function fromInteger(value: bigint): RationalResult {
  return makeRational(value, 1n);
}

/**
 * Parses a formula-grammar number literal (`digits ["." digits]`, no sign --
 * negation is a separate grammar production) into a Rational.
 */
export function parseNumberLiteral(text: string): RationalResult {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    return { ok: false };
  }
  const intPart = match[1] ?? '0';
  const fracPart = match[2] ?? '';
  const den = 10n ** BigInt(fracPart.length);
  const num = BigInt(intPart + fracPart);
  return makeRational(num, den);
}

export function add(a: Rational, b: Rational): RationalResult {
  return makeRational(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subtract(a: Rational, b: Rational): RationalResult {
  return makeRational(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function multiply(a: Rational, b: Rational): RationalResult {
  return makeRational(a.num * b.num, a.den * b.den);
}

/** Division by zero is not an error here -- SPEC.md §3.5: "neither has [a value] one that divides by zero" (no value). */
export function divide(a: Rational, b: Rational): RationalResult {
  if (b.num === 0n) {
    return { ok: false };
  }
  return makeRational(a.num * b.den, a.den * b.num);
}

export function negate(a: Rational): RationalResult {
  return makeRational(-a.num, a.den);
}

export function absolute(a: Rational): RationalResult {
  return makeRational(a.num < 0n ? -a.num : a.num, a.den);
}

export function compare(a: Rational, b: Rational): number {
  const left = a.num * b.den;
  const right = b.num * a.den;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * Rounds to `decimals` digits, half away from zero (`SPEC.md` §3.5:
 * "A value exactly half way between two numbers goes to the one further
 * from zero, so 0.125 is 0.13 with two decimals and -0.125 is -0.13").
 * Returns the rounded value as a Rational with denominator 10^decimals,
 * failing if the rounded numerator/denominator would exceed the bound.
 */
export function roundHalfAwayFromZero(a: Rational, decimals: number): RationalResult {
  if (decimals < 0 || !Number.isInteger(decimals)) {
    return { ok: false };
  }
  const scale = 10n ** BigInt(decimals);
  // a.num/a.den * scale, rounded half-away-from-zero to an integer.
  const scaledNum = a.num * scale;
  const sign = scaledNum < 0n ? -1n : 1n;
  const absScaledNum = scaledNum < 0n ? -scaledNum : scaledNum;
  const absDen = a.den < 0n ? -a.den : a.den;
  const quotient = absScaledNum / absDen;
  const remainder = absScaledNum % absDen;
  // Half-away-from-zero: round up when remainder*2 >= den.
  const roundedAbs = remainder * 2n >= absDen ? quotient + 1n : quotient;
  const roundedNum = sign * roundedAbs;
  return makeRational(roundedNum, scale);
}

/**
 * Formats a Rational per `SPEC.md` §3.5's number-cell literal rules at a
 * fixed `decimals`: no `+`, no leading zero unless the only digit, a
 * leading `-` only when negative, and exactly `decimals` digits after the
 * point (omitted entirely when `decimals` is 0).
 */
export function formatFixed(a: Rational, decimals: number): string | null {
  const rounded = roundHalfAwayFromZero(a, decimals);
  if (!rounded.ok) {
    return null;
  }
  const scale = 10n ** BigInt(decimals);
  // roundHalfAwayFromZero reduces to lowest terms, so its denominator is a
  // divisor of `scale`, not necessarily `scale` itself (e.g. 54/1, not
  // 5400/100) -- rescale back up before reading off the fixed-point digits.
  const multiplier = scale / rounded.value.den;
  const value = rounded.value.num * multiplier;
  const negative = value < 0n;
  const absValue = negative ? -value : value;
  const intPart = absValue / scale;
  const fracPart = absValue % scale;
  const sign = negative && (intPart !== 0n || fracPart !== 0n) ? '-' : '';
  if (decimals === 0) {
    return `${sign}${intPart.toString()}`;
  }
  return `${sign}${intPart.toString()}.${fracPart.toString().padStart(decimals, '0')}`;
}
