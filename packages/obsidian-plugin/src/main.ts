/**
 * @module @pmd-tools/obsidian-plugin/main
 *
 * Cross-platform Obsidian Desktop & Mobile plugin entrypoint (`isDesktopOnly: false`).
 * Registers `.pmd` files with `PmdView` and provides note creation actions.
 */

import { Menu, Plugin, TAbstractFile, TFolder, normalizePath } from 'obsidian';
// Relative import, not the '@pmd-tools/core' package name: Obsidian's plugin
// review bot clones the repo and lints the raw TS source WITHOUT running
// `npm install` first, so the npm-workspace symlink this package name relies
// on (node_modules/@pmd-tools/core) never exists in that environment. A
// plain relative path resolves on any bare clone with no install step.
// Verified 2026-12-14: removing the symlink locally reproduces the exact
// `no-unsafe-*` cluster the real review reported; restoring it clears it.
// The shipped main.js is unaffected either way -- esbuild already bundles
// @pmd-tools/core's source into it (it's not in the `external` list).
import { createLogger } from '../../core/src/index.js';
import { buildInitialPmdContent } from './newNote.js';
import { PmdSettingTab } from './PmdSettingTab.js';
import { DEFAULT_SETTINGS, readSettings, type PmdSettings } from './settings.js';
import { STARTER_FONTS } from './starterFonts.js';
import { PMD_VIEW_TYPE, PmdView } from './views/PmdView.js';

/**
 * Portable Markdown Obsidian Plugin class (`REQ-OBS-01`).
 *
 * @Purpose Registers the `.pmd` file extension, `PmdView`, commands, and file menus.
 * @Invariants Uses zero Node.js/Electron built-ins; safe on iOS/Android Capacitor builds.
 * @Parameters Standard Obsidian `Plugin` constructor arguments.
 * @FailureModes Logs lifecycle errors without crashing the host vault.
 */
export default class PortableMarkdownPlugin extends Plugin {
  // Read from the installed manifest rather than a hardcoded literal, so
  // log lines always match what's actually running (real bug: a fixed
  // version string here never changed across real releases, so logs always
  // claimed an old build number regardless of the installed version -- the
  // kind of stale version string Obsidian's plugin review scan flags).
  private readonly logger = createLogger('obsidian-plugin', `v${this.manifest.version}`);

  public override settings: PmdSettings = { ...DEFAULT_SETTINGS };

  public override async onload(): Promise<void> {
    this.settings = readSettings(await this.loadData());
    this.registerView(PMD_VIEW_TYPE, (leaf) => new PmdView(leaf, this.manifest.version));
    this.registerExtensions(['pmd'], PMD_VIEW_TYPE);
    this.addSettingTab(new PmdSettingTab(this.app, this));

    this.addCommand({
      id: 'create-new-pmd-note',
      name: 'Create new PMD note',
      callback: async () => {
        await this.createNewPmdNote('/');
      },
    });

    this.registerEvent(
      this.app.workspace.on(
        'file-menu',
        (menu: Menu, file: TAbstractFile | null, source: string) => {
          if (source === 'file-explorer-background') {
            menu.addItem((item) => {
              item
                .setTitle('New PMD note')
                .setIcon('file-plus')
                .onClick(async () => {
                  await this.createNewPmdNote('/');
                });
            });
            return;
          }

          if (file instanceof TFolder) {
            menu.addItem((item) => {
              item
                .setTitle('New PMD note')
                .setIcon('file-plus')
                .onClick(async () => {
                  await this.createNewPmdNote(file.path);
                });
            });
          }
        },
      ),
    );

    this.logger.info('Portable Markdown plugin loaded');
  }

  public override onunload(): void {
    this.logger.info('Portable Markdown plugin unloaded');
  }

  public async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async createNewPmdNote(folderPath: string): Promise<void> {
    const normalizedFolder =
      folderPath === '/' || folderPath === '' ? '' : normalizePath(folderPath);
    const baseName = 'Untitled PMD Note';
    let candidateName = `${baseName}.pmd`;
    let counter = 1;

    while (
      this.app.vault.getAbstractFileByPath(
        normalizedFolder ? `${normalizedFolder}/${candidateName}` : candidateName,
      ) !== null
    ) {
      candidateName = `${baseName} ${counter}.pmd`;
      counter += 1;
    }

    const filePath = normalizedFolder
      ? normalizePath(`${normalizedFolder}/${candidateName}`)
      : normalizePath(candidateName);
    const title = candidateName.replace(/\.pmd$/i, '');
    const content = await buildInitialPmdContent(
      title,
      this.settings.embedFontsInNewNotes ? STARTER_FONTS : null,
    );
    if (!content.ok) {
      this.logger.error(`New note not created: ${content.error.code}`);
      return;
    }
    const createdFile = await this.app.vault.create(filePath, content.value);
    await this.app.workspace.getLeaf(false).openFile(createdFile);
  }
}
