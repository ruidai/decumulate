import { FilingStatus, SimulationParams, SimulationResult, YearData } from '../types';
import {
  TAX_BRACKETS,
  STANDARD_DEDUCTION,
  SENIOR_STANDARD_DEDUCTION_65,
  RMD_TABLE,
  LTCG_BRACKETS,
  IRS_LIMITS_2026,
  NIIT_RATE,
  NIIT_THRESHOLDS,
  IRMAA_BRACKETS_2026,
} from '../constants';

export function getIrs401kLimits(age: number, inflationFactor: number, filingStatus: FilingStatus = 'Single') {
  const earners = filingStatus === 'MFJ' ? 2 : 1;
  // IRS indexes per-individual limits: 402(g) and standard catch-up in $500 increments,
  // super catch-up in $250 increments, and 415(c) total annual additions in $1,000 increments (IRC §415(d)).
  const perPersonBase402g = Math.floor((IRS_LIMITS_2026.electiveDeferral * inflationFactor) / 500) * 500;
  let perPersonCatchUp = 0;
  if (age >= 60 && age <= 63) {
    perPersonCatchUp = Math.floor((IRS_LIMITS_2026.superCatchUp60to63 * inflationFactor) / 250) * 250;
  } else if (age >= 50) {
    perPersonCatchUp = Math.floor((IRS_LIMITS_2026.catchUp50 * inflationFactor) / 500) * 500;
  }
  const perPersonTotal415c = Math.floor((IRS_LIMITS_2026.total415c * inflationFactor) / 1000) * 1000;

  const base402g = perPersonBase402g * earners;
  const catchUp = perPersonCatchUp * earners;
  const total415c = perPersonTotal415c * earners;

  return {
    earners,
    perPersonBase402g,
    perPersonCatchUp,
    perPersonMaxElectiveDeferral: perPersonBase402g + perPersonCatchUp,
    perPersonTotal415c,
    base402g,
    catchUp,
    maxElectiveDeferral: base402g + catchUp,
    total415c,
  };
}

export function getStandardDeduction(age: number, filingStatus: FilingStatus, inflationFactor: number): number {
  const base = STANDARD_DEDUCTION[filingStatus] || STANDARD_DEDUCTION.MFJ;
  const seniorBonus = age >= 65 ? (SENIOR_STANDARD_DEDUCTION_65[filingStatus] || 0) : 0;
  return (base + seniorBonus) * inflationFactor;
}

export function runSimulation(params: SimulationParams): SimulationResult {
  const sanitize = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  const currentAge = Math.max(1, sanitize(params.currentAge));
  const retirementAge = sanitize(params.retirementAge);
  const filingStatus = params.filingStatus;
  const currentBrokerageBalance = Math.max(0, sanitize(params.currentBrokerageBalance));
  const currentBrokerageBasis = Math.min(currentBrokerageBalance, Math.max(0, sanitize(params.currentBrokerageBasis)));
  const currentTraditionalBalance = Math.max(0, sanitize(params.currentTraditionalBalance));
  const currentRothBalance = Math.max(0, sanitize(params.currentRothBalance));
  const currentIncome = Math.max(0, sanitize(params.currentIncome));
  const annualSpending = Math.max(0, sanitize(params.annualSpending));
  const inflationRate = sanitize(params.inflationRate);
  const marketGrowthRate = sanitize(params.marketGrowthRate);
  const gapYearStartAge = sanitize(params.gapYearStartAge);
  const gapYearDuration = Math.max(0, sanitize(params.gapYearDuration));
  const gapYearIncome = Math.max(0, sanitize(params.gapYearIncome));
  const annualRothConversion = Math.max(0, sanitize(params.annualRothConversion));

  const nqdcTranches = (params.nqdcPlans || [])
    .filter((plan) => plan.enabled !== false)
    .map((plan) => {
      const contribution = Math.max(0, sanitize(plan.contribution));
      const contributionAge = Math.max(currentAge, sanitize(plan.contributionAge));
      const minVestingAge = Math.max(currentAge + 5, contributionAge + 1);
      const vestingAge = Math.max(minVestingAge, sanitize(plan.vestingAge));
      const payoutYears =
        plan.distributionSchedule === 'lump_sum'
          ? 1
          : plan.distributionSchedule === '10_year'
          ? 10
          : 5;
      return {
        contribution,
        contributionAge,
        vestingAge,
        payoutYears,
        balance: 0,
      };
    });

  let brokerageBalance = currentBrokerageBalance;
  let brokerageBasis = currentBrokerageBasis;
  let traditionalBalance = currentTraditionalBalance;
  let rothBalance = currentRothBalance;
  let nqdcBalance = 0;
  let totalTaxPaid = 0;
  let totalRmdPaid = 0;
  const years: YearData[] = [];

  const currentYear = new Date().getFullYear();

  for (let age = currentAge; age <= 100; age++) {
    const yearOffset = age - currentAge;
    const year = currentYear + yearOffset;
    const inflationFactor = Math.pow(1 + inflationRate, yearOffset);
    const irsLimits = getIrs401kLimits(age, inflationFactor, filingStatus);
    const isRetired = age >= retirementAge;
    const isGapYear = params.enableGapYear && age >= gapYearStartAge && age < gapYearStartAge + gapYearDuration;

    // 1. Calculate Spending & One-Time Events (all user inputs are in Today's Dollars and indexed by inflation)
    let spending = annualSpending * inflationFactor;

    const yearEvents = (params.events || [])
      .filter((e) => e.age === age)
      .map((e) => ({
        ...e,
        amount: e.amount * inflationFactor,
      }));
    let eventInflow = 0;

    yearEvents.forEach((e) => {
      if (e.type === 'expense') {
        spending += Math.abs(e.amount);
      } else {
        eventInflow += Math.abs(e.amount);
      }
    });

    // 2. Calculate Earned Income & Pre-Tax Deferrals (new paycheck contributions earn mid-year compounding at Step 9)
    let income = 0;
    let actual401kContribution = 0;
    if (!isRetired && !isGapYear) {
      income = currentIncome * Math.pow(1 + sanitize(params.incomeIncreaseRate), yearOffset);
      const target401k = params.maxOutTraditional401k
        ? irsLimits.maxElectiveDeferral
        : Math.min(sanitize(params.traditional401kContribution) * inflationFactor, irsLimits.maxElectiveDeferral);
      actual401kContribution = Math.min(income, Math.max(0, target401k));
    } else if (isGapYear) {
      income = gapYearIncome * inflationFactor;
    }

    // Track current-year NQDC deferrals separately so they earn mid-year growth at Step 9
    let actualNqdcContribution = 0;
    let availableW2ForNqdc = Math.max(0, income - actual401kContribution);
    const trancheNewDeferrals = new Array<number>(nqdcTranches.length).fill(0);
    for (let t = 0; t < nqdcTranches.length; t++) {
      const tranche = nqdcTranches[t];
      if (age === tranche.contributionAge && tranche.contribution > 0 && availableW2ForNqdc > 0) {
        const deferred = Math.min(availableW2ForNqdc, tranche.contribution);
        trancheNewDeferrals[t] = deferred;
        actualNqdcContribution += deferred;
        availableW2ForNqdc -= deferred;
      }
    }

    // 3. Social Security Calculation (inflation-indexed)
    let ssIncome = 0;
    if (age >= params.ssStartAge) {
      ssIncome = Math.max(0, sanitize(params.ssAnnualBenefit)) * inflationFactor;
    }

    // 4. Required Minimum Distribution (RMD) starting at age 73 — deducted immediately from Traditional balance!
    let rmdAmount = 0;
    if (age >= 73 && traditionalBalance > 0) {
      const divisor = RMD_TABLE[age] || RMD_TABLE[100];
      rmdAmount = Math.min(traditionalBalance, traditionalBalance / divisor);
      traditionalBalance = Math.max(0, traditionalBalance - rmdAmount);
    }

    // 4b. NQDC Vesting & Distribution (IRC Section 409A) — evaluated independently per election tranche
    let nqdcDistribution = 0;
    for (const tranche of nqdcTranches) {
      if (tranche.balance > 0 && age >= tranche.vestingAge && age < tranche.vestingAge + tranche.payoutYears) {
        const remainingPayoutYears = (tranche.vestingAge + tranche.payoutYears) - age;
        const payout = tranche.balance / remainingPayoutYears;
        tranche.balance = Math.max(0, tranche.balance - payout);
        nqdcDistribution += payout;
      }
    }

    // 5. Optional Gap-Year Roth Conversion (indexed for inflation and deducted from Traditional immediately so balance can never go negative)
    let conversionAmount = 0;
    if (isGapYear && traditionalBalance > 0 && annualRothConversion > 0) {
      const targetConversion = annualRothConversion * inflationFactor;
      conversionAmount = Math.min(targetConversion, traditionalBalance);
      traditionalBalance = Math.max(0, traditionalBalance - conversionAmount);
    }

    // 6. Unified Tax & Surcharge Evaluation (2026 IRS Brackets, Age 65+ Senior Deduction, 3.8% NIIT, Effective State Tax & 2-Year Lookback Medicare IRMAA)
    const ordinaryDividends = brokerageBalance * Math.max(0, sanitize(params.ordinaryDividendRate));
    const qualifiedDividends = brokerageBalance * Math.max(0, sanitize(params.qualifiedDividendRate));

    const otherGrossIncome =
      (income - actual401kContribution - actualNqdcContribution) +
      rmdAmount +
      nqdcDistribution +
      conversionAmount +
      ordinaryDividends;

    const standardDeduction = getStandardDeduction(age, filingStatus, inflationFactor);
    const effectiveStateRate = Math.min(
      0.25,
      Math.max(0, isRetired ? sanitize(params.retirementStateTaxRate) : sanitize(params.workingStateTaxRate))
    );
    const exemptSSFromState = params.exemptSocialSecurityFromStateTax !== false;

    // Medicare IRMAA (Age 65+, 2-year MAGI lookback)
    let irmaaSurcharge = 0;
    let irmaaLookbackMagi = 0;
    if (params.enableIrmaa !== false && age >= 65) {
      if (years.length >= 2) {
        irmaaLookbackMagi = years[years.length - 2].magi;
      } else {
        const lookbackAge = age - 2;
        if (lookbackAge < retirementAge) {
          const preSim401k = params.maxOutTraditional401k
            ? getIrs401kLimits(lookbackAge, 1, filingStatus).maxElectiveDeferral
            : sanitize(params.traditional401kContribution);
          irmaaLookbackMagi = Math.max(0, currentIncome - preSim401k);
        } else {
          irmaaLookbackMagi = annualSpending;
        }
      }
      irmaaSurcharge = calculateIrmaa(irmaaLookbackMagi, filingStatus, inflationFactor);
    }

    const evalTaxState = (realizedGain: number, tradWithdrawal: number) => {
      const totalOtherGross = otherGrossIncome + tradWithdrawal;
      const totalTaxableSS = calculateTaxableSS(
        ssIncome,
        totalOtherGross + qualifiedDividends + realizedGain,
        filingStatus
      );
      const totalOrdinaryGross = totalOtherGross + totalTaxableSS;

      const totalTaxable = Math.max(0, (totalOrdinaryGross + qualifiedDividends + realizedGain) - standardDeduction);
      const ordinaryTaxable = Math.max(0, totalOrdinaryGross - standardDeduction);
      const ltcgTaxable = totalTaxable - ordinaryTaxable;

      const { tax: ordTax, marginalRate: margRate } = calculateTax(ordinaryTaxable, filingStatus, inflationFactor);
      const ltcgTax = calculateCapitalGainsTax(ordinaryTaxable, ltcgTaxable, filingStatus, inflationFactor);

      const nii = ordinaryDividends + qualifiedDividends + realizedGain;
      const magi = totalOrdinaryGross + qualifiedDividends + realizedGain;
      const niitTax = calculateNiit(nii, magi, filingStatus);

      const stateTaxableBase =
        totalOtherGross +
        (exemptSSFromState ? 0 : totalTaxableSS) +
        qualifiedDividends +
        realizedGain;
      const stateTax = Math.max(0, stateTaxableBase) * effectiveStateRate;

      return {
        totalTaxableSS,
        totalOrdinaryGross,
        ordinaryTaxable,
        ltcgTaxable,
        ordTax,
        margRate,
        ltcgTax,
        niitTax,
        stateTax,
        magi,
        totalTax: ordTax + ltcgTax + niitTax + stateTax,
      };
    };

    const baseTaxState = evalTaxState(0, 0);
    const dividendTax = baseTaxState.ltcgTax;
    let currentTaxState = baseTaxState;

    // 7. Cash Flow Management
    const netCashFlow =
      (income - actual401kContribution - actualNqdcContribution) +
      rmdAmount +
      nqdcDistribution +
      ssIncome +
      ordinaryDividends +
      qualifiedDividends +
      eventInflow -
      spending -
      irmaaSurcharge -
      baseTaxState.totalTax;
    let withdrawnFromBrokerage = 0;
    let withdrawnFromTraditional = 0;
    let withdrawnFromRoth = 0;
    let megaRothContribution = 0;
    let earlyWithdrawalPenalty = 0;
    let realizedBrokerageGains = 0;
    let retainedDividendSurplus = 0;
    let newBrokerageContribution = 0;

    if (netCashFlow < 0) {
      let neededFromAssets = Math.abs(netCashFlow);

      // A. Withdraw from Brokerage first using exact binary-search gross-up
      if (brokerageBalance > 0 && neededFromAssets > 0.01) {
        const gainRatio = Math.max(0, (brokerageBalance - brokerageBasis) / brokerageBalance);
        const calcNetFromBrokerage = (w: number) => {
          const nextState = evalTaxState(w * gainRatio, 0);
          return w - (nextState.totalTax - baseTaxState.totalTax);
        };

        let w = 0;
        if (calcNetFromBrokerage(brokerageBalance) <= neededFromAssets) {
          w = brokerageBalance;
        } else {
          let lo = 0;
          let hi = brokerageBalance;
          for (let i = 0; i < 45; i++) {
            const mid = (lo + hi) / 2;
            if (calcNetFromBrokerage(mid) < neededFromAssets) {
              lo = mid;
            } else {
              hi = mid;
            }
          }
          w = hi;
        }

        realizedBrokerageGains = w * gainRatio;
        const afterBrokState = evalTaxState(realizedBrokerageGains, 0);
        const incrementalTax = afterBrokState.totalTax - baseTaxState.totalTax;
        withdrawnFromBrokerage = w;
        currentTaxState = afterBrokState;

        const basisWithdrawn = w * (1 - gainRatio);
        brokerageBalance = Math.max(0, brokerageBalance - w);
        brokerageBasis = Math.max(0, brokerageBasis - basisWithdrawn);

        neededFromAssets = Math.max(0, neededFromAssets - (w - incrementalTax));
      }

      // Helper for exact Traditional withdrawal gross-up
      const executeTraditionalWithdrawal = (penaltyRate: number) => {
        if (neededFromAssets <= 0.01 || traditionalBalance <= 0) return;

        const prevState = currentTaxState;
        const evalTrad = (w: number) => {
          const nextState = evalTaxState(realizedBrokerageGains, w);
          const incrementalTax = nextState.totalTax - prevState.totalTax;
          const penalty = w * penaltyRate;
          const netCash = w - incrementalTax - penalty;
          return { nextState, penalty, netCash };
        };

        let w = 0;
        if (evalTrad(traditionalBalance).netCash <= neededFromAssets) {
          w = traditionalBalance;
        } else {
          let lo = 0;
          let hi = traditionalBalance;
          for (let i = 0; i < 45; i++) {
            const mid = (lo + hi) / 2;
            if (evalTrad(mid).netCash < neededFromAssets) {
              lo = mid;
            } else {
              hi = mid;
            }
          }
          w = hi;
        }

        const res = evalTrad(w);
        withdrawnFromTraditional = w;
        traditionalBalance = Math.max(0, traditionalBalance - w);
        earlyWithdrawalPenalty = res.penalty;
        currentTaxState = res.nextState;
        neededFromAssets = Math.max(0, neededFromAssets - res.netCash);
      };

      // B. Conditional Strategy based on Penalty Avoidance
      if (params.avoidEarlyPenalty && age < 59.5) {
        if (neededFromAssets > 0.01 && rothBalance > 0) {
          const withdrawal = Math.min(rothBalance, neededFromAssets);
          withdrawnFromRoth += withdrawal;
          rothBalance -= withdrawal;
          neededFromAssets = Math.max(0, neededFromAssets - withdrawal);
        }
        executeTraditionalWithdrawal(0.1);
      } else {
        executeTraditionalWithdrawal(age < 59.5 ? 0.1 : 0);
        if (neededFromAssets > 0.01 && rothBalance > 0) {
          const withdrawal = Math.min(rothBalance, neededFromAssets);
          withdrawnFromRoth += withdrawal;
          rothBalance -= withdrawal;
          neededFromAssets = Math.max(0, neededFromAssets - withdrawal);
        }
      }
    } else {
      // Surplus: Mega Backdoor Roth (working years up to 415(c) remaining room) -> Brokerage
      const surplus = netCashFlow;
      if (!isRetired && !isGapYear && income > 0) {
        const base401kUsed = Math.min(actual401kContribution, irsLimits.base402g);
        const maxMegaBackdoorSpace = Math.max(0, irsLimits.total415c - base401kUsed);
        const targetMegaBackdoor = params.maxOutMegaBackdoorRoth
          ? maxMegaBackdoorSpace
          : Math.min(sanitize(params.megaBackdoorRothAmount) * inflationFactor, maxMegaBackdoorSpace);
        megaRothContribution = Math.min(surplus, Math.max(0, targetMegaBackdoor));
      }

      const remainingSurplus = surplus - megaRothContribution;
      const totalDividends = ordinaryDividends + qualifiedDividends;
      // Reinvested dividends belong to existing brokerage capital (full price-growth parity);
      // additional paycheck savings above dividends earn mid-year compounding.
      retainedDividendSurplus = Math.min(remainingSurplus, totalDividends);
      newBrokerageContribution = Math.max(0, remainingSurplus - retainedDividendSurplus);
      brokerageBasis += remainingSurplus;
    }

    const totalTaxThisYear = currentTaxState.totalTax + earlyWithdrawalPenalty + irmaaSurcharge;
    const grossIncomeForReporting = currentTaxState.magi;
    const effectiveRate = grossIncomeForReporting > 0 ? (totalTaxThisYear / grossIncomeForReporting) * 100 : 0;

    totalTaxPaid += totalTaxThisYear;
    totalRmdPaid += rmdAmount;

    // 8. Complete Roth Conversion transfer (already deducted from Traditional in Step 5)
    rothBalance += conversionAmount;

    // 9. Apply Market Growth
    // Existing capital earns full annual return; brand-new current-year paycheck contributions earn half-year return (mid-year average).
    const totalDividendYield = Math.max(0, sanitize(params.qualifiedDividendRate)) + Math.max(0, sanitize(params.ordinaryDividendRate));
    const brokeragePriceGrowthRate = Math.max(-0.99, (marketGrowthRate - totalDividendYield) / (1 + totalDividendYield));
    const halfYearGrowth = marketGrowthRate / 2;
    const halfYearBrokeragePriceGrowth = brokeragePriceGrowthRate / 2;

    brokerageBalance =
      (brokerageBalance + retainedDividendSurplus) * (1 + brokeragePriceGrowthRate) +
      newBrokerageContribution * (1 + halfYearBrokeragePriceGrowth);

    traditionalBalance =
      traditionalBalance * (1 + marketGrowthRate) +
      actual401kContribution * (1 + halfYearGrowth);

    rothBalance =
      rothBalance * (1 + marketGrowthRate) +
      megaRothContribution * (1 + halfYearGrowth);

    nqdcBalance = 0;
    for (let t = 0; t < nqdcTranches.length; t++) {
      const tranche = nqdcTranches[t];
      tranche.balance =
        tranche.balance * (1 + marketGrowthRate) +
        trancheNewDeferrals[t] * (1 + halfYearGrowth);
      nqdcBalance += tranche.balance;
    }

    const totalBalance = brokerageBalance + traditionalBalance + rothBalance + nqdcBalance;
    const initialTotalBalance = currentBrokerageBalance + currentTraditionalBalance + currentRothBalance;
    const inflationRef = initialTotalBalance * (Math.pow(1 + inflationRate, yearOffset) - 1);
    const purchasingPower = 1 / Math.pow(1 + inflationRate, yearOffset);

    years.push({
      age,
      year,
      brokerageBalance,
      traditionalBalance,
      rothBalance,
      nqdcBalance,
      totalBalance,
      income,
      spending,
      taxPaid: totalTaxThisYear,
      taxableIncome: Math.max(0, grossIncomeForReporting - standardDeduction),
      rmdAmount,
      ssIncome,
      conversionAmount,
      withdrawnFromBrokerage,
      withdrawnFromTraditional,
      withdrawnFromRoth,
      earlyWithdrawalPenalty,
      stateTaxPaid: currentTaxState.stateTax,
      niitTaxPaid: currentTaxState.niitTax,
      irmaaSurcharge,
      irmaaLookbackMagi,
      standardDeductionUsed: standardDeduction,
      magi: currentTaxState.magi,
      isGapYear,
      isRetired,
      filingStatus,
      effectiveRate,
      marginalRate: currentTaxState.margRate * 100,
      inflationRef,
      purchasingPower,
      ordinaryTaxPaid: currentTaxState.ordTax,
      capitalGainsTaxPaid: currentTaxState.ltcgTax,
      taxableCapitalGains: currentTaxState.ltcgTaxable,
      dividendTaxPaid: dividendTax,
      qualifiedDividends,
      ordinaryDividends,
      isConverting: conversionAmount > 0,
      traditional401kContribution: actual401kContribution,
      megaRothContribution,
      nqdcContribution: actualNqdcContribution,
      nqdcDistribution,
      events: yearEvents,
    });
  }

  return {
    years,
    totalTaxPaid,
    totalRmdPaid,
    finalBalance: brokerageBalance + traditionalBalance + rothBalance + nqdcBalance,
  };
}

function calculateTaxableSS(ssIncome: number, otherIncome: number, status: 'MFJ' | 'Single'): number {
  if (ssIncome <= 0) return 0;
  const thresholds = status === 'MFJ' ? [32000, 44000] : [25000, 34000];
  const combinedIncome = otherIncome + (ssIncome * 0.5);
  if (combinedIncome <= thresholds[0]) return 0;
  if (combinedIncome <= thresholds[1]) {
    return Math.min(ssIncome * 0.5, (combinedIncome - thresholds[0]) * 0.5);
  }
  const baseTaxable = Math.min(ssIncome * 0.5, (thresholds[1] - thresholds[0]) * 0.5);
  const extraTaxable = (combinedIncome - thresholds[1]) * 0.85;
  return Math.min(ssIncome * 0.85, baseTaxable + extraTaxable);
}

export function calculateTax(taxableIncome: number, status: 'MFJ' | 'Single', inflationFactor: number): { tax: number; marginalRate: number } {
  const brackets = TAX_BRACKETS[status];
  let tax = 0;
  let marginalRate = 0;
  for (let i = 0; i < brackets.length; i++) {
    const current = brackets[i];
    const next = brackets[i + 1];
    const upperLimit = next ? (next.threshold * inflationFactor) : Infinity;
    const currentThreshold = current.threshold * inflationFactor;
    if (taxableIncome > currentThreshold) {
      const taxableInThisBracket = Math.min(taxableIncome, upperLimit) - currentThreshold;
      const currentRate = current.rate;
      tax += taxableInThisBracket * currentRate;
      marginalRate = currentRate;
    } else {
      break;
    }
  }
  return { tax, marginalRate };
}

function calculateCapitalGainsTax(ordinaryTaxableIncome: number, capitalGains: number, status: 'MFJ' | 'Single', inflationFactor: number): number {
  if (capitalGains <= 0) return 0;
  const brackets = LTCG_BRACKETS[status];
  let tax = 0;
  const totalIncome = ordinaryTaxableIncome + capitalGains;

  for (let i = 0; i < brackets.length; i++) {
    const current = brackets[i];
    const next = brackets[i + 1];
    const bracketThreshold = current.threshold * inflationFactor;
    const nextThreshold = next ? next.threshold * inflationFactor : Infinity;

    const bracketStart = Math.max(bracketThreshold, ordinaryTaxableIncome);
    const bracketEnd = Math.max(bracketStart, Math.min(nextThreshold, totalIncome));

    const amountInBracket = bracketEnd - bracketStart;
    if (amountInBracket > 0) {
      tax += amountInBracket * current.rate;
    }
  }
  return tax;
}

export function calculateNiit(netInvestmentIncome: number, magi: number, status: FilingStatus): number {
  if (netInvestmentIncome <= 0) return 0;
  const threshold = NIIT_THRESHOLDS[status] || NIIT_THRESHOLDS.MFJ;
  const excessMagi = Math.max(0, magi - threshold);
  return Math.min(netInvestmentIncome, excessMagi) * NIIT_RATE;
}

export function calculateIrmaa(lookbackMagi: number, status: FilingStatus, inflationFactor: number): number {
  if (lookbackMagi <= 0) return 0;
  const tiers = IRMAA_BRACKETS_2026[status] || IRMAA_BRACKETS_2026.MFJ;
  const enrollees = status === 'MFJ' ? 2 : 1;

  for (let i = tiers.length - 1; i >= 1; i--) {
    const tier = tiers[i];
    const indexedThreshold = tier.threshold * inflationFactor;
    const isTopTier = i === tiers.length - 1;
    const meetsTier = isTopTier ? lookbackMagi >= indexedThreshold : lookbackMagi > indexedThreshold;
    if (meetsTier) {
      return (tier.partBMonthly + tier.partDMonthly) * 12 * enrollees * inflationFactor;
    }
  }
  return 0;
}
