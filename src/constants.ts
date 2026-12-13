// Official 2026 Federal Income Tax Brackets (IRS Rev. Proc. 2025-32)
export const TAX_BRACKETS = {
  MFJ: [
    { threshold: 0, rate: 0.10 },
    { threshold: 24800, rate: 0.12 },
    { threshold: 100800, rate: 0.22 },
    { threshold: 211400, rate: 0.24 },
    { threshold: 403550, rate: 0.32 },
    { threshold: 512450, rate: 0.35 },
    { threshold: 768700, rate: 0.37 },
  ],
  Single: [
    { threshold: 0, rate: 0.10 },
    { threshold: 12400, rate: 0.12 },
    { threshold: 50400, rate: 0.22 },
    { threshold: 105700, rate: 0.24 },
    { threshold: 201775, rate: 0.32 },
    { threshold: 256225, rate: 0.35 },
    { threshold: 640600, rate: 0.37 },
  ],
};

// Official 2026 Federal Standard Deduction (IRS Rev. Proc. 2025-32)
export const STANDARD_DEDUCTION = {
  MFJ: 32200,
  Single: 16100,
};

// Additional Standard Deduction at Age 65+ (IRS Rev. Proc. 2025-32: $1,650 per spouse MFJ; $2,050 Single)
export const SENIOR_STANDARD_DEDUCTION_65 = {
  MFJ: 3300,
  Single: 2050,
};

// Official 2026 Long-Term Capital Gains & Qualified Dividend Brackets (IRS Rev. Proc. 2025-32)
export const LTCG_BRACKETS = {
  MFJ: [
    { threshold: 0, rate: 0.00 },
    { threshold: 98900, rate: 0.15 },
    { threshold: 613700, rate: 0.20 },
  ],
  Single: [
    { threshold: 0, rate: 0.00 },
    { threshold: 49450, rate: 0.15 },
    { threshold: 545500, rate: 0.20 },
  ],
};

// RMD Uniform Lifetime Table (Approximate divisors starting at age 73)
// Age 73 is the current RMD start age for most.
export const RMD_TABLE: Record<number, number> = {
  73: 26.5,
  74: 25.5,
  75: 24.6,
  76: 23.7,
  77: 22.9,
  78: 22.0,
  79: 21.1,
  80: 20.2,
  81: 19.4,
  82: 18.5,
  83: 17.7,
  84: 16.8,
  85: 16.0,
  86: 15.2,
  87: 14.4,
  88: 13.7,
  89: 12.9,
  90: 12.2,
  91: 11.5,
  92: 10.8,
  93: 10.1,
  94: 9.5,
  95: 8.9,
  96: 8.4,
  97: 7.8,
  98: 7.3,
  99: 6.8,
  100: 6.4,
};

// 2026 IRS Defined Contribution Plan Limits per individual (IRC 402(g), 414(v), 415(c))
// Married Filing Jointly (MFJ) households scale to 2x per-individual limits (two participating spouses).
export const IRS_LIMITS_2026 = {
  electiveDeferral: 24500,     // Standard employee elective deferral limit (under age 50)
  catchUp50: 8000,             // Standard catch-up limit (ages 50-59 and 64+)
  superCatchUp60to63: 11250,   // SECURE 2.0 enhanced catch-up limit (ages 60-63)
  total415c: 72000,            // Total annual additions limit excluding catch-ups
};

// Net Investment Income Tax (IRC §1411) — statutory MAGI thresholds are NOT inflation-indexed
export const NIIT_RATE = 0.038;
export const NIIT_THRESHOLDS = {
  MFJ: 250000,
  Single: 200000,
};

// Official 2026 CMS Medicare Part B & Part D IRMAA Brackets and Monthly Surcharges (per person)
// Assessed starting at age 65 based on MAGI from 2 years prior; MFJ households pay 2x per-person surcharges.
export const IRMAA_BRACKETS_2026 = {
  MFJ: [
    { threshold: 0, partBMonthly: 0, partDMonthly: 0 },
    { threshold: 218000, partBMonthly: 81.2, partDMonthly: 14.5 },
    { threshold: 274000, partBMonthly: 202.9, partDMonthly: 37.5 },
    { threshold: 342000, partBMonthly: 324.6, partDMonthly: 60.4 },
    { threshold: 410000, partBMonthly: 446.3, partDMonthly: 83.3 },
    { threshold: 750000, partBMonthly: 487.0, partDMonthly: 91.0 },
  ],
  Single: [
    { threshold: 0, partBMonthly: 0, partDMonthly: 0 },
    { threshold: 109000, partBMonthly: 81.2, partDMonthly: 14.5 },
    { threshold: 137000, partBMonthly: 202.9, partDMonthly: 37.5 },
    { threshold: 171000, partBMonthly: 324.6, partDMonthly: 60.4 },
    { threshold: 205000, partBMonthly: 446.3, partDMonthly: 83.3 },
    { threshold: 500000, partBMonthly: 487.0, partDMonthly: 91.0 },
  ],
};

export const DEFAULT_PARAMS = {
  currentAge: 45,
  retirementAge: 65,
  filingStatus: 'MFJ' as const,
  currentBrokerageBalance: 500000,
  currentTraditionalBalance: 500000,
  currentRothBalance: 0,
  currentIncome: 250000,
  annualSpending: 120000,
  inflationRate: 0.025,
  marketGrowthRate: 0.07,
  gapYearStartAge: 55,
  gapYearDuration: 3,
  gapYearIncome: 0,
  annualRothConversion: 100000,
  incomeIncreaseRate: 0.03,
  enableGapYear: false,
  avoidEarlyPenalty: true,
  ssStartAge: 67,
  ssAnnualBenefit: 45000,
  currentBrokerageBasis: 250000, // Default to 50% basis
  qualifiedDividendRate: 0.0116,
  ordinaryDividendRate: 0.0002,
  traditional401kContribution: 49000, // 2026 MFJ combined limit (2 x $24,500)
  megaBackdoorRothAmount: 95000, // 2026 MFJ remaining 415(c) room (2 x $47,500)
  maxOutTraditional401k: false,
  maxOutMegaBackdoorRoth: false,
  workingStateTaxRate: 0,
  retirementStateTaxRate: 0,
  exemptSocialSecurityFromStateTax: true,
  enableIrmaa: true,
  nqdcPlans: [] as import('./types').NqdcElection[],
};
