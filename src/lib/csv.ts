/**
 * RFC 4180 CSV cells (slice 08 #67): quote when a value contains a
 * comma, quote, CR or LF; double embedded quotes; null → empty.
 * `csvText` adds the formula-injection guard: a text cell starting
 * with `=`, `+`, `-`, `@`, TAB or CR is prefixed with `'`
 * (founder-accepted; OWASP CSV-injection list, review LOW).
 */
export function csvCell(v: string | number | null): string {
  if (v === null) return "";
  const s = String(v);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

export function csvText(v: string | null): string {
  if (v === null) return "";
  const s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) {
    return csvCell(`'${s}`);
  }
  return csvCell(s);
}

export function csvRow(cells: string[]): string {
  return `${cells.join(",")}\r\n`;
}
