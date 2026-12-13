import { FilingStatus, YearData } from '../types';
import { STANDARD_DEDUCTION } from '../constants';
import { calculateTax } from './simulation';

export interface LegacyValuation {
  targetYear: YearData;
  nqdcBalance: number;
  grossEstate: number;
  grossEstateReal: number;
  tradEstimatedTax: number;
  nqdcEstimatedTax: number;
  estimatedHeirTax: number;
  netToHeirs: number;
  netToHeirsReal: number;
  heirDeferredTaxRate: number;
  effectiveEstateTaxRate: number;
  annualTradDistribution: number;
}

/**
 * Single source of truth for after-tax estate valuation (shared by Dashboard Net to Heirs tile & LegacyPage).
 * Converts future nominal Traditional & NQDC balances into today's dollars before applying 2026 heir brackets
 * against today's-dollar heirBaseIncome, then inflates the resulting tax back to nominal dollars.
 */
export function computeLegacyValuation(
  years: YearData[],
  legacyAge: number,
  heirBaseIncome: number,
  heirFilingStatus: FilingStatus
): LegacyValuation {
  const targetYear =
    years.find((y) => y.age === legacyAge) || years[years.length - 1];

  const nqdcBalance = targetYear.nqdcBalance || 0;
  const grossEstate =
    targetYear.brokerageBalance +
    targetYear.rothBalance +
    targetYear.traditionalBalance +
    nqdcBalance;

  const purchasingPower = targetYear.purchasingPower || 1;
  const grossEstateReal = grossEstate * purchasingPower;

  const tradReal = targetYear.traditionalBalance * purchasingPower;
  const nqdcReal = nqdcBalance * purchasingPower;
  const annualTradDistributionReal = tradReal / 10;
  const annualTradDistribution = targetYear.traditionalBalance / 10;
  const stdDed = STANDARD_DEDUCTION[heirFilingStatus];

  const baselineTaxable = Math.max(0, heirBaseIncome - stdDed);
  const combinedTradTaxable = Math.max(
    0,
    heirBaseIncome + annualTradDistributionReal - stdDed
  );

  const baseTax = calculateTax(baselineTaxable, heirFilingStatus, 1).tax;
  const combinedTradTax = calculateTax(combinedTradTaxable, heirFilingStatus, 1).tax;
  const tradEstimatedTaxReal = (combinedTradTax - baseTax) * 10;
  const tradEstimatedTax = tradEstimatedTaxReal / purchasingPower;

  const combinedNqdcTaxable = Math.max(0, heirBaseIncome + nqdcReal - stdDed);
  const nqdcEstimatedTaxReal =
    nqdcReal > 0
      ? calculateTax(combinedNqdcTaxable, heirFilingStatus, 1).tax - baseTax
      : 0;
  const nqdcEstimatedTax = nqdcEstimatedTaxReal / purchasingPower;

  const estimatedHeirTax = tradEstimatedTax + nqdcEstimatedTax;
  const netToHeirs = Math.max(0, grossEstate - estimatedHeirTax);

  const totalTaxDeferred = targetYear.traditionalBalance + nqdcBalance;
  const heirDeferredTaxRate =
    totalTaxDeferred > 0 ? estimatedHeirTax / totalTaxDeferred : 0;
  const effectiveEstateTaxRate =
    grossEstate > 0 ? (estimatedHeirTax / grossEstate) * 100 : 0;

  const netToHeirsReal = netToHeirs * purchasingPower;

  return {
    targetYear,
    nqdcBalance,
    grossEstate,
    grossEstateReal,
    tradEstimatedTax,
    nqdcEstimatedTax,
    estimatedHeirTax,
    netToHeirs,
    netToHeirsReal,
    heirDeferredTaxRate,
    effectiveEstateTaxRate,
    annualTradDistribution,
  };
}
