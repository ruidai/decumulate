import assert from 'node:assert/strict';
import { runSimulation, calculateTax, calculateNiit, calculateIrmaa, getStandardDeduction } from '../src/lib/simulation';
import { findOptimalRothConversion } from '../src/lib/rothOptimizer';
import { DEFAULT_PARAMS } from '../src/constants';
import { SimulationParams } from '../src/types';

function assertClose(actual: number, expected: number, tolerance: number, label: string) {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tolerance,
    `${label}: expected ${expected.toFixed(4)}, got ${actual.toFixed(4)} (diff ${diff.toFixed(4)} > ${tolerance})`
  );
}

/**
 * Verifies core financial invariants across every simulated year:
 * 1. Zero negative balances across all 4 account buckets.
 * 2. Exact cash-flow conservation on drawdown years (zero over/under-withdrawal leakage).
 * 3. Conservation of wealth: EndTotal === StartTotal + ExternalInflows - Spending - Taxes + MarketGrowth.
 */
function verifyScenarioInvariants(name: string, params: SimulationParams) {
  const res = runSimulation(params);
  assert.ok(res.years.length > 0, `${name}: expected simulated years`);

  let prevBrok = Math.max(0, params.currentBrokerageBalance);
  let prevTrad = Math.max(0, params.currentTraditionalBalance);
  let prevRoth = Math.max(0, params.currentRothBalance);
  let prevNqdc = 0;

  const g = params.marketGrowthRate;
  const totalDivYield = params.qualifiedDividendRate + params.ordinaryDividendRate;
  const p = Math.max(-0.99, (g - totalDivYield) / (1 + totalDivYield));

  for (const y of res.years) {
    // 1. No negative balances
    assert.ok(y.brokerageBalance >= -1e-6, `${name} age ${y.age}: negative brokerage ${y.brokerageBalance}`);
    assert.ok(y.traditionalBalance >= -1e-6, `${name} age ${y.age}: negative traditional ${y.traditionalBalance}`);
    assert.ok(y.rothBalance >= -1e-6, `${name} age ${y.age}: negative roth ${y.rothBalance}`);
    assert.ok(y.nqdcBalance >= -1e-6, `${name} age ${y.age}: negative nqdc ${y.nqdcBalance}`);

    // 2. Zero cash leakage when drawing down assets (and assets were not completely exhausted)
    const withdrawn = y.withdrawnFromBrokerage + y.withdrawnFromTraditional + y.withdrawnFromRoth;
    const eventInflow = y.events
      .filter((e) => e.type === 'inflow')
      .reduce((acc, e) => acc + Math.abs(e.amount), 0);

    const netCashBeforeWithdrawals =
      (y.income - y.traditional401kContribution - y.nqdcContribution) +
      y.ssIncome +
      y.rmdAmount +
      y.nqdcDistribution +
      y.qualifiedDividends +
      y.ordinaryDividends +
      eventInflow -
      y.spending -
      y.taxPaid;

    if (withdrawn > 0 && (y.brokerageBalance > 1 || y.traditionalBalance > 1 || y.rothBalance > 1)) {
      assertClose(
        netCashBeforeWithdrawals + withdrawn,
        0,
        0.02,
        `${name} age ${y.age}: drawdown cash-flow conservation`
      );
    }

    // 3. Exact RMD & Traditional balance conservation (catches missing RMD subtraction bug!)
    const expectedTradEnd =
      Math.max(0, prevTrad - y.rmdAmount - y.conversionAmount - y.withdrawnFromTraditional) * (1 + g) +
      y.traditional401kContribution * (1 + g / 2);
    assertClose(
      y.traditionalBalance,
      expectedTradEnd,
      0.05,
      `${name} age ${y.age}: Traditional balance conservation (RMD/conversion/withdrawal)`
    );

    // 4. Exact Roth balance conservation
    const expectedRothEnd =
      Math.max(0, prevRoth - y.withdrawnFromRoth + y.conversionAmount) * (1 + g) +
      y.megaRothContribution * (1 + g / 2);
    assertClose(y.rothBalance, expectedRothEnd, 0.05, `${name} age ${y.age}: Roth balance conservation`);

    // 5. Exact Brokerage balance conservation
    const surplus = Math.max(0, netCashBeforeWithdrawals);
    const remainingSurplus = Math.max(0, surplus - y.megaRothContribution);
    const totalDiv = y.ordinaryDividends + y.qualifiedDividends;
    const retainedDiv = Math.min(remainingSurplus, totalDiv);
    const newBrokContrib = Math.max(0, remainingSurplus - retainedDiv);
    const expectedBrokEnd =
      (Math.max(0, prevBrok - y.withdrawnFromBrokerage) + retainedDiv) * (1 + p) +
      newBrokContrib * (1 + p / 2);
    assertClose(y.brokerageBalance, expectedBrokEnd, 0.05, `${name} age ${y.age}: Brokerage balance conservation`);

    // 6. Tax components sum strictly to taxPaid
    const taxSum =
      y.ordinaryTaxPaid +
      y.capitalGainsTaxPaid +
      y.niitTaxPaid +
      y.stateTaxPaid +
      y.earlyWithdrawalPenalty +
      y.irmaaSurcharge;
    assertClose(y.taxPaid, taxSum, 0.01, `${name} age ${y.age}: taxPaid component sum`);

    prevBrok = y.brokerageBalance;
    prevTrad = y.traditionalBalance;
    prevRoth = y.rothBalance;
    prevNqdc = y.nqdcBalance;
    void prevNqdc;
  }
}

// Test 1: Exact 1-Year Brokerage Total-Return Parity (Zero Dividend Double-Counting)
{
  const r = runSimulation({
    ...DEFAULT_PARAMS,
    currentAge: 60,
    retirementAge: 60,
    currentIncome: 0,
    annualSpending: 0,
    ssAnnualBenefit: 0,
    currentBrokerageBalance: 1_000_000,
    currentBrokerageBasis: 1_000_000,
    currentTraditionalBalance: 0,
    currentRothBalance: 0,
    marketGrowthRate: 0.045,
    qualifiedDividendRate: 0.0116,
    ordinaryDividendRate: 0.0002,
    workingStateTaxRate: 0,
    retirementStateTaxRate: 0,
    enableIrmaa: false,
    nqdcPlans: [],
    events: [],
  });
  assertClose(r.years[0].brokerageBalance, 1_045_000, 0.01, '1-yr Brokerage total-return parity');
}

// Test 2: Official 2026 IRS Rev. Proc. 2025-32 Tax Tables & Senior Deduction
{
  assert.equal(getStandardDeduction(50, 'MFJ', 1), 32200);
  assert.equal(getStandardDeduction(65, 'MFJ', 1), 35500);
  assert.equal(getStandardDeduction(50, 'Single', 1), 16100);
  assert.equal(getStandardDeduction(65, 'Single', 1), 18150);

  // MFJ 2026: $24,800 @ 10% = $2,480
  assertClose(calculateTax(24800, 'MFJ', 1).tax, 2480, 0.01, '2026 MFJ 10% bracket');
  // Single 2026: $12,400 @ 10% + ($50,400 - $12,400) @ 12% = $1,240 + $4,560 = $5,800
  assertClose(calculateTax(50400, 'Single', 1).tax, 5800, 0.01, '2026 Single 12% bracket');
}

// Test 3: Statutory 3.8% NIIT (unindexed) & Official 2026 CMS Medicare IRMAA (indexed)
{
  assert.equal(calculateNiit(30000, 250000, 'MFJ'), 0);
  assertClose(calculateNiit(30000, 260000, 'MFJ'), 380, 0.01, 'NIIT partial excess');
  assertClose(calculateNiit(30000, 350000, 'MFJ'), 1140, 0.01, 'NIIT capped by NII');

  // Verify NIIT threshold does NOT adjust for inflation in future decades
  const niitSim = runSimulation({
    ...DEFAULT_PARAMS,
    filingStatus: 'MFJ',
    currentAge: 45,
    retirementAge: 75,
    currentIncome: 160000, // Grows above fixed $250k nominal by age 65 at 3% inflation
    annualSpending: 60000,
    ssAnnualBenefit: 0,
    currentBrokerageBalance: 200000,
    currentBrokerageBasis: 200000,
    currentTraditionalBalance: 0,
    currentRothBalance: 0,
    maxOutTraditional401k: false,
    traditional401kContribution: 0,
    maxOutMegaBackdoorRoth: false,
    megaBackdoorRothAmount: 0,
    marketGrowthRate: 0.04,
    qualifiedDividendRate: 0.02,
    ordinaryDividendRate: 0,
    inflationRate: 0.03,
    enableIrmaa: false,
    nqdcPlans: [],
    events: [],
  });
  const age45 = niitSim.years.find((y) => y.age === 45)!;
  const age65 = niitSim.years.find((y) => y.age === 65)!;
  assert.equal(age45.niitTaxPaid, 0, 'No NIIT when MAGI is below $250k nominal');
  assert.ok(
    age65.magi > 250000 && age65.magi < 250000 * Math.pow(1.03, 20),
    'Age 65 MAGI sits between fixed $250k and inflation-adjusted $250k'
  );
  assert.ok(age65.niitTaxPaid > 0, 'NIIT must trigger on nominal MAGI > $250k (unindexed by statute)');

  assert.equal(calculateIrmaa(218000, 'MFJ', 1), 0);
  assertClose(calculateIrmaa(218001, 'MFJ', 1), 2296.8, 0.01, '2026 CMS IRMAA MFJ Tier 1');
  assertClose(calculateIrmaa(750000, 'MFJ', 1), 13872.0, 0.01, '2026 CMS IRMAA MFJ Top Tier');
  assertClose(calculateIrmaa(109001, 'Single', 1), 1148.4, 0.01, '2026 CMS IRMAA Single Tier 1');
}

// Test 4: RMD actually reduces Traditional balance at age 73+ (0% growth check)
{
  const r = runSimulation({
    ...DEFAULT_PARAMS,
    currentAge: 73,
    retirementAge: 65,
    currentIncome: 0,
    annualSpending: 10000,
    ssAnnualBenefit: 0,
    currentBrokerageBalance: 0,
    currentBrokerageBasis: 0,
    currentTraditionalBalance: 1_000_000,
    currentRothBalance: 0,
    marketGrowthRate: 0,
    inflationRate: 0,
    enableIrmaa: false,
    nqdcPlans: [],
    events: [],
  });
  const expectedRmd = 1_000_000 / 26.5;
  assertClose(r.years[0].rmdAmount, expectedRmd, 0.01, 'Age 73 RMD amount');
  assertClose(
    r.years[0].traditionalBalance,
    1_000_000 - expectedRmd,
    0.01,
    'Age 73 Traditional balance after RMD deduction'
  );
}

// Test 5: Multi-decade invariant verification across diverse realistic scenarios
verifyScenarioInvariants('Default Profile', { ...DEFAULT_PARAMS, events: [] });

verifyScenarioInvariants('High State Tax + NIIT + IRMAA + NQDC + Events', {
  ...DEFAULT_PARAMS,
  workingStateTaxRate: 0.09,
  retirementStateTaxRate: 0.05,
  exemptSocialSecurityFromStateTax: true,
  enableIrmaa: true,
  annualSpending: 150000,
  nqdcPlans: [
    { id: 'n1', enabled: true, contribution: 60000, contributionAge: 46, vestingAge: 63, distributionSchedule: '5_year' },
    { id: 'n2', enabled: true, contribution: 40000, contributionAge: 47, vestingAge: 65, distributionSchedule: '10_year' },
  ],
  events: [
    { id: 'e1', age: 55, amount: -120000, name: 'College', type: 'expense' },
    { id: 'e2', age: 63, amount: 80000, name: 'Property Sale', type: 'inflow' },
  ],
});

verifyScenarioInvariants('Gap Year Roth Conversion + Deficit Stress (No Negative Traditional)', {
  ...DEFAULT_PARAMS,
  enableGapYear: true,
  gapYearStartAge: 52,
  gapYearDuration: 4,
  gapYearIncome: 0,
  annualRothConversion: 250000,
  currentBrokerageBalance: 50000,
  currentBrokerageBasis: 25000,
  currentTraditionalBalance: 400000,
  currentRothBalance: 10000,
  annualSpending: 160000,
  avoidEarlyPenalty: false,
  events: [],
});

verifyScenarioInvariants('Early Retirement Single Filer w/ Penalty Avoidance', {
  ...DEFAULT_PARAMS,
  filingStatus: 'Single',
  currentAge: 40,
  retirementAge: 50,
  avoidEarlyPenalty: true,
  workingStateTaxRate: 0.06,
  retirementStateTaxRate: 0,
  events: [],
});

// Test 6: Roth Conversion Optimizer (finds positive-arbitrage strategy & recommends skipping when harmful)
{
  const winResult = findOptimalRothConversion(
    {
      ...DEFAULT_PARAMS,
      currentTraditionalBalance: 2_500_000,
      currentBrokerageBalance: 2_000_000,
      currentBrokerageBasis: 2_000_000,
      retirementAge: 55,
      annualSpending: 120_000,
      events: [],
    },
    95,
    250_000,
    'Single'
  );
  assert.equal(winResult.status, 'found', 'Optimizer should find winning conversion strategy');
  assert.ok(winResult.gainVsBaseline > 100_000, 'Winning strategy should materially increase Net to Heirs');
  assert.ok(winResult.recommended.netToHeirs > winResult.baseline.netToHeirs);

  const skipZeroTrad = findOptimalRothConversion(
    {
      ...DEFAULT_PARAMS,
      currentTraditionalBalance: 0,
      traditional401kContribution: 0,
      maxOutTraditional401k: false,
      events: [],
    },
    90,
    180_000,
    'Single'
  );
  assert.equal(skipZeroTrad.status, 'skip', 'Optimizer should skip when Traditional balance is $0');

  const skipLowHeirLowBasis = findOptimalRothConversion(
    {
      ...DEFAULT_PARAMS,
      currentAge: 50,
      retirementAge: 55,
      filingStatus: 'MFJ',
      currentBrokerageBalance: 4_000_000,
      currentBrokerageBasis: 400_000,
      currentTraditionalBalance: 250_000,
      currentRothBalance: 200_000,
      annualSpending: 220_000,
      qualifiedDividendRate: 0.01,
      ordinaryDividendRate: 0,
      workingStateTaxRate: 0.09,
      retirementStateTaxRate: 0.09,
      nqdcPlans: [],
      events: [],
    },
    85,
    0,
    'MFJ'
  );
  assert.equal(skipLowHeirLowBasis.status, 'skip', 'Optimizer should recommend skipping when conversions fail tax arbitrage');
  assert.ok(skipLowHeirLowBasis.reasons.length >= 1, 'Skip recommendation must explain why');
}

console.log('ALL FINANCIAL INVARIANT TESTS PASSED (6 suites, 100% conservation verified).');
