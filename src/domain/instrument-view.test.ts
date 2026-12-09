import { describe, expect, it } from "vitest";
import { describeInstrument } from "./instrument-view.js";
import { FUTURES_SEED } from "./instrument-seed.js";

const known = new Map(FUTURES_SEED.map((i) => [i.symbol, i]));

describe("describeInstrument", () => {
  it("an NT8 contract resolves to root, contract and canonical", () => {
    expect(describeInstrument("ES 12-25", known)).toEqual({
      root: "ES",
      contract: "ES 12-25",
      canonical: "ES@CME",
      pointValueKnown: true,
    });
  });

  it("case-insensitive: mnq 03-26 has root MNQ", () => {
    expect(describeInstrument("mnq 03-26", known).root).toBe("MNQ");
    expect(describeInstrument("mnq 03-26", known).canonical).toBe("MNQ@CME");
  });

  it("an unseeded futures contract is not point-value-known", () => {
    expect(describeInstrument("ZB 12-25", known)).toEqual({
      root: "ZB",
      contract: "ZB 12-25",
      canonical: "ZB 12-25",
      pointValueKnown: false,
    });
  });

  it("a canonical venue symbol keeps itself as the contract", () => {
    const v = describeInstrument("ES@CME", known);
    expect(v.root).toBe("ES");
    expect(v.contract).toBe("ES@CME");
    expect(v.pointValueKnown).toBe(true);
  });

  it("a plain ticker has no contract", () => {
    expect(describeInstrument("AAPL", known)).toEqual({
      root: "AAPL",
      contract: null,
      canonical: "AAPL",
      pointValueKnown: false,
    });
  });
});
