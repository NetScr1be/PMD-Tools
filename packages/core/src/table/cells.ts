/**
 * @module @pmd-tools/core/table/cells
 *
 * Typed-cell literal validation for PMD 0.1 `table` directives
 * (`SPEC.md` §3.5), reproduced exactly:
 *
 * "the cell is empty, or it holds one number and nothing else, written
 * in the only way this section allows: `-` if the number is below
 * zero, the digits before the decimal point, and then, if `decimals`
 * is not 0, a point and exactly `decimals` digits. There is at least
 * one digit before the point, and no zero before it unless it is the
 * only digit. There is no `+`, no space, no separator between groups
 * of digits and no exponent. Zero has no `-`. The number has at most
 * 18 digits in all."
 */

import { isValidPmdDate } from '../parser/parse.js';

/**
 * Validates a table cell's raw text as a PMD 0.1 number literal for a
 * given `decimals` setting. An empty string is valid (empty cell).
 */
export function isValidNumberCell(text: string, decimals: number): boolean {
  if (text === '') return true;
  const re =
    decimals > 0
      ? new RegExp(`^(-?)(\\d+)\\.(\\d{${decimals}})$`)
      : /^(-?)(\d+)$/;
  const match = re.exec(text);
  if (!match) return false;
  const [, sign, intPart, fracPart = ''] = match;
  if (intPart!.length > 1 && intPart!.startsWith('0')) return false; // no leading zero unless the only digit
  const totalDigits = intPart!.length + fracPart.length;
  if (totalDigits > 18) return false;
  const isZero = BigInt(intPart!) === 0n && (fracPart === '' || BigInt(fracPart) === 0n);
  if (isZero && sign === '-') return false; // "Zero has no -"
  return true;
}

/** Validates a table cell's raw text as a date, reusing the same rule as the `date` meta key (SPEC.md §3.5). Empty is valid. */
export function isValidDateCell(text: string): boolean {
  return text === '' || isValidPmdDate(text);
}

/**
 * Parses a validated number-cell literal into a BigInt numerator over a
 * 10^decimals denominator. Caller must have already confirmed validity
 * with `isValidNumberCell`.
 */
export function parseNumberCellExact(text: string, decimals: number): { num: bigint; den: bigint } | null {
  if (text === '') return null;
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const [, sign, intPart, fracPart = ''] = match;
  const paddedFrac = fracPart.padEnd(decimals, '0');
  const den = 10n ** BigInt(decimals);
  const num = BigInt((sign ?? '') + intPart + paddedFrac);
  return { num, den };
}
