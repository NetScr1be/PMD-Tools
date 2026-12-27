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

  it('counts lines hidden in code, links and hard breaks before the place', () => {
    expect(problems('`a\nb` [c\nd](https://x.example)  \ne\\\n<i>')).toEqual(['5 raw-html']);
    expect(problems('[a\n<i>](https://x.example)')).toEqual(['2 raw-html']);
  });

  it('counts lines in quotes, list items and containers, and past definitions', () => {
    const body = ['[d]: https://d.example', '', '> q', '> - i [d]', '>', '>   ::: note', '>   <u>', '>   :::', '', '1.', '   <s>'];
    expect(problems(body.join('\n'))).toEqual(['7 raw-html', '11 raw-html']);
    expect(problems(['- a', '', '  ::: table', '  | A | B |', '  |--|--|', '  | 1 |', '  :::'].join('\n'))).toEqual(['6 bad-table']);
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
