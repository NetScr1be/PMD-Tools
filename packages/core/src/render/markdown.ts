/**
 * @module @pmd-tools/core/render/markdown
 *
 * Lightweight, zero-DOM-dependency PMD 0.1 Markdown-to-HTML parser, XSS sanitizer,
 * and Shadow DOM CSS helper for Alpha Basic Layout Preview.
 */

import { resolveAssets, type ResolvedAsset } from '../assets/resolver.js';
import type { PmdDocument, PmdWarningCode } from '../ast/types.js';
import { checkTableFormulas, colSpanOf, parseTableDirective, rowSpanOf, type ColumnAlign, type ParsedTable, type TableError, type TableErrorCode } from '../table/parse.js';

export interface ParsedAttributes {
  readonly id?: string;
  readonly classes: readonly string[];
  readonly attrs: Readonly<Record<string, string>>;
}

const SAFE_ELEMENT_NAME_RE = /^[a-z][a-z0-9-]*$/;
// Directive names never used as their own literal wrapper tag: script/iframe/object/embed
// for XSS reasons; table because a `::: table` directive wrapping an actual Markdown table
// (a natural, expected authoring pattern) produces nested <table><table>...</table></table>
// markup, which browsers' HTML parsers silently hoist the inner <table> OUT of the outer one
// to fix -- confirmed via a real DOM parse, not assumed -- breaking the wrapper's containment
// and leaving the inner table with no data-pmd-directive marker at all. Falls back to <div>.
const UNSAFE_DIRECTIVE_TAG_NAMES = ['script', 'iframe', 'object', 'embed', 'table'];
const DANGEROUS_TAG_RE = /<\/?(?:script|iframe|object|embed)\b[^>]*>/gi;
const DANGEROUS_PAIRED_TAG_RE = /<(script|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const EVENT_ATTR_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

/** A reference-style link/image definition: `[name]: target "title"` (SPEC.md §3). Names match case-insensitively. */
interface LinkDefinition {
  readonly target: string;
  readonly title: string | null;
  readonly line: number;
}

const DEFINITION_LINE_RE = /^\[([^\]]+)\]:\s*(\S+)(?:\s+"([^"]*)")?\s*$/;

/**
 * Document-level body validity error codes (SPEC.md §4): a file can parse
 * cleanly and still not be valid. `raw-html` (any HTML, block or inline,
 * upstream 6c9d3d0), `unclosed-fence` (a fenced code block with no closing
 * line -- upstream 403fb94: the block's content still extends to its
 * container's end, this is a separate, additional document-validity
 * check, not a replacement for that parsing behavior),
 * `unclosed-directive` (the same for a `::: name` line; SPEC.md §3.1 says
 * a directive is closed by a line of colons, and the code is the one
 * pmd-rs uses), `duplicate-
 * definition` and `unused-definition` (upstream c1f6f0d). `bad-attribute`,
 * `bad-directive`, `bad-field`, `bad-form` and `duplicate-id` (SPEC.md §4,
 * PMD-Tools#24), and `unknown-id` plus the remaining depth of `bad-field`/
 * `bad-form`/`bad-directive` (PMD-Tools#30, found reviewing #24) are the
 * declared validity rules @pmd-tools/core didn't check yet, now
 * implemented here alongside the above.
 */
export type MarkdownValidityCode =
  | 'raw-html'
  | 'unclosed-fence'
  | 'unclosed-directive'
  | 'duplicate-definition'
  | 'unused-definition'
  | 'bad-attribute'
  | 'bad-directive'
  | 'bad-field'
  | 'bad-form'
  | 'duplicate-id'
  | 'unknown-id'
  | 'unknown-asset'
  | 'external-image'
  | 'relative-link';

/** One reason the body is not valid, and where. */
export interface BodyProblem {
  readonly code: MarkdownValidityCode | TableErrorCode;
  readonly message: string;
  /** 0-based line of the body text, or null for a problem that is on none, such as a form answer with no field. */
  readonly line: number | null;
}

/**
 * Mutable state threaded through a single render pass: body validity
 * errors (SPEC.md §4), which reference-definition names got resolved
 * against, and the stash of already-rendered inline HTML sentinel
 * tokens. `tokens` has to be shared across the whole pass, not local to
 * one `renderInlines` call -- a link's label, or a directive's content,
 * is rendered by its own *recursive* call to `renderInlines`, and if
 * that call stashed into its own fresh array, a sentinel left over from
 * the OUTER call (e.g. an image already resolved before a link wraps
 * it, "a link holds an image") would resolve against the wrong array
 * and come back empty -- a real bug, caught by this file's own nested-
 * link/image test, not assumed away.
 */
interface RenderContext {
  readonly problems: BodyProblem[];
  /** The problems the preview shows beside their table, not at the top. */
  readonly shownInPlace: Set<BodyProblem>;
  /** How many line ends the source of a token holds, if any: a token hides them from a count of the lines before a place. */
  readonly tokenLineEnds: Map<number, number>;
  readonly usedDefinitionNames: Set<string>;
  readonly tokens: string[];
  /**
   * The source text of the tokens that stand for characters or code, not
   * for a link or an image: a definition's name is compared as written
   * (SPEC.md §3.1), so `[a\*]` and [`x`] need it back.
   */
  readonly tokenSources: Map<number, string>;
  /** SPEC.md §4 "Ids": every heading/directive/table-row id seen so far, across the whole body. */
  readonly seenIds: Set<string>;
  /**
   * SPEC.md §4 "Fields": a name belongs to one `field`, to one `check`, or
   * to the `choice`s of one group (whose values all differ). `kind` is
   * 'field' | 'check' | 'choice'; `values` is populated only for a
   * 'choice' group, tracking which values that group has already used.
   */
  readonly fieldNames: Map<string, { kind: string; line: number | null; values?: Set<string> }>;
  /**
   * SPEC.md §4 "Internal links"/"Page references": every `#id` link target
   * and every `page` directive's `of` value, collected during the render
   * pass. Checked against `seenIds` only after the whole body has
   * rendered (same reasoning as `usedDefinitionNames`): a link can point
   * forward to an id that hasn't been seen yet at the point the link
   * itself is rendered.
   */
  readonly referencedIds: Array<{ readonly id: string; readonly line: number | null }>;
}

function newRenderContext(): RenderContext {
  return {
    problems: [],
    shownInPlace: new Set(),
    tokenLineEnds: new Map(),
    usedDefinitionNames: new Set(),
    tokens: [],
    tokenSources: new Map(),
    seenIds: new Set(),
    fieldNames: new Map(),
    referencedIds: [],
  };
}

function report(ctx: RenderContext, code: BodyProblem['code'], message: string, line: number | null | undefined): BodyProblem {
  const problem = { code, message, line: line ?? null };
  ctx.problems.push(problem);
  return problem;
}

/**
 * Named character references (SPEC.md §3.3: "`&name;` is the character...
 * the HTML Standard gives that name"). The real list has 2,125 entries --
 * this is a practical common subset, not the full HTML5 table. Stated
 * plainly as a scope limit, not silently passed off as complete.
 */
const NAMED_CHAR_REFS: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  copy: '©', reg: '®', trade: '™',
  mdash: '—', ndash: '–', hellip: '…', nbsp: ' ',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»',
  deg: '°', plusmn: '±', times: '×', divide: '÷',
  frac12: '½', frac14: '¼', frac34: '¾',
  sect: '§', para: '¶', middot: '·',
  bull: '•', dagger: '†', Dagger: '‡', permil: '‰',
  euro: '€', pound: '£', yen: '¥', cent: '¢',
  infin: '∞', ne: '≠', le: '≤', ge: '≥',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ',
  pi: 'π', sigma: 'σ', omega: 'ω',
};

/**
 * Replaces named (`&copy;`) and numeric (`&#169;`, `&#xA9;`) character
 * references with the real character (SPEC.md §3.3). Any other ampersand
 * is left as plain text. Must run before `escapeHtml`, which would
 * otherwise escape the `&` of a reference before this ever sees it.
 */
function decodeCharacterReferences(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]*);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return String.fromCodePoint(code === 0 || code > 0x10ffff ? 0xfffd : code);
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return String.fromCodePoint(code === 0 || code > 0x10ffff ? 0xfffd : code);
    }
    return NAMED_CHAR_REFS[body] ?? full;
  });
}

/**
 * The form in which two definition names are compared (SPEC.md §3.1): the
 * case of letters and the kind and number of spaces between words don't
 * count. Character references are decoded because `renderInlines` has
 * already decoded them in the text it looks names up from. Empty for a
 * name that holds only spaces, which names nothing.
 */
function normalizeDefinitionName(raw: string): string {
  return decodeCharacterReferences(raw).replace(/[ \t\n]+/g, ' ').trim().toLowerCase().toUpperCase();
}

/**
 * Collects `[name]: target "title"` definitions from the body and returns
 * it with definition lines removed (SPEC.md §3: "It is no block of the
 * document, and nothing of it is shown"). Names are matched case-
 * insensitively. CommonMark (and SPEC.md §4, upstream c1f6f0d) ignores a
 * second definition of the same name ("that is the one that counts" --
 * the first) but the document is not valid if it holds one
 * (`duplicate-definition`, flagged into `errors` here); an unused
 * definition is a separate, later check (`unused-definition`, checked in
 * `renderPmdBodyToHtml` once every reference in the body has been seen).
 *
 * Scope limitation, stated plainly rather than overclaimed: a definition
 * is only recognised at the very start of the body or right after a
 * blank line -- not immediately after a heading/list/table/directive
 * with no blank line before it, which CommonMark itself would also allow.
 * Covers the common real case; full block-boundary awareness would need
 * much deeper integration with renderBlockLines' own block splitting.
 */
function collectLinkDefinitions(
  lines: readonly string[],
  ctx: RenderContext,
): {
  readonly definitions: ReadonlyMap<string, LinkDefinition>;
  readonly lines: readonly string[];
  /** For each of `lines`, its line in the body. */
  readonly nos: readonly number[];
} {
  const definitions = new Map<string, LinkDefinition>();
  const outLines: string[] = [];
  const nos: number[] = [];
  let atParagraphStart = true;
  for (const [no, line] of lines.entries()) {
    if (line.trim() === '') {
      atParagraphStart = true;
      outLines.push(line);
      nos.push(no);
      continue;
    }
    if (atParagraphStart) {
      const m = DEFINITION_LINE_RE.exec(line);
      const name = m ? normalizeDefinitionName(m[1]!) : '';
      if (m && name !== '') {
        if (!definitions.has(name)) {
          definitions.set(name, { target: m[2]!, title: m[3] ?? null, line: no });
        } else {
          report(ctx, 'duplicate-definition', `"[${m[1]!}]" already has a definition. Only the first one counts.`, no);
        }
        continue; // a run of consecutive definition lines are each their own definition.
      }
    }
    atParagraphStart = false;
    outLines.push(line);
    nos.push(no);
  }
  return { definitions, lines: outLines, nos };
}

/**
 * Escapes HTML special characters to ensure raw HTML in `%PMD:body` renders as plain text (`SPEC.md` §3.6).
 *
 * @Purpose Prevents HTML/script injection from untrusted `.pmd` text.
 * @Invariants Escapes `&`, `<`, `>`, `"`, and `'`.
 * @Parameters `text` Raw plain-text string.
 * @FailureModes None.
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Strips `<script>`, `<iframe>`, `<object>`, `<embed>`, and `on*` event attributes from HTML fragments.
 *
 * @Purpose Defense-in-depth XSS sanitization for Shadow DOM preview rendering without DOM globals (`REQ-CORE-01`).
 * @Invariants Removes dangerous elements and inline event handler attributes across nested/repeated patterns.
 * @Parameters `html` Generated or external HTML fragment string.
 * @FailureModes None.
 */
export function sanitizeHtmlFragment(html: string): string {
  let current = html;
  let previous = '';
  while (current !== previous) {
    previous = current;
    current = current
      .replace(DANGEROUS_PAIRED_TAG_RE, '')
      .replace(DANGEROUS_TAG_RE, '')
      .replace(EVENT_ATTR_RE, '');
  }
  return current;
}

/**
 * Parses a PMD attribute block `{#id .class key=val key="quoted"}`.
 */
export function parseAttributes(raw: string): ParsedAttributes {
  let id: string | undefined;
  const classes: string[] = [];
  const attrs: Record<string, string> = {};
  const trimmed = raw.trim();
  let i = 0;

  while (i < trimmed.length) {
    while (i < trimmed.length && /\s/.test(trimmed[i] ?? '')) {
      i += 1;
    }
    if (i >= trimmed.length) {
      break;
    }

    const ch = trimmed[i]!;
    if (ch === '#' || ch === '.') {
      i += 1;
      let token = '';
      while (i < trimmed.length && !/\s/.test(trimmed[i]!)) {
        token += trimmed[i];
        i += 1;
      }
      if (ch === '#' && token.length > 0 && !id) {
        id = token;
      } else if (ch === '.' && token.length > 0) {
        classes.push(token);
      }
      continue;
    }

    let key = '';
    while (i < trimmed.length && !/[\s=]/.test(trimmed[i]!)) {
      key += trimmed[i];
      i += 1;
    }
    if (trimmed[i] === '=') {
      i += 1;
      let val = '';
      if (trimmed[i] === '"') {
        i += 1;
        while (i < trimmed.length && trimmed[i] !== '"') {
          if (trimmed[i] === '\\' && i + 1 < trimmed.length) {
            val += trimmed[i + 1];
            i += 2;
          } else {
            val += trimmed[i];
            i += 1;
          }
        }
        if (trimmed[i] === '"') {
          i += 1;
        }
      } else {
        while (i < trimmed.length && !/\s/.test(trimmed[i]!)) {
          val += trimmed[i];
          i += 1;
        }
      }
      if (key.length > 0) {
        attrs[key] = val;
      }
    }
  }

  return { id, classes, attrs };
}

const VALID_LANG_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*$/;

/**
 * SPEC.md §4 "Ids" and "Attributes": checks an id/lang pair pulled from any
 * heading, directive or table row against the rest of the document seen so
 * far. Separate from `formatHtmlAttrs` (which only *formats* safe
 * attributes) because `formatHtmlAttrs` has no `RenderContext` and is
 * called from table-row rendering too, where threading one through would
 * touch far more than this validity check needs.
 */
function checkAttrValidity(parsed: ParsedAttributes, ctx: RenderContext, line: number | null | undefined): void {
  if (parsed.id) {
    if (ctx.seenIds.has(parsed.id)) {
      report(ctx, 'duplicate-id', `The id "${parsed.id}" is already used.`, line);
    } else {
      ctx.seenIds.add(parsed.id);
    }
  }
  if (parsed.attrs['lang'] && !VALID_LANG_RE.test(parsed.attrs['lang'])) {
    report(ctx, 'bad-attribute', `"${parsed.attrs['lang']}" is not a language tag.`, line);
  }
}

/**
 * Formats safe `id`, `class`, and `lang` HTML attributes from parsed PMD attributes.
 */
export function formatHtmlAttrs(parsed: ParsedAttributes): string {
  const parts: string[] = [];
  if (parsed.id && /^[a-zA-Z0-9._-]+$/.test(parsed.id)) {
    parts.push(`id="${escapeHtml(parsed.id)}"`);
  }
  const safeClasses = parsed.classes.filter((cls) => /^[a-zA-Z0-9._-]+$/.test(cls));
  if (safeClasses.length > 0) {
    parts.push(`class="${escapeHtml(safeClasses.join(' '))}"`);
  }
  if (parsed.attrs['lang'] && /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*$/.test(parsed.attrs['lang'])) {
    parts.push(`lang="${escapeHtml(parsed.attrs['lang'])}"`);
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

/**
 * Checks if a link target URL uses a safe scheme or internal `#id` anchor.
 */
function isSafeLinkTarget(target: string): boolean {
  if (target.startsWith('#')) {
    return /^#[a-zA-Z0-9._-]+$/.test(target);
  }
  return /^(?:https?:|mailto:)/i.test(target);
}

/** SPEC.md §4 "Images"/"Assets": an image is an asset, and one the file has. */
function checkImageTarget(target: string, assets: ReadonlyMap<string, ResolvedAsset>, ctx: RenderContext, line: number | null | undefined): void {
  if (!target.startsWith('asset:')) {
    report(ctx, 'external-image', `An image must be an asset of this file, not "${target}".`, line);
  } else if (!assets.has(target.slice('asset:'.length))) {
    report(ctx, 'unknown-asset', `This file has no asset "${target.slice('asset:'.length)}".`, line);
  }
}

/** SPEC.md §4 "Other links": a target that is no `#id` has a URL scheme. */
function checkLinkTarget(target: string, ctx: RenderContext, line: number | null | undefined): void {
  if (!target.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(target)) {
    report(ctx, 'relative-link', `The link target "${target}" needs a scheme such as https:, or a # and an id.`, line);
  }
}

const RAW_HTML_MESSAGE = 'A document holds no HTML. To show it as text, put a backslash before the <.';

/** How many line ends `text` stands for, those inside its tokens included. */
function countLineEnds(text: string, ctx: RenderContext): number {
  let count = text.split('\n').length - 1;
  // eslint-disable-next-line no-control-regex -- the stash sentinel, see renderInlines
  for (const m of text.matchAll(/\u0000TOK(\d+)\u0000/g)) count += ctx.tokenLineEnds.get(Number(m[1])) ?? 0;
  return count;
}

/**
 * Renders PMD 0.1 inline Markdown syntax into escaped/sanitized HTML.
 */
function renderInlines(
  text: string,
  assets: ReadonlyMap<string, ResolvedAsset>,
  formAnswers: ReadonlyMap<string, string>,
  definitions: ReadonlyMap<string, LinkDefinition> = new Map(),
  ctx: RenderContext = newRenderContext(),
  /** The body line of each line of `text`. */
  nos: readonly number[] = [],
): string {
  const stash = (html: string, source?: string, consumed = source): string => {
    const idx = ctx.tokens.length;
    ctx.tokens.push(html);
    if (source !== undefined) ctx.tokenSources.set(idx, source);
    if (consumed !== undefined) ctx.tokenLineEnds.set(idx, countLineEnds(consumed, ctx));
    return `\u0000TOK${idx}\u0000`;
  };

  // The body lines from the one that holds the character at `offset` of `whole`.
  const linesFrom = (whole: string, offset: number): readonly number[] => {
    if (nos.length < 2) return nos;
    return nos.slice(Math.min(countLineEnds(whole.slice(0, offset), ctx), nos.length - 1));
  };

  // 1. Protect code spans first (highest precedence in SPEC.md §3.3). A
  // line end inside a code span is a space, and the spaces before it stay
  // (upstream 55a46c5) -- not dropped, and not left as a raw newline.
  let work = text.replace(/(`+)([\s\S]*?)\1/g, (full, _ticks: string, code: string) => {
    return stash(`<code>${escapeHtml(code.replace(/\n/g, ' '))}</code>`, full);
  });

  // 1b. Named/numeric character references, read in text and in targets,
  // not in code (already protected above) (SPEC.md §3.3, upstream c5f856e).
  work = decodeCharacterReferences(work);

  // 1c. Escape: a backslash before any ASCII punctuation character is that
  // character, literally (SPEC.md §3.3). Stashed (not just substituted) so
  // an escaped delimiter like `\*` can never be misread as real markup by
  // the emphasis/link/image passes below it -- a real bug this fixes:
  // `\*not emphasis\*` previously still became `<em>`, backslashes and all.
  work = work.replace(/\\([!-/:-@[-`{-~])/g, (full, ch: string) => stash(escapeHtml(ch), full));

  // 2. Hard breaks: a backslash, or two or more spaces, at the end of a
  // line that is not the last of its block (upstream 55a46c5) -- a line
  // with no following "\n" (the block's last line) naturally never
  // matches either pattern, since both require a real line end to consume.
  work = work.replace(/\\\n/g, (full) => stash('<br />', full));
  work = work.replace(/ {2,}\n/g, (full) => stash('<br />', full));

  // 3. Images: ![alt](asset:<id>), target written as-is, between <angle
  // brackets> (which may hold spaces), or empty (SPEC.md §3.3, upstream
  // 9a02b33), with an optional "title" (upstream 637487b).
  // Plain targets exclude ")" (the link's own closing delimiter) and
  // whitespace, same as before this batch, but not "(" -- the old target
  // capture already relied on that to pass unsafe-but-matched targets
  // like "javascript:alert(1)" through to isSafeLinkTarget's own real
  // rejection, rather than falling through to unmatched plain text; a
  // tighter class here regressed that (caught by the existing XSS test).
  //
  // Label excludes "[" as well as "]" (not just "]") so a label can never
  // swallow a nested bracket pair -- the regex engine then has to find its
  // match starting at the INNER "[", which is exactly the "inner link/
  // image wins" rule below needs to fall out of for free, with no special
  // nesting logic of its own.
  const TARGET_AND_TITLE = /(?:<([^<>\n]*)>|([^)\s]*))(?:\s+"([^"]*)")?/.source;
  work = work.replace(
    new RegExp(`!\\[([^\\[\\]]*)\\]\\(${TARGET_AND_TITLE}\\)`, 'g'),
    (full, alt: string, angleTarget: string | undefined, plainTarget: string | undefined, _title: string | undefined, offset: number, whole: string) => {
      const target = angleTarget ?? plainTarget ?? '';
      checkImageTarget(target, assets, ctx, linesFrom(whole, offset)[0]);
      if (target.startsWith('asset:')) {
        const assetId = target.slice('asset:'.length);
        const resolved = assets.get(assetId);
        if (resolved && resolved.mediaType.startsWith('image/')) {
          return stash(`<img src="${resolved.dataUrl}" alt="${escapeHtml(alt)}" />`, undefined, full);
        }
        return stash(`<span class="pmd-missing-asset">[missing asset: ${escapeHtml(assetId)}]</span>`, undefined, full);
      }
      return stash(`<span class="pmd-blocked-image">[external image blocked: ${escapeHtml(alt)}]</span>`, undefined, full);
    },
  );

  // 4. Links: [label](target), with the same target forms and optional
  // title as images. Label excludes "[" too (upstream aa54eb3, "a link
  // holds no link") -- see the image pass above for why that alone is
  // enough to make the inner link win and the outer brackets fall out as
  // plain text, with no separate nesting check needed. An image may still
  // sit inside a link's label ("a link holds an image"): by this point
  // any `![alt](...)` has already been resolved to a bracket-free
  // stash sentinel by the image pass above, so it poses no conflict.
  work = work.replace(
    new RegExp(`\\[([^\\[\\]]+)\\]\\(${TARGET_AND_TITLE}\\)`, 'g'),
    (full, label: string, angleTarget: string | undefined, plainTarget: string | undefined, title: string | undefined, offset: number, whole: string) => {
      const target = angleTarget ?? plainTarget ?? '';
      const at = linesFrom(whole, offset);
      const renderedLabel = renderInlines(label, assets, formAnswers, definitions, ctx, at);
      checkLinkTarget(target, ctx, at[0]);
      if (isSafeLinkTarget(target)) {
        // SPEC.md §4 "Internal links": every #id target names an id in
        // the body (unknown-id) -- recorded here, checked later once the
        // whole body has rendered (a link may point forward).
        if (target.startsWith('#')) {
          ctx.referencedIds.push({ id: target.slice(1), line: at[0] ?? null });
        }
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        return stash(`<a href="${escapeHtml(target)}"${titleAttr} rel="noopener noreferrer">${renderedLabel}</a>`, undefined, full);
      }
      return stash(`<span class="pmd-link-text">${renderedLabel}</span>`, undefined, full);
    },
  );

  // 4c. Autolinks: <https://...> or <name@example.org> (SPEC.md §3.3,
  // upstream bc80343) -- the address is both the link text and its target.
  work = work.replace(/<(https?:\/\/[^\s<>]+)>/g, (_m, url: string) => {
    return stash(`<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(url)}</a>`);
  });
  work = work.replace(/<([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})>/g, (_m, email: string) => {
    return stash(`<a href="mailto:${escapeHtml(email)}" rel="noopener noreferrer">${escapeHtml(email)}</a>`);
  });

  // 4b. Images and links by reference: [text][name], [name][] and [name],
  // and the same three after a "!" (SPEC.md §3.3).
  work = renderReferences(work, assets, formAnswers, definitions, ctx, stash, linesFrom);

  // 5. Inline directives: :name[content]{attrs}, :name[content], :name{attrs}
  work = work.replace(
    /(^|[^a-zA-Z0-9:]):([a-z][a-z0-9-]*)(?:\[([^\]]*)\])?(?:\{([^}\n]*)\})?/g,
    (full: string, prefix: string, name: string, content: string | undefined, rawAttrs: string | undefined, offset: number, whole: string) => {
      if (content === undefined && rawAttrs === undefined) {
        return full;
      }
      const at = linesFrom(whole, offset + prefix.length);
      const line = at[0];
      const parsedAttrs = rawAttrs ? parseAttributes(rawAttrs) : { classes: [], attrs: {} };
      if (name === 'field' || name === 'check' || name === 'choice') {
        // SPEC.md §4 "Ids"/"Attributes": a field/check/choice is an inline
        // directive too -- its own {#id}/{lang=} is checked the same as
        // any other construct's, not skipped just because this block
        // returns early below instead of falling to the generic branch.
        checkAttrValidity(parsedAttrs, ctx, line);
        const fieldName = parsedAttrs.attrs['name'];
        if (!fieldName || !/^[a-z][a-z0-9-]*$/.test(fieldName)) {
          report(ctx, 'bad-field', `A ${name} needs a name of lowercase letters, digits and hyphens, starting with a letter.`, line);
          return `${prefix}${stash(
            `<span class="pmd-form-invalid" title="bad-field: missing or invalid name">[invalid :${escapeHtml(name)}]</span>`,
          )}`;
        }
        // SPEC.md §4 "Fields": a field/check/choice directive has no
        // content of its own -- content is for the label text beside it.
        if (content !== undefined) {
          report(ctx, 'bad-field', `A ${name} has no content: put its label beside it.`, line);
        }
        // SPEC.md §4 "Fields": a name belongs to one field, to one check,
        // or to the choices of one group, whose values all differ.
        const existing = ctx.fieldNames.get(fieldName);
        if (name === 'choice') {
          const choiceValueForDedup = parsedAttrs.attrs['value'];
          if (!existing) {
            ctx.fieldNames.set(fieldName, { kind: 'choice', line: line ?? null, values: choiceValueForDedup ? new Set([choiceValueForDedup]) : new Set() });
          } else if (existing.kind !== 'choice') {
            report(ctx, 'bad-field', `The name "${fieldName}" is already used by a ${existing.kind}.`, line);
          } else if (choiceValueForDedup) {
            if (existing.values!.has(choiceValueForDedup)) {
              report(ctx, 'bad-field', `The choice "${fieldName}" already has the value "${choiceValueForDedup}".`, line);
            } else {
              existing.values!.add(choiceValueForDedup);
            }
          }
        } else if (existing) {
          report(ctx, 'bad-field', `The name "${fieldName}" is already used by a ${existing.kind}.`, line);
        } else {
          ctx.fieldNames.set(fieldName, { kind: name, line: line ?? null });
        }
        if (name === 'field') {
          const currentValue = formAnswers.get(fieldName) ?? '';
          return `${prefix}${stash(
            `<input type="text" class="pmd-field" data-pmd-field-name="${escapeHtml(fieldName)}" value="${escapeHtml(currentValue)}" />`,
          )}`;
        }
        if (name === 'check') {
          const checked = formAnswers.get(fieldName) === 'yes';
          return `${prefix}${stash(
            `<input type="checkbox" class="pmd-field" data-pmd-field-name="${escapeHtml(fieldName)}"${checked ? ' checked' : ''} />`,
          )}`;
        }
        // choice: a group of radios sharing `name`, one value per directive, at most one chosen per group.
        const choiceValue = parsedAttrs.attrs['value'];
        if (!choiceValue) {
          report(ctx, 'bad-field', `The choice "${fieldName}" needs a value.`, line);
          return `${prefix}${stash(
            `<span class="pmd-form-invalid" title="bad-field: choice has no value">[invalid :choice]</span>`,
          )}`;
        }
        const checked = formAnswers.get(fieldName) === choiceValue;
        return `${prefix}${stash(
          `<input type="radio" class="pmd-field" name="pmd-choice-${escapeHtml(fieldName)}" data-pmd-field-name="${escapeHtml(fieldName)}" data-pmd-field-value="${escapeHtml(choiceValue)}" value="${escapeHtml(choiceValue)}"${checked ? ' checked' : ''} />`,
        )}`;
      }
      if (name === 'page') {
        checkAttrValidity(parsedAttrs, ctx, line);
        // SPEC.md §4 "Page references": a page directive has an `of`
        // attribute and no content -- literal bracket text like `:page[12]`
        // is not a label to display, it's an invalid directive. Missing
        // `of` entirely is the same rule, not a separate one: both are
        // "doesn't have exactly an `of` attribute and nothing else."
        if (content !== undefined || !parsedAttrs.attrs['of']) {
          report(ctx, 'bad-directive', 'A page directive has an "of" attribute and no content.', line);
        }
        const targetId = parsedAttrs.attrs['of'] ?? '?';
        if (parsedAttrs.attrs['of']) {
          // SPEC.md §4 "Page references": `of` names an id in the body
          // (unknown-id) -- checked once the whole body has rendered and
          // every real id has had a chance to be seen (see the deferred
          // pass in renderPmdBodyToHtml).
          ctx.referencedIds.push({ id: parsedAttrs.attrs['of'], line: line ?? null });
        }
        return `${prefix}${stash(
          `<span class="pmd-page-badge" title="Page reference">[page: ${escapeHtml(targetId)}]</span>`,
        )}`;
      }
      const safeTag = SAFE_ELEMENT_NAME_RE.test(name) && !UNSAFE_DIRECTIVE_TAG_NAMES.includes(name)
        ? name
        : 'span';
      const inner = content !== undefined ? renderInlines(content, assets, formAnswers, definitions, ctx, at) : '';
      checkAttrValidity(parsedAttrs, ctx, line);
      return `${prefix}${stash(`<${safeTag}${formatHtmlAttrs(parsedAttrs)}>${inner}</${safeTag}>`, undefined, full.slice(prefix.length))}`;
    },
  );

  // 5b. Raw HTML in a line: a tag, a comment, a processing instruction, a
  // declaration or a CDATA section, found where CommonMark finds them
  // (SPEC.md §3.3, upstream 6c9d3d0). An autolink (step 4c, above) or an
  // escaped "<" (step 1c, above) has already been stashed by this point,
  // so what is left and still looks like one of these forms really is raw
  // HTML -- rendered as the literal text it already would become at step
  // 6 below, but also flagged: PMD gives it no meaning, and a document
  // that holds it, in a line or as a block, is not valid (`raw-html`).
  work = work.replace(
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![a-zA-Z][^>]*>|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[a-zA-Z_:][-a-zA-Z0-9_.:]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/g,
    (full: string, offset: number, whole: string) => {
      report(ctx, 'raw-html', RAW_HTML_MESSAGE, linesFrom(whole, offset)[0]);
      return stash(escapeHtml(full), undefined, full);
    },
  );

  // 6. Escape remaining plain text so raw HTML renders literally.
  work = escapeHtml(work);

  // 7. Strong and emphasis: * or _ (upstream 8c4f6f4 added underscore).
  // Scope limit, stated plainly: this is the simple paired-delimiter form,
  // not CommonMark's full intraword/left-right-flanking delimiter-run
  // algorithm -- an underscore inside a word (`a_b_c`) is treated as
  // emphasis here, where CommonMark would leave it as plain text.
  work = work.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  work = work.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  work = work.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  work = work.replace(/_([^_\n]+)_/g, '<em>$1</em>');

  // 8. Soft breaks inside paragraph become spaces.
  work = work.replace(/\n/g, ' ');

  // 9. Restore protected inline tokens. \u0000 is the sentinel delimiter
  // chosen at line 167 precisely because it cannot appear in real markdown text.
  // eslint-disable-next-line no-control-regex -- intentional sentinel, not an accidental control char
  return work.replace(/\u0000TOK(\d+)\u0000/g, (_m, idxStr: string) => ctx.tokens[Number(idxStr)] ?? '');
}

/** The end of a `:name` that starts an inline directive, so the bracket after it holds the directive's content. */
const DIRECTIVE_NAME_BEFORE_BRACKET_RE = /(?:^|[^a-zA-Z0-9:]):[a-z][a-z0-9-]*$/;

/**
 * Resolves images and links by reference (SPEC.md §3.3): `[text][name]`,
 * `[name][]` and `[name]`, each also after a "!". Brackets that name no
 * definition stay as text. A scan from left to right rather than one
 * replace per form, because what a bracket is depends on what follows it:
 * in `[a][b]` with no definition of `b`, `[a]` is text even if `a` has one,
 * while `[b]` may still be the text of `[b][c]`.
 *
 * Every name resolved is recorded in `ctx.usedDefinitionNames`, so
 * `renderPmdBodyToHtml` can flag a definition nothing names.
 */
function renderReferences(
  text: string,
  assets: ReadonlyMap<string, ResolvedAsset>,
  formAnswers: ReadonlyMap<string, string>,
  definitions: ReadonlyMap<string, LinkDefinition>,
  ctx: RenderContext,
  stash: (html: string, source?: string, consumed?: string) => string,
  linesFrom: (whole: string, offset: number) => readonly number[],
): string {
  if (definitions.size === 0) return text;

  // The name a bracket's content gives, or null if it can't be one: it is
  // blank, or it holds a link or an image, whose brackets no name has.
  const nameOf = (content: string): string | null => {
    let isName = true;
    // eslint-disable-next-line no-control-regex -- the stash sentinel, see renderInlines
    const source = content.replace(/\u0000TOK(\d+)\u0000/g, (_m, idx: string) => {
      const tokenSource = ctx.tokenSources.get(Number(idx));
      if (tokenSource === undefined) isName = false;
      return tokenSource ?? '';
    });
    const name = normalizeDefinitionName(source);
    return isName && name !== '' ? name : null;
  };

  const bracketRe = /(!?)\[([^[\]]*)\](?:\[([^[\]]*)\])?/g;
  let out = '';
  let pos = 0;
  for (let m = bracketRe.exec(text); m !== null; m = bracketRe.exec(text)) {
    const [full, bang, content, second] = m as unknown as [string, string, string, string | undefined];
    const firstLength = bang.length + content.length + 2;

    if (bang === '' && DIRECTIVE_NAME_BEFORE_BRACKET_RE.test(text.slice(0, m.index))) {
      bracketRe.lastIndex = m.index + firstLength;
      continue;
    }

    const secondName = second === undefined ? null : nameOf(second);
    const name = secondName ?? nameOf(content);
    const def = name === null ? undefined : definitions.get(name);
    if (name === null || def === undefined) {
      // Text. What follows it is looked at again on its own.
      bracketRe.lastIndex = m.index + firstLength;
      continue;
    }

    ctx.usedDefinitionNames.add(name);
    const end = m.index + (secondName !== null || second === '' ? full.length : firstLength);
    out += text.slice(pos, m.index) + stash(
      bang === '!'
        ? referencedImageHtml(content, def, assets, ctx)
        : referencedLinkHtml(renderInlines(content, assets, formAnswers, definitions, ctx, linesFrom(text, m.index)), def, ctx),
      undefined,
      text.slice(m.index, end),
    );
    pos = end;
    bracketRe.lastIndex = end;
  }
  return out + text.slice(pos);
}

function referencedImageHtml(alt: string, def: LinkDefinition, assets: ReadonlyMap<string, ResolvedAsset>, ctx: RenderContext): string {
  // The target is written in the definition, so that is the line to fix.
  checkImageTarget(def.target, assets, ctx, def.line);
  if (!def.target.startsWith('asset:')) {
    return `<span class="pmd-blocked-image">[external image blocked: ${escapeHtml(alt)}]</span>`;
  }
  const assetId = def.target.slice('asset:'.length);
  const resolved = assets.get(assetId);
  if (resolved && resolved.mediaType.startsWith('image/')) {
    return `<img src="${resolved.dataUrl}" alt="${escapeHtml(alt)}" />`;
  }
  return `<span class="pmd-missing-asset">[missing asset: ${escapeHtml(assetId)}]</span>`;
}

function referencedLinkHtml(renderedLabel: string, def: LinkDefinition, ctx: RenderContext): string {
  checkLinkTarget(def.target, ctx, def.line);
  if (!isSafeLinkTarget(def.target)) {
    return `<span class="pmd-link-text">${renderedLabel}</span>`;
  }
  if (def.target.startsWith('#')) {
    ctx.referencedIds.push({ id: def.target.slice(1), line: def.line });
  }
  const titleAttr = def.title ? ` title="${escapeHtml(def.title)}"` : '';
  return `<a href="${escapeHtml(def.target)}"${titleAttr} rel="noopener noreferrer">${renderedLabel}</a>`;
}

/**
 * Splits a trailing `{...}` attribute block from a heading line if present.
 */
function splitTrailingAttributes(line: string): { text: string; attrs: ParsedAttributes } {
  const braceIdx = line.indexOf('{');
  if (braceIdx === -1 || !line.trimEnd().endsWith('}')) {
    return { text: line, attrs: { classes: [], attrs: {} } };
  }
  const before = line.slice(0, braceIdx);
  if (before.length > 0 && !before.endsWith(' ')) {
    return { text: line, attrs: { classes: [], attrs: {} } };
  }
  const rawAttrs = line.trimEnd().slice(braceIdx + 1, -1);
  return {
    text: before.trimEnd(),
    attrs: parseAttributes(rawAttrs),
  };
}

/**
 * The attribute block that may end a table row, from the pipe before it. A
 * quoted value may itself hold a pipe or a brace, so the row's last pipe is
 * not always the one before the block.
 */
export const ROW_ATTR_BLOCK_RE = /\|\s*(\{(?:"(?:\\.|[^"\\])*"|[^"{}])*\})$/;

/**
 * Splits a PMD pipe table row into trimmed cell contents while respecting `\|` escapes.
 */
export function splitTableRow(line: string): { cells: string[]; rowAttrs: ParsedAttributes } {
  let working = line.trim();
  let rowAttrs: ParsedAttributes = { classes: [], attrs: {} };

  const attrBlock = ROW_ATTR_BLOCK_RE.exec(working);
  if (attrBlock) {
    rowAttrs = parseAttributes(attrBlock[1]!.slice(1, -1));
    working = working.slice(0, attrBlock.index + 1);
  }

  if (working.startsWith('|')) {
    working = working.slice(1);
  }
  if (working.endsWith('|')) {
    working = working.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < working.length; i += 1) {
    if (working[i] === '\\' && working[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (working[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += working[i];
    }
  }
  cells.push(current.trim());
  return { cells, rowAttrs };
}

export function isTableDelimiterLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) {
    return false;
  }
  const { cells } = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

/**
 * Renders PMD 0.1 `%PMD:body` Markdown text to sanitized HTML for Shadow DOM preview.
 *
 * @Purpose Provides lightweight, pure-TypeScript Markdown rendering without external DOM libraries.
 * @Invariants Escapes raw HTML, resolves `asset:<id>` images, strips dangerous tags/events, and renders Alpha-excluded directives safely.
 * @Parameters `bodyText` Raw `%PMD:body` text; `assets` Resolved document asset map.
 * @FailureModes Never throws; malformed blocks degrade to escaped paragraph text.
 */
export function renderPmdBodyToHtml(
  bodyText: string,
  assets: ReadonlyMap<string, ResolvedAsset> = new Map(),
  formAnswers: ReadonlyMap<string, string> = new Map(),
): string {
  const { html, ctx } = renderBody(bodyText, assets, formAnswers);
  const linesByProblem = new Map<string, number[]>();
  for (const problem of ctx.problems) {
    if (ctx.shownInPlace.has(problem)) continue;
    const text = `${problem.code}: ${problem.message}`;
    const lines = linesByProblem.get(text) ?? [];
    if (problem.line !== null && !lines.includes(problem.line + 1)) lines.push(problem.line + 1);
    linesByProblem.set(text, lines);
  }
  const items = [...linesByProblem].map(([text, lines]) => {
    const where = lines.length === 0 ? '' : ` (line${lines.length === 1 ? '' : 's'} ${lines.join(', ')})`;
    return `<li>${escapeHtml(text + where)}</li>`;
  });
  const errorBanner = items.length > 0 ? `<div data-pmd-invalid="true"><ul class="pmd-body-errors">${items.join('')}</ul></div>` : '';
  return sanitizeHtmlFragment(errorBanner + html);
}

/** Every reason the body is not valid that this package checks, with its line, so an editor can mark it. */
export function getBodyProblems(
  bodyText: string,
  assets: ReadonlyMap<string, ResolvedAsset> = new Map(),
  formAnswers: ReadonlyMap<string, string> = new Map(),
): readonly BodyProblem[] {
  return renderBody(bodyText, assets, formAnswers).ctx.problems;
}

function renderBody(
  bodyText: string,
  assets: ReadonlyMap<string, ResolvedAsset>,
  formAnswers: ReadonlyMap<string, string>,
): { readonly html: string; readonly ctx: RenderContext } {
  const ctx = newRenderContext();
  const rawLines = bodyText.replaceAll('\r', '').split('\n');
  const { definitions, lines, nos } = collectLinkDefinitions(rawLines, ctx);
  const html = renderBlockLines(lines, assets, formAnswers, definitions, ctx, nos);

  // A definition nothing names is not valid either (SPEC.md §4, upstream
  // c1f6f0d) -- checked only now that every reference in the body has had
  // a chance to resolve against it and record its use.
  for (const [name, { line }] of definitions) {
    if (!ctx.usedDefinitionNames.has(name)) {
      report(ctx, 'unused-definition', 'No link or image uses this definition.', line);
    }
  }

  // SPEC.md §4 "Form": every entry of the form section names a field of
  // the body -- checked only now that the body render has collected every
  // real field/check/choice name that actually exists (ctx.fieldNames).
  // Also SPEC.md §4 "Form": "the value of a check is yes or no, and the
  // value of a group of choices is the value of one of them" -- a form
  // entry can name a real field and still hold a value that field could
  // never produce (field itself has no value constraint; only check and
  // choice do).
  for (const [formKey, formValue] of formAnswers) {
    const entry = ctx.fieldNames.get(formKey);
    if (!entry) {
      report(ctx, 'bad-form', `The form has an answer for "${formKey}", but the body has no field of that name.`, null);
    } else if (entry.kind === 'check' && formValue !== 'yes' && formValue !== 'no') {
      report(ctx, 'bad-form', `The answer to the check "${formKey}" must be yes or no, not "${formValue}".`, entry.line);
    } else if (entry.kind === 'choice' && !entry.values?.has(formValue)) {
      report(ctx, 'bad-form', `"${formValue}" is not one of the choices of "${formKey}".`, entry.line);
    }
  }

  // SPEC.md §4 "Internal links"/"Page references": every #id target and
  // every page directive's `of` names an id in the body (unknown-id) --
  // checked only now that the whole body has rendered and every real id
  // has had a chance to be seen (a link, same as a reference definition,
  // may point forward to something later in the document).
  for (const { id, line } of ctx.referencedIds) {
    if (!ctx.seenIds.has(id)) {
      report(ctx, 'unknown-id', `Nothing in the body has the id "${id}".`, line);
    }
  }

  return { html, ctx };
}

/**
 * Renders a `::: table {attrs}` directive using the real SPEC.md §3.5
 * parser/validator (`../table/parse.js`), not the generic container-
 * directive path -- so typed columns and formulas are actually checked,
 * not just displayed as plain Markdown table text.
 */
/** 1 + however many further places (to the right, in the same row) resolve via `joins` to this exact owner. */
function spanAttrs(colSpan: number, rowSpan: number): string {
  const c = colSpan > 1 ? ` colspan="${colSpan}"` : '';
  const r = rowSpan > 1 ? ` rowspan="${rowSpan}"` : '';
  return c + r;
}

/** `style="text-align: ..."` for a physical column's own delimiter-row alignment, or nothing for a column the delimiter row left unmarked (SPEC.md §3.1/CommonMark: no explicit alignment, not "left"). */
function alignAttr(align: ColumnAlign): string {
  return align === null ? '' : ` style="text-align: ${align}"`;
}

function renderTableDirective(
  innerLines: readonly string[],
  directiveAttrs: ParsedAttributes,
  assets: ReadonlyMap<string, ResolvedAsset>,
  formAnswers: ReadonlyMap<string, string>,
  definitions: ReadonlyMap<string, LinkDefinition>,
  ctx: RenderContext,
  openLine: number | undefined,
  innerNos: readonly number[],
): string {
  const lineOf = (sourceLine: number | null | undefined): number | undefined => (sourceLine == null ? openLine : innerNos[sourceLine]);
  const reportInPlace = (errors: readonly TableError[]): void => {
    for (const e of errors) ctx.shownInPlace.add(report(ctx, e.code, e.message, lineOf(e.sourceLine)));
  };
  const parsed = parseTableDirective(innerLines, directiveAttrs.attrs);
  checkAttrValidity(directiveAttrs, ctx, openLine);
  const attrHtml = formatHtmlAttrs(directiveAttrs);

  if (!parsed.ok) {
    const errors = [...parsed.errors].sort((a, b) => (a.sourceLine ?? -1) - (b.sourceLine ?? -1));
    reportInPlace(errors);
    const items = errors.map((e: TableError) => `<li>${escapeHtml(e.code)}: ${escapeHtml(e.message)}</li>`).join('');
    return `<div data-pmd-directive="table" data-pmd-invalid="true"${attrHtml}><ul class="pmd-table-errors">${items}</ul></div>`;
  }

  const table: ParsedTable = parsed.value;
  const formulaErrors = checkTableFormulas(table);
  reportInPlace(formulaErrors);
  const wrongValueByCell = new Map<string, string>();
  for (const e of formulaErrors) {
    if (e.code !== 'wrong-value' || e.rowIdx === undefined || e.colIdx === undefined) continue;
    wrongValueByCell.set(`${e.rowIdx}:${e.colIdx}`, e.message);
  }

  const headerHtml =
    table.headerRows.length > 0
      ? `<thead>${table.headerRows
          .map((headerRow, hr) =>
            `<tr>${headerRow
              .map((text, hc) => {
                if (table.headerJoins.has(`${hr}:${hc}`)) return '';
                const colSpan = colSpanOf(table.headerJoins, hr, hc);
                const rowSpan = rowSpanOf(table.headerJoins, hr, hc);
                const alignStyle = alignAttr(table.columnAlign[hc] ?? null);
                return `<th${spanAttrs(colSpan, rowSpan)}${alignStyle}>${renderInlines(text, assets, formAnswers, definitions, ctx, [lineOf(table.headerLines[hr]) ?? 0])}</th>`;
              })
              .join('')}</tr>`,
          )
          .join('')}</thead>`
      : '';

  const bodyHtml = table.rows
    .map((row, rowIdx) => {
      const cellsHtml = row.cells
        .map((cellText, colIdx) => {
          if (table.bodyJoins.has(`${rowIdx}:${colIdx}`)) return '';
          const colSpan = colSpanOf(table.bodyJoins, rowIdx, colIdx);
          const rowSpan = rowSpanOf(table.bodyJoins, rowIdx, colIdx);
          const flagged = wrongValueByCell.get(`${rowIdx}:${colIdx}`);
          const flagAttr = flagged ? ` data-pmd-wrong-value="true" title="${escapeHtml(flagged)}"` : '';
          const isRowHeader = colIdx < table.headerColumns;
          const tag = isRowHeader ? 'th' : 'td';
          const alignStyle = alignAttr(table.columnAlign[colIdx] ?? null);
          return `<${tag}${spanAttrs(colSpan, rowSpan)}${alignStyle}${flagAttr}>${renderInlines(cellText, assets, formAnswers, definitions, ctx, [lineOf(row.sourceLine) ?? 0])}</${tag}>`;
        })
        .join('');
      // SPEC.md §4 "Ids": a structured table row is one of the construct
      // kinds an {#id} can attach to -- checked here the same way every
      // other id-bearing construct is, since this row's own attrs went
      // through table/parse.ts's own parsing, not formatHtmlAttrs.
      let idAttr = '';
      if (row.id) {
        if (ctx.seenIds.has(row.id)) {
          report(ctx, 'duplicate-id', `The id "${row.id}" is already used.`, lineOf(row.sourceLine));
        } else {
          ctx.seenIds.add(row.id);
        }
        idAttr = ` id="${escapeHtml(row.id)}"`;
      }
      return `<tr${idAttr}>${cellsHtml}</tr>`;
    })
    .join('');

  const captionHtml = table.caption ? `<p class="pmd-table-caption">${renderInlines(table.caption, assets, formAnswers, definitions, ctx, [lineOf(table.captionLine) ?? 0])}</p>` : '';
  const errorBannerHtml =
    formulaErrors.length > 0
      ? `<ul class="pmd-table-errors">${formulaErrors.map((e) => `<li>${escapeHtml(e.code)}: ${escapeHtml(e.message)}</li>`).join('')}</ul>`
      : '';

  return (
    `<div data-pmd-directive="table"${attrHtml}>` +
    `<table>${headerHtml}<tbody>${bodyHtml}</tbody></table>` +
    errorBannerHtml +
    captionHtml +
    `</div>`
  );
}

/**
 * Expands a line's leading tabs (mixed with spaces) to the spaces they
 * stand for, each reaching the next column that is a multiple of four
 * (SPEC.md §3.1, upstream 171b34c). The rest of the line is untouched --
 * a tab elsewhere on the line (inside text) is not a case this governs.
 */
function expandLeadingTabs(line: string): string {
  let col = 0;
  let i = 0;
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) {
    col += line[i] === '\t' ? 4 - (col % 4) : 1;
    i += 1;
  }
  return i === 0 ? line : ' '.repeat(col) + line.slice(i);
}

/**
 * For testing whether a line starts a new block: up to three leading
 * spaces say nothing, as in CommonMark (SPEC.md §3.1, upstream 4cb967b)
 * -- applies to headings, quotes, list markers, table rows, and the
 * lines that open/close a directive or a code fence alike. Tabs are
 * expanded first, so a line starting with a tab (= four columns) is
 * NOT eligible for this tolerance, matching the four-space indented-
 * code-block boundary.
 */
export function blockStartView(line: string): string {
  const expanded = expandLeadingTabs(line);
  const m = /^( {0,3})(.*)$/.exec(expanded);
  return m ? m[2]! : expanded;
}

const THEMATIC_BREAK_RE = /^(?:-[ \t]*){3,}$|^(?:\*[ \t]*){3,}$|^(?:_[ \t]*){3,}$/;

/**
 * Whether a (block-start-view) line starts some block other than a plain
 * paragraph -- used both to stop paragraph collection and to decide
 * whether a line lazily continues an open paragraph inside a quote or
 * list item without repeating the quote's "&gt;" or the item's
 * indentation (SPEC.md §3.1, upstream 690415d/6c9d3d0).
 */
function startsNonParagraphBlock(blockStartViewLine: string): boolean {
  return (
    THEMATIC_BREAK_RE.test(blockStartViewLine) ||
    // A pure "=" or "-" run of any length (not just 3+) must also stop
    // paragraph continuation, so a setext heading's underline (SPEC.md
    // §3.1, upstream 1f28bf0) gets a chance to be recognized as one,
    // rather than being silently absorbed as more paragraph text.
    /^(?:=+|-+)[ \t]*$/.test(blockStartViewLine) ||
    /^#{1,6}(?:[ \t]|$)/.test(blockStartViewLine) ||
    /^<!--|^<\?|^<![a-zA-Z]|^<!\[CDATA\[/.test(blockStartViewLine) ||
    HTML_TAG_START_RE.test(blockStartViewLine) ||
    /^(?:`{3,}|~{3,})/.test(blockStartViewLine) ||
    /^>/.test(blockStartViewLine) ||
    /^:{2,}/.test(blockStartViewLine) ||
    /^[-*+](?: |$)/.test(blockStartViewLine) ||
    /^\d{1,9}[.)](?: |$)/.test(blockStartViewLine) ||
    blockStartViewLine.trimStart().startsWith('|')
  );
}

/** Bullet or ordered-list marker at the start of a (block-start-tolerant) line, with the text following it, if any, and how many spaces separate them. */
const BULLET_MARKER_RE = /^([-*+])(?:( +)(.*))?$/;
const ORDERED_MARKER_RE = /^(\d{1,9})[.)](?:( +)(.*))?$/;

const DIRECTIVE_CLOSE_RE = /^:{3,}\s*$/;

const HTML_PRE_LIKE_RE = /^<\/?(pre|script|style|textarea)(?:[ \t>]|$)/i;
const HTML_TAG_START_RE = /^<\/?[a-zA-Z][a-zA-Z0-9-]*(?:[ \t>]|\/>|$)/;

/** For a line that starts a block of HTML, whether a line is its last, or null for a block that ends before a blank line. */
function htmlBlockEnd(line: string): ((l: string) => boolean) | null {
  if (/^<!--/.test(line)) return (l) => l.includes('-->');
  if (/^<\?/.test(line)) return (l) => l.includes('?>');
  if (/^<!\[CDATA\[/.test(line)) return (l) => l.includes(']]>');
  if (/^<![a-zA-Z]/.test(line)) return (l) => l.includes('>');
  if (HTML_PRE_LIKE_RE.test(line)) return (l) => /<\/(?:pre|script|style|textarea)>/i.test(l);
  return null;
}

function startsHtmlBlock(line: string): boolean {
  return /^(?:<!--|<\?|<![a-zA-Z]|<!\[CDATA\[)/.test(line) || HTML_TAG_START_RE.test(line);
}

/**
 * The index of the line that closes the directive that `lines[open]`
 * opens, or null if none does. Any line of three or more colons closes the
 * innermost open directive, however many colons opened it (SPEC.md §3.1).
 * Colons in a code block or in a list item inside the directive close
 * nothing of it, and a directive that opens in a block of HTML is text.
 */
export function findDirectiveEnd(lines: readonly string[], open: number): number | null {
  let depth = 1;
  let i = open + 1;
  while (i < lines.length) {
    const line = blockStartView(lines[i] ?? '');
    const fence = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      const closeRe = new RegExp(`^ {0,3}\\${fence[0]!}{${fence.length},}\\s*$`);
      i += 1;
      while (i < lines.length && !closeRe.test(lines[i] ?? '')) i += 1;
      i += 1;
      continue;
    }
    if (startsHtmlBlock(line)) {
      const isLast = htmlBlockEnd(line);
      while (i < lines.length) {
        const cur = lines[i] ?? '';
        if (DIRECTIVE_CLOSE_RE.test(blockStartView(cur)) || (isLast === null && cur.trim() === '')) break;
        i += 1;
        if (isLast?.(cur)) break;
      }
      continue;
    }
    const item = THEMATIC_BREAK_RE.test(line) ? null : (BULLET_MARKER_RE.exec(line) ?? ORDERED_MARKER_RE.exec(line));
    if (item) {
      const markerWidth = /^\d/.test(line) ? item[1]!.length + 1 : 1;
      const contentStartCol = markerWidth + (item[3] ? Math.min(item[2]!.length, 4) : 1);
      let afterBlank = false;
      i += 1;
      while (i < lines.length) {
        const cur = expandLeadingTabs(lines[i] ?? '');
        const blank = cur.trim() === '';
        const isInItem = blank || cur.length - cur.trimStart().length >= contentStartCol;
        if (!isInItem && (afterBlank || startsNonParagraphBlock(blockStartView(cur)))) break;
        afterBlank = blank;
        i += 1;
      }
      continue;
    }
    if (DIRECTIVE_CLOSE_RE.test(line)) {
      depth -= 1;
      if (depth === 0) return i;
    } else if (/^:{3,}\s+[a-z][a-z0-9-]*/.test(line)) {
      depth += 1;
    }
    i += 1;
  }
  return null;
}

function renderBlockLines(
  lines: readonly string[],
  assets: ReadonlyMap<string, ResolvedAsset>,
  formAnswers: ReadonlyMap<string, string>,
  definitions: ReadonlyMap<string, LinkDefinition>,
  ctx: RenderContext,
  /** The body line of each of `lines`. Every block takes an unbroken run of lines, so what it holds has a slice of this. */
  nos: readonly number[],
): string {
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const start = i;
    const rawLine = lines[i] ?? '';
    if (rawLine.trim() === '') {
      i += 1;
      continue;
    }
    // One to three leading spaces say nothing before any block start
    // (SPEC.md §3.1, upstream 4cb967b); tabs expand to the next
    // multiple-of-four column first (upstream 171b34c).
    const line = blockStartView(rawLine);

    // Fenced code block: backticks or tildes (SPEC.md §3.1, upstream
    // 0893633). With no closing line the block's content still extends to
    // where its container ends, via this loop's own i < lines.length
    // bound -- that parsing behavior needed no change. But the document
    // as a whole is then not valid (`unclosed-fence`, upstream 403fb94):
    // a separate, additional document-level check, flagged below once the
    // loop runs out of lines rather than finding a real closing line.
    const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      const fence = fenceMatch[1]!;
      const fenceChar = fence[0]!;
      const info = fenceMatch[2]?.trim() ?? '';
      const codeLines: string[] = [];
      i += 1;
      const closeRe = new RegExp(`^ {0,3}\\${fenceChar}{${fence.length},}\\s*$`);
      while (i < lines.length && !closeRe.test(lines[i] ?? '')) {
        const rawCodeLine = lines[i] ?? '';
        // SPEC.md §3.1: unescape leading `\%PMD:` inside code blocks.
        const unescaped = /^\\+(%PMD:.*)$/.test(rawCodeLine) ? rawCodeLine.slice(1) : rawCodeLine;
        codeLines.push(unescaped);
        i += 1;
      }
      if (i >= lines.length) {
        report(ctx, 'unclosed-fence', `This code block has no closing ${fence} line.`, nos[start]);
      }
      i += 1;
      const langClass = info && /^[a-zA-Z0-9_-]+$/.test(info) ? ` class="language-${escapeHtml(info)}"` : '';
      out.push(`<pre><code${langClass}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Container directive: ::: name {attrs}
    const dirOpenMatch = /^(:{3,})\s+([a-z][a-z0-9-]*)(?:\s+\{([^}]*)\})?\s*$/.exec(line);
    if (dirOpenMatch) {
      const name = dirOpenMatch[2]!;
      const attrs = dirOpenMatch[3] ? parseAttributes(dirOpenMatch[3]) : { classes: [], attrs: {} };
      const end = findDirectiveEnd(lines, start);
      const innerLines = lines.slice(start + 1, end ?? lines.length);
      i = end === null ? lines.length : end + 1;
      if (end === null) {
        // A closing line that was commented out: PMD has no comments.
        const spoiled = innerLines.findIndex((l) => /^\s*[#%/;\\]+\s*:{3,}\s*$/.test(l));
        const hint = spoiled === -1 ? '' : ` Line ${(nos[start + 1 + spoiled] ?? 0) + 1} doesn't close it, because of what is before its colons.`;
        report(ctx, 'unclosed-directive', `This ${name} block has no closing ${dirOpenMatch[1]!} line.${hint}`, nos[start]);
      }
      // A table that is never closed holds the rest of the document too.
      // Read as a table, every line of that would be an error of its own,
      // so it is read as any other directive: the one error is the line
      // that opens it.
      if (name === 'table' && end !== null) {
        out.push(renderTableDirective(innerLines, attrs, assets, formAnswers, definitions, ctx, nos[start], nos.slice(start + 1)));
        continue;
      }

      const safeTag = SAFE_ELEMENT_NAME_RE.test(name) && !UNSAFE_DIRECTIVE_TAG_NAMES.includes(name)
        ? name
        : 'div';
      const innerHtml = renderBlockLines(innerLines, assets, formAnswers, definitions, ctx, nos.slice(start + 1));
      checkAttrValidity(attrs, ctx, nos[start]);
      out.push(`<${safeTag} data-pmd-directive="${escapeHtml(name)}"${formatHtmlAttrs(attrs)}>${innerHtml}</${safeTag}>`);
      continue;
    }

    // Leaf directive: :: name {attrs}
    const leafMatch = /^::\s+([a-z][a-z0-9-]*)(?:\s+\{([^}]*)\})?\s*$/.exec(line);
    if (leafMatch) {
      const name = leafMatch[1]!;
      const attrs = leafMatch[2] ? parseAttributes(leafMatch[2]) : { classes: [], attrs: {} };
      if (name === 'page-break') {
        out.push('<hr class="pmd-page-break" data-pmd-directive="page-break" />');
      } else {
        const safeTag = SAFE_ELEMENT_NAME_RE.test(name) && !UNSAFE_DIRECTIVE_TAG_NAMES.includes(name)
          ? name
          : 'div';
        checkAttrValidity(attrs, ctx, nos[start]);
        out.push(`<${safeTag} data-pmd-directive="${escapeHtml(name)}"${formatHtmlAttrs(attrs)}></${safeTag}>`);
      }
      i += 1;
      continue;
    }

    // Thematic break: three or more hyphens, asterisks or underscores,
    // all the same (SPEC.md §3.1, upstream e32f490). A line that can be
    // one is one, and no list item (upstream 51dc04d) -- checked before
    // the bulleted-list branch below, so this always wins the ambiguity.
    // Straight under an open paragraph, a run of only hyphens (or
    // equals signs) is a setext heading underline instead (1f28bf0),
    // which the paragraph branch below handles before falling through
    // to here, so this is only reached when no paragraph was open.
    if (THEMATIC_BREAK_RE.test(line)) {
      out.push('<hr />');
      i += 1;
      continue;
    }

    // ATX headings: "#" to "######", then a space/tab and text, or
    // nothing at all -- an empty heading (SPEC.md §3.1, upstream
    // c235d19). A run of "#" at the end of the line, after a space or
    // tab, closes the heading and is no part of its text.
    const headingMatch = /^(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      // The one separator space can do double duty: in "## ##" it is both
      // "after the marker" and "before the closing run", so a rest that is
      // ENTIRELY hashes (that single space already consumed) is a closing
      // run over empty text, not text that happens to be "##".
      let rest = headingMatch[2] ?? '';
      rest = /^#+[ \t]*$/.test(rest) ? '' : rest.replace(/[ \t]+#+[ \t]*$/, '');
      const { text, attrs } = splitTrailingAttributes(rest);
      checkAttrValidity(attrs, ctx, nos[start]);
      out.push(`<h${level}${formatHtmlAttrs(attrs)}>${renderInlines(text, assets, formAnswers, definitions, ctx, nos.slice(start, start + 1))}</h${level}>`);
      i += 1;
      continue;
    }

    // Raw HTML block: a line that starts an HTML block the way
    // CommonMark's own conditions do (SPEC.md §3.1, upstream
    // 6c9d3d0/c1f6f0d). PMD gives HTML no meaning -- read so everything
    // around it reads as CommonMark would; its own lines are shown
    // exactly as written, not parsed as real markup. Scope limit: any
    // recognized tag name ends a block at the next blank line, not just
    // CommonMark's specific list of block-level tag names with its own
    // "alone on the line, doesn't interrupt a paragraph" nuance for an
    // unrecognized tag like <span> -- a reasonable, simpler approximation.
    // Reported as the document-level validity error
    // section 4 calls for: "a document that holds one is not valid"
    // (`raw-html`) -- a block of HTML, or one in a line (renderInlines'
    // own step 5b), either one.
    if (startsHtmlBlock(line)) {
      report(ctx, 'raw-html', RAW_HTML_MESSAGE, nos[start]);
      const htmlLines: string[] = [];
      const isLast = htmlBlockEnd(line);
      while (i < lines.length && (isLast !== null || (lines[i] ?? '').trim() !== '')) {
        const cur = lines[i] ?? '';
        htmlLines.push(cur);
        i += 1;
        if (isLast?.(cur)) break;
      }
      out.push(`<pre class="pmd-html-block">${escapeHtml(htmlLines.join('\n'))}</pre>`);
      continue;
    }

    // Blockquote. A line of a paragraph inside it need not repeat the
    // "&gt;" (lazy continuation, SPEC.md §3.1, upstream 690415d) as long
    // as it doesn't itself start some other block.
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      let quoteHasOpenParagraph = false;
      while (i < lines.length) {
        const cur = blockStartView(lines[i] ?? '');
        if (cur.startsWith('>')) {
          const content = cur.replace(/^>[ \t]?/, '');
          quoteLines.push(content);
          quoteHasOpenParagraph = content.trim() !== '' && !startsNonParagraphBlock(content);
          i += 1;
        } else if (quoteHasOpenParagraph && cur.trim() !== '' && !startsNonParagraphBlock(cur)) {
          quoteLines.push(cur);
          i += 1;
        } else {
          break;
        }
      }
      out.push(`<blockquote>${renderBlockLines(quoteLines, assets, formAnswers, definitions, ctx, nos.slice(start))}</blockquote>`);
      continue;
    }

    // Pipe table
    if (line.trimStart().startsWith('|')) {
      const tableLines: string[] = [];
      let scan = i;
      let delimRelIdx = -1;
      while (scan < lines.length && (lines[scan] ?? '').trimStart().startsWith('|')) {
        if (delimRelIdx === -1 && isTableDelimiterLine(lines[scan]!)) {
          delimRelIdx = tableLines.length;
        }
        tableLines.push(lines[scan]!);
        scan += 1;
      }
      if (delimRelIdx >= 1) {
        const headerRows = tableLines.slice(0, delimRelIdx);
        const bodyRows = tableLines.slice(delimRelIdx + 1);
        const delimiterCellCount = splitTableRow(tableLines[delimRelIdx]!).cells.length;

        // SPEC.md §3.1: "Every row has the same number of cells as the
        // delimiter row." Previously unchecked here -- a mismatched row
        // just rendered ragged with no indication anything was wrong
        // (#17, found via the pmd-rs reference implementation's own
        // invalid-sample set, which correctly rejects this case).
        const isMismatched = (row: string): boolean => splitTableRow(row).cells.length !== delimiterCellCount;
        const mismatchedRow = tableLines.find(isMismatched);

        if (mismatchedRow !== undefined) {
          const actual = splitTableRow(mismatchedRow).cells.length;
          tableLines.forEach((row, idx) => {
            if (!isMismatched(row)) return;
            const message = `This row has ${splitTableRow(row).cells.length} cells, but the delimiter row has ${delimiterCellCount}.`;
            ctx.shownInPlace.add(report(ctx, 'bad-table', message, nos[start + idx]));
          });
          out.push(
            `<div data-pmd-invalid="true"><ul class="pmd-table-errors">` +
              `<li>${escapeHtml('bad-table')}: ${escapeHtml(
                `Row has ${actual} cell(s), but the delimiter row has ${delimiterCellCount}. Every row must have the same number of cells as the delimiter row.`,
              )}</li></ul></div>`,
          );
          i = scan;
          continue;
        }

        const thead = headerRows
          .map((row, idx) => {
            const { cells } = splitTableRow(row);
            return `<tr>${cells.map((c) => `<th>${renderInlines(c, assets, formAnswers, definitions, ctx, nos.slice(start + idx, start + idx + 1))}</th>`).join('')}</tr>`;
          })
          .join('');
        const tbody = bodyRows
          .map((row, idx) => {
            const rowNos = nos.slice(start + delimRelIdx + 1 + idx, start + delimRelIdx + 2 + idx);
            const { cells, rowAttrs } = splitTableRow(row);
            checkAttrValidity(rowAttrs, ctx, rowNos[0]);
            return `<tr${formatHtmlAttrs(rowAttrs)}>${cells.map((c) => `<td>${renderInlines(c, assets, formAnswers, definitions, ctx, rowNos)}</td>`).join('')}</tr>`;
          })
          .join('');
        out.push(`<table><thead>${thead}</thead><tbody>${tbody}</tbody></table>`);
        i = scan;
        continue;
      }
    }

    // Bulleted ("-", "*" or "+") or ordered ("<n>." or "<n>)") list
    // (SPEC.md §3.1, upstream 51dc04d/861b409). An item beginning with a
    // different one of the three bullet marks starts another list.
    const bulletHead = BULLET_MARKER_RE.exec(line);
    const orderedHead = ORDERED_MARKER_RE.exec(line);
    if (bulletHead || orderedHead) {
      const ordered = orderedHead !== null;
      const listTag = ordered ? 'ol' : 'ul';
      const markerChar = ordered ? null : bulletHead![1]!;
      const items: string[] = [];

      while (i < lines.length) {
        let firstItemLine = i;
        const curView = blockStartView(lines[i] ?? '');
        const head = ordered ? ORDERED_MARKER_RE.exec(curView) : BULLET_MARKER_RE.exec(curView);
        if (!head) break;
        if (!ordered && head[1] !== markerChar) break;

        // Content starts where its text starts on the marker's line, one
        // to four spaces after it; with nothing after the marker, content
        // starts one space past it, on the next line (SPEC.md §3.1,
        // upstream fd439f7/4cb967b/690415d).
        const markerWidth = ordered ? head[1]!.length + 1 : 1;
        const spacesAfter = head[2];
        const firstContent = head[3];
        const itemLines: string[] = [];
        let contentStartCol: number;
        let itemHasOpenParagraph: boolean;
        if (spacesAfter === undefined || firstContent === undefined || firstContent === '') {
          contentStartCol = markerWidth + 1;
          firstItemLine = i + 1;
          itemHasOpenParagraph = false;
        } else {
          contentStartCol = markerWidth + Math.min(spacesAfter.length, 4);
          // A task list box is read before a link is (SPEC.md §3.1): the
          // backslash keeps `[x]` text though a definition has the name `x`.
          itemLines.push(/^\[[xX]\](?:[ \t]|$)/.test(firstContent) ? `\\${firstContent}` : firstContent);
          itemHasOpenParagraph = !startsNonParagraphBlock(firstContent);
        }
        i += 1;

        while (i < lines.length) {
          const expanded = expandLeadingTabs(lines[i] ?? '');
          if (expanded.trim() === '') {
            itemLines.push('');
            itemHasOpenParagraph = false;
            i += 1;
            continue;
          }
          const leadingSpaces = expanded.length - expanded.trimStart().length;
          if (leadingSpaces >= contentStartCol) {
            const content = expanded.slice(contentStartCol);
            itemLines.push(content);
            itemHasOpenParagraph = !startsNonParagraphBlock(blockStartView(content));
            i += 1;
            continue;
          }
          // Lazy continuation: a line indented less than the item's
          // content, but plain paragraph text (starts no other block),
          // continues an already-open paragraph without the indentation
          // (SPEC.md §3.1, upstream 690415d).
          const asBlockStart = blockStartView(expanded);
          if (itemHasOpenParagraph && !startsNonParagraphBlock(asBlockStart)) {
            itemLines.push(asBlockStart);
            i += 1;
            continue;
          }
          break;
        }
        items.push(`<li>${renderBlockLines(itemLines, assets, formAnswers, definitions, ctx, nos.slice(firstItemLine))}</li>`);
      }
      out.push(`<${listTag}>${items.join('')}</${listTag}>`);
      continue;
    }

    // Paragraph, or a setext heading if immediately followed by a line of
    // only "=" (level 1) or only "-" (level 2) -- the line is of any
    // length, and is consumed as the heading's underline, not left as a
    // separate block or more paragraph text (SPEC.md §3.1, upstream
    // 1f28bf0).
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !startsNonParagraphBlock(blockStartView(lines[i] ?? ''))) {
      paraLines.push(lines[i]!);
      i += 1;
    }
    const setextMatch = i < lines.length ? /^(=+|-+)[ \t]*$/.exec(blockStartView(lines[i] ?? '')) : null;
    if (setextMatch) {
      const level = setextMatch[1]!.startsWith('=') ? 1 : 2;
      const { text, attrs } = splitTrailingAttributes(paraLines.join(' '));
      checkAttrValidity(attrs, ctx, nos[start]);
      out.push(`<h${level}${formatHtmlAttrs(attrs)}>${renderInlines(text, assets, formAnswers, definitions, ctx, nos.slice(start, start + 1))}</h${level}>`);
      i += 1;
      continue;
    }
    out.push(`<p>${renderInlines(paraLines.join('\n'), assets, formAnswers, definitions, ctx, nos.slice(start, i))}</p>`);
  }

  return out.join('\n');
}

/**
 * Prepares `%PMD:style` CSS for safe Shadow DOM injection in Alpha Basic Layout Preview.
 *
 * @Purpose Strips `@page` / `@font-face` / `@import` blocks and resolves `asset:<id>` references.
 * @Invariants Uses only the document's own assets; safe for Shadow DOM `<style>` tags.
 * @Parameters `rawStyle` Raw `%PMD:style` CSS string; `assets` Resolved document asset map.
 * @FailureModes None.
 */
export function preparePreviewStylesheet(
  rawStyle: string,
  assets: ReadonlyMap<string, ResolvedAsset> = new Map(),
): string {
  // Remove CSS comments first, then @font-face and @import, and strip nested @page blocks.
  let css = rawStyle.replace(/\/\*[\s\S]*?\*\//g, '');
  css = css.replace(/@font-face\s*\{[^}]*\}/gi, '');
  css = css.replace(/@import\b[^;]*;/gi, '');

  // Strip balanced @page blocks (which contain nested @bottom-center etc.).
  css = stripAtRuleBlocks(css, '@page');

  // Neutralize potentially unsafe CSS values.
  css = css.replace(/expression\s*\(/gi, 'invalid-expression(');
  css = css.replace(/javascript\s*:/gi, 'invalid-scheme:');

  // Names are compared as the browser reads them.
  css = decodeCssNameEscapes(css);
  css = css.replace(/@import\b[^;]*(?:;|$)/gi, '');

  // The host element belongs to the editor, not the document.
  css = css.replace(/:host\b/gi, ':not(*)');

  // Resolve url(asset:<id>) references to safe data URLs.
  css = css.replace(/url\(\s*["']?asset:([a-z0-9][a-z0-9._-]*)["']?\s*\)/gi, (_m, id: string) => {
    const asset = assets.get(id);
    return asset ? `url("${asset.dataUrl}")` : 'none';
  });

  // A document is self-contained: its images are its own assets.
  css = css.replace(/url\((?!\s*["']?\s*data:)/gi, 'invalid-url(');
  css = css.replace(/(?:-webkit-)?image-set\(|\b(?:image|src)\(/gi, 'invalid-image(');

  // Escape for the <style> element. Keep this last.
  return css.replace(/<\//g, '<\\/').trim();
}

/**
 * Writes escaped ASCII letters and `-` as themselves. Other escapes keep
 * their meaning; a hex one gets the space that ends it.
 */
function decodeCssNameEscapes(css: string): string {
  return css.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|\s)?|([\s\S]))/gi, (whole, hex: string | undefined, char: string | undefined) => {
    const code = hex ? parseInt(hex, 16) : char!.charCodeAt(0);
    const decoded = code < 0x80 ? String.fromCharCode(code) : '';
    if (/^[a-z-]$/i.test(decoded)) return decoded;
    return hex ? `\\${hex} ` : whole;
  });
}

function stripAtRuleBlocks(css: string, atRule: string): string {
  let out = '';
  let idx = 0;
  const lower = css.toLowerCase();
  const needle = atRule.toLowerCase();

  while (idx < css.length) {
    const found = lower.indexOf(needle, idx);
    if (found === -1) {
      out += css.slice(idx);
      break;
    }
    out += css.slice(idx, found);
    const openBrace = css.indexOf('{', found);
    if (openBrace === -1) {
      break;
    }
    let depth = 1;
    let cursor = openBrace + 1;
    while (cursor < css.length && depth > 0) {
      if (css[cursor] === '{') {
        depth += 1;
      } else if (css[cursor] === '}') {
        depth -= 1;
      }
      cursor += 1;
    }
    idx = cursor;
  }

  return out;
}

/**
 * Marks what is not valid in red. Kept apart from the base styles because it
 * goes after the document's own stylesheet, which must not be able to make an
 * error look like ordinary text by accident. It sets both text and background,
 * so it stays readable whatever colours the document uses.
 */
const VALIDATION_CSS = `
  .pmd-preview-root ul.pmd-table-errors,
  .pmd-preview-root ul.pmd-body-errors {
    margin: 0.75rem 0;
    padding: 0.5rem 0.75rem 0.5rem 1.75rem;
    border: 1px solid #b3261e;
    border-left-width: 4px;
    border-radius: 4px;
    background: #fdecea;
    color: #8c1d18;
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .pmd-preview-root ul.pmd-table-errors li,
  .pmd-preview-root ul.pmd-body-errors li {
    color: inherit;
  }
  .pmd-preview-root td[data-pmd-wrong-value],
  .pmd-preview-root th[data-pmd-wrong-value] {
    background: #fdecea;
    color: #8c1d18;
    outline: 2px solid #b3261e;
    outline-offset: -2px;
  }
`;

const BASE_SHADOW_PREVIEW_CSS = `
:host {
  all: initial;
  display: block;
  contain: paint;
  color: #1a1a1a;
  background-color: #ffffff;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 16px;
  line-height: 1.55;
}
.pmd-preview-root {
  color: #1a1a1a;
  background-color: #ffffff;
  max-width: 74ch;
  margin: 0 auto;
  padding: 20px 24px;
  box-sizing: border-box;
}
.pmd-meta-card {
  border: 1px solid #d8dde3;
  border-radius: 6px;
  padding: 12px 14px;
  margin-bottom: 18px;
  background: #f8fafc;
}
.pmd-meta-title {
  margin: 0 0 6px 0;
  font-size: 1.15em;
  font-weight: 700;
}
.pmd-meta-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  font-size: 0.85em;
  color: #475569;
}
.pmd-preview-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}
.pmd-preview-pill {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  background: #f1f5f9;
  color: #334155;
}
.pmd-preview-pill-stale {
  border-color: #d97706;
  background: #fffbeb;
  color: #92400e;
}
.pmd-form-badge, .pmd-page-badge {
  display: inline-block;
  font-family: monospace;
  font-size: 0.82em;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid #94a3b8;
  background: #f1f5f9;
  color: #334155;
}
.pmd-page-break {
  border: none;
  border-top: 2px dashed #94a3b8;
  margin: 20px 0;
}
table {
  border-collapse: collapse;
  width: 100%;
  margin: 12px 0;
}
th, td {
  border: 1px solid #cbd5e1;
  padding: 6px 10px;
}
img {
  max-width: 100%;
  height: auto;
}
pre {
  background: #f3f4f6;
  padding: 10px 12px;
  border-radius: 4px;
  overflow-x: auto;
}
mark {
  background-color: #ffe98a;
  padding: 0 2px;
}
`;

/**
 * Builds the complete isolated Shadow DOM HTML/CSS markup for a `PmdDocument`.
 *
 * @Purpose Centralizes Shadow DOM preview markup/style generation in `@pmd-tools/core` without DOM globals.
 * @Invariants Applies `:host { all: initial }` reset, resolves `asset:<id>`, and sanitizes HTML/CSS.
 * @Parameters `pmdDoc` Parsed `PmdDocument`; `warnings` Active transition warnings.
 * @FailureModes Renders inline asset error message when an embedded asset cannot be decoded.
 */
export function buildShadowPreviewContent(
  pmdDoc: PmdDocument,
  warnings: readonly PmdWarningCode[],
): { readonly html: string; readonly styleCss: string; readonly assets: ReadonlyMap<string, ResolvedAsset> } {
  const assetResult = resolveAssets(pmdDoc);
  if (!assetResult.ok) {
    return {
      html: `<style>${BASE_SHADOW_PREVIEW_CSS}</style><div class="pmd-preview-root"><p>Asset error: ${escapeHtml(assetResult.error.message)}</p></div>`,
      styleCss: '',
      assets: new Map(),
    };
  }

  const assets = assetResult.value;
  const metaSection = pmdDoc.sections.find((s) => s.kind === 'meta');
  const bodySection = pmdDoc.sections.find((s) => s.kind === 'body');
  const styleSection = pmdDoc.sections.find((s) => s.kind === 'style');

  const styleCss = typeof styleSection?.parsedData === 'string' ? styleSection.parsedData : '';
  const bodyText = typeof bodySection?.parsedData === 'string' ? bodySection.parsedData : '';

  const metaEntries = metaSection?.metaEntries ?? [];
  const titleEntry = metaEntries.find((e) => e.key === 'title');
  const otherMeta = metaEntries
    .filter((e) => e.key !== 'title')
    .map((e) => `<span><strong>${escapeHtml(e.key)}:</strong> ${escapeHtml(e.value)}</span>`)
    .join(' ');

  const hasOpaque = pmdDoc.sections.some((s) => s.isOpaqueAlpha);
  const isStaleLayout = warnings.includes('STALE_LAYOUT_UNRECOMPUTED');
  const pillsHtml = [
    hasOpaque ? '<span class="pmd-preview-pill">Preserved (Read-Only in Alpha)</span>' : '',
    isStaleLayout ? '<span class="pmd-preview-pill pmd-preview-pill-stale">Stale Layout</span>' : '',
  ]
    .filter(Boolean)
    .join('');

  const formSection = pmdDoc.sections.find((s) => s.kind === 'form');
  const formAnswers = new Map(
    formSection?.parsedData && typeof formSection.parsedData === 'object' && !Array.isArray(formSection.parsedData)
      ? Object.entries(formSection.parsedData as Record<string, string>)
      : [],
  );

  const previewCss = styleCss ? preparePreviewStylesheet(styleCss, assets) : '';
  const bodyHtml = renderPmdBodyToHtml(bodyText, assets, formAnswers);

  const html = [
    `<style>${BASE_SHADOW_PREVIEW_CSS}\n${previewCss}</style>`,
    `<style>${VALIDATION_CSS}</style>`,
    '<div class="pmd-preview-root">',
    pillsHtml ? `<div class="pmd-preview-pills">${pillsHtml}</div>` : '',
    metaEntries.length > 0
      ? `<header class="pmd-meta-card">${titleEntry ? `<h2 class="pmd-meta-title">${escapeHtml(titleEntry.value)}</h2>` : ''}<div class="pmd-meta-grid">${otherMeta}</div></header>`
      : '',
    `<main class="pmd-preview-body">${bodyHtml}</main>`,
    '</div>',
  ].join('');

  return { html, styleCss, assets };
}
