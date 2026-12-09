/**
 * Position-size math — ONE pure module,
 * four asset modes. A calculator, NEVER advice: every output is
 * arithmetic restatement; no mode predicts, recommends, or
 * evaluates the user's inputs.
 *
 * Whole-unit modes (shares, contracts) FLOOR — rounding up would
 * fabricate risk the user did not budget. Fractional modes (lots,
 * units) round DOWN for the same reason: never overstate the
 * covered risk.
 */

export type SizeMode = "shares" | "contracts" | "lots" | "units";

export interface SizeInput {
  mode: SizeMode;
  entry: number;
  stop: number;
  /** percent of base to risk (e.g. 1 = 1%) */
  riskPercent: number;
  /** the money base — typed, or an account's realized P&L prefill */
  base: number;
  /** contracts (futures): point value per unit of price movement */
  pointValue?: number;
  /** lots (forex): the pip size (e.g. 0.0001) — user-declared */
  pipSize?: number;
  /** lots (forex): pip value per standard lot, user-declared in
   * their own currency — no live conversion rate is implied */
  pipValue?: number;
}

export interface SizeResult {
  mode: SizeMode;
  sizeLabel: "shares" | "contracts" | "lots" | "units";
  /** base × risk% — exact money, cent discipline */
  riskAmount: number;
  /** |entry − stop| × the mode's per-unit multiplier */
  riskPerUnit: number;
  size: number;
  notional: number;
  /** whole modes only: the budget covers less than one unit */
  noneFit: boolean;
  /** "no-risk-distance" (entry == stop) | "no-risk-budget" (no
   * base or no risk%) | "missing-spec" (mode spec incomplete) */
  error: "no-risk-distance" | "no-risk-budget" | "missing-spec" | null;
}

/** floor with an epsilon against FLOAT NOISE : a
 * decimal-exact budget of 0.02 lots must floor to 0.02, not
 * absorb subtraction error (1.1 − 1.095 ≈ 0.005000000000000115)
 * and fall to 0.01. The downward law itself is unchanged — a
 * real remainder below the step still floors (never overstate
 * the covered risk). */
function floorDown(raw: number, scale: number): number {
  return Math.floor(raw * scale + 1e-9) / scale;
}

/** round half-even to cents — the app's money discipline */
function cents(n: number): number {
  const scaled = n * 100;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded: number;
  if (diff > 0.5) rounded = floor + 1;
  else if (diff < 0.5) rounded = floor;
  else rounded = floor % 2 === 0 ? floor : floor + 1;
  const out = rounded / 100;
  return out === 0 ? 0 : out;
}

export function computePositionSize(input: SizeInput): SizeResult {
  const distance = Math.abs(input.entry - input.stop);

  if (input.base <= 0 || input.riskPercent <= 0) {
    return empty(input, "no-risk-budget", 0);
  }
  if (distance <= 0) {
    return empty(input, "no-risk-distance", 0);
  }

  const riskAmount = cents(input.base * (input.riskPercent / 100));

  const { perUnit, whole } = (() => {
    switch (input.mode) {
      case "shares":
        return { perUnit: distance, whole: true };
      case "contracts": {
        const pv = input.pointValue ?? NaN;
        return { perUnit: distance * pv, whole: true };
      }
      case "lots": {
        const pip = input.pipSize ?? NaN;
        const pipVal = input.pipValue ?? NaN;
        return { perUnit: (distance / pip) * pipVal, whole: false };
      }
      case "units":
        return { perUnit: distance, whole: false };
    }
  })();

  if (!Number.isFinite(perUnit) || perUnit <= 0) {
    return empty(input, "missing-spec", 0);
  }

  const raw = riskAmount / perUnit;
  let size: number;
  if (input.mode === "lots") {
    size = floorDown(raw, 100); // 2dp, downward
  } else if (input.mode === "units") {
    size = floorDown(raw, 1e6); // 6dp, downward
  } else {
    size = floorDown(raw, 1);
  }

  const noneFit = whole && size < 1;

  const notional =
    input.mode === "contracts"
      ? cents(size * input.entry * (input.pointValue ?? 0))
 : input.mode === "units"
        ? cents(size * input.entry)
 : input.mode === "shares"
          ? cents(size * input.entry)
 : cents(size * input.entry * 100000); // lots: standard lot = 100,000 units

  return {
    mode: input.mode,
    sizeLabel: input.mode,
    riskAmount,
    riskPerUnit: cents(perUnit),
    size,
    notional,
    noneFit,
    error: null,
  };
}

function empty(input: SizeInput, error: SizeResult["error"], perUnit: number): SizeResult {
  return {
    mode: input.mode,
    sizeLabel: input.mode,
    riskAmount: 0,
    riskPerUnit: perUnit,
    size: 0,
    notional: 0,
    noneFit: false,
    error,
  };
}

/** Margin awareness : required
 * margin = notional / declared leverage — the founder's OWN
 * declared number, arithmetic restatement, never advice. A
 * leverage ≤ 0 or missing → null (no row rendered, never a
 * fabricated margin). */
export function requiredMargin(
  notional: number,
  leverage: number | null | undefined,): number | null {
  if (leverage == null || !Number.isFinite(leverage) || leverage <= 0) {
    return null;
  }
  return cents(notional / leverage);
}
