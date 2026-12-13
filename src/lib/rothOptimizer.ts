import { FilingStatus, SimulationParams, SimulationResult } from '../types';
import { runSimulation } from './simulation';
import { computeLegacyValuation, LegacyValuation } from './legacy';

export interface StrategySnapshot {
  enabled: boolean;
  startAge: number;
  duration: number;
  annualConversion: number;
  gapYearIncome: number;
  netToHeirs: number;
  netToHeirsReal: number;
  estimatedHeirTax: number;
  heirDeferredTaxRatePct: number;
  totalTaxPaidToLegacy: number;
  totalRmdPaidToLegacy: number;
  totalIrmaaToLegacy: number;
  totalConvertedNominal: number;
  allInUpfrontTaxRatePct: number; // Incremental taxes during conversion window / total converted nominal
  incrementalTaxBreakdown: {
    total: number;
    ordinary: number;
    ltcg: number;
    niit: number;
    state: number;
    irmaa: number;
  };
}

export interface RothOptimizationResult {
  status: 'found' | 'skip';
  legacyAge: number;
  heirBaseIncome: number;
  heirFilingStatus: FilingStatus;
  baseline: StrategySnapshot;
  current: StrategySnapshot;
  recommended: StrategySnapshot;
  gainVsBaseline: number;
  gainVsBaselineReal: number;
  gainVsCurrent: number;
  gainVsCurrentReal: number;
  headline: string;
  summary: string;
  reasons: string[];
  caveat: string | null;
  evaluationsCount: number;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

const formatCompact = (value: number) => {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${Math.round(value / 1_000)}k`;
  return formatCurrency(value);
};

function sumField(
  res: SimulationResult,
  minAge: number,
  maxAge: number,
  field:
    | 'taxPaid'
    | 'ordinaryTaxPaid'
    | 'capitalGainsTaxPaid'
    | 'niitTaxPaid'
    | 'stateTaxPaid'
    | 'irmaaSurcharge'
    | 'rmdAmount'
    | 'conversionAmount'
): number {
  let total = 0;
  for (const y of res.years) {
    if (y.age >= minAge && y.age <= maxAge) {
      total += y[field];
    }
  }
  return total;
}

function buildSnapshot(
  params: SimulationParams,
  res: SimulationResult,
  valuation: LegacyValuation,
  baselineRes: SimulationResult,
  legacyAge: number
): StrategySnapshot {
  const startAge = params.gapYearStartAge;
  const duration = params.gapYearDuration;
  const endAge = startAge + duration - 1;
  const enabled = params.enableGapYear && params.annualRothConversion > 0 && duration > 0;

  const totalConvertedNominal = enabled
    ? sumField(res, startAge, Math.min(endAge, legacyAge), 'conversionAmount')
    : 0;

  // Include 2-year IRMAA lookback tail when measuring incremental conversion cost
  const irmaaEndAge = Math.min(endAge + 2, legacyAge);
  const dOrd = enabled
    ? sumField(res, startAge, endAge, 'ordinaryTaxPaid') -
      sumField(baselineRes, startAge, endAge, 'ordinaryTaxPaid')
    : 0;
  const dLtcg = enabled
    ? sumField(res, startAge, endAge, 'capitalGainsTaxPaid') -
      sumField(baselineRes, startAge, endAge, 'capitalGainsTaxPaid')
    : 0;
  const dNiit = enabled
    ? sumField(res, startAge, endAge, 'niitTaxPaid') -
      sumField(baselineRes, startAge, endAge, 'niitTaxPaid')
    : 0;
  const dState = enabled
    ? sumField(res, startAge, endAge, 'stateTaxPaid') -
      sumField(baselineRes, startAge, endAge, 'stateTaxPaid')
    : 0;
  const dIrmaa = enabled
    ? sumField(res, startAge, irmaaEndAge, 'irmaaSurcharge') -
      sumField(baselineRes, startAge, irmaaEndAge, 'irmaaSurcharge')
    : 0;
  const dTotal = dOrd + dLtcg + dNiit + dState + dIrmaa;

  const allInUpfrontTaxRatePct =
    totalConvertedNominal > 100 ? (dTotal / totalConvertedNominal) * 100 : 0;

  return {
    enabled,
    startAge,
    duration,
    annualConversion: enabled ? params.annualRothConversion : 0,
    gapYearIncome: params.gapYearIncome,
    netToHeirs: valuation.netToHeirs,
    netToHeirsReal: valuation.netToHeirsReal,
    estimatedHeirTax: valuation.estimatedHeirTax,
    heirDeferredTaxRatePct: valuation.heirDeferredTaxRate * 100,
    totalTaxPaidToLegacy: sumField(res, params.currentAge, legacyAge, 'taxPaid'),
    totalRmdPaidToLegacy: sumField(res, params.currentAge, legacyAge, 'rmdAmount'),
    totalIrmaaToLegacy: sumField(res, params.currentAge, legacyAge, 'irmaaSurcharge'),
    totalConvertedNominal,
    allInUpfrontTaxRatePct,
    incrementalTaxBreakdown: {
      total: dTotal,
      ordinary: dOrd,
      ltcg: dLtcg,
      niit: dNiit,
      state: dState,
      irmaa: dIrmaa,
    },
  };
}

/**
 * Deterministic 2-stage search over conversion start age, duration, and annual amount (in today's dollars)
 * to maximize after-tax Net to Heirs at the user's selected legacyAge.
 */
export function findOptimalRothConversion(
  params: SimulationParams,
  legacyAge: number,
  heirBaseIncome: number,
  heirFilingStatus: FilingStatus
): RothOptimizationResult {
  let evaluationsCount = 0;

  // Preserve any active pre-retirement sabbatical (gapYearStartAge < retirementAge) in the no-conversion baseline
  const hasPreRetirementSabbatical =
    params.enableGapYear &&
    params.gapYearStartAge < params.retirementAge &&
    params.gapYearDuration > 0;

  const baselineParams: SimulationParams = hasPreRetirementSabbatical
    ? { ...params, annualRothConversion: 0 }
    : { ...params, enableGapYear: false, annualRothConversion: 0 };

  const evalCandidate = (candParams: SimulationParams) => {
    evaluationsCount++;
    const res = runSimulation(candParams);
    const val = computeLegacyValuation(res.years, legacyAge, heirBaseIncome, heirFilingStatus);
    return { params: candParams, res, val };
  };

  const baselineEval = evalCandidate(baselineParams);
  const currentEval = evalCandidate(params);

  const baselineSnapshot = buildSnapshot(
    baselineParams,
    baselineEval.res,
    baselineEval.val,
    baselineEval.res,
    legacyAge
  );
  const currentSnapshot = buildSnapshot(
    params,
    currentEval.res,
    currentEval.val,
    baselineEval.res,
    legacyAge
  );

  // Check if there is any Traditional balance to convert at or after retirement
  const retireStart = Math.max(params.currentAge, params.retirementAge);
  const maxEndAge = Math.min(72, Math.max(retireStart, legacyAge - 1));
  const peakTradInWindow = baselineEval.res.years
    .filter((y) => y.age >= params.currentAge && y.age <= maxEndAge)
    .reduce((max, y) => Math.max(max, y.traditionalBalance), 0);

  const brokerageGainRatio =
    params.currentBrokerageBalance > 0
      ? Math.max(0, 1 - params.currentBrokerageBasis / params.currentBrokerageBalance)
      : 0;

  if (peakTradInWindow < 5000 || retireStart > maxEndAge) {
    return {
      status: 'skip',
      legacyAge,
      heirBaseIncome,
      heirFilingStatus,
      baseline: baselineSnapshot,
      current: currentSnapshot,
      recommended: baselineSnapshot,
      gainVsBaseline: 0,
      gainVsBaselineReal: 0,
      gainVsCurrent: baselineSnapshot.netToHeirs - currentSnapshot.netToHeirs,
      gainVsCurrentReal: baselineSnapshot.netToHeirsReal - currentSnapshot.netToHeirsReal,
      headline: 'Skip Roth conversions for this scenario',
      summary:
        peakTradInWindow < 5000
          ? 'Your Traditional 401(k)/IRA balance is effectively $0 before RMD age, so there are no pre-tax funds to convert.'
          : 'Your retirement age is at or past RMD age (73), leaving no pre-RMD low-income conversion window.',
      reasons: [
        peakTradInWindow < 5000
          ? 'With no meaningful Traditional balance, your estate already passes through brokerage step-up in basis and tax-free Roth accounts.'
          : 'Once RMDs begin at age 73, mandatory distributions already fill your lower ordinary tax brackets.',
      ],
      caveat: null,
      evaluationsCount,
    };
  }

  // Build structural start ages (post-retirement up to age 72)
  const startAgeSet = new Set<number>();
  startAgeSet.add(retireStart);
  if (retireStart + 1 <= maxEndAge) startAgeSet.add(retireStart + 1);
  if (60 >= retireStart && 60 <= maxEndAge) startAgeSet.add(60);
  if (65 >= retireStart && 65 <= maxEndAge) startAgeSet.add(65);
  if (params.ssStartAge >= retireStart && params.ssStartAge <= maxEndAge) {
    startAgeSet.add(params.ssStartAge);
  }

  // Add NQDC completion ages so the optimizer catches post-NQDC low-income windows
  for (const plan of params.nqdcPlans || []) {
    if (plan.enabled === false || plan.contribution <= 0) continue;
    const payoutYears =
      plan.distributionSchedule === 'lump_sum'
        ? 1
        : plan.distributionSchedule === '5_year'
        ? 5
        : 10;
    const postNqdcAge = plan.vestingAge + payoutYears;
    if (postNqdcAge >= retireStart && postNqdcAge <= maxEndAge) {
      startAgeSet.add(postNqdcAge);
    }
  }

  // Fill evenly across the post-retirement window
  const span = maxEndAge - retireStart;
  const ageStep = span > 16 ? 4 : span > 8 ? 2 : 1;
  for (let a = retireStart; a <= maxEndAge; a += ageStep) {
    startAgeSet.add(a);
  }

  const stage1Amounts =
    params.filingStatus === 'MFJ'
      ? [15000, 30000, 50000, 100000, 175000, 275000, 400000]
      : [10000, 20000, 40000, 80000, 140000, 225000, 325000];

  interface ScoredCandidate {
    startAge: number;
    duration: number;
    amount: number;
    gapYearIncome: number;
    netToHeirs: number;
  }

  const visited = new Set<string>();
  const scored: ScoredCandidate[] = [];

  const scorePoint = (
    startAge: number,
    duration: number,
    amount: number,
    gapIncome: number
  ) => {
    if (duration < 1 || amount < 5000) return;
    if (startAge + duration - 1 > legacyAge) return;
    const key = `${startAge}|${duration}|${amount}|${gapIncome}`;
    if (visited.has(key)) return;
    visited.add(key);

    const candParams: SimulationParams = {
      ...params,
      enableGapYear: true,
      gapYearStartAge: startAge,
      gapYearDuration: duration,
      gapYearIncome: gapIncome,
      annualRothConversion: amount,
    };
    const { val } = evalCandidate(candParams);
    scored.push({
      startAge,
      duration,
      amount,
      gapYearIncome: gapIncome,
      netToHeirs: val.netToHeirs,
    });
  };

  // If user configured an active pre-retirement sabbatical, also test conversion sizes inside that exact window
  if (hasPreRetirementSabbatical) {
    for (const amt of stage1Amounts) {
      scorePoint(params.gapYearStartAge, params.gapYearDuration, amt, params.gapYearIncome);
    }
  }

  // Stage 1: Coarse grid across structural retirement windows
  for (const startAge of Array.from(startAgeSet).sort((a, b) => a - b)) {
    const maxDur = maxEndAge - startAge + 1;
    const durSet = new Set<number>([1, 3, 5, 8, 12, maxDur]);
    // Target exact policy breakpoints: end at 62 (pre-IRMAA), end before SS, end at 72 (pre-RMD)
    if (62 >= startAge) durSet.add(Math.min(maxDur, 62 - startAge + 1));
    if (params.ssStartAge - 1 >= startAge) {
      durSet.add(Math.min(maxDur, params.ssStartAge - startAge));
    }

    for (const dur of Array.from(durSet)) {
      if (dur < 1 || dur > maxDur) continue;
      for (const amt of stage1Amounts) {
        scorePoint(startAge, dur, amt, 0);
      }
    }
  }

  // Stage 2: Coordinate refinement around top 3 candidates
  scored.sort((a, b) => b.netToHeirs - a.netToHeirs);
  const seeds = scored.slice(0, 3);

  for (const seed of seeds) {
    const isSabbaticalSeed = seed.startAge < retireStart;
    if (isSabbaticalSeed) {
      // Refine amount only inside the user's pre-retirement sabbatical
      for (const delta of [-25000, -15000, -10000, -5000, 5000, 10000, 15000, 25000, 50000]) {
        const amt = Math.round((seed.amount + delta) / 5000) * 5000;
        if (amt >= 5000) scorePoint(seed.startAge, seed.duration, amt, seed.gapYearIncome);
      }
      continue;
    }

    // Refine amount around seed
    for (const delta of [-50000, -25000, -15000, -10000, -5000, 5000, 10000, 15000, 25000, 50000]) {
      const amt = Math.round((seed.amount + delta) / 5000) * 5000;
      if (amt >= 5000) scorePoint(seed.startAge, seed.duration, amt, 0);
    }

    // Refine startAge & duration around best amount so far
    scored.sort((a, b) => b.netToHeirs - a.netToHeirs);
    const localBest = scored[0];
    if (localBest.startAge >= retireStart) {
      for (let ds = -2; ds <= 2; ds++) {
        const s = localBest.startAge + ds;
        if (s < retireStart || s > maxEndAge) continue;
        const maxDur = maxEndAge - s + 1;
        for (let dd = -2; dd <= 2; dd++) {
          const d = localBest.duration + dd;
          if (d < 1 || d > maxDur) continue;
          scorePoint(s, d, localBest.amount, 0);
        }
      }
      // Final fine amount pass on refined window
      scored.sort((a, b) => b.netToHeirs - a.netToHeirs);
      const refined = scored[0];
      if (refined.startAge >= retireStart) {
        for (const delta of [-15000, -10000, -5000, 5000, 10000, 15000]) {
          const amt = Math.round((refined.amount + delta) / 5000) * 5000;
          if (amt >= 5000) scorePoint(refined.startAge, refined.duration, amt, 0);
        }
      }
    }
  }

  scored.sort((a, b) => b.netToHeirs - a.netToHeirs);
  const best = scored[0];

  // Materiality threshold: require at least $10,000 nominal gain AND >= 0.15% improvement in Net to Heirs
  const minGain = Math.max(10000, baselineSnapshot.netToHeirs * 0.0015);
  const bestGainVsBaseline = best ? best.netToHeirs - baselineSnapshot.netToHeirs : 0;

  if (best && bestGainVsBaseline >= minGain) {
    const bestParams: SimulationParams = {
      ...params,
      enableGapYear: true,
      gapYearStartAge: best.startAge,
      gapYearDuration: best.duration,
      gapYearIncome: best.gapYearIncome,
      annualRothConversion: best.amount,
    };
    const bestEval = evalCandidate(bestParams);
    const recommendedSnapshot = buildSnapshot(
      bestParams,
      bestEval.res,
      bestEval.val,
      baselineEval.res,
      legacyAge
    );

    const endAge = best.startAge + best.duration - 1;
    const gainVsBaseline = recommendedSnapshot.netToHeirs - baselineSnapshot.netToHeirs;
    const gainVsBaselineReal = recommendedSnapshot.netToHeirsReal - baselineSnapshot.netToHeirsReal;
    const gainVsCurrent = recommendedSnapshot.netToHeirs - currentSnapshot.netToHeirs;
    const gainVsCurrentReal = recommendedSnapshot.netToHeirsReal - currentSnapshot.netToHeirsReal;
    const rmdReduction = baselineSnapshot.totalRmdPaidToLegacy - recommendedSnapshot.totalRmdPaidToLegacy;
    const heirTaxReduction = baselineSnapshot.estimatedHeirTax - recommendedSnapshot.estimatedHeirTax;

    const reasons: string[] = [];
    if (recommendedSnapshot.allInUpfrontTaxRatePct < baselineSnapshot.heirDeferredTaxRatePct) {
      reasons.push(
        `Pays an estimated ${recommendedSnapshot.allInUpfrontTaxRatePct.toFixed(1)}% all-in tax rate across ages ${best.startAge}–${endAge} (including any LTCG, NIIT, state, and IRMAA impact) versus your heir's ${baselineSnapshot.heirDeferredTaxRatePct.toFixed(1)}% effective tax rate on inherited Traditional balances.`
      );
    } else {
      reasons.push(
        `Pays an estimated ${recommendedSnapshot.allInUpfrontTaxRatePct.toFixed(1)}% all-in tax rate across ages ${best.startAge}–${endAge}, avoiding steeper future RMD brackets, Medicare IRMAA surcharges, and compound tax drag.`
      );
    }

    if (heirTaxReduction > 10000 || rmdReduction > 10000) {
      reasons.push(
        `Shrinks projected heir taxes by ${formatCompact(Math.max(0, heirTaxReduction))} and cuts cumulative RMDs through age ${legacyAge} by ${formatCompact(Math.max(0, rmdReduction))}.`
      );
    }

    if (recommendedSnapshot.incrementalTaxBreakdown.ltcg > recommendedSnapshot.incrementalTaxBreakdown.ordinary && brokerageGainRatio > 0.4) {
      reasons.push(
        `Stops at ${formatCompact(best.amount)}/yr because larger conversions push your brokerage gains out of the 0% capital gains bracket and into 15% LTCG + 3.8% NIIT.`
      );
    } else if (endAge === 62 && params.enableIrmaa) {
      reasons.push(
        `Wraps up at age 62—right before Medicare IRMAA's 2-year income lookback begins at age 63.`
      );
    } else if (endAge === 72) {
      reasons.push(
        `Spreads conversions cleanly up to age 72, right before mandatory RMDs begin at age 73.`
      );
    } else if (best.startAge > retireStart) {
      reasons.push(
        `Starts at age ${best.startAge} to avoid overlapping higher early-retirement income (such as NQDC payouts or high-gain brokerage sales).`
      );
    }

    const caveat =
      brokerageGainRatio > 0.5
        ? `Because your brokerage averages ${(brokerageGainRatio * 100).toFixed(0)}% unrealized gains, selling shares to pay conversion taxes carries extra capital gains tax. If you pay taxes from high-basis cash or specific tax lots in real life, larger conversions may work even better.`
        : null;

    return {
      status: 'found',
      legacyAge,
      heirBaseIncome,
      heirFilingStatus,
      baseline: baselineSnapshot,
      current: currentSnapshot,
      recommended: recommendedSnapshot,
      gainVsBaseline,
      gainVsBaselineReal,
      gainVsCurrent,
      gainVsCurrentReal,
      headline: `Convert ${formatCurrency(best.amount)}/yr starting at age ${best.startAge} for ${best.duration} ${best.duration === 1 ? 'year' : 'years'}`,
      summary: `Projected to add ${formatCurrency(gainVsBaseline)} (${formatCurrency(gainVsBaselineReal)} in today's dollars) to Net to Heirs at age ${legacyAge} compared to skipping conversions.`,
      reasons,
      caveat,
      evaluationsCount,
    };
  }

  // Status === 'skip': Diagnose precisely WHY conversions lose money using a diagnostic probe
  const probeParams: SimulationParams = currentSnapshot.enabled
    ? params
    : {
        ...params,
        enableGapYear: true,
        gapYearStartAge: retireStart,
        gapYearDuration: Math.min(8, maxEndAge - retireStart + 1),
        gapYearIncome: 0,
        annualRothConversion: params.filingStatus === 'MFJ' ? 50000 : 30000,
      };
  const probeEval = evalCandidate(probeParams);
  const probeSnapshot = buildSnapshot(
    probeParams,
    probeEval.res,
    probeEval.val,
    baselineEval.res,
    legacyAge
  );

  const reasons: string[] = [];
  const bd = probeSnapshot.incrementalTaxBreakdown;

  if (probeSnapshot.allInUpfrontTaxRatePct > baselineSnapshot.heirDeferredTaxRatePct) {
    reasons.push(
      `Converting costs roughly ${probeSnapshot.allInUpfrontTaxRatePct.toFixed(1)}% all-in upfront—higher than your heir's ${baselineSnapshot.heirDeferredTaxRatePct.toFixed(1)}% effective tax rate on the inherited Traditional account.`
    );
  } else {
    reasons.push(
      `Paying conversion taxes out of your portfolio upfront reduces compounding more than the future RMD and heir tax savings recover by age ${legacyAge}.`
    );
  }

  if (bd.ltcg > 5000 && bd.ltcg > bd.ordinary * 0.5) {
    reasons.push(
      `Conversions stack beneath your brokerage withdrawals and push capital gains from the 0% LTCG bracket into 15% (adding ${formatCompact(bd.ltcg)} in extra capital gains tax).`
    );
  }

  if (bd.niit > 2000) {
    reasons.push(
      `Higher MAGI triggers the unindexed 3.8% NIIT surtax on your brokerage dividends and gains (+${formatCompact(bd.niit)}).`
    );
  }

  if (bd.irmaa > 2000) {
    reasons.push(
      `Converting during Medicare lookback years (age 63+) adds ${formatCompact(bd.irmaa)} in extra Part B & D IRMAA premiums.`
    );
  }

  if (brokerageGainRatio > 0.45 && params.qualifiedDividendRate <= 0.018) {
    reasons.push(
      `Your low-yield brokerage (${(params.qualifiedDividendRate * 100).toFixed(2)}% qualified yield, ${(brokerageGainRatio * 100).toFixed(0)}% unrealized gains) already receives a 100% step-up in basis at death—selling it to pay conversion taxes forfeits that tax-free step-up.`
    );
  }

  const gainVsCurrent = baselineSnapshot.netToHeirs - currentSnapshot.netToHeirs;
  const gainVsCurrentReal = baselineSnapshot.netToHeirsReal - currentSnapshot.netToHeirsReal;

  const caveat =
    brokerageGainRatio > 0.5
      ? `Model note: Decumulate sells brokerage shares at average cost basis (${(brokerageGainRatio * 100).toFixed(0)}% gain). If you fund conversion taxes using cash or high-basis tax lots—or want insurance against higher future tax brackets—moderate conversions can still make sense.`
      : `Conversions could still serve as insurance if future federal tax brackets rise or if a surviving spouse drops from MFJ to Single brackets.`;

  return {
    status: 'skip',
    legacyAge,
    heirBaseIncome,
    heirFilingStatus,
    baseline: baselineSnapshot,
    current: currentSnapshot,
    recommended: baselineSnapshot,
    gainVsBaseline: 0,
    gainVsBaselineReal: 0,
    gainVsCurrent,
    gainVsCurrentReal,
    headline: 'Skip Roth conversions for this scenario',
    summary:
      currentSnapshot.enabled && gainVsCurrent > 1000
        ? `Leaving your Traditional balance unconverted adds ${formatCurrency(gainVsCurrent)} (${formatCurrency(gainVsCurrentReal)} today's $) to Net to Heirs at age ${legacyAge} compared to your current conversion settings.`
        : `Across all tested retirement windows and amounts, keeping your Traditional balance unconverted leaves the highest Net to Heirs (${formatCurrency(baselineSnapshot.netToHeirs)}) at age ${legacyAge}.`,
    reasons: reasons.slice(0, 3),
    caveat,
    evaluationsCount,
  };
}
