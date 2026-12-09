import { describe, expect, it } from "vitest";
import { csvCell, csvText, csvRow } from "./csv.js";

describe("csvCell", () => {
  it("quotes commas and doubles quotes (RFC 4180)", () => {
    expect(csvCell('a,"b')).toBe('"a,""b"');
  });
  it("quotes values containing CR or LF", () => {
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("line1\r\nline2")).toBe('"line1\r\nline2"');
  });
  it("null gives the empty cell", () => {
    expect(csvCell(null)).toBe("");
  });
  it("numbers pass through unchanged", () => {
    expect(csvCell(-205.0)).toBe("-205");
    expect(csvCell("-205.00" as unknown as number)).toBe("-205.00");
  });
});

describe("csvText (injection guard)", () => {
  it("prefixes a quote on = + - @ starters", () => {
    expect(csvText("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvText("+cmd")).toBe("'+cmd");
    expect(csvText("@x")).toBe("'@x");
  });
  it("prefixes a quote on TAB and CR starters (OWASP list, review LOW)", () => {
    expect(csvText("\tTAB")).toBe("'\tTAB");
    // CR also triggers RFC 4180 quoting, so the guarded cell is quoted
    expect(csvText("\rCR")).toBe('"' + "'\rCR" + '"');
  });
  it("leaves ordinary text alone", () => {
    expect(csvText("bought the open")).toBe("bought the open");
  });
});

describe("csvRow", () => {
  it("joins with commas and CRLF", () => {
    expect(csvRow(["a", "b"])).toBe("a,b\r\n");
  });
});
