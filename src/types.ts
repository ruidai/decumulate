export type FilingStatus = 'MFJ' | 'Single';
export type NqdcDistributionSchedule = 'lump_sum' | '5_year' | '10_year';

export interface NqdcElection {
  id: string;
  enabled?: boolean; // Defaults to true when omitted (backwards-compatible with existing URLs)
  contribution: number; // One-time pre-tax deferral amount for this election
  contributionAge: number; // Age when this deferral is deducted from W-2 income
  vestingAge: number; // Age when vesting/distribution begins (min max(currentAge + 5, contributionAge + 1))
  distributionSchedule: NqdcDistributionSchedule;
}

export interface OneTimeEvent {
  id: string;
  age: number;
  amount: number; // positive for inflow, negative for expense
  name: string;
  type: 'expense' | 'inflow';
}

export interface SimulationParams {
  currentAge: number;
  retirementAge: number;
  filingStatus: FilingStatus;
  currentBrokerageBalance: number;
  currentTraditionalBalance: number;
  currentRothBalance: number;
  currentIncome: number;
  annualSpending: number; // in today's dollars
  inflationRate: number;
  marketGrowthRate: number; // e.g., 0.07 for 7%
  gapYearStartAge: number;
  gapYearDuration: number;
  gapYearIncome: number; // W-2 income during gap years
  annualRothConversion: number; // Amount to convert each gap year
  incomeIncreaseRate: number; // Annual increase in W-2 income
  enableGapYear: boolean; // Whether to apply gap year strategy
  avoidEarlyPenalty: boolean; // Whether to prioritize avoiding early withdrawal penalties
  ssStartAge: number;
  ssAnnualBenefit: number; // in today's dollars
  currentBrokerageBasis: number; // For capital gains calculation
  qualifiedDividendRate: number; // Annual yield of qualified dividends
  ordinaryDividendRate: number; // Annual yield of ordinary dividends
  traditional401kContribution: number;
  megaBackdoorRothAmount: number;
  maxOutTraditional401k: boolean;
  maxOutMegaBackdoorRoth: boolean;
  workingStateTaxRate: number; // Effective state income tax rate during working years (e.g., 0.05 for 5%)
  retirementStateTaxRate: number; // Effective state income tax rate during retirement (e.g., 0 for no-tax state)
  exemptSocialSecurityFromStateTax: boolean; // Whether Social Security is exempt from state tax
  enableIrmaa: boolean; // Whether to model 2-year MAGI lookback Medicare Part B & D IRMAA surcharges at age 65+
  nqdcPlans: NqdcElection[];
  events: OneTimeEvent[];
}

export interface YearData {
  age: number;
  year: number;
  brokerageBalance: number;
  traditionalBalance: number;
  rothBalance: number;
  nqdcBalance: number;
  income: number;
  spending: number;
  taxPaid: number;
  ordinaryTaxPaid: number;
  taxableIncome: number; // Gross taxable income before deductions
  rmdAmount: number;
  ssIncome: number;
  totalBalance: number;
  conversionAmount: number;
  withdrawnFromBrokerage: number;
  withdrawnFromTraditional: number;
  withdrawnFromRoth: number;
  earlyWithdrawalPenalty: number;
  stateTaxPaid: number;
  niitTaxPaid: number;
  irmaaSurcharge: number;
  irmaaLookbackMagi: number;
  standardDeductionUsed: number;
  magi: number;
  isGapYear: boolean;
  isRetired: boolean;
  filingStatus: FilingStatus;
  effectiveRate: number;
  marginalRate: number;
  inflationRef: number;
  purchasingPower: number;
  capitalGainsTaxPaid: number;
  taxableCapitalGains: number;
  dividendTaxPaid: number;
  qualifiedDividends: number;
  ordinaryDividends: number;
  isConverting: boolean;
  traditional401kContribution: number;
  megaRothContribution: number;
  nqdcContribution: number;
  nqdcDistribution: number;
  events: OneTimeEvent[];
}

export interface SimulationResult {
  years: YearData[];
  totalTaxPaid: number;
  totalRmdPaid: number;
  finalBalance: number;
}
