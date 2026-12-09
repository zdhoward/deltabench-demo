/**
 * Pure import-layer error classes — kept inside src/import so the
 * import engine has zero dependencies on src/repo or persistence.
 */

/** A file mixes day-first and month-first slash dates and no override
 * was given — importing it would land rows in wrong months. */
export class InconsistentDatesError extends Error {}
