/**
 * @module @pmd-tools/obsidian-plugin/settings
 *
 * User settings, stored by Obsidian in the plugin's `data.json`.
 */

export interface PmdSettings {
  /** Give each new note its own copy of the starter fonts. */
  embedFontsInNewNotes: boolean;
}

export const DEFAULT_SETTINGS: Readonly<PmdSettings> = {
  embedFontsInNewNotes: true,
};

/**
 * Reads saved settings, using the default for anything missing or of the wrong type.
 *
 * @Parameters `saved` Whatever `loadData()` returned; `null` before the first save.
 */
export function readSettings(saved: unknown): PmdSettings {
  const settings: PmdSettings = { ...DEFAULT_SETTINGS };
  if (typeof saved === 'object' && saved !== null && 'embedFontsInNewNotes' in saved) {
    if (typeof saved.embedFontsInNewNotes === 'boolean') {
      settings.embedFontsInNewNotes = saved.embedFontsInNewNotes;
    }
  }
  return settings;
}
