# Swiss Pillar 3a (BVV 3) 2026–2027 Open Data & Tax Engine

Open, structured Swiss cantonal & municipal marginal tax benchmark datasets and a zero-dependency TypeScript progressive tax-savings engine for **Swiss Pillar 3a retroactive buy-ins (*Säule 3a Einkauf / Nachzahlung*)** effective **January 1, 2026** under the revised Federal Ordinance **BVV 3 (OPP 3)**.

- **Live Interactive Calculator (DE/FR/IT)**: [https://3acalc.ch/](https://3acalc.ch/)
- **Live Interactive Calculator (English)**: [https://3acalc.ch/en/](https://3acalc.ch/en/)
- **Code License**: MIT (`LICENSE`)
- **Dataset License**: CC BY 4.0 (`DATA_LICENSE`)

---

## Key Swiss BVV 3 Rules (2026–2027)

Under the Federal Council amendment to **BVV 3** (effective January 1, 2025 for gap accrual; first retroactive buy-ins permitted in **2026**):

| Parameter | 2025 (First Gap Year) | 2026 (First Buy-In Year) | 2027 (Indexed Limit) |
| --- | ---: | ---: | ---: |
| **Max Ordinary Contribution (with Pillar 2 / PK)** | CHF 7'258 | **CHF 7'258** | **CHF 7'373** |
| **Max Ordinary Contribution (without Pillar 2, max 20% net earned income)** | CHF 36'288 | **CHF 36'288** | **CHF 36'864** |
| **Max Retroactive Buy-In per Calendar Year (*kleiner Betrag*)** | N/A | **CHF 7'258** | **CHF 7'373** |
| **Max Combined Deduction (with PK, ordinary + 1 gap year)** | CHF 7'258 | **CHF 14'516** | **CHF 14'746** |

### Core Statutory Conditions
1. **First Eligible Gap Year is 2025**: Contribution gaps from 2024 or earlier cannot be bought back.
2. **10-Year Lookback Window**: An eligible gap may be closed within the 10 calendar years following the gap year.
3. **Full Current-Year Contribution Required First**: You must pay the full ordinary Pillar 3a limit for the current year before making a retroactive buy-in.
4. **Single-Payment Settlement Rule per Gap Year**: Each gap year may be closed with **one single payment** (you cannot split one gap year into partial buy-ins across multiple years; conversely, one buy-in payment up to the annual `retroCap` may close multiple smaller gap years).
5. **AHV-Subject Earned Income Required**: You must have AHV-liable earned income in both the gap year and the buy-in year.

---

## Repository Contents

| Path | Description |
| --- | --- |
| `data/cantons-2026.json` | All **26 Swiss cantons** with 7-point marginal tax curves (`CHF 50k` to `CHF 300k`, single & married), capital withdrawal tax benchmarks at `CHF 100k`, church tax add-ons, and statutory BVV 3 limits. |
| `data/municipalities-2026.csv` | **69 major Swiss municipalities** with postal codes (PLZ), relative municipal tax multipliers (`Steuerfuss` / `Steueranlage` / `Taux`), and tax profiles. |
| `src/taxEngine.ts` | Zero-dependency TypeScript engine implementing BVV 3 eligibility checks, piecewise-linear curve interpolation, and **6-step progressive tax-rate integration**. |

### Data Schema Example (`data/cantons-2026.json`)

```json
{
  "code": "ZH",
  "slug": "zuerich",
  "name_de": "Zürich",
  "name_fr": "Zurich",
  "name_en": "Zurich",
  "capital_de": "Stadt Zürich",
  "tax_tier": "mittel",
  "capital_withdrawal_tax_100k_pct": 5,
  "church_tax_addon_pp": 1.6,
  "marginal_tax_curve": [
    { "income": 50000, "single": 16.5, "married": 11.2 },
    { "income": 80000, "single": 23.4, "married": 16.5 },
    { "income": 100000, "single": 26.8, "married": 19.6 },
    { "income": 120000, "single": 29.8, "married": 22.8 },
    { "income": 150000, "single": 33.4, "married": 26.9 },
    { "income": 200000, "single": 36.8, "married": 31.4 },
    { "income": 300000, "single": 39.2, "married": 36.5 }
  ]
}
```

---

## Quick Start

Requires **Node.js 22.6+** (or any TypeScript runtime). Zero external npm packages required.

```bash
node src/taxEngine.ts
```

### Programmatic Usage

```ts
import {
  BVV3_STATUTORY_LIMITS,
  calculatePillar3aBuyIn,
  loadCantonsDataset,
} from './src/taxEngine.ts';

const dataset = loadCantonsDataset();
const zurich = dataset.cantons.find((c) => c.code === 'ZH')!;

const result = calculatePillar3aBuyIn({
  buyInYear: 2026,
  canton: zurich,
  taxableIncomeChf: 120_000,
  maritalStatus: 'single',
  hasPensionFund: true,
  currentYearContributionChf: BVV3_STATUTORY_LIMITS[2026].withPK, // CHF 7,258
  plannedRetroBuyInChf: BVV3_STATUTORY_LIMITS[2025].withPK,       // CHF 7,258
  gapYear: 2025,
  availableGapChf: 7258,
  includeChurchTax: false,
  municipalityMultiplier: 1.0, // 0.79 for Kilchberg ZH, 1.02 for Winterthur, etc.
});

console.log({
  totalDeductibleChf: result.totalDeductibleChf,
  effectiveMarginalRatePct: result.taxSavings.effectiveMarginalRatePct,
  estimatedTaxSavingsChf: result.taxSavings.estimatedTaxSavingsChf,
  netOutOfPocketCostChf: result.netOutOfPocketCostChf,
});
```

### Progressive 6-Step Integration Formula

Because a combined ordinary + retroactive Pillar 3a contribution (`CHF 14,516` in 2026 or `CHF 14,746` in 2027) reduces taxable income across progressive federal, cantonal, and municipal brackets, multiplying by a single top marginal rate overstates savings. `calculateProgressiveTaxSavings()` partitions the deduction $D$ into $N = 6$ equal slices and evaluates the interpolated marginal rate $r(\cdot)$ at each slice midpoint:

$$\text{TaxSavings} = \sum_{i=0}^{N-1} \frac{D}{N} \cdot r\!\left(I - \left(i + \tfrac{1}{2}\right)\frac{D}{N}\right)$$

---

## Official Sources & Disclaimer

- Federal Social Insurance Office (BSV / OFAS): [https://www.bsv.admin.ch/de/beitrag-3-sauele](https://www.bsv.admin.ch/de/beitrag-3-sauele)
- Swiss Federal Council BVV 3 Revision Announcement: [https://www.admin.ch/de/newnsb/6ck3kzVxBNQ4](https://www.admin.ch/de/newnsb/6ck3kzVxBNQ4)

> **Disclaimer**: This repository is an independent open-data and educational modeling project published by [3aCalc.ch](https://3acalc.ch/en/). It is **not affiliated with ESTV, BSV, or any Swiss cantonal tax administration**. Tax figures are benchmark approximations; always verify individual assessments with your cantonal tax office or qualified Swiss tax advisor.
