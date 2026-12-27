import { describe, expect, it } from 'vitest';
import { getBodyFormulaMismatches, recalculateBodyText } from '../src/table/recalculate.js';

/** PMD-Tools#22's own reported fixture: voltage changed, current/power now stale. */
const VOLTAGE_TABLE = `::: table
:: column {name=voltage type=number decimals=2 unit=V}
:: column {name=resistance type=number decimals=2 unit=Ohm}
:: column {name=current type=number decimals=3 unit=A is="voltage / resistance"}
:: column {name=power type=number decimals=3 unit=W is="voltage * voltage / resistance"}

| Voltage (V) | Resistance (Ohm) | Current (A) | Power (W) |
|:--|--:|--:|--:|
| 24.00 | 100.00 | 0.120 | 1.440 |
| 5.00 | 220.00 | 0.023 | 0.114 |
:::
`;

describe('getBodyFormulaMismatches / recalculateBodyText (PMD-Tools#22)', () => {
  it('finds the real mismatches from #22\'s own reported fixture (voltage edited, current/power now wrong)', () => {
    const mismatches = getBodyFormulaMismatches(VOLTAGE_TABLE);
    expect(mismatches).toHaveLength(2);
    expect(mismatches.map((m) => m.error.colName)).toEqual(['current', 'power']);
    expect(mismatches.every((m) => m.error.rowIdx === 0)).toBe(true);
  });

  it('recalculates to the exact values #22 itself states as the expected result', () => {
    const result = recalculateBodyText(VOLTAGE_TABLE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toContain('| 24.00 | 100.00 | 0.240 | 5.760 |');
    // The second (unaffected) row must be untouched.
    expect(result.value).toContain('| 5.00 | 220.00 | 0.023 | 0.114 |');
    expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
  });

  it('a document with no table at all has no mismatches and recalculateBodyText returns it unchanged', () => {
    const body = '# Just a heading\n\nSome plain text.\n';
    expect(getBodyFormulaMismatches(body)).toHaveLength(0);
    const result = recalculateBodyText(body);
    expect(result).toEqual({ ok: true, value: body });
  });

  it('a table with every value already correct has no mismatches and is returned unchanged', () => {
    const body = '::: table\n:: column {name=a type=number decimals=0}\n:: column {name=b type=number decimals=0 is="a + 1"}\n\n| A | B |\n|--:|--:|\n| 1 | 2 |\n:::\n';
    expect(getBodyFormulaMismatches(body)).toHaveLength(0);
    const result = recalculateBodyText(body);
    expect(result).toEqual({ ok: true, value: body });
  });

  it('preserves a row\'s own {#id .class} attributes after rewriting its cell', () => {
    const body = '::: table\n:: column {name=a type=number decimals=2}\n:: column {name=b type=number decimals=2 is="a * 2"}\n\n| A | B |\n|--:|--:|\n| 5.00 | 9.00 | {#row1 .flag}\n:::\n';
    const result = recalculateBodyText(body);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toContain('{#row1 .flag}');
    expect(result.value).toContain('| 5.00 | 10.00 |');
    expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
  });

  it('a chain of formulas depending on each other\'s cells (line total -> subtotal -> tax) all settle in one recalculate call', () => {
    // qty * price changed from 2 -> 3, but subtotal and tax were never
    // re-entered, so they're both still stale relative to each other.
    const body = [
      '::: table',
      ':: column {name=qty type=number decimals=0}',
      ':: column {name=price type=number decimals=2}',
      ':: column {name=linetotal type=number decimals=2 is="qty * price"}',
      ':: column {name=subtotal type=number decimals=2 is="linetotal"}',
      ':: column {name=tax type=number decimals=2 is="subtotal * 0.10"}',
      '',
      '| Qty | Price | Line total | Subtotal | Tax |',
      '|--:|--:|--:|--:|--:|',
      '| 3 | 10.00 | 20.00 | 20.00 | 2.00 |',
      ':::',
      '',
    ].join('\n');

    // Sanity: before recalculating, only the first-level mismatch
    // (line total, which reads qty/price directly) is visible --
    // subtotal and tax still "match" their own stale input.
    const before = getBodyFormulaMismatches(body);
    expect(before.map((m) => m.error.colName)).toEqual(['linetotal']);

    const result = recalculateBodyText(body);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toContain('| 3 | 10.00 | 30.00 | 30.00 | 3.00 |');
    expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
  });

  it('formulas that refer to each other in a circle stop with an error and change nothing', () => {
    const body = [
      '::: table',
      ':: column {name=a type=number decimals=2 is="b + 1"}',
      ':: column {name=b type=number decimals=2 is="a + 1"}',
      '',
      '| A | B |',
      '|--:|--:|',
      '| 1.00 | 1.00 |',
      ':::',
      '',
    ].join('\n');

    const result = recalculateBodyText(body);
    expect(result).toEqual({ ok: false, error: { code: 'circular-formula', message: expect.any(String) } });
  });

  it('fixes two separate ::: table blocks in one body independently, leaving the text between and around them untouched', () => {
    const body = [
      '# Report',
      '',
      'Some text before.',
      '',
      '::: table',
      ':: column {name=a type=number decimals=2}',
      ':: column {name=b type=number decimals=2 is="a * 2"}',
      '',
      '| A | B |',
      '|--:|--:|',
      '| 5.00 | 9.00 |',
      ':::',
      '',
      'More text between tables.',
      '',
      '::: table',
      ':: column {name=x type=number decimals=1}',
      ':: column {name=y type=number decimals=1 is="x + 1"}',
      '',
      '| X | Y |',
      '|--:|--:|',
      '| 2.0 | 2.0 |',
      ':::',
      '',
      'Trailing text.',
      '',
    ].join('\n');

    const mismatches = getBodyFormulaMismatches(body);
    expect(mismatches.map((m) => m.blockIndex)).toEqual([0, 1]);

    const result = recalculateBodyText(body);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toContain('| 5.00 | 10.00 |');
    expect(result.value).toContain('| 2.0 | 3.0 |');
    expect(result.value).toContain('Some text before.');
    expect(result.value).toContain('More text between tables.');
    expect(result.value).toContain('Trailing text.');
    expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
  });

  it('a cell that is empty when its formula genuinely has no value is left alone (not a real #22 case, but checkTableFormulas\' own "no value" wrong-value variant must not crash the rewrite)', () => {
    const body = '::: table\n:: column {name=a type=number decimals=0}\n:: column {name=b type=number decimals=0 is="a + 1"}\n\n| A | B |\n|--:|--:|\n|  | 5 |\n:::\n';
    expect(() => recalculateBodyText(body)).not.toThrow();
  });
});
