/**
 * @module @pmd-tools/core/hooks/auth
 *
 * Structural authentication and cryptographic signing hook contracts (`REQ-CORE-04`).
 * In `v0.1.0-alpha`, all execution uses `NoOpAuthProvider` with zero network calls.
 */

import type { PmdDocument } from '../ast/types.js';

/**
 * Identity state reported by an `IdentityProvider`.
 *
 * @Purpose Exposes a uniform local/authenticated status shape to UI adapters.
 * @Invariants In `v0.1.0-alpha`, `authenticated` is always `false` and `mode` is `'alpha-local'`.
 */
export interface IdentityState {
  readonly authenticated: false | boolean;
  readonly mode: 'alpha-local' | string;
  readonly subjectId?: string;
}

/**
 * Pluggable identity provider interface for future `v0.2.0-beta` auth integration.
 *
 * @Purpose Decouples UI auth slots from concrete identity backends.
 * @Invariants Implementations MUST NOT perform implicit network calls on initialization in Alpha.
 */
export interface IdentityProvider {
  readonly id: string;
  getIdentity(): Promise<IdentityState>;
}

/**
 * Pluggable document signing interface for future `%PMD:signature` execution.
 *
 * @Purpose Allows `serializeDocument()` to invoke an optional signing pass prior to `%PMD:end`.
 * @Invariants In Alpha, no UI control may imply cryptographic validity.
 */
export interface DocumentSigner {
  readonly signerId: string;
  sign(document: PmdDocument, serializedBody: string): Promise<string | null>;
}

/**
 * Alpha no-op identity provider (`REQ-CORE-04`).
 *
 * @Purpose Satisfies `AuthSlot` dependency injection offline with zero login walls or telemetry.
 * @Invariants Always resolves `{ authenticated: false, mode: 'alpha-local' }`.
 * @Parameters None.
 * @FailureModes None.
 */
export class NoOpAuthProvider implements IdentityProvider {
  public readonly id = 'noop-alpha-local';

  public async getIdentity(): Promise<IdentityState> {
    return {
      authenticated: false,
      mode: 'alpha-local',
    };
  }
}

/**
 * Dependency-injection container holding the active `IdentityProvider` and optional `DocumentSigner`.
 *
 * @Purpose Binds Alpha's `NoOpAuthProvider` cleanly in both Obsidian and PWA shells.
 * @Invariants Defaults to `NoOpAuthProvider` when no provider is supplied.
 */
export interface AuthSlot {
  readonly identityProvider: IdentityProvider;
  readonly documentSigner?: DocumentSigner;
}

/**
 * Creates the default Alpha `AuthSlot` backed by `NoOpAuthProvider`.
 *
 * @Purpose Initializes local-only auth state for Alpha clients.
 * @Invariants Never triggers network requests or UI login prompts.
 * @Parameters `documentSigner` Optional beta signing hook.
 * @FailureModes None.
 */
export function createAlphaAuthSlot(documentSigner?: DocumentSigner): AuthSlot {
  return {
    identityProvider: new NoOpAuthProvider(),
    documentSigner,
  };
}
