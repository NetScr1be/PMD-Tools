/**
 * Minimal standard Web API ambient declarations for `@pmd-tools/core` (`REQ-CORE-01`).
 * Allows `TextEncoder`, `TextDecoder`, and `console` while keeping DOM (`window`, `document`)
 * and Node.js globals excluded from `packages/core/tsconfig.json`.
 */

declare class TextEncoder {
  readonly encoding: string;
  encode(input?: string): Uint8Array;
}

declare class TextDecoder {
  readonly encoding: string;
  readonly fatal: boolean;
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  decode(input?: Uint8Array): string;
}

declare const console: {
  debug(...data: unknown[]): void;
  info(...data: unknown[]): void;
  warn(...data: unknown[]): void;
  error(...data: unknown[]): void;
};
