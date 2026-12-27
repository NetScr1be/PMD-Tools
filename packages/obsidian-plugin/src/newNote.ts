/**
 * @module @pmd-tools/obsidian-plugin/newNote
 *
 * Builds the text of a new `.pmd` note.
 */

// Relative import -- see main.ts for why.
import {
  embedFonts,
  parseDocument,
  Result,
  serializeDocument,
  type EmbeddableFontSet,
  type PmdParseError,
} from '../../core/src/index.js';

/**
 * Builds a new note, with fonts embedded when a font set is given.
 *
 * @Parameters `title` Note title; `fonts` Font set to embed, or `null` for a small note without fonts.
 * @FailureModes Returns `Result.Err` if the font data is not valid.
 */
export async function buildInitialPmdContent(
  title: string,
  fonts: EmbeddableFontSet | null,
): Promise<Result<string, PmdParseError>> {
  const plain = [
    '%PMD-0.1',
    '%PMD:meta',
    `title: ${title}`,
    '%PMD:body',
    `# ${title}`,
    '',
    'Start writing here.',
    '%PMD:end',
    '',
  ].join('\n');
  if (!fonts) {
    return Result.Ok(plain);
  }

  const parsed = parseDocument(plain);
  if (!parsed.ok) {
    return parsed;
  }
  const embedded = embedFonts(parsed.value, fonts);
  return embedded.ok ? serializeDocument(embedded.value.document) : embedded;
}
