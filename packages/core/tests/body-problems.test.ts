import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBodyProblems, parseDocument, renderPmdBodyToHtml, resolveAssets } from '../src/index.js';

/** Each problem as "line code", with lines counted from 1 as an editor does. */
const problems = (body: string, answers: Record<string, string> = {}): string[] =>
  getBodyProblems(body, new Map(), new Map(Object.entries(answers))).map((p) => `${p.line === null ? '-' : p.line + 1} ${p.code}`);

describe('getBodyProblems: the line each problem is on (#22 follow-up)', () => {
  it.each<[string, string[], string[]]>([
    ['raw HTML in the third line of a paragraph', ['One', 'two', 'a <b>x</b>'], ['3 raw-html', '3 raw-html']],
    ['a block of HTML', ['Text.', '', '<div>', 'x', '</div>'], ['3 raw-html']],
    ['an unclosed code block, on its opening line', ['Text.', '', '```', 'code', 'more'], ['3 unclosed-fence']],
    ['both definition errors', ['See [a].', '', '[a]: https://a.example', '[A]: https://b.example', '[c]: https://c.example'], ['4 duplicate-definition', '5 unused-definition']],
    ['the second use of an id', ['# A {#x}', '', '# B {#x}'], ['3 duplicate-id']],
    ['a bad language tag', ['A', ':span[b]{lang="not a tag"}'], ['2 bad-attribute']],
    ['every link to an id that is not there', ['[a](#no)', 'and', '[b](#no)'], ['1 unknown-id', '3 unknown-id']],
    ['a page reference with content', ['A', ':page[12]{of=x}', '', '# X {#x}'], ['2 bad-directive']],
    ['the second field of a name', ['A :field{name=n}', 'B :field{name=n}'], ['2 bad-field']],
    ['images that are not assets of the file', ['A', '![a](https://x.example/a.png)', '![b](asset:nope)'], ['2 external-image', '3 unknown-asset']],
    ['a link with no scheme', ['A', 'B [c](other.pmd)'], ['2 relative-link']],
    ['a link with no scheme by reference, at its definition', ['A [c].', '', '[c]: other.pmd'], ['3 relative-link']],
    ['a row of a plain table', ['| A | B |', '|--|--|', '| 1 | 2 |', '| 3 |'], ['4 bad-table']],
    ['an error in a cell and in a caption', ['::: table', '| A |', '|--|', '| <b> |', '', 'Two', ':::'], ['4 raw-html']],
  ])('%s', (_name, lines, expected) => {
    expect(problems(lines.join('\n'))).toEqual(expected);
  });

  it.each<[string, string[], string[]]>([
    ['a note', ['Text.', '', '::: note', 'more', '', '# A'], ['3 unclosed-directive']],
    ['a table, and nothing else about what comes after it', ['::: table', ':: column {type=number}', '', '| A |', '|--|', '| 1 |', '', 'Text [a](#x).', '', '# X {#x}'], ['1 unclosed-directive']],
    ['the outer of two', ['::: note', '::: box', 'text', ':::'], ['1 unclosed-directive']],
    ['both of two', ['::: note', '::: box', 'text'], ['1 unclosed-directive', '2 unclosed-directive']],
    ['a table before one that is closed', ['::: table', '| A |', '|--|', '| 1 |', '', '::: table', '| B |', '|--|', '| 1 | 2 |', ':::'], ['1 unclosed-directive', '9 bad-table']],
    ['one in a list item, closed too far left', ['- ::: note', '  text', '', 'Text.'], ['1 unclosed-directive']],
    ['one whose closing line is in a code block with no end', ['::: note', '```', 'x', ':::'], ['1 unclosed-directive', '2 unclosed-fence']],
    ['one whose closing line is commented out', ['::: note', 'text', '#:::'], ['1 unclosed-directive']],
  ])('reports a directive with no closing line on the line that opens it: %s', (_name, lines, expected) => {
    expect(problems(lines.join('\n'))).toEqual(expected);
  });

  it.each<[string, string[]]>([
    ['more colons outside than inside', [':::: note', '::: box', 'text', ':::', '::::']],
    ['fewer colons to close than to open', [':::: note', 'text', ':::']],
    ['an indented closing line', ['::: note', 'text', '   :::']],
    ['colons in a code block', ['::: note', '```', ':::', '::: box', '```', ':::']],
    ['a directive in a list item', ['::: note', '- ::: box', '  text', '  :::', '', '1. ```', '   :::', '   ```', ':::']],
    ['a directive in a quote', ['::: note', '> ::: box', '> text', '> :::', ':::']],
    ['a page break inside', ['::: note', ':: page-break', ':::']],
    ['a name nobody knows', ['::: tabel', 'text', ':::']],
  ])('has nothing to say about a directive that is closed: %s', (_name, lines) => {
    expect(problems(lines.join('\n'))).toEqual([]);
  });

  it('names the closing line that is commented out', () => {
    const [problem] = getBodyProblems('Text.\n\n::: table\n| A |\n|--|\n| 1 |\n#:::', new Map(), new Map());
    expect(problem).toMatchObject({ code: 'unclosed-directive', line: 2 });
    expect(problem!.message).toContain("Line 7 doesn't close it");
  });

  it('does not take a directive in a block of HTML for one', () => {
    expect(problems(['::: note', '<!--', '::: box', '-->', ':::'].join('\n'))).toEqual(['2 raw-html']);
  });

  it('shows what an unclosed table holds, and the message at the top', () => {
    const html = renderPmdBodyToHtml('::: table\n| A |\n|--|\n| 1 |\n\nLater text.', new Map());
    expect(html).toContain('unclosed-directive: This table block has no closing ::: line. (line 1)');
    expect(html).toContain('<td>1</td>');
    expect(html).toContain('Later text.');
  });

  it('counts lines hidden in code, links and hard breaks before the place', () => {
    expect(problems('`a\nb` [c\nd](https://x.example)  \ne\\\n<i>')).toEqual(['5 raw-html']);
    expect(problems('[a\n<i>](https://x.example)')).toEqual(['2 raw-html']);
  });

  it('counts lines in quotes, list items and containers, and past definitions', () => {
    const body = ['[d]: https://d.example', '', '> q', '> - i [d]', '>', '>   ::: note', '>   <u>', '>   :::', '', '1.', '   <s>'];
    expect(problems(body.join('\n'))).toEqual(['7 raw-html', '11 raw-html']);
    expect(problems(['- a', '', '  ::: table', '  | A | B |', '  |--|--|', '  | 1 |', '  :::'].join('\n'))).toEqual(['6 bad-table']);
  });

  describe('one mistake in a table is reported once, on the line that has it', () => {
    const table = [
      '::: table',
      ':: column {name=item}',
      ':: column {name=qty type=number}',
      ':: column {name=net type=number is="qty * 2"}',
      '',
      '| Item | Qty | Net |',
      '|:--|--:|--:|',
      '| A | 2 | 4 |',
      '| B | 3 | 6 |',
      '| Total | 5 | 10 | {name=total is="sum(above)" for="qty net"}',
      ':::',
    ];
    it.each<[string, number, (line: string) => string, string]>([
      ['a stray # before a column line', 2, (l) => `#${l}`, 'bad-column'],
      ['one colon before a column line', 3, (l) => l.slice(1), 'bad-column'],
      ['no space after the colons', 3, (l) => l.replace(':: ', '::'), 'bad-column'],
      ['a misspelt column line', 3, (l) => l.replace('column', 'colum'), 'bad-column'],
      ['a column line with no closing brace', 3, (l) => l.slice(0, -1), 'bad-column'],
      ['a column line with an open quote', 4, (l) => l.replace('2"', '2'), 'bad-column'],
      ['a second column of the same name', 2, (l) => l.replace('item', 'qty'), 'bad-column'],
      ['a header row with no first pipe', 6, (l) => l.slice(2), 'bad-table'],
      ['a delimiter row with no first pipe', 7, (l) => l.slice(1), 'bad-table'],
      ['a delimiter row with a letter in it', 7, () => '|:--|--:|-x|', 'bad-table'],
      ['a delimiter row with a missing cell', 7, () => '|:--|--:|', 'bad-table'],
      ['a row with no first pipe', 8, (l) => l.slice(2), 'bad-table'],
      ['a stray # before a row', 9, (l) => `#${l}`, 'bad-table'],
      ['a stray # before the last row', 10, (l) => `#${l}`, 'bad-table'],
      ['a row attribute block with no closing brace', 10, (l) => l.slice(0, -1), 'bad-table'],
      ['a row attribute block with no pipe before it', 10, (l) => l.replace('| {', '{'), 'bad-table'],
    ])('%s', (_name, at, change, code) => {
      const body = table.map((l, idx) => (idx === at - 1 ? change(l) : l)).join('\n');
      // The second of two equal names is the wrong one, a line further down.
      const line = body.includes('{name=qty}') ? at + 1 : at;
      expect(problems(body)).toEqual([`${line} ${code}`]);
    });

    // Patrick's beta.3 test: with a column line commented out, a missing cell
    // further down went unreported.
    const replaced = (changes: Record<number, string>): string => table.map((l, idx) => changes[idx + 1] ?? l).join('\n');
    const brokenColumns: Array<[string, number, string]> = [
      ['commented out', 2, '<!-- :: column {name=item} -->'],
      ['with a #', 2, '#:: column {name=item}'],
      ['misspelt', 3, ':: colum {name=qty type=number}'],
      ['of no type', 3, ':: column {name=qty type=numbr}'],
      ['with no brace', 4, ':: column {name=net type=number is="qty * 2"'],
    ];
    const brokenRows: Array<[string, number, string]> = [
      ['with no last cell', 9, '| B | 3 |'],
      ['with no first cell', 9, '| 3 | 6 |'],
      ['with no first pipe', 9, 'B | 3 | 6 |'],
      ['with an extra cell', 8, '| A | 2 | 4 | 5 |'],
      ['with a name no row can have', 9, '| B | 3 | 6 | {name=B!}'],
      ['with "is" but no "for"', 10, '| Total | 5 | 10 | {name=total is="sum(above)"}'],
    ];
    it.each(brokenColumns.flatMap(([col, colLine, colText]) => brokenRows.map(([row, rowLine, rowText]) => [col, row, colLine, colText, rowLine, rowText] as const)))(
      'reports both a column line %s and a row %s, and nothing else',
      (_col, _row, colLine, colText, rowLine, rowText) => {
        expect(problems(replaced({ [colLine]: colText, [rowLine]: rowText })).map((p) => p.split(' ')[0])).toEqual([`${colLine}`, `${rowLine}`]);
      },
    );

    it('reports two broken rows, and a broken cell in a third', () => {
      expect(problems(replaced({ 8: '| A | 2 |', 9: 'B | 3 | 6 |', 10: '| Total | five | 10 | {name=total is="sum(above)" for="qty net"}' }))).toEqual(['8 bad-table', '9 bad-table', '10 bad-cell']);
    });

    it('checks the rows under a broken header row or delimiter row', () => {
      expect(problems(replaced({ 6: 'Item | Qty | Net |', 9: '| B | 3 |' }))).toEqual(['6 bad-table', '9 bad-table']);
      expect(problems(replaced({ 7: '|:--|--:|-x|', 9: '| B | 3 |' }))).toEqual(['7 bad-table', '9 bad-table']);
      expect(problems(replaced({ 7: '|:--|--:|', 9: '| B | 3 |' }))).toEqual(['7 bad-table', '9 bad-table']);
    });

    it('leaves captions that only look a little like one of these alone', () => {
      for (const caption of [':color[Red]{.k} rows are late.', 'By column: net | gross', 'Note: column totals.', '# 3 | x']) {
        expect(problems([...table.slice(0, -1), caption, ':::'].join('\n'))).toEqual([]);
        expect(problems([...table.slice(0, -1), '', caption, ':::'].join('\n'))).toEqual([]);
      }
    });
  });

  it('puts a wrong form answer on its field, and one with no field on no line', () => {
    expect(problems('A\n:check{name=ok}', { ok: 'maybe', gone: 'x' })).toEqual(['2 bad-form', '- bad-form']);
  });

  it('says in the preview what is wrong and where, once for each problem', () => {
    const html = renderPmdBodyToHtml('<b>\n\nText <i>\n');
    expect(html).toContain('raw-html: A document holds no HTML.');
    expect(html).toContain('(lines 1, 3)');
    expect(html.match(/raw-html: /g)).toHaveLength(1);
  });

  it.each(fs.readdirSync('docs/pmd-spec/samples').filter((f) => f.endsWith('.pmd')))('finds nothing in the valid sample %s', (file) => {
    const doc = parseDocument(fs.readFileSync(path.join('docs/pmd-spec/samples', file)));
    if (!doc.ok) throw new Error(doc.error.code);
    const section = (kind: string): unknown => doc.value.sections.find((s) => s.kind === kind)?.parsedData;
    const assets = resolveAssets(doc.value);
    if (!assets.ok) throw new Error(assets.error.code);
    const answers = new Map(Object.entries((section('form') as Record<string, string> | undefined) ?? {}));
    expect(getBodyProblems(section('body') as string, assets.value, answers)).toEqual([]);
  });
});
