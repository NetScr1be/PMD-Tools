import { describe, expect, it } from 'vitest';
import { getBodyProblems, renderPmdBodyToHtml } from '../src/render/markdown.js';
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
    expect(mismatches.map((m) => m.colName)).toEqual(['current', 'power']);
    expect(mismatches.every((m) => m.rowIdx === 0)).toBe(true);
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

  it('recalculates a column formula on an unnamed column too (real bug: listFormulaCells skipped unnamed columns, so Recalculate never fixed them)', () => {
    const body = '::: table\n:: column {name=qty type=number decimals=0}\n:: column {type=number decimals=2 is="qty * 2"}\n\n| Qty | Double |\n|--:|--:|\n| 3 | 7.00 |\n:::\n';
    const mismatches = getBodyFormulaMismatches(body);
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]!.colName).toBeNull();

    const result = recalculateBodyText(body);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toContain('| 3 | 6.00 |');
    expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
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
    expect(before.map((m) => m.colName)).toEqual(['linetotal']);

    const result = recalculateBodyText(body);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toContain('| 3 | 10.00 | 30.00 | 30.00 | 3.00 |');
    expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
  });

  it('a later formula in a chain reads the earlier one\'s rounded (stored) value, not its unrounded intermediate result', () => {
    const body = [
      '::: table',
      ':: column {name=qty type=number}',
      ':: column {name=price type=number decimals=2}',
      ':: column {name=unit type=number decimals=2 is="price * 0.5"}',
      ':: column {name=total type=number decimals=2 is="qty * unit"}',
      '',
      '| Qty | Price | Half price | Total |',
      '|--:|--:|--:|--:|',
      '| 2 | 10.05 | 1.00 | 2.00 |',
      ':::',
      '',
    ].join('\n');

    const result = recalculateBodyText(body);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // unit = round(10.05 * 0.5, 2) = 5.03 (not the unrounded 5.025); total
    // reads that STORED 5.03, so total = round(2 * 5.03, 2) = 10.06, not
    // round(2 * 5.025, 2) = 10.05.
    expect(result.value).toContain('| 2 | 10.05 | 5.03 | 10.06 |');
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

  it('a cycle whose stored values already satisfy both formulas is not an error -- there is nothing to fix', () => {
    const body = [
      '::: table',
      ':: column {name=a type=number decimals=0 is="b"}',
      ':: column {name=b type=number decimals=0 is="a"}',
      '',
      '| A | B |',
      '|--:|--:|',
      '| 5 | 5 |',
      ':::',
      '',
    ].join('\n');

    expect(getBodyFormulaMismatches(body)).toHaveLength(0);
    const result = recalculateBodyText(body);
    expect(result).toEqual({ ok: true, value: body });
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

  describe('review: rewriting a row must not damage the rest of it', () => {
    it('keeps an escaped pipe in another cell intact and does not gain a cell', () => {
      const body = [
        '::: table',
        ':: column {name=label type=text}',
        ':: column {name=a type=number decimals=0}',
        ':: column {name=n type=number decimals=0 is="a + 2"}',
        '',
        '| Label | A | N |',
        '|--|--:|--:|',
        '| x \\| y | 2 | 3 |',
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toContain('| x \\| y | 2 | 4 |');
      expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
    });

    it('keeps a row attribute block with escaped quotes and a literal "}" byte for byte', () => {
      const attrs = '{.k #i note="say \\"hi\\" x" empty="" b="a}b"}';
      const body = [
        '::: table',
        ':: column {name=a type=number decimals=0}',
        ':: column {name=n type=number decimals=0 is="a + 2"}',
        '',
        '| A | N |',
        '|--:|--:|',
        `| 2 | 3 | ${attrs}`,
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toContain(`| 2 | 4 | ${attrs}`);
      expect(result.value).toContain(attrs);
    });

    it('keeps a row\'s own is="sum(above)" formula attribute quoted, and resolves the aggregate it names', () => {
      const body = [
        '::: table',
        ':: column {name=n type=number decimals=0}',
        '',
        '| N |',
        '|--:|',
        '| 2 |',
        '| 3 |',
        '| 0 | {is="sum(above)" for="n"}',
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toContain('| 5 | {is="sum(above)" for="n"}');
      expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
    });

    it('does not crash or corrupt a row with fewer physical cells than declared columns', () => {
      const body = [
        '::: table',
        ':: column {name=a type=number decimals=0}',
        ':: column {name=b type=number decimals=0}',
        ':: column {name=c type=number decimals=0 is="a + b"}',
        '',
        '| A | B | C |',
        '|--:|--:|--:|',
        '| 2 | 3 |',
        ':::',
        '',
      ].join('\n');

      expect(() => recalculateBodyText(body)).not.toThrow();
      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // The physically-missing third cell can't be spliced in -- left alone,
      // not corrupted (no stray extra pipe or garbled row).
      expect(result.value).toContain('| 2 | 3 |');
    });
  });

  describe('review: fenced code blocks are never mistaken for a real table directive', () => {
    it('ignores a stale ::: table example shown inside a fenced code block', () => {
      const body = [
        '# Doc',
        '',
        '```',
        '::: table',
        ':: column {name=a type=number decimals=0}',
        ':: column {name=b type=number decimals=0 is="a + 1"}',
        '',
        '| A | B |',
        '|--:|--:|',
        '| 1 | 9 |',
        ':::',
        '```',
        '',
        'Some real text after.',
        '',
      ].join('\n');

      expect(getBodyFormulaMismatches(body)).toHaveLength(0);
      expect(recalculateBodyText(body)).toEqual({ ok: true, value: body });
    });

    it('still fixes a real table that follows a fenced example of one', () => {
      const body = [
        '```',
        '::: table',
        ':: column {name=a type=number decimals=0}',
        ':: column {name=b type=number decimals=0 is="a + 1"}',
        '',
        '| A | B |',
        '|--:|--:|',
        '| 1 | 9 |',
        ':::',
        '```',
        '',
        '::: table',
        ':: column {name=x type=number decimals=0}',
        ':: column {name=y type=number decimals=0 is="x + 1"}',
        '',
        '| X | Y |',
        '|--:|--:|',
        '| 1 | 9 |',
        ':::',
        '',
      ].join('\n');

      const mismatches = getBodyFormulaMismatches(body);
      expect(mismatches).toHaveLength(1);
      expect(mismatches[0]!.colName).toBe('y');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toContain('| 1 | 9 |'); // the fenced example, untouched
      expect(result.value).toContain('| 1 | 2 |'); // the real table, fixed
    });
  });

  describe('review: a real circular formula writes no value and reports the error, instead of growing forever', () => {
    it('a="b*10", b="a*10" with decimals=2 does not write an astronomically large number', () => {
      const body = [
        '::: table',
        ':: column {name=a type=number decimals=2 is="b * 10"}',
        ':: column {name=b type=number decimals=2 is="a * 10"}',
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

    it('a self-referential formula ("a" is="a * 2") does not empty the cell', () => {
      const body = [
        '::: table',
        ':: column {name=a type=number decimals=0 is="a * 2"}',
        '',
        '| A |',
        '|--:|',
        '| 1 |',
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result).toEqual({ ok: false, error: { code: 'circular-formula', message: expect.any(String) } });
    });
  });

  describe('review: no pass cap on real (acyclic) dependency chains', () => {
    it('resolves a 70-deep chain of column formulas in one call', () => {
      const depth = 70;
      const columns = [':: column {name=b0 type=number decimals=0}'];
      for (let i = 1; i < depth; i += 1) {
        columns.push(`:: column {name=b${i} type=number decimals=0 is="b${i - 1} + 1"}`);
      }
      const headerCells = Array.from({ length: depth }, (_, i) => `B${i}`).join(' | ');
      const delimiterCells = Array.from({ length: depth }, () => '--:').join('|');
      // b0 = 1 (raw, correct); every other cell is stale (stored as 0).
      const rowCells = ['1', ...Array.from({ length: depth - 1 }, () => '0')].join(' | ');

      const body = [
        '::: table',
        ...columns,
        '',
        `| ${headerCells} |`,
        `|${delimiterCells}|`,
        `| ${rowCells} |`,
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const expectedCells = Array.from({ length: depth }, (_, i) => String(1 + i)).join(' | ');
      expect(result.value).toContain(`| ${expectedCells} |`);
      expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
    });

    it('resolves a named-row dependency chain (name@row) correctly', () => {
      const body = [
        '::: table',
        ':: column {name=n type=number decimals=0}',
        '',
        '| N |',
        '|--:|',
        '| 10 | {name=first}',
        '| 0 | {is="n@first + 1" for="n"}',
        '| 0 | {is="n@first + 2" for="n"}',
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toContain('| 11 | {is="n@first + 1" for="n"}');
      expect(result.value).toContain('| 12 | {is="n@first + 2" for="n"}');
    });
  });

  describe('review: a header row made only of single dashes is not mistaken for the delimiter row', () => {
    it('leaves the real delimiter row untouched and fixes only the real body row', () => {
      const body = [
        '::: table',
        ':: column {name=a type=number decimals=0}',
        ':: column {name=b type=number decimals=0 is="a + 1"}',
        '',
        '| - | - |',
        '| A | B |',
        '|--:|--:|',
        '| 1 | 9 |',
        ':::',
        '',
      ].join('\n');

      const result = recalculateBodyText(body);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toContain('|--:|--:|');
      expect(result.value).toContain('| 1 | 2 |');
      expect(getBodyFormulaMismatches(result.value)).toHaveLength(0);
    });
  });
});

describe('#22 follow-up: rows and columns that do not line up', () => {
  const invoice = (total: string): string =>
    [
      '::: table',
      ':: column {name=item}',
      ':: column {name=qty type=number}',
      ':: column {name=price type=number decimals=2}',
      ':: column {name=half type=number decimals=2 is="price / 2"}',
      ':: column {name=net type=number decimals=2 is="qty * price"}',
      '',
      '| Item | Qty | Price | Half | Net |',
      '|:--|--:|--:|--:|--:|',
      '| Paper | 2 | 4.00 | 2.00 | 8.00 |',
      '| Toner | 4 | 5.00 | 2.50 | 20.00 |',
      total,
      ':::',
      '',
    ].join('\n');
  const table = (columns: string[], ...rest: string[]): string => ['::: table', ...columns, '', ...rest, ':::', ''].join('\n');
  const untouched = (body: string): void => {
    expect(getBodyFormulaMismatches(body)).toEqual([]);
    expect(recalculateBodyText(body)).toEqual({ ok: true, value: body });
  };

  it('names the row with a missing cell, and nothing else, and offers no recalculation', () => {
    const body = invoice('| Total | 6 | 15.00 | 26.00 | {name=total is="sum(above)" for=net}');
    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('bad-table: Row 3 (&quot;Total&quot;) has 4 cells, but the table has 5 columns.');
    expect(html).not.toContain('wrong-value');
    expect(html).not.toContain('bad-cell');
    untouched(body);
  });

  it('recalculates the same row once its cell is there', () => {
    const result = recalculateBodyText(invoice('| Total | 6 | | | 26.00 | {name=total is="sum(above)" for=net}'));
    expect(result.ok && result.value).toContain('| Total | 6 | | | 28.00 | {name=total');
  });

  it.each([
    ['a row with an extra cell', table([], '| A | B |', '|--|--|', '| 1 | 2 | 3 |'), 'Row 1 (&quot;1&quot;) has 3 cells, but the table has 2 columns.'],
    ['a header row with a missing cell', table([], '| A |', '|--|--|', '| 1 | 2 |'), 'Header row 1 (&quot;A&quot;) has 1 cell, but the table has 2 columns.'],
    ['too few column lines', table([':: column {name=a}'], '| A | B |', '|--|--|', '| 1 | 2 |'), 'There is 1 column line, but the table has 2 columns.'],
    ['a blank line between rows', table([], '| A |', '|--|', '| 1 |', '', '| 2 |'), 'cut off from the table by a blank line'],
    ['two captions', table([], 'One.', '', '| A |', '|--|', '| 1 |', '', 'Two.'), 'A table has one caption'],
    ['a formula on a header row', table([], '| A | {name=x}', '|--|', '| 1 |'), 'Header row 1 can&#39;t have &quot;name&quot;'],
  ])('reports %s as bad-table', (_name, body, message) => {
    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('bad-table: ');
    expect(html).toContain(message);
    untouched(body);
  });

  it('reports an id or an unknown attribute on a column line as bad-column', () => {
    const html = renderPmdBodyToHtml(table([':: column {#x width=3}'], '| A |', '|--|', '| 1 |'));
    expect(html.match(/bad-column: /g)).toHaveLength(2);
  });

  it('keeps a caption after a table that has no body rows', () => {
    expect(renderPmdBodyToHtml(table([], '| A |', '|--|', '', 'Empty so far.'))).toContain('Empty so far.');
  });

  it('a formula that names a text column is bad-formula, and its cell is not emptied', () => {
    const body = table([':: column {name=a}', ':: column {name=b type=number is="a * 2"}'], '| A | B |', '|--|--|', '| 3 | 6 |');
    expect(renderPmdBodyToHtml(body)).toContain('bad-formula');
    untouched(body);
  });

  it('checks and recalculates a formula column that has no name', () => {
    const body = table([':: column {name=a type=number}', ':: column {type=number is="a * 2"}'], '| A | B |', '|--|--|', '| 3 | 5 |');
    expect(renderPmdBodyToHtml(body)).toContain('data-pmd-wrong-value="true"');
    const result = recalculateBodyText(body);
    expect(result.ok && result.value).toContain('| 3 | 6 |');
  });

  it('does not count a pipe inside a quoted row attribute as a cell', () => {
    const row = '| 3 | 5 | {.k note="a|b } c"}';
    const result = recalculateBodyText(table([':: column {name=a type=number}', ':: column {name=b type=number is="a * 2"}'], '| A | B |', '|--|--|', row));
    expect(result.ok && result.value).toContain('| 3 | 6 | {.k note="a|b } c"}');
  });

  it('gives the body line of each table error, and the opening line for one about the whole table', () => {
    const body = ['Intro.', '', invoice('| Total | 6 | 15.00 | 26.00 |')].join('\n');
    const lines = body.split('\n');
    const at = (text: string): string[] => getBodyProblems(text).map((e) => `${e.code} ${text.split('\n')[e.line!]}`);
    expect(getBodyProblems(body).map((e) => lines[e.line!])).toEqual(['| Total | 6 | 15.00 | 26.00 |']);
    expect(at(invoice('| Total | 6 | 1.00 | 0.50 | 26.00 |'))).toEqual(['wrong-value | Total | 6 | 1.00 | 0.50 | 26.00 |']);
    expect(at(table([':: column {name=a decimals=2}'], '| A |', '|--|', '| 1 |'))).toEqual(['bad-column :: column {name=a decimals=2}']);
    expect(at(table([':: column {name=a type=number}'], '| A |', '|--|', '| x |'))).toEqual(['bad-cell | x |']);
    expect(at(table([], '| A | B |', '|--|--|', '| 1 | 2 |', '| < | 2 |'))).toEqual(['bad-table | < | 2 |']);
    expect(at(table([], 'No table here.'))).toEqual(['bad-table ::: table']);
  });
});

describe('where a table ends (#22 follow-up)', () => {
  const table = (open: string, close: string): string[] => [open, ':: column {name=a type=number}', ':: column {name=b type=number is="a * 2"}', '', '| A | B |', '|--:|--:|', '| 2 | 5 |', close];

  it('recalculates a table that fewer colons close than open, and one with an indented closing line', () => {
    for (const lines of [table(':::: table', ':::'), table('::: table', '  :::')]) {
      const result = recalculateBodyText(lines.join('\n'));
      expect(result.ok && result.value).toContain('| 2 | 4 |');
    }
  });

  it('leaves a table with no closing line alone, and still fixes the next one', () => {
    const open = table('::: table', '');
    const result = recalculateBodyText([...open, ...table('::: table', ':::')].join('\n'));
    expect(result.ok && result.value).toBe([...open, ...table('::: table', ':::')].join('\n').replace(/\| 2 \| 5 \|(?![\s\S]*\| 2 \| 5 \|)/, '| 2 | 4 |'));
  });
});
