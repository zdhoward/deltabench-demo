/**
 * Mechanical AI Guardrail — Invariant #1 ("The LLM never computes numbers").
 *
 * Extracts every numeric claim from an AI-generated narrative string and
 * verifies each value against the deterministic context pack's allowlist
 * (within rounding tolerance). Any ungrounded number causes rejection.
 */

export interface NumericClaimViolation {
  rawToken: string;
  parsedValue: number;
  reason: string;
}

export interface NumericValidationResult {
  valid: boolean;
  checkedCount: number;
  violations: NumericClaimViolation[];
}

const NUMBER_TOKEN_RE = /(?<![A-Za-z_])[-+]?(?:CA\$|\$|€|£)?\d[\d,]*(?:\.\d+)?%?/g;

export function validateNumericClaims(
  narrative: string,
  allowlist: readonly number[],
  tolerance = 0.06,
): NumericValidationResult {
  const normalizedAllowed = new Set<number>();
  for (const n of allowlist) {
    if (!Number.isFinite(n)) continue;
    normalizedAllowed.add(n);
    normalizedAllowed.add(Math.abs(n));
    // Also allow percentage representation for 0..1 ratios
    if (Math.abs(n) <= 1.0001) {
      normalizedAllowed.add(Math.abs(n) * 100);
    }
  }
  const allowedArr = [...normalizedAllowed];

  const violations: NumericClaimViolation[] = [];
  let checkedCount = 0;

  for (const match of narrative.matchAll(NUMBER_TOKEN_RE)) {
    const rawToken = match[0];
    const cleaned = rawToken.replace(/CA\$|\$|€|£|%|,/g, "");
    const value = Number(cleaned);
    if (!Number.isFinite(value)) continue;
    checkedCount++;

    const matched = allowedArr.some(
      (allowed) =>
        Math.abs(allowed - value) <= tolerance ||
        Math.abs(allowed - Math.abs(value)) <= tolerance ||
        Math.abs(Math.round(allowed) - Math.abs(value)) === 0,
    );
    if (!matched) {
      violations.push({
        rawToken,
        parsedValue: value,
        reason: `Value ${rawToken} is not present in the deterministic context-pack allowlist`,
      });
    }
  }

  return {
    valid: violations.length === 0,
    checkedCount,
    violations,
  };
}
