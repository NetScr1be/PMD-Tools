/**
 * @module @pmd-tools/obsidian-plugin/main
 *
 * Cross-platform Obsidian Desktop & Mobile plugin entrypoint (`isDesktopOnly: false`).
 * Registers `.pmd` files with `PmdView` and provides note creation actions.
 */

import { Menu, Plugin, TAbstractFile, TFolder, normalizePath } from 'obsidian';
import { createLogger } from '@pmd-tools/core';
import { PMD_VIEW_TYPE, PmdView } from './views/PmdView.js';

const logger = createLogger('obsidian-plugin', 'v0.1.0-alpha');

function buildInitialPmdContent(title: string): string {
  return [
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
}

/**
 * Portable Markdown Obsidian Plugin class (`REQ-OBS-01`).
 *
 * @Purpose Registers the `.pmd` file extension, `PmdView`, commands, and file menus.
 * @Invariants Uses zero Node.js/Electron built-ins; safe on iOS/Android Capacitor builds.
 * @Parameters Standard Obsidian `Plugin` constructor arguments.
 * @FailureModes Logs lifecycle errors without crashing the host vault.
 */
export default class PortableMarkdownPlugin extends Plugin {
  public override async onload(): Promise<void> {
    this.registerView(PMD_VIEW_TYPE, (leaf) => new PmdView(leaf));
    this.registerExtensions(['pmd'], PMD_VIEW_TYPE);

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

    logger.info('Portable Markdown plugin loaded');
  }

  public override onunload(): void {
    logger.info('Portable Markdown plugin unloaded');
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
    const createdFile = await this.app.vault.create(
      filePath,
      buildInitialPmdContent(title),
    );
    await this.app.workspace.getLeaf(false).openFile(createdFile);
  }
}
