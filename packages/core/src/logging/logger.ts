/**
 * @module @pmd-tools/core/logging/logger
 *
 * Pure Web-API in-memory and console operational logger conforming to
 * DOC-STANDARD-001 timestamp and provenance rules without Node `fs` dependencies.
 */

/**
 * Supported operational log severity levels.
 *
 * @Purpose Mirrors the 6-level operational logging framework in `DOC-STANDARD-001`.
 * @Invariants Ordered from least to most severe.
 */
export type LogLevel = 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

/**
 * Structured operational log entry retained in the in-memory ring buffer.
 *
 * @Purpose Allows Obsidian/PWA diagnostics without filesystem access.
 * @Invariants `formatted` follows `YYYY-MM-DD HH:MM:SS TZ [LEVEL] <component> <version>: <message>`.
 */
export interface LogEntry {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly component: string;
  readonly version: string;
  readonly message: string;
  readonly formatted: string;
}

/**
 * Pure Web-API logger interface with bounded in-memory history.
 *
 * @Purpose Emits version-provenanced operational logs to console and memory.
 * @Invariants Zero Node.js `fs` or `process` usage (`REQ-CORE-01`).
 */
export interface PmdLogger {
  log(level: LogLevel, message: string): LogEntry;
  debug(message: string): LogEntry;
  info(message: string): LogEntry;
  warn(message: string): LogEntry;
  error(message: string): LogEntry;
  getEntries(): readonly LogEntry[];
  clear(): void;
}

const MAX_RING_ENTRIES = 250;

/**
 * Formats a `Date` as `YYYY-MM-DD HH:MM:SS UTC` using pure ECMAScript APIs.
 *
 * @Purpose Produces human-readable operational log timestamps distinct from ISO-8601 DCMI metadata.
 * @Invariants Output always uses zero-padded UTC date/time fields.
 * @Parameters `date` Date instance to format.
 * @FailureModes None.
 */
export function formatOperationalTimestamp(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const year = date.getUTCFullYear();
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  const hours = pad(date.getUTCHours());
  const minutes = pad(date.getUTCMinutes());
  const seconds = pad(date.getUTCSeconds());
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds} UTC`;
}

/**
 * Creates a pure Web-API operational logger for a named component.
 *
 * @Purpose Provides console + ring-buffer logging with mandatory component version provenance.
 * @Invariants Ring buffer retains at most 250 recent entries; never accesses filesystem APIs.
 * @Parameters `component` Component identifier; `version` Semantic version tag -- callers must pass the real installed/package version, not a literal (a hardcoded literal here previously went stale across releases and tripped Obsidian's plugin review scan); `emitToConsole` Whether to write to `console`.
 * @FailureModes None.
 */
export function createLogger(
  component: string,
  version: string,
  emitToConsole: boolean = true,
): PmdLogger {
  const entries: LogEntry[] = [];

  const log = (level: LogLevel, message: string): LogEntry => {
    const timestamp = formatOperationalTimestamp();
    const formatted = `${timestamp} [${level}] ${component} ${version}: ${message}`;
    const entry: LogEntry = {
      timestamp,
      level,
      component,
      version,
      message,
      formatted,
    };

    entries.push(entry);
    if (entries.length > MAX_RING_ENTRIES) {
      entries.shift();
    }

    if (emitToConsole && typeof console !== 'undefined') {
      if (level === 'ERROR' || level === 'FATAL') {
        console.error(formatted);
      } else if (level === 'WARN') {
        console.warn(formatted);
      } else {
        // INFO/DEBUG/TRACE all route through console.debug -- Obsidian's
        // plugin guidelines specifically disallow console.info/console.log
        // (unnecessary console noise), but console.debug is permitted since
        // most browsers hide it from the console by default unless verbose
        // logging is explicitly enabled.
        console.debug(formatted);
      }
    }

    return entry;
  };

  return {
    log,
    debug: (message: string) => log('DEBUG', message),
    info: (message: string) => log('INFO', message),
    warn: (message: string) => log('WARN', message),
    error: (message: string) => log('ERROR', message),
    getEntries: () => [...entries],
    clear: () => {
      entries.length = 0;
    },
  };
}
