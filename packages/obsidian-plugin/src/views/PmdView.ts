/**
 * @module @pmd-tools/obsidian-plugin/views/PmdView
 *
 * Three-mode Obsidian `TextFileView` for `.pmd` documents:
 * Author Mode (default), Basic Layout Preview Mode, and Raw Container Mode.
 */

import { Notice, TextFileView, type WorkspaceLeaf } from 'obsidian';
// Relative import -- see main.ts for why (Obsidian's reviewer lints raw
// source without `npm install`, so the '@pmd-tools/core' workspace symlink
// never exists there; this path resolves without it).
import {
  createLogger,
  getBodyFormulaMismatches,
  getBodyProblems,
  parseDocument,
  recalculateBodyText,
  resolveAssets,
  serializeDocument,
  updateBodySection,
  updateFormSection,
  updateMetaSection,
  type PmdDocument,
  type PmdMetaEntry,
  type PmdParseError,
  type PmdWarningCode,
} from '../../../core/src/index.js';
import { renderPmdShadowPreview } from '../render/Preview.js';
import { createPmdCodeMirrorEditor, type PmdCodeMirrorEditor } from '../editor/cmEditor.js';

/**
 * Unique Obsidian view type identifier for Portable Markdown files.
 *
 * @Purpose Registers `.pmd` files with `PmdView` inside Obsidian's workspace.
 * @Invariants Must remain stable across plugin sessions.
 */
export const PMD_VIEW_TYPE = 'pmd-view';

type ViewMode = 'author' | 'preview' | 'raw';

/**
 * Custom Obsidian `TextFileView` handling `.pmd` containers on Desktop & Mobile.
 *
 * @Purpose Implements Author, Basic Layout Preview, Raw Container, and Read-Only Diagnostic modes (`REQ-OBS-01`).
 * @Invariants Unedited sections retain exact bytes; parse failures lock editing and disable mutation on save (`REQ-CORE-03`).
 * @Parameters `leaf` Obsidian `WorkspaceLeaf` hosting the view.
 * @FailureModes Displays non-destructive diagnostic banner on malformed `.pmd` input.
 */
export class PmdView extends TextFileView {
  private mode: ViewMode = 'author';
  private parsedDoc: PmdDocument | null = null;
  private parseError: PmdParseError | null = null;
  private warnings: readonly PmdWarningCode[] = [];
  private rawTextSnapshot = '';
  private bodyEditor: PmdCodeMirrorEditor | null = null;
  private rawEditor: PmdCodeMirrorEditor | null = null;
  private readonly logger: ReturnType<typeof createLogger>;

  constructor(leaf: WorkspaceLeaf, pluginVersion: string) {
    super(leaf);
    this.logger = createLogger('obsidian-pmd-view', `v${pluginVersion}`);
  }

  public getViewType(): string {
    return PMD_VIEW_TYPE;
  }

  public override getDisplayText(): string {
    return this.file?.basename ?? 'Portable Markdown';
  }

  public getViewData(): string {
    return this.data;
  }

  public setViewData(data: string, clear: boolean): void {
    this.data = data;
    this.rawTextSnapshot = data;

    const parsed = parseDocument(data);
    if (parsed.ok) {
      this.parsedDoc = parsed.value;
      this.parseError = null;
      this.warnings = [];
      if (clear) {
        this.mode = 'author';
      }
    } else {
      this.parsedDoc = null;
      this.parseError = parsed.error;
      this.warnings = [];
      this.mode = 'raw';
      this.logger.warn(`Read-Only Diagnostic Mode triggered: ${parsed.error.code}`);
    }

    this.renderView();
  }

  public clear(): void {
    this.destroyEditors();
    this.data = '';
    this.rawTextSnapshot = '';
    this.parsedDoc = null;
    this.parseError = null;
    this.warnings = [];
    this.contentEl.empty();
  }

  private destroyEditors(): void {
    this.bodyEditor?.destroy();
    this.bodyEditor = null;
    this.rawEditor?.destroy();
    this.rawEditor = null;
  }

  private async commitDocumentTransition(nextDoc: PmdDocument, nextWarnings: readonly PmdWarningCode[]): Promise<void> {
    if (this.parseError) {
      return;
    }
    // Update in-memory state synchronously, before the `await` below, so a
    // mode-tab switch that happens in the gap always reads the edited
    // document (real bug: switching Author -> Preview -> Author right after
    // typing could render from the pre-edit `parsedDoc` if this assignment
    // was delayed until after `serializeDocument` resolved).
    this.parsedDoc = nextDoc;
    this.warnings = nextWarnings;
    this.renderStatusPills();

    const serialized = await serializeDocument(nextDoc);
    if (!serialized.ok) {
      this.logger.error(`Serialization rejected: ${serialized.error.code}`);
      return;
    }
    this.data = serialized.value;
    this.rawTextSnapshot = serialized.value;
    this.requestSave();
  }

  private renderStatusPills(): void {
    const pillsEl = this.contentEl.querySelector<HTMLElement>('.pmd-status-pills');
    if (!pillsEl || !this.parsedDoc) {
      return;
    }
    pillsEl.replaceChildren();

    if (this.parsedDoc.sections.some((s) => s.isOpaqueAlpha)) {
      pillsEl.appendChild(
        createSpan({ cls: 'pmd-pill', text: 'Preserved (Read-Only in Alpha)' }),
      );
    }
    if (this.warnings.includes('STALE_LAYOUT_UNRECOMPUTED')) {
      pillsEl.appendChild(createSpan({ cls: 'pmd-pill pmd-pill-warn', text: 'Stale Layout' }));
    }
  }

  /**
   * Updates the diagnostic banner and the mode tabs' disabled state in place,
   * without rebuilding the pane (real bug this fixes: Raw Container's live
   * re-parse on every keystroke updated `this.parseError` correctly, but the
   * banner and tab buttons are only drawn once per full `renderView()`, so
   * fixing the content in the box left a stale "Read-Only Diagnostic Mode"
   * banner and disabled tabs even after the document became valid again).
   */
  private refreshDiagnosticChrome(): void {
    const root = this.contentEl;
    const bannerHost = root.querySelector<HTMLElement>('.pmd-diagnostic-banner-host');
    if (bannerHost) {
      bannerHost.replaceChildren();
      if (this.parseError) {
        const banner = bannerHost.createDiv({ cls: 'pmd-diagnostic-banner' });
        const lineLabel = this.parseError.line ? ` (line ${this.parseError.line})` : '';
        banner.createEl('strong', {
          text: `Read-Only Diagnostic Mode — ${this.parseError.code}${lineLabel}`,
        });
        banner.createEl('p', { text: this.parseError.message });
      }
    }
    root.querySelectorAll<HTMLButtonElement>('.pmd-mode-btn').forEach((btn) => {
      btn.disabled = Boolean(this.parseError) && btn.dataset.modeId !== 'raw';
    });
  }

  private renderView(): void {
    this.destroyEditors();
    const root = this.contentEl;
    root.empty();
    root.addClass('pmd-view-container');

    const toolbar = root.createDiv({ cls: 'pmd-toolbar' });
    const tabs = toolbar.createDiv({ cls: 'pmd-mode-tabs' });
    toolbar.createDiv({ cls: 'pmd-status-pills' });

    const modes: Array<{ id: ViewMode; label: string }> = [
      { id: 'author', label: 'Author' },
      { id: 'preview', label: 'Basic Preview' },
      { id: 'raw', label: 'Raw Container' },
    ];

    for (const item of modes) {
      const btn = tabs.createEl('button', {
        text: item.label,
        cls: `pmd-mode-btn${this.mode === item.id ? ' is-active' : ''}`,
      });
      btn.dataset.modeId = item.id;
      if (this.parseError && item.id !== 'raw') {
        btn.disabled = true;
      }
      btn.addEventListener('click', () => {
        this.mode = item.id;
        this.renderView();
      });
    }

    root.createDiv({ cls: 'pmd-diagnostic-banner-host' });
    this.renderStatusPills();
    this.refreshDiagnosticChrome();

    if (!this.parsedDoc || this.mode === 'raw') {
      this.renderRawMode(root);
      return;
    }

    if (this.mode === 'preview') {
      const bodySection = this.parsedDoc.sections.find((s) => s.kind === 'body');
      const bodyText = typeof bodySection?.parsedData === 'string' ? bodySection.parsedData : '';
      const mismatches = getBodyFormulaMismatches(bodyText);
      // Never offer a Recalculate that can't change anything. A circular
      // formula still gets the button: pressing it explains the problem.
      const recalculated = mismatches.length > 0 ? recalculateBodyText(bodyText) : null;
      if (recalculated && (!recalculated.ok || recalculated.value !== bodyText)) {
        // Deliberately no count and no cell name here: `mismatches` is only
        // ever a single-pass check (see `getBodyFormulaMismatches`'s own
        // doc comment) -- a dependency chain means more cells will change
        // than this list says, so naming "1 value" or a specific cell
        // would be a real, visible lie once Recalculate actually runs.
        const banner = root.createDiv({ cls: 'pmd-recalculate-banner' });
        banner.createSpan({ text: 'Some calculated values in this document are out of date.' });
        const actions = banner.createDiv({ cls: 'pmd-recalculate-actions' });
        // mod-cta: Obsidian's own call-to-action button style
        // (var(--interactive-accent)/var(--text-on-accent)) -- real bug
        // seen on a phone (Android, dark theme, 0.1.11) with a plain
        // button: its default color was nearly indistinguishable from
        // the banner's own background in both themes.
        const btn = actions.createEl('button', { text: 'Recalculate', cls: 'mod-cta' });
        btn.addEventListener('click', () => this.recalculateFormulas());
        actions.createSpan({ cls: 'pmd-recalculate-hint', text: 'Recalculate updates every formula.' });
      }

      const host = root.createDiv({ cls: 'pmd-preview-host' });
      renderPmdShadowPreview(host, {
        document: this.parsedDoc,
        warnings: this.warnings,
        onFieldChange: (name, value) => this.commitFieldChange(name, value),
      });
      return;
    }

    this.renderAuthorMode(root, this.parsedDoc);
  }

  /**
   * Writes one `:field`/`:check`/`:choice` edit from Basic Preview into
   * `%PMD:form` (SPEC.md section 2.3: "Filling in a form changes the form
   * section and nothing else"), merging it with whatever answers are already
   * there rather than replacing the whole section.
   */
  private commitFieldChange(name: string, value: string): void {
    if (!this.parsedDoc) return;
    const formSection = this.parsedDoc.sections.find((s) => s.kind === 'form');
    const rawAnswers = formSection?.parsedData;
    // A `form` section's `parsedData` is always `Record<string, string> | null`
    // by construction (parser/parse.ts's form branch) -- the runtime check
    // below is enough to rule out the sibling `string` / `PmdMetaEntry[]`
    // shapes the shared `PmdSection.parsedData` union also allows for other
    // section kinds; TS can't express that per-kind narrowing itself.
    const currentAnswers: Record<string, string> =
      rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers)
        ? { ...(rawAnswers as Readonly<Record<string, string>>) }
        : {};
    currentAnswers[name] = value;

    const res = updateFormSection(this.parsedDoc, currentAnswers);
    if (res.ok) {
      void this.commitDocumentTransition(res.value.document, res.value.warnings);
    } else {
      this.logger.error(`Form field commit rejected: ${res.error.code}`);
    }
  }

  /**
   * Rewrites every stale table-formula cell in `%PMD:body` to the value its
   * own formula gives (PMD-Tools#22). Unlike `commitFieldChange`, the
   * Preview pane has no live binding for table cells to update on its own
   * once the document changes underneath it, so this re-renders the whole
   * view afterward -- the only way the fixed values actually show up.
   */
  private recalculateFormulas(): void {
    if (!this.parsedDoc) return;
    const bodySection = this.parsedDoc.sections.find((s) => s.kind === 'body');
    const bodyText = typeof bodySection?.parsedData === 'string' ? bodySection.parsedData : '';
    const recalculated = recalculateBodyText(bodyText);
    if (!recalculated.ok) {
      // A genuine circular formula reference -- nothing was changed (by
      // `recalculateBodyText`'s own contract). Surface it rather than
      // silently doing nothing, so a stuck banner isn't a mystery.
      this.logger.error(`Recalculate failed: ${recalculated.error.message}`);
      new Notice("These formulas refer to each other, so they can't be calculated. Nothing was changed.");
      return;
    }
    if (recalculated.value === bodyText) return;

    const res = updateBodySection(this.parsedDoc, recalculated.value);
    if (res.ok) {
      void this.commitDocumentTransition(res.value.document, res.value.warnings).then(() => {
        this.renderView();
      });
    } else {
      this.logger.error(`Recalculate commit rejected: ${res.error.code}`);
    }
  }

  /**
   * Raw Container mode: a real editable whole-file CodeMirror editor, not a
   * read-only dump (real gap this fills: a user copying a complete container
   * example straight from `SPEC.md` -- magic line, every marker, all of it --
   * had no way to load it, since the body-only box in Author mode correctly
   * refuses unescaped "%PMD:" lines per SPEC.md section 2).
   */
  private renderRawMode(root: HTMLElement): void {
    const wrap = root.createDiv({ cls: 'pmd-raw-pane' });
    const host = wrap.createDiv({ cls: 'pmd-raw-textarea' });
    const errorEl = wrap.createDiv({ cls: 'pmd-body-edit-error' });
    if (this.parseError) {
      const lineLabel = this.parseError.line ? ` (line ${this.parseError.line})` : '';
      errorEl.setText(`${this.parseError.code}${lineLabel}: ${this.parseError.message}`);
    }

    this.rawEditor = createPmdCodeMirrorEditor(host, this.rawTextSnapshot, (normalized) => {
      this.data = normalized;
      this.rawTextSnapshot = normalized;

      const parsed = parseDocument(normalized);
      if (parsed.ok) {
        this.parsedDoc = parsed.value;
        this.parseError = null;
        this.warnings = [];
        errorEl.setText('');
        this.requestSave();
      } else {
        this.parsedDoc = null;
        this.parseError = parsed.error;
        const lineLabel = parsed.error.line ? ` (line ${parsed.error.line})` : '';
        errorEl.setText(`${parsed.error.code}${lineLabel}: ${parsed.error.message}`);
      }
      this.refreshDiagnosticChrome();
    }, 0.85);
  }

  private renderAuthorMode(root: HTMLElement, doc: PmdDocument): void {
    const pane = root.createDiv({ cls: 'pmd-author-pane' });
    const metaSection = doc.sections.find((s) => s.kind === 'meta');
    const bodySection = doc.sections.find((s) => s.kind === 'body');

    const metaGrid = pane.createDiv({ cls: 'pmd-meta-editor' });
    const entries: PmdMetaEntry[] = [...(metaSection?.metaEntries ?? [{ key: 'title', value: '' }])];

    const editableKeys = ['title', 'date', 'lang', 'subject'];
    for (const key of editableKeys) {
      const existing = entries.find((e) => e.key === key);
      const fieldWrap = metaGrid.createDiv({ cls: 'pmd-meta-field' });
      fieldWrap.createEl('label', { text: key });
      const input = fieldWrap.createEl('input', {
        type: 'text',
        value: existing?.value ?? '',
      });
      input.addEventListener('change', () => {
        if (!this.parsedDoc) return;
        const currentMeta = this.parsedDoc.sections.find((s) => s.kind === 'meta')?.metaEntries ?? [];
        const trimmed = input.value.trim();
        const filtered = currentMeta.filter((e) => e.key !== key);
        const nextEntries = trimmed.length > 0 ? [...filtered, { key, value: trimmed }] : filtered;
        const res = updateMetaSection(this.parsedDoc, nextEntries);
        if (res.ok) {
          void this.commitDocumentTransition(res.value.document, res.value.warnings);
        }
      });
    }

    pane.createEl('label', {
      text: 'Body (%PMD:body content only -- raw container markers are not written here; see Raw Container)',
      cls: 'pmd-body-label',
    });
    const bodyText = typeof bodySection?.parsedData === 'string' ? bodySection.parsedData : '';
    const bodyHost = pane.createDiv({ cls: 'pmd-body-textarea' });
    const bodyErrorEl = pane.createDiv({ cls: 'pmd-body-edit-error' });
    // Neither can change while Author mode is open, and decoding the assets
    // (a note's fonts are some) is too slow to repeat for every key pressed.
    const resolved = resolveAssets(doc);
    const assets = resolved.ok ? resolved.value : undefined;
    const form = doc.sections.find((s) => s.kind === 'form')?.parsedData;
    const answers = new Map(form && typeof form === 'object' && !Array.isArray(form) ? Object.entries(form as Record<string, string>) : []);
    this.bodyEditor = createPmdCodeMirrorEditor(bodyHost, bodyText, (normalized) => {
      if (!this.parsedDoc) return;
      const res = updateBodySection(this.parsedDoc, normalized);
      if (res.ok) {
        bodyErrorEl.setText('');
        void this.commitDocumentTransition(res.value.document, res.value.warnings);
      } else {
        // Not committed -- the editor still shows what was typed, but it
        // won't be saved or survive a mode switch until this is fixed (real
        // bug this surfaces: the rejection used to be silent, so a stray
        // unescaped "%PMD:" line looked like edits randomly reverting).
        bodyErrorEl.setText(`Not saved: ${res.error.message}`);
      }
    }, undefined, (text) => getBodyProblems(text, assets, answers));
  }
}
