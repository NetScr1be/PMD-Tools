/**
 * @module @pmd-tools/obsidian-plugin/editor/cmEditor
 *
 * Thin wrapper around a real CodeMirror 6 `EditorView`, used in place of the
 * plain `<textarea>` elements `PmdView` used to build its Author-mode body
 * box and Raw Container box from (ticket #15: those textareas silently
 * bypassed every Obsidian editor-level setting -- line numbers, vim mode,
 * tab size, word wrap -- since a native textarea has no idea those settings
 * exist). `@codemirror/view` and `@codemirror/state` are the same packages
 * Obsidian's own editor is built on, and are listed `external` in
 * `esbuild.config.mjs` so this module resolves to Obsidian's already-loaded
 * instance at runtime instead of bundling a second copy.
 */

import { Compartment, EditorState, StateField, type Extension, type Text } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  hoverTooltip,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';

/**
 * A live CodeMirror editor mounted inside a host element.
 *
 * @Purpose Gives `PmdView` a real editor surface with Obsidian-consistent styling.
 * @Invariants `setContent` only replaces the document when the text actually differs, so it never fights the user's own in-progress edit or cursor position.
 * @FailureModes None -- construction cannot fail; `destroy()` is idempotent-safe to call once per teardown.
 */
export interface PmdCodeMirrorEditor {
  readonly view: EditorView;
  setContent(text: string): void;
  destroy(): void;
}

const themeCompartment = new Compartment();

function buildTheme(fontSizeRem: number): ReturnType<typeof EditorView.theme> {
  return EditorView.theme({
    '&': {
      height: '100%',
      fontSize: `${fontSizeRem}rem`,
      backgroundColor: 'var(--background-primary)',
      color: 'var(--text-normal)',
      border: '1px solid var(--background-modifier-border)',
      borderRadius: '6px',
    },
    '.cm-scroller': {
      fontFamily: 'var(--font-monospace)',
      lineHeight: '1.5',
    },
    '.cm-content': {
      caretColor: 'var(--text-normal)',
      padding: '0.5rem 0',
    },
    // drawSelection() hides the browser's own caret and selection and draws
    // these instead, in colours made for a light background.
    '.cm-cursor, .cm-dropCursor': {
      borderLeft: '2px solid var(--text-normal)',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
      background: 'var(--text-selection)',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--background-secondary)',
      color: 'var(--text-faint)',
      border: 'none',
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--background-modifier-hover)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--background-modifier-hover)',
    },
    '.pmd-invalid-line': {
      textDecoration: 'underline wavy var(--text-error)',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px',
    },
    // CodeMirror puts the explanation inside a box of its own, white by default.
    '.cm-tooltip.cm-tooltip-hover': {
      maxWidth: '32rem',
      border: '1px solid var(--text-error)',
      borderRadius: '4px',
      backgroundColor: 'var(--background-primary)',
      color: 'var(--text-normal)',
    },
    '.pmd-problem-tooltip': {
      padding: '0.4rem 0.6rem',
      fontSize: '0.85rem',
      whiteSpace: 'pre-line',
    },
    '&.cm-focused': {
      outline: 'none',
    },
  });
}

/** A problem to underline: its 0-based line, or null if it is on none, and the text to show when the pointer rests on it. */
export interface EditorProblem {
  readonly line: number | null;
  readonly message: string;
}

/** Underlines the lines `findProblems` names, checks again after every edit, and says what is wrong when the pointer rests on one. */
function underlineProblems(findProblems: (text: string) => readonly EditorProblem[]): Extension {
  const build = (doc: Text): DecorationSet => {
    const messagesByLine = new Map<number, string[]>();
    for (const { line, message } of findProblems(doc.toString())) {
      if (line === null) continue;
      messagesByLine.set(line, [...(messagesByLine.get(line) ?? []), message]);
    }
    const marks = [...messagesByLine].flatMap(([index, messages]) => {
      if (index >= doc.lines) return [];
      const { from, to, text } = doc.line(index + 1);
      const start = from + text.length - text.trimStart().length;
      if (start >= to) return []; // CodeMirror rejects an empty mark.
      return [Decoration.mark({ class: 'pmd-invalid-line', message: messages.join('\n') }).range(start, to)];
    });
    return Decoration.set(marks, true);
  };
  const field = StateField.define<DecorationSet>({
    create: (state) => build(state.doc),
    update: (marks, tr) => (tr.docChanged ? build(tr.state.doc) : marks),
    provide: (self) => EditorView.decorations.from(self),
  });
  // Not a `title` attribute: the browser shows one only when it chooses to,
  // which was once per line and then not again.
  const tooltip = hoverTooltip(
    (view, pos) => {
      const found: Array<{ from: number; to: number; message: string }> = [];
      view.state.field(field).between(pos, pos, (from, to, mark) => {
        found.push({ from, to, message: (mark.spec as { message: string }).message });
      });
      const problem = found[0];
      if (!problem) return null;
      return {
        pos: problem.from,
        end: problem.to,
        above: true,
        create: () => {
          const dom = createDiv({ cls: 'pmd-problem-tooltip', text: problem.message });
          return { dom };
        },
      };
    },
    { hoverTime: 200, hideOnChange: true },
  );
  return [field, tooltip];
}

/**
 * Creates a CodeMirror editor inside `container`, calling `onChange` with the
 * full document text on every edit that changes it.
 *
 * @Purpose Replaces a plain `<textarea>` with a real Obsidian-grade editor surface.
 * @Parameters `container` Mount point; `initialText` Starting document; `onChange` Fired with the new full text whenever the document changes; `fontSizeRem` Editor font size, matching the surface it replaces; `findProblems` Names the lines to underline, if any.
 */
export function createPmdCodeMirrorEditor(
  container: HTMLElement,
  initialText: string,
  onChange: (text: string) => void,
  fontSizeRem = 0.92,
  findProblems?: (text: string) => readonly EditorProblem[],
): PmdCodeMirrorEditor {
  const updateListener = EditorView.updateListener.of((update) => {
    if (update.docChanged) {
      onChange(update.state.doc.toString());
    }
  });

  const state = EditorState.create({
    doc: initialText,
    extensions: [
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      drawSelection(),
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping,
      themeCompartment.of(buildTheme(fontSizeRem)),
      updateListener,
      ...(findProblems ? [underlineProblems(findProblems)] : []),
    ],
  });

  const view = new EditorView({ state, parent: container });

  return {
    view,
    setContent(text: string): void {
      const current = view.state.doc.toString();
      if (current === text) {
        return;
      }
      view.dispatch({
        changes: { from: 0, to: current.length, insert: text },
      });
    },
    destroy(): void {
      view.destroy();
    },
  };
}
