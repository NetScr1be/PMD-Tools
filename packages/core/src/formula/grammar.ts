/**
 * @module @pmd-tools/core/formula/grammar
 *
 * Tokenizer and recursive-descent parser for PMD 0.1's table formula
 * grammar (`SPEC.md` §3.5), reproduced here verbatim:
 *
 *   formula  = term { ( "+" | "-" ) term }
 *   term     = factor { ( "*" | "/" ) factor }
 *   factor   = "-" factor | number | cell | function | "(" formula ")"
 *   number   = digits [ "." digits ]
 *   cell     = name [ "@" name ]
 *   function = ( "sum" | "count" | "min" | "max" ) "(" "above" ")"
 *            | "abs" "(" formula ")"
 *            | "round" "(" formula "," digit ")"
 *
 * "Spaces may stand between its parts, but not inside a number or a name."
 */

import { parseNumberLiteral, type Rational } from './rational.js';

const NAME_RE = /^[a-z][a-z0-9_]*$/;

export type FormulaNode =
  | { readonly kind: 'number'; readonly value: Rational }
  | { readonly kind: 'cell'; readonly name: string; readonly at: string | null }
  | { readonly kind: 'negate'; readonly operand: FormulaNode }
  | { readonly kind: 'binary'; readonly op: '+' | '-' | '*' | '/'; readonly left: FormulaNode; readonly right: FormulaNode }
  | { readonly kind: 'aggregate'; readonly fn: 'sum' | 'count' | 'min' | 'max' }
  | { readonly kind: 'abs'; readonly arg: FormulaNode }
  | { readonly kind: 'round'; readonly arg: FormulaNode; readonly digits: number };

export type FormulaParseResult = { readonly ok: true; readonly value: FormulaNode } | { readonly ok: false; readonly reason: string };

type Token =
  | { readonly type: 'number'; readonly text: string }
  | { readonly type: 'name'; readonly text: string }
  | { readonly type: 'punct'; readonly text: '+' | '-' | '*' | '/' | '(' | ')' | '@' | ',' };

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ('+-*/()@,'.includes(ch)) {
      tokens.push({ type: 'punct', text: ch as '+' | '-' | '*' | '/' | '(' | ')' | '@' | ',' });
      i += 1;
      continue;
    }
    if (/\d/.test(ch)) {
      let j = i;
      while (j < input.length && /\d/.test(input[j]!)) j += 1;
      if (input[j] === '.') {
        j += 1;
        if (!/\d/.test(input[j] ?? '')) return null;
        while (j < input.length && /\d/.test(input[j]!)) j += 1;
      }
      tokens.push({ type: 'number', text: input.slice(i, j) });
      i = j;
      continue;
    }
    if (/[a-z]/.test(ch)) {
      let j = i;
      while (j < input.length && /[a-z0-9_]/.test(input[j]!)) j += 1;
      tokens.push({ type: 'name', text: input.slice(i, j) });
      i = j;
      continue;
    }
    return null;
  }
  return tokens;
}

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  public constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token | null {
    return this.tokens[this.pos] ?? null;
  }

  private next(): Token | null {
    const t = this.peek();
    if (t) this.pos += 1;
    return t;
  }

  private expectPunct(text: string): boolean {
    const t = this.peek();
    if (t && t.type === 'punct' && t.text === text) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  public atEnd(): boolean {
    return this.pos >= this.tokens.length;
  }

  public parseFormula(): FormulaNode | null {
    let left = this.parseTerm();
    if (!left) return null;
    for (;;) {
      const t = this.peek();
      if (t && t.type === 'punct' && (t.text === '+' || t.text === '-')) {
        this.pos += 1;
        const right = this.parseTerm();
        if (!right) return null;
        left = { kind: 'binary', op: t.text, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(): FormulaNode | null {
    let left = this.parseFactor();
    if (!left) return null;
    for (;;) {
      const t = this.peek();
      if (t && t.type === 'punct' && (t.text === '*' || t.text === '/')) {
        this.pos += 1;
        const right = this.parseFactor();
        if (!right) return null;
        left = { kind: 'binary', op: t.text, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseFactor(): FormulaNode | null {
    const t = this.peek();
    if (!t) return null;

    if (t.type === 'punct' && t.text === '-') {
      this.pos += 1;
      const operand = this.parseFactor();
      if (!operand) return null;
      return { kind: 'negate', operand };
    }

    if (t.type === 'punct' && t.text === '(') {
      this.pos += 1;
      const inner = this.parseFormula();
      if (!inner) return null;
      if (!this.expectPunct(')')) return null;
      return inner;
    }

    if (t.type === 'number') {
      this.pos += 1;
      const parsed = parseNumberLiteral(t.text);
      if (!parsed.ok) return null;
      return { kind: 'number', value: parsed.value };
    }

    if (t.type === 'name') {
      // sum/count/min/max/abs/round are keywords ONLY when immediately
      // followed by "(" -- otherwise they're ordinary cell names, since
      // the grammar's `name` production doesn't reserve them.
      const followedByParen = this.tokens[this.pos + 1]?.type === 'punct' && this.tokens[this.pos + 1]?.text === '(';
      if (followedByParen && (t.text === 'sum' || t.text === 'count' || t.text === 'min' || t.text === 'max')) {
        this.pos += 2; // consume name and "("
        const aboveTok = this.next();
        if (!aboveTok || aboveTok.type !== 'name' || aboveTok.text !== 'above') return null;
        if (!this.expectPunct(')')) return null;
        return { kind: 'aggregate', fn: t.text };
      }
      if (followedByParen && t.text === 'abs') {
        this.pos += 2;
        const arg = this.parseFormula();
        if (!arg) return null;
        if (!this.expectPunct(')')) return null;
        return { kind: 'abs', arg };
      }
      if (followedByParen && t.text === 'round') {
        this.pos += 2;
        const arg = this.parseFormula();
        if (!arg) return null;
        if (!this.expectPunct(',')) return null;
        const digitTok = this.next();
        if (!digitTok || digitTok.type !== 'number' || !/^\d$/.test(digitTok.text)) return null;
        if (!this.expectPunct(')')) return null;
        return { kind: 'round', arg, digits: Number(digitTok.text) };
      }

      // Plain cell reference: name [ "@" name ]
      if (!NAME_RE.test(t.text)) return null;
      this.pos += 1;
      let at: string | null = null;
      const maybeAt = this.peek();
      if (maybeAt && maybeAt.type === 'punct' && maybeAt.text === '@') {
        this.pos += 1;
        const atName = this.next();
        if (!atName || atName.type !== 'name' || !NAME_RE.test(atName.text)) return null;
        at = atName.text;
      }
      return { kind: 'cell', name: t.text, at };
    }

    return null;
  }
}

/**
 * Parses a formula (the value of an `is` attribute). Returns `ok: false`
 * for anything that "cannot be read" per `SPEC.md` §4 -- caller maps that
 * to `bad-formula`.
 */
export function parseFormula(source: string): FormulaParseResult {
  const tokens = tokenize(source);
  if (!tokens || tokens.length === 0) {
    return { ok: false, reason: 'Formula could not be tokenized.' };
  }
  const parser = new Parser(tokens);
  const node = parser.parseFormula();
  if (!node || !parser.atEnd()) {
    return { ok: false, reason: 'Formula does not match the grammar of SPEC.md §3.5.' };
  }
  return { ok: true, value: node };
}
