/**
 * Swiss Pillar 3a (BVV 3) 2026–2027 Retroactive Buy-In & Progressive Tax Engine
 *
 * Zero-dependency pure TypeScript module compatible with Node.js native TypeScript
 * execution (Node 22.6+ / Node 24+ / Node 26+) and standard TypeScript toolchains.
 *
 * Code License: MIT
 * Data License: CC BY 4.0 (https://3acalc.ch/)
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export type TaxYear = 2025 | 2026 | 2027;
export type MaritalStatus = 'single' | 'married';

export interface StatutoryYearLimit {
  year: TaxYear;
  /** Maximum annual Pillar 3a contribution for employees with a Pillar 2 pension fund (Pensionskasse). */
  withPK: number;
  /** Maximum annual Pillar 3a contribution for self-employed individuals without Pillar 2 (capped at 20% of net earned income). */
  withoutPK: number;
  /** Maximum retroactive buy-in ("kleiner Betrag") deductible per calendar year under revised BVV 3. */
  retroCap: number;
  /** Whether gaps from this year are eligible for future retroactive buy-ins (2025 onward). */
  gapEligible: boolean;
}

export const BVV3_STATUTORY_LIMITS: Record<TaxYear, StatutoryYearLimit> = {
  2025: {
    year: 2025,
    withPK: 7258,
    withoutPK: 36288,
    retroCap: 7258,
    gapEligible: true,
  },
  2026: {
    year: 2026,
    withPK: 7258,
    withoutPK: 36288,
    retroCap: 7258,
    gapEligible: true,
  },
  2027: {
    year: 2027,
    withPK: 7373,
    withoutPK: 36864,
    retroCap: 7373,
    gapEligible: true,
  },
};

export const BVV3_RULES = {
  firstGapYear: 2025,
  firstBuyInYear: 2026,
  lookbackYears: 10,
  requiresFullCurrentYearFirst: true,
  singlePaymentPerGapYear: true,
} as const;

export interface MarginalTaxPoint {
  income: number;
  single: number;
  married: number;
}

export interface CantonTaxRecord {
  code: string;
  slug: string;
  name_de: string;
  name_fr: string;
  name_en: string;
  capital_de: string;
  region: string;
  tax_tier: string;
  capital_withdrawal_tax_100k_pct: number;
  church_tax_addon_pp: number;
  marginal_tax_curve: MarginalTaxPoint[];
  url: string;
}

export interface CantonsDataset {
  schema_version: string;
  dataset_name: string;
  last_verified: string;
  statutory_limits: Record<string, StatutoryYearLimit>;
  cantons: CantonTaxRecord[];
}

export interface ProgressiveTaxSavingsInput {
  canton: CantonTaxRecord;
  taxableIncomeChf: number;
  totalDeductionChf: number;
  maritalStatus: MaritalStatus;
  includeChurchTax?: boolean;
  /** Relative municipal tax multiplier vs. cantonal capital (default 1.0). */
  municipalityMultiplier?: number;
  /** Number of equal integration steps along the progressive curve (default 6). */
  steps?: number;
}

export interface ProgressiveTaxSavingsResult {
  totalDeductionChf: number;
  estimatedTaxSavingsChf: number;
  effectiveMarginalRatePct: number;
  topMarginalRatePct: number;
  bottomMarginalRatePct: number;
  stepsUsed: number;
}

export interface Pillar3aBuyInInput {
  buyInYear: 2026 | 2027;
  canton: CantonTaxRecord;
  taxableIncomeChf: number;
  maritalStatus: MaritalStatus;
  hasPensionFund: boolean;
  /** Ordinary Pillar 3a contribution paid for the current calendar year. */
  currentYearContributionChf: number;
  /** Planned retroactive buy-in amount for an eligible prior gap year (2025+). */
  plannedRetroBuyInChf: number;
  /** Gap year being closed (must be >= 2025 and < buyInYear). */
  gapYear?: TaxYear;
  /** Unfilled contribution gap remaining from the specified gap year. */
  availableGapChf?: number;
  includeChurchTax?: boolean;
  municipalityMultiplier?: number;
}

export interface Pillar3aBuyInResult {
  buyInYear: 2026 | 2027;
  statutoryCurrentYearCapChf: number;
  statutoryRetroCapChf: number;
  currentYearContributionAppliedChf: number;
  retroBuyInEligible: boolean;
  retroBuyInAppliedChf: number;
  ineligibilityReasons: string[];
  totalDeductibleChf: number;
  taxSavings: ProgressiveTaxSavingsResult;
  netOutOfPocketCostChf: number;
  immediateTaxReturnPct: number;
}

/**
 * Piecewise-linear interpolation on a canton's 7-point marginal tax curve.
 * Applies optional church tax add-on (percentage points) and municipal tax multiplier.
 */
export function interpolateMarginalTaxRate(
  curve: readonly MarginalTaxPoint[],
  taxableIncomeChf: number,
  maritalStatus: MaritalStatus,
  includeChurchTax = false,
  churchTaxAddonPp = 0,
  municipalityMultiplier = 1.0,
): number {
  if (curve.length === 0) return 0;

  const income = Math.max(0, taxableIncomeChf);
  let baseRatePct: number;

  if (income <= curve[0].income) {
    // Gently taper below CHF 50,000 down toward 0% at CHF 0
    const ratio = curve[0].income > 0 ? income / curve[0].income : 0;
    baseRatePct = curve[0][maritalStatus] * Math.max(0.25, ratio);
  } else if (income >= curve[curve.length - 1].income) {
    baseRatePct = curve[curve.length - 1][maritalStatus];
  } else {
    baseRatePct = curve[curve.length - 1][maritalStatus];
    for (let i = 0; i < curve.length - 1; i++) {
      const low = curve[i];
      const high = curve[i + 1];
      if (income >= low.income && income <= high.income) {
        const t = (income - low.income) / (high.income - low.income);
        baseRatePct = low[maritalStatus] + t * (high[maritalStatus] - low[maritalStatus]);
        break;
      }
    }
  }

  const adjustedBase = baseRatePct * Math.max(0.5, municipalityMultiplier);
  const churchAddon = includeChurchTax ? Math.max(0, churchTaxAddonPp) : 0;
  return Math.max(0, Math.min(55, adjustedBase + churchAddon));
}

/**
 * 6-step midpoint integration along the cantonal progressive marginal tax curve.
 *
 * Large Pillar 3a deductions (e.g., CHF 14,516 combined ordinary + retroactive buy-in)
 * push a taxpayer into lower marginal brackets. Integrating across 6 equal slices
 * avoids overstating tax savings compared to a flat top-rate calculation.
 */
export function calculateProgressiveTaxSavings(
  input: ProgressiveTaxSavingsInput,
): ProgressiveTaxSavingsResult {
  const deduction = Math.max(0, Math.min(input.totalDeductionChf, input.taxableIncomeChf));
  const steps = Math.max(1, Math.round(input.steps ?? 6));
  const includeChurch = input.includeChurchTax ?? false;
  const multiplier = input.municipalityMultiplier ?? 1.0;

  if (deduction === 0) {
    const rate = interpolateMarginalTaxRate(
      input.canton.marginal_tax_curve,
      input.taxableIncomeChf,
      input.maritalStatus,
      includeChurch,
      input.canton.church_tax_addon_pp,
      multiplier,
    );
    return {
      totalDeductionChf: 0,
      estimatedTaxSavingsChf: 0,
      effectiveMarginalRatePct: Number(rate.toFixed(2)),
      topMarginalRatePct: Number(rate.toFixed(2)),
      bottomMarginalRatePct: Number(rate.toFixed(2)),
      stepsUsed: steps,
    };
  }

  const sliceSize = deduction / steps;
  let totalSavings = 0;

  for (let i = 0; i < steps; i++) {
    const midpointIncome = input.taxableIncomeChf - (i + 0.5) * sliceSize;
    const sliceRatePct = interpolateMarginalTaxRate(
      input.canton.marginal_tax_curve,
      midpointIncome,
      input.maritalStatus,
      includeChurch,
      input.canton.church_tax_addon_pp,
      multiplier,
    );
    totalSavings += sliceSize * (sliceRatePct / 100);
  }

  const topRate = interpolateMarginalTaxRate(
    input.canton.marginal_tax_curve,
    input.taxableIncomeChf,
    input.maritalStatus,
    includeChurch,
    input.canton.church_tax_addon_pp,
    multiplier,
  );
  const bottomRate = interpolateMarginalTaxRate(
    input.canton.marginal_tax_curve,
    input.taxableIncomeChf - deduction,
    input.maritalStatus,
    includeChurch,
    input.canton.church_tax_addon_pp,
    multiplier,
  );
  const effectiveRate = (totalSavings / deduction) * 100;

  return {
    totalDeductionChf: Math.round(deduction),
    estimatedTaxSavingsChf: Math.round(totalSavings),
    effectiveMarginalRatePct: Number(effectiveRate.toFixed(2)),
    topMarginalRatePct: Number(topRate.toFixed(2)),
    bottomMarginalRatePct: Number(bottomRate.toFixed(2)),
    stepsUsed: steps,
  };
}

/**
 * Evaluates BVV 3 retroactive Pillar 3a buy-in eligibility and computes
 * combined tax savings for 2026 or 2027.
 */
export function calculatePillar3aBuyIn(input: Pillar3aBuyInInput): Pillar3aBuyInResult {
  const yearLimits = BVV3_STATUTORY_LIMITS[input.buyInYear];
  const currentYearCap = input.hasPensionFund ? yearLimits.withPK : yearLimits.withoutPK;
  const retroCap = yearLimits.retroCap;

  const currentYearApplied = Math.max(
    0,
    Math.min(input.currentYearContributionChf, currentYearCap),
  );

  const reasons: string[] = [];
  if (input.plannedRetroBuyInChf > 0) {
    if (currentYearApplied < currentYearCap) {
      reasons.push(
        `Ordinary ${input.buyInYear} contribution must reach CHF ${currentYearCap.toLocaleString('en-US')} before a retroactive buy-in is permitted.`,
      );
    }
    if (input.gapYear != null) {
      if (input.gapYear < BVV3_RULES.firstGapYear) {
        reasons.push(
          `Gap year ${input.gapYear} is ineligible; BVV 3 retroactive buy-ins only cover gaps from ${BVV3_RULES.firstGapYear} onward.`,
        );
      }
      if (input.gapYear >= input.buyInYear) {
        reasons.push(
          `Gap year (${input.gapYear}) must be earlier than the buy-in year (${input.buyInYear}).`,
        );
      }
      if (input.buyInYear - input.gapYear > BVV3_RULES.lookbackYears) {
        reasons.push(
          `Gap year ${input.gapYear} exceeds the ${BVV3_RULES.lookbackYears}-year BVV 3 lookback window.`,
        );
      }
    }
  }

  const retroEligible = input.plannedRetroBuyInChf > 0 && reasons.length === 0;
  const maxAllowedForGap =
    input.availableGapChf != null
      ? Math.min(retroCap, Math.max(0, input.availableGapChf))
      : retroCap;
  const retroApplied = retroEligible
    ? Math.max(0, Math.min(input.plannedRetroBuyInChf, maxAllowedForGap))
    : 0;

  const totalDeductible = currentYearApplied + retroApplied;
  const taxSavings = calculateProgressiveTaxSavings({
    canton: input.canton,
    taxableIncomeChf: input.taxableIncomeChf,
    totalDeductionChf: totalDeductible,
    maritalStatus: input.maritalStatus,
    includeChurchTax: input.includeChurchTax,
    municipalityMultiplier: input.municipalityMultiplier,
    steps: 6,
  });

  const netOutOfPocketCostChf = Math.max(0, totalDeductible - taxSavings.estimatedTaxSavingsChf);
  const immediateTaxReturnPct =
    totalDeductible > 0
      ? Number(((taxSavings.estimatedTaxSavingsChf / totalDeductible) * 100).toFixed(2))
      : 0;

  return {
    buyInYear: input.buyInYear,
    statutoryCurrentYearCapChf: currentYearCap,
    statutoryRetroCapChf: retroCap,
    currentYearContributionAppliedChf: Math.round(currentYearApplied),
    retroBuyInEligible: retroEligible,
    retroBuyInAppliedChf: Math.round(retroApplied),
    ineligibilityReasons: reasons,
    totalDeductibleChf: Math.round(totalDeductible),
    taxSavings,
    netOutOfPocketCostChf: Math.round(netOutOfPocketCostChf),
    immediateTaxReturnPct,
  };
}

/** Helper to load the bundled cantons dataset from `data/cantons-2026.json`. */
export function loadCantonsDataset(): CantonsDataset {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const dataPath = resolve(currentDir, '../data/cantons-2026.json');
  return JSON.parse(readFileSync(dataPath, 'utf8')) as CantonsDataset;
}

// Runnable CLI example: `node src/taxEngine.ts`
const isDirectExecution =
  process.argv[1] != null && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const dataset = loadCantonsDataset();
  const byCode = new Map(dataset.cantons.map((c) => [c.code, c]));

  console.log('=== Swiss Pillar 3a (BVV 3) 2026–2027 Retroactive Buy-In Demo ===');
  console.log(
    `Loaded ${dataset.cantons.length} cantons (verified ${dataset.last_verified}).\n`,
  );

  const scenarios: Array<{
    label: string;
    cantonCode: string;
    buyInYear: 2026 | 2027;
    taxableIncomeChf: number;
    maritalStatus: MaritalStatus;
    municipalityMultiplier: number;
    includeChurchTax: boolean;
  }> = [
    {
      label: 'Zurich City (ZH) — Single CHF 120k, 2026 max + 2025 buy-in',
      cantonCode: 'ZH',
      buyInYear: 2026,
      taxableIncomeChf: 120_000,
      maritalStatus: 'single',
      municipalityMultiplier: 1.0,
      includeChurchTax: false,
    },
    {
      label: 'Kilchberg ZH — Single CHF 120k, 2026 max + 2025 buy-in (0.79x)',
      cantonCode: 'ZH',
      buyInYear: 2026,
      taxableIncomeChf: 120_000,
      maritalStatus: 'single',
      municipalityMultiplier: 0.79,
      includeChurchTax: false,
    },
    {
      label: 'Zug (ZG) — Single CHF 150k, 2026 max + 2025 buy-in',
      cantonCode: 'ZG',
      buyInYear: 2026,
      taxableIncomeChf: 150_000,
      maritalStatus: 'single',
      municipalityMultiplier: 1.0,
      includeChurchTax: false,
    },
    {
      label: 'Bern City (BE) — Married CHF 150k, 2027 max + 2026 buy-in (CHF 7,373 + 7,258)',
      cantonCode: 'BE',
      buyInYear: 2027,
      taxableIncomeChf: 150_000,
      maritalStatus: 'married',
      municipalityMultiplier: 1.0,
      includeChurchTax: true,
    },
    {
      label: 'Geneva (GE) — Single CHF 120k, 2026 max + 2025 buy-in',
      cantonCode: 'GE',
      buyInYear: 2026,
      taxableIncomeChf: 120_000,
      maritalStatus: 'single',
      municipalityMultiplier: 1.0,
      includeChurchTax: false,
    },
  ];

  const rows = scenarios.map((s) => {
    const canton = byCode.get(s.cantonCode);
    if (!canton) throw new Error(`Canton ${s.cantonCode} not found in dataset.`);

    const cap = BVV3_STATUTORY_LIMITS[s.buyInYear].withPK;
    const gapYear: TaxYear = s.buyInYear === 2026 ? 2025 : 2026;
    const res = calculatePillar3aBuyIn({
      buyInYear: s.buyInYear,
      canton,
      taxableIncomeChf: s.taxableIncomeChf,
      maritalStatus: s.maritalStatus,
      hasPensionFund: true,
      currentYearContributionChf: cap,
      plannedRetroBuyInChf: cap,
      gapYear,
      availableGapChf: BVV3_STATUTORY_LIMITS[gapYear].withPK,
      includeChurchTax: s.includeChurchTax,
      municipalityMultiplier: s.municipalityMultiplier,
    });

    return {
      Scenario: s.label,
      'Total Deductible (CHF)': res.totalDeductibleChf,
      'Eff. Rate (%)': res.taxSavings.effectiveMarginalRatePct,
      'Tax Savings (CHF)': res.taxSavings.estimatedTaxSavingsChf,
      'Net Cost (CHF)': res.netOutOfPocketCostChf,
    };
  });

  console.table(rows);
}
