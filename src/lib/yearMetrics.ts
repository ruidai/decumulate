import { YearData } from '../types';

export interface YearCashFlowSummary {
  eventInflow: number;
  nonWithdrawalInflow: number;
  netSavings: number; // Strictly non-withdrawal inflows minus spending & taxes (negative === gap to fund)
  liquidSurplus: number; // Surplus after pre-tax 401(k) & NQDC deferrals
  brokerageSurplus: number; // Surplus routed into brokerage after Mega Backdoor Roth
  totalWithdrawn: number;
}

/**
 * Single source of truth for annual cash-flow reporting (used identically by Desktop & Mobile panels).
 * Excludes discretionary asset withdrawals (Brokerage, Traditional, Roth) from inflows so
 * negative Net Savings always reconciles cleanly with Total Gap Funded.
 */
export function computeYearCashFlow(data: YearData): YearCashFlowSummary {
  const eventInflow =
    data.events
      ?.filter((e) => e.type === 'inflow')
      .reduce((acc, e) => acc + Math.abs(e.amount), 0) || 0;

  const nonWithdrawalInflow =
    data.income +
    data.ssIncome +
    data.rmdAmount +
    (data.nqdcDistribution || 0) +
    data.qualifiedDividends +
    data.ordinaryDividends +
    eventInflow;

  const netSavings = nonWithdrawalInflow - data.spending - data.taxPaid;
  const liquidSurplus =
    netSavings - (data.traditional401kContribution || 0) - (data.nqdcContribution || 0);
  const brokerageSurplus = Math.max(0, liquidSurplus - (data.megaRothContribution || 0));
  const totalWithdrawn =
    data.withdrawnFromBrokerage + data.withdrawnFromTraditional + data.withdrawnFromRoth;

  return {
    eventInflow,
    nonWithdrawalInflow,
    netSavings,
    liquidSurplus,
    brokerageSurplus,
    totalWithdrawn,
  };
}

/**
 * Generates a single plain-English explanation of the most notable tax event in the inspected year
 * so non-professionals immediately see why their tax bill moved.
 */
export function getPlainEnglishTaxInsight(
  data: YearData,
  formatCurrency: (v: number) => string
): { tone: 'alert' | 'warn' | 'good' | 'neutral'; message: string } | null {
  if (data.earlyWithdrawalPenalty > 0) {
    return {
      tone: 'alert',
      message: `Early withdrawal penalty: pulling from Traditional accounts before age 59½ added a 10% federal penalty (${formatCurrency(data.earlyWithdrawalPenalty)}).`,
    };
  }
  if (data.irmaaSurcharge > 0) {
    return {
      tone: 'warn',
      message: `Medicare IRMAA: your income 2 years prior (${formatCurrency(data.irmaaLookbackMagi)} MAGI) triggered ${formatCurrency(data.irmaaSurcharge)} in extra Part B & D premiums this year.`,
    };
  }
  if (data.niitTaxPaid > 0) {
    const threshold = data.filingStatus === 'MFJ' ? '$250k' : '$200k';
    return {
      tone: 'neutral',
      message: `3.8% NIIT surtax: your ${formatCurrency(data.magi)} MAGI exceeded the fixed ${threshold} IRS limit (never adjusted for inflation), adding ${formatCurrency(data.niitTaxPaid)} on investment gains and dividends.`,
    };
  }
  if (data.capitalGainsTaxPaid === 0 && data.taxableCapitalGains > 0) {
    return {
      tone: 'good',
      message: `0% capital gains: ${formatCurrency(data.taxableCapitalGains)} in dividends and realized gains owed $0 federal tax because total taxable income stayed in the 0% bracket.`,
    };
  }
  return null;
}

export function formatTaxRate(ratePct: number): string {
  return Number.isInteger(Number(ratePct.toFixed(1)))
    ? `${ratePct.toFixed(0)}%`
    : `${ratePct.toFixed(1)}%`;
}
