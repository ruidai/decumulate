import { FilingStatus, SimulationParams, SimulationResult, YearData } from '../types';
import { TAX_BRACKETS, STANDARD_DEDUCTION, RMD_TABLE, LTCG_BRACKETS, IRS_LIMITS_2026 } from '../constants';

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

export function runSimulation(params: SimulationParams): SimulationResult {
  const sanitize = (v: any) => (typeof v === 'number' && !isNaN(v) ? v : 0);

  const currentAge = Math.max(1, sanitize(params.currentAge));
  const retirementAge = sanitize(params.retirementAge);
  const filingStatus = params.filingStatus;
  const currentBrokerageBalance = sanitize(params.currentBrokerageBalance);
  const currentBrokerageBasis = sanitize(params.currentBrokerageBasis);
  const currentTraditionalBalance = sanitize(params.currentTraditionalBalance);
  const currentRothBalance = sanitize(params.currentRothBalance);
  const currentIncome = sanitize(params.currentIncome);
  const annualSpending = sanitize(params.annualSpending);
  const inflationRate = sanitize(params.inflationRate);
  const marketGrowthRate = sanitize(params.marketGrowthRate);
  const gapYearStartAge = sanitize(params.gapYearStartAge);
  const gapYearDuration = sanitize(params.gapYearDuration);
  const gapYearIncome = sanitize(params.gapYearIncome);
  const annualRothConversion = sanitize(params.annualRothConversion);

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

    // 1. Calculate Spending (Inflation adjusted)
    let spending = annualSpending * inflationFactor;

    // Filter events for this age
    const yearEvents = (params.events || []).filter(e => e.age === age);
    let eventInflow = 0;
    
    yearEvents.forEach(e => {
      if (e.type === 'expense') {
        spending += Math.abs(e.amount);
      } else {
        eventInflow += Math.abs(e.amount);
      }
    });

    // 2. Calculate Income & Pre-Tax Deferrals
    let income = 0;
    let actual401kContribution = 0;
    if (!isRetired && !isGapYear) {
      income = currentIncome * Math.pow(1 + params.incomeIncreaseRate, yearOffset);
      // Adjust Traditional 401(k) contribution by IRS inflation rate (and auto-max to IRS 402(g) + age catch-up if enabled)
      const target401k = params.maxOutTraditional401k
        ? irsLimits.maxElectiveDeferral
        : Math.min(sanitize(params.traditional401kContribution) * inflationFactor, irsLimits.maxElectiveDeferral);
      actual401kContribution = Math.min(income, Math.max(0, target401k));
      // Traditional 401k reduces taxable income and adds to balance
      traditionalBalance += actual401kContribution;
    } else if (isGapYear) {
      income = gapYearIncome * inflationFactor;
    }

    // Pre-tax NQDC deferrals across all elections scheduled for this age (capped at remaining W-2 income after Traditional 401k)
    let actualNqdcContribution = 0;
    let availableW2ForNqdc = Math.max(0, income - actual401kContribution);
    for (const tranche of nqdcTranches) {
      if (age === tranche.contributionAge && tranche.contribution > 0 && availableW2ForNqdc > 0) {
        const deferred = Math.min(availableW2ForNqdc, tranche.contribution);
        tranche.balance += deferred;
        actualNqdcContribution += deferred;
        availableW2ForNqdc -= deferred;
      }
    }

    // 3. Social Security Calculation
    let ssIncome = 0;
    if (age >= params.ssStartAge) {
      ssIncome = params.ssAnnualBenefit * Math.pow(1 + inflationRate, yearOffset);
    }

    // 4. RMD Calculation
    let rmdAmount = 0;
    if (age >= 73) {
      const divisor = RMD_TABLE[age] || RMD_TABLE[100];
      rmdAmount = traditionalBalance / divisor;
    }

    // 4b. NQDC Vesting & Distribution (IRC Section 409A) — evaluated independently per election tranche
    // Both deferred principal and all accumulated market growth are taxed strictly as Ordinary Income
    // upon distribution (never STCG/LTCG), with NO 10% early withdrawal penalty before age 59.5.
    // During multi-year installments (5 or 10 years), each tranche's remaining balance continues growing at marketGrowthRate.
    let nqdcDistribution = 0;
    for (const tranche of nqdcTranches) {
      if (tranche.balance > 0 && age >= tranche.vestingAge && age < tranche.vestingAge + tranche.payoutYears) {
        const remainingPayoutYears = (tranche.vestingAge + tranche.payoutYears) - age;
        const payout = tranche.balance / remainingPayoutYears;
        tranche.balance = Math.max(0, tranche.balance - payout);
        nqdcDistribution += payout;
      }
    }

    // 5. Roth Conversion
    let conversionAmount = 0;
    if (isGapYear) {
      conversionAmount = Math.min(annualRothConversion, traditionalBalance);
    }

    // 6. Tax Calculation (Ordinary Income & Dividends)
    const ordinaryDividends = brokerageBalance * params.ordinaryDividendRate;
    const qualifiedDividends = brokerageBalance * params.qualifiedDividendRate;

    const otherGrossIncome =
      (income - actual401kContribution - actualNqdcContribution) +
      rmdAmount +
      nqdcDistribution +
      conversionAmount +
      ordinaryDividends;
    const taxableSS = calculateTaxableSS(ssIncome, otherGrossIncome + qualifiedDividends, filingStatus);
    const ordinaryGrossIncome = otherGrossIncome + taxableSS;
    
    const standardDeduction = (STANDARD_DEDUCTION[filingStatus] || STANDARD_DEDUCTION.MFJ) * inflationFactor;

    // Correct Taxable Income stacking:
    // 1. Total Taxable Income = (Ordinary Gross + Qualified Dividends) - Standard Deduction
    // 2. Ordinary Taxable = max(0, Ordinary Gross - Standard Deduction)
    // 3. Qualified/LTCG Taxable = max(0, totalTaxable - ordinaryTaxable)

    const totalTaxableIncomeStart = Math.max(0, (ordinaryGrossIncome + qualifiedDividends) - standardDeduction);
    const ordinaryTaxableIncome = Math.max(0, ordinaryGrossIncome - standardDeduction);
    const ltcgTaxableIncomeStart = totalTaxableIncomeStart - ordinaryTaxableIncome;

    const { tax: ordinaryTax, marginalRate } = calculateTax(ordinaryTaxableIncome, filingStatus, inflationFactor);

    // Initial tax on qualified dividends (before any capital gains from withdrawals)
    let dividendTax = calculateCapitalGainsTax(ordinaryTaxableIncome, ltcgTaxableIncomeStart, filingStatus, inflationFactor);

    // 7. Cash Flow Management
    // Net cash flow = regular income (after pre-tax 401k & NQDC) + SS + RMD + NQDC payout + dividends + eventInflow - spending - taxes so far
    let netCashFlow =
      (income - actual401kContribution - actualNqdcContribution) +
      rmdAmount +
      nqdcDistribution +
      ssIncome +
      ordinaryDividends +
      qualifiedDividends +
      eventInflow -
      spending -
      ordinaryTax -
      dividendTax;
    let withdrawnFromBrokerage = 0;
    let withdrawnFromTraditional = 0;
    let withdrawnFromRoth = 0;
    let megaRothContribution = 0;
    let earlyWithdrawalPenalty = 0;
    let extraOrdinaryTax = 0;
    let capitalGainsTax = 0;
    let totalTaxableCapitalGains = ltcgTaxableIncomeStart; // Tracks total taxable LTCG (dividends + gains)
    let finalMarginalRate = marginalRate;

    let realizedBrokerageGains = 0;

    if (netCashFlow < 0) {
      let neededFromAssets = Math.abs(netCashFlow);

      // A. Withdraw from Brokerage first using exact binary-search gross-up (zero over-withdrawal leakage)
      if (brokerageBalance > 0 && neededFromAssets > 0.01) {
        const gainRatio = Math.max(0, (brokerageBalance - brokerageBasis) / brokerageBalance);
        const calcLtcgTaxableForGain = (gain: number) =>
          Math.max(0, (ordinaryGrossIncome + qualifiedDividends + gain) - standardDeduction) - ordinaryTaxableIncome;
        const calcExtraCgTax = (w: number) =>
          calculateCapitalGainsTax(ordinaryTaxableIncome, calcLtcgTaxableForGain(w * gainRatio), filingStatus, inflationFactor) - dividendTax;
        const calcNetFromBrokerage = (w: number) => w - calcExtraCgTax(w);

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
        const extraCg = calcExtraCgTax(w);
        withdrawnFromBrokerage = w;
        capitalGainsTax = extraCg;
        totalTaxableCapitalGains = calcLtcgTaxableForGain(realizedBrokerageGains);

        const basisWithdrawn = w * (1 - gainRatio);
        brokerageBalance = Math.max(0, brokerageBalance - w);
        brokerageBasis = Math.max(0, brokerageBasis - basisWithdrawn);

        neededFromAssets = Math.max(0, neededFromAssets - (w - extraCg));
      }

      // Helper for exact Traditional withdrawal gross-up (accounts for ordinary brackets, SS taxability, LTCG stacking & 10% penalty)
      const executeTraditionalWithdrawal = (penaltyRate: number) => {
        if (neededFromAssets <= 0.01 || traditionalBalance <= 0) return;

        const baseLtcgTax = dividendTax + capitalGainsTax;
        const evalTrad = (w: number) => {
          const totalOtherGross = otherGrossIncome + w;
          const totalTaxableSS = calculateTaxableSS(
            ssIncome,
            totalOtherGross + qualifiedDividends + realizedBrokerageGains,
            filingStatus
          );
          const totalOrdinaryGross = totalOtherGross + totalTaxableSS;
          const newOrdinaryTaxable = Math.max(0, totalOrdinaryGross - standardDeduction);
          const newTotalTaxable = Math.max(
            0,
            (totalOrdinaryGross + qualifiedDividends + realizedBrokerageGains) - standardDeduction
          );
          const newLtcgTaxable = newTotalTaxable - newOrdinaryTaxable;

          const { tax: newOrdTax, marginalRate: newMargRate } = calculateTax(
            newOrdinaryTaxable,
            filingStatus,
            inflationFactor
          );
          const newTotalLtcgTax = calculateCapitalGainsTax(
            newOrdinaryTaxable,
            newLtcgTaxable,
            filingStatus,
            inflationFactor
          );

          const extraOrd = newOrdTax - ordinaryTax;
          const extraLtcg = Math.max(0, newTotalLtcgTax - baseLtcgTax);
          const penalty = w * penaltyRate;
          const netCash = w - extraOrd - extraLtcg - penalty;

          return { extraOrd, extraLtcg, penalty, netCash, newMargRate, newLtcgTaxable };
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
        extraOrdinaryTax = res.extraOrd;
        capitalGainsTax += res.extraLtcg;
        earlyWithdrawalPenalty = res.penalty;
        finalMarginalRate = res.newMargRate;
        totalTaxableCapitalGains = res.newLtcgTaxable;
        neededFromAssets = Math.max(0, neededFromAssets - res.netCash);
      };

      // B. Conditional Strategy based on Penalty Avoidance
      if (params.avoidEarlyPenalty && age < 59.5) {
        // Pull from Roth BEFORE Traditional to avoid 10% penalty
        if (neededFromAssets > 0.01 && rothBalance > 0) {
          const withdrawal = Math.min(rothBalance, neededFromAssets);
          withdrawnFromRoth += withdrawal;
          rothBalance -= withdrawal;
          neededFromAssets = Math.max(0, neededFromAssets - withdrawal);
        }

        executeTraditionalWithdrawal(0.1);
      } else {
        // Standard Strategy: Traditional then Roth (or 59.5+)
        executeTraditionalWithdrawal(age < 59.5 ? 0.1 : 0);

        if (neededFromAssets > 0.01 && rothBalance > 0) {
          const withdrawal = Math.min(rothBalance, neededFromAssets);
          withdrawnFromRoth += withdrawal;
          rothBalance -= withdrawal;
          neededFromAssets = Math.max(0, neededFromAssets - withdrawal);
        }
      }
    } else {
      // Surplus: Order is Mega Backdoor Roth (working years, inflation-adjusted & capped at IRS 415(c) remaining space) -> Brokerage
      const surplus = netCashFlow;
      if (!isRetired && !isGapYear && income > 0) {
        // Catch-up contributions sit above the 415(c) limit, so only base 402(g) deferrals reduce 415(c) Mega Backdoor room
        const base401kUsed = Math.min(actual401kContribution, irsLimits.base402g);
        const maxMegaBackdoorSpace = Math.max(0, irsLimits.total415c - base401kUsed);
        const targetMegaBackdoor = params.maxOutMegaBackdoorRoth
          ? maxMegaBackdoorSpace
          : Math.min(sanitize(params.megaBackdoorRothAmount) * inflationFactor, maxMegaBackdoorSpace);
        megaRothContribution = Math.min(surplus, Math.max(0, targetMegaBackdoor));
        rothBalance += megaRothContribution;
      }
      
      const remainingSurplus = surplus - megaRothContribution;
      brokerageBalance += remainingSurplus;
      brokerageBasis += remainingSurplus;
    }

    const totalTaxThisYear = ordinaryTax + extraOrdinaryTax + capitalGainsTax + earlyWithdrawalPenalty + dividendTax;
    const grossIncomeForReporting = ordinaryGrossIncome + withdrawnFromTraditional + qualifiedDividends + realizedBrokerageGains;
    const effectiveRate = grossIncomeForReporting > 0 ? (totalTaxThisYear / grossIncomeForReporting) * 100 : 0;
    
    totalTaxPaid += totalTaxThisYear;
    totalRmdPaid += rmdAmount;

    // 8. Apply Roth Conversion
    traditionalBalance -= conversionAmount;
    rothBalance += conversionAmount;

    // 9. Apply Market Growth
    // Brokerage price appreciation excludes dividend yield already paid into cash flow so total return equals marketGrowthRate across all accounts
    const totalDividendYield = sanitize(params.qualifiedDividendRate) + sanitize(params.ordinaryDividendRate);
    const brokeragePriceGrowthRate = Math.max(-0.99, (marketGrowthRate - totalDividendYield) / (1 + totalDividendYield));
    brokerageBalance *= (1 + brokeragePriceGrowthRate);
    // Basis does NOT increase with market growth
    traditionalBalance *= (1 + marketGrowthRate);
    rothBalance *= (1 + marketGrowthRate);
    nqdcBalance = 0;
    for (const tranche of nqdcTranches) {
      tranche.balance *= (1 + marketGrowthRate);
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
      isGapYear,
      isRetired,
      filingStatus,
      effectiveRate,
      marginalRate: finalMarginalRate * 100,
      inflationRef,
      purchasingPower,
      ordinaryTaxPaid: ordinaryTax + extraOrdinaryTax,
      capitalGainsTaxPaid: capitalGainsTax + dividendTax,
      taxableCapitalGains: totalTaxableCapitalGains,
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

export function calculateTax(taxableIncome: number, status: 'MFJ' | 'Single', inflationFactor: number): { tax: number, marginalRate: number } {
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

    // Portion of capital gains that falls into this bracket
    // It must be above the current threshold AND above ordinary income
    const bracketStart = Math.max(bracketThreshold, ordinaryTaxableIncome);
    const bracketEnd = Math.max(bracketStart, Math.min(nextThreshold, totalIncome));

    const amountInBracket = bracketEnd - bracketStart;
    if (amountInBracket > 0) {
      tax += amountInBracket * current.rate;
    }
  }
  return tax;
}
