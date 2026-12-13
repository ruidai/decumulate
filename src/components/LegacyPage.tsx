import React, { useState, useMemo } from 'react';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import { FilingStatus, SimulationParams, SimulationResult } from '../types';
import { STANDARD_DEDUCTION } from '../constants';
import { calculateTax } from '../lib/simulation';

interface LegacyPageProps {
  params: SimulationParams;
  results: SimulationResult;
  legacyAge: number;
  setLegacyAge: (age: number) => void;
  heirBaseIncome: number;
  setHeirBaseIncome: (income: number) => void;
  hasNqdc: boolean;
  onNavigateTab: (tab: 'dashboard' | 'education' | 'methodology') => void;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

export const LegacyPage: React.FC<LegacyPageProps> = ({
  params,
  results,
  legacyAge,
  setLegacyAge,
  heirBaseIncome,
  setHeirBaseIncome,
  hasNqdc,
  onNavigateTab,
}) => {
  const [heirFilingStatus, setHeirFilingStatus] = useState<FilingStatus>('Single');

  const analysis = useMemo(() => {
    const targetYear =
      results.years.find((y) => y.age === legacyAge) ||
      results.years[results.years.length - 1];

    const nqdcBalance = targetYear.nqdcBalance || 0;
    const grossEstate =
      targetYear.brokerageBalance +
      targetYear.rothBalance +
      targetYear.traditionalBalance +
      nqdcBalance;

    const purchasingPower = targetYear.purchasingPower || 1;
    const grossEstateReal = grossEstate * purchasingPower;

    // 10-year SECURE Act rule: convert future nominal balances to today's dollars first so they are evaluated
    // consistently against today's-dollar heirBaseIncome and 2026 federal brackets, then inflate tax back to nominal.
    const tradReal = targetYear.traditionalBalance * purchasingPower;
    const nqdcReal = nqdcBalance * purchasingPower;
    const annualTradDistributionReal = tradReal / 10;
    const annualTradDistribution = targetYear.traditionalBalance / 10;
    const stdDed = STANDARD_DEDUCTION[heirFilingStatus];

    const baselineTaxable = Math.max(0, heirBaseIncome - stdDed);
    const combinedTradTaxable = Math.max(0, heirBaseIncome + annualTradDistributionReal - stdDed);

    const baseTax = calculateTax(baselineTaxable, heirFilingStatus, 1).tax;
    const combinedTradTax = calculateTax(combinedTradTaxable, heirFilingStatus, 1).tax;
    const tradEstimatedTaxReal = (combinedTradTax - baseTax) * 10;
    const tradEstimatedTax = tradEstimatedTaxReal / purchasingPower;

    // Undistributed NQDC at death is Income in Respect of a Decedent (IRD) — ordinary income, no step-up in basis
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

    const showNqdcRow = hasNqdc || nqdcBalance > 0;

    const buckets = [
      {
        name: 'Brokerage',
        color: '#4F46E5',
        chartColor: '#6366F1',
        gross: targetYear.brokerageBalance,
        tax: 0,
        net: targetYear.brokerageBalance,
        rule: 'Step-up in basis (0% capital gains tax)',
      },
      {
        name: 'Roth 401(k) / IRA',
        color: '#C2410C',
        chartColor: '#F27D26',
        gross: targetYear.rothBalance,
        tax: 0,
        net: targetYear.rothBalance,
        rule: 'Tax-free transfer + 10 yrs tax-free growth',
      },
      {
        name: 'Traditional 401(k) / IRA',
        color: '#141414',
        chartColor: '#141414',
        gross: targetYear.traditionalBalance,
        tax: tradEstimatedTax,
        net: Math.max(0, targetYear.traditionalBalance - tradEstimatedTax),
        rule: 'SECURE Act 10-year rule (ordinary rates)',
      },
      ...(showNqdcRow
        ? [
            {
              name: 'NQDC (Optional)',
              color: '#0F766E',
              chartColor: '#0D9488',
              gross: nqdcBalance,
              tax: nqdcEstimatedTax,
              net: Math.max(0, nqdcBalance - nqdcEstimatedTax),
              rule: 'IRD ordinary income (no step-up in basis)',
            },
          ]
        : []),
    ];

    const pieData = buckets
      .filter((b) => b.gross > 0)
      .map((b) => ({
        name: b.name,
        value: b.gross,
        color: b.chartColor,
      }));

    // Adaptive Conversion Arbitrage Diagnosis
    const conversionYears = results.years.filter((y) => y.isConverting);
    const isCurrentlyConverting = conversionYears.length > 0;
    const avgConversionRate = isCurrentlyConverting
      ? conversionYears.reduce((acc, y) => acc + y.marginalRate, 0) / conversionYears.length
      : 0;

    const heirRatePct = heirDeferredTaxRate * 100;
    const isHighRateConversion = isCurrentlyConverting && avgConversionRate > heirRatePct;
    const isHugeTradBalance = targetYear.traditionalBalance > 2000000;

    return {
      targetYear,
      nqdcBalance,
      grossEstate,
      grossEstateReal,
      estimatedHeirTax,
      netToHeirs,
      netToHeirsReal,
      heirDeferredTaxRate,
      heirRatePct,
      effectiveEstateTaxRate,
      buckets,
      pieData,
      showNqdcRow,
      isCurrentlyConverting,
      avgConversionRate,
      isHighRateConversion,
      isHugeTradBalance,
      annualTradDistribution,
    };
  }, [results.years, legacyAge, heirBaseIncome, heirFilingStatus, hasNqdc]);

  return (
    <div className="space-y-12 pb-20 max-w-6xl">
      {/* Editorial Header */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <p className="text-xs font-semibold text-[#141414]/45 tracking-wide">
              Succession &amp; Estate Valuation · After-Tax Transfer
            </p>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-[#141414] [text-wrap:balance]">
              What your heirs actually keep after income taxes
            </h2>
            <p className="text-base text-[#141414]/65 leading-relaxed">
              Gross account balances overstate true inheritance value. Taxable brokerage assets receive a full step-up in basis and Roth accounts pass tax-free, while Traditional IRAs trigger mandatory 10-year ordinary-income distributions for non-spouse heirs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('dashboard')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#141414] text-white text-xs font-semibold hover:bg-[#141414]/90 transition-colors shrink-0 self-start md:self-end cursor-pointer whitespace-nowrap"
          >
            Back to Dashboard
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Live Estate Controls Surface */}
        <div className="bg-white rounded-2xl border border-[#141414]/8 p-5 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#141414]/60">Estate Snapshot Age</span>
              <span className="font-bold text-[#141414] tabular-nums">
                Age {legacyAge} ({analysis.targetYear.year})
              </span>
            </div>
            <input
              type="range"
              min={params.currentAge}
              max={100}
              value={legacyAge}
              onChange={(e) => setLegacyAge(parseInt(e.target.value, 10))}
              className="w-full h-1.5 bg-[#141414]/10 rounded-lg appearance-none cursor-pointer accent-[#141414]"
            />
            <div className="flex justify-between text-[11px] text-[#141414]/40 tabular-nums">
              <span>Age {params.currentAge} (Today)</span>
              <span>Age 100</span>
            </div>
          </div>

          <div className="md:col-span-5 space-y-2 md:border-l md:border-[#141414]/8 md:pl-6">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#141414]/60">Heir Annual Base Income</span>
              <span className="font-bold text-[#141414] tabular-nums">
                {formatCurrency(heirBaseIncome)} / yr
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={500000}
              step={5000}
              value={heirBaseIncome}
              onChange={(e) => setHeirBaseIncome(parseInt(e.target.value, 10))}
              className="w-full h-1.5 bg-[#141414]/10 rounded-lg appearance-none cursor-pointer accent-[#141414]"
            />
            <div className="flex justify-between text-[11px] text-[#141414]/40 tabular-nums">
              <span>$0</span>
              <span>$500,000</span>
            </div>
          </div>

          <div className="md:col-span-2 space-y-2 md:border-l md:border-[#141414]/8 md:pl-6">
            <div className="text-xs font-semibold text-[#141414]/60">Heir Filing</div>
            <div
              role="group"
              aria-label="Heir filing status"
              className="inline-flex items-center gap-1 p-1 bg-[#F5F5F4] border border-[#141414]/8 rounded-xl w-full"
            >
              {(['Single', 'MFJ'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setHeirFilingStatus(status)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    heirFilingStatus === status
                      ? 'bg-[#141414] text-white'
                      : 'text-[#141414]/60 hover:text-[#141414]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 01: Headline Estate Valuation */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            01. After-Tax Estate Snapshot (Age {legacyAge})
          </h3>
          <p className="text-sm text-[#141414]/60">
            Compares projected nominal balances against inflation-adjusted purchasing power in today&rsquo;s dollars and estimated federal liquidation taxes for a {heirFilingStatus} beneficiary.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#141414]/8">
          <div className="p-6 sm:p-7 space-y-1.5">
            <div className="text-xs font-semibold text-[#141414]/50">Gross Estate Balance</div>
            <div className="text-3xl font-bold tracking-tight text-[#141414] tabular-nums">
              {formatCurrency(analysis.grossEstate)}
            </div>
            <div className="text-xs text-[#141414]/55 tabular-nums pt-1">
              In today&rsquo;s dollars:{' '}
              <strong className="text-[#141414] font-semibold">
                {formatCurrency(analysis.grossEstateReal)}
              </strong>
            </div>
          </div>

          <div className="p-6 sm:p-7 space-y-1.5">
            <div className="text-xs font-semibold text-[#141414]/50">
              Est. Federal Tax for Heirs
            </div>
            <div className="text-3xl font-bold tracking-tight text-red-700 tabular-nums">
              {formatCurrency(analysis.estimatedHeirTax)}
            </div>
            <div className="text-xs text-[#141414]/55 tabular-nums pt-1">
              {analysis.effectiveEstateTaxRate.toFixed(1)}% of gross estate ·{' '}
              <strong className="text-[#141414] font-semibold">
                {analysis.heirRatePct.toFixed(1)}%
              </strong>{' '}
              on tax-deferred assets
            </div>
          </div>

          <div className="p-6 sm:p-7 space-y-1.5">
            <div className="text-xs font-semibold text-[#141414]/50">
              Net to Heirs (True Value)
            </div>
            <div className="text-3xl font-bold tracking-tight text-[#0F766E] tabular-nums">
              {formatCurrency(analysis.netToHeirs)}
            </div>
            <div className="text-xs text-[#141414]/55 tabular-nums pt-1">
              In today&rsquo;s dollars:{' '}
              <strong className="text-[#141414] font-semibold">
                {formatCurrency(analysis.netToHeirsReal)}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* Section 02: Account Composition & Tax Treatment Table */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            02. Inheritance Composition by Account Type
          </h3>
          <p className="text-sm text-[#141414]/60">
            Breakdown of each bucket&rsquo;s gross balance, estimated heir tax under current federal law, and net after-tax transfer.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#141414]/8">
          {/* Donut Visual */}
          <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
            <div className="flex items-baseline justify-between">
              <h4 className="text-sm font-bold text-[#141414]">Gross Asset Mix</h4>
              <span className="text-xs text-[#141414]/50 tabular-nums">Age {legacyAge}</span>
            </div>

            {analysis.pieData.length > 0 ? (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <PieChart>
                    <Pie
                      data={analysis.pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={96}
                      paddingAngle={3}
                      dataKey="value"
                      stroke="none"
                    >
                      {analysis.pieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number) => [
                        `${formatCurrency(value)} (${
                          analysis.grossEstate > 0
                            ? ((value / analysis.grossEstate) * 100).toFixed(1)
                            : '0.0'
                        }%)`,
                        'Gross Balance',
                      ]}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '12px',
                        border: '1px solid rgba(20,20,20,0.1)',
                        boxShadow: '0 6px 18px -4px rgba(0,0,0,0.08)',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[240px] flex items-center justify-center text-xs text-[#141414]/45">
                No remaining portfolio balance at age {legacyAge}.
              </div>
            )}

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-[#141414]/8 text-xs tabular-nums">
              {analysis.buckets.map((b) => {
                const share =
                  analysis.grossEstate > 0
                    ? ((b.gross / analysis.grossEstate) * 100).toFixed(1)
                    : '0.0';
                return (
                  <div key={b.name} className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate" style={{ color: b.color }}>
                      {b.name}
                    </span>
                    <span className="text-[#141414]/60 shrink-0">{share}%</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Account-by-Account Table */}
          <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-5">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[460px]">
                <thead>
                  <tr className="border-b border-[#141414]/8 text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                    <th className="py-2.5 pr-3">Account</th>
                    <th className="py-2.5 px-3 text-right">Gross</th>
                    <th className="py-2.5 px-3 text-right">Est. Heir Tax</th>
                    <th className="py-2.5 pl-3 text-right">Net to Heirs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#141414]/6 text-[13px] tabular-nums">
                  {analysis.buckets.map((bucket) => (
                    <tr key={bucket.name} className="align-top">
                      <td className="py-3.5 pr-3">
                        <div className="font-semibold" style={{ color: bucket.color }}>
                          {bucket.name}
                        </div>
                        <div className="text-[11px] text-[#141414]/50 mt-0.5">{bucket.rule}</div>
                      </td>
                      <td className="py-3.5 px-3 text-right text-[#141414]/75">
                        {formatCurrency(bucket.gross)}
                      </td>
                      <td className="py-3.5 px-3 text-right text-red-700 font-medium">
                        {bucket.tax > 0 ? `−${formatCurrency(bucket.tax)}` : '$0'}
                      </td>
                      <td className="py-3.5 pl-3 text-right font-semibold text-[#141414]">
                        {formatCurrency(bucket.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#141414]/15 text-[13px] font-bold tabular-nums">
                    <td className="pt-3.5 pr-3 text-[#141414]">Total Estate</td>
                    <td className="pt-3.5 px-3 text-right text-[#141414]">
                      {formatCurrency(analysis.grossEstate)}
                    </td>
                    <td className="pt-3.5 px-3 text-right text-red-700">
                      {analysis.estimatedHeirTax > 0
                        ? `−${formatCurrency(analysis.estimatedHeirTax)}`
                        : '$0'}
                    </td>
                    <td className="pt-3.5 pl-3 text-right text-[#0F766E]">
                      {formatCurrency(analysis.netToHeirs)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="pt-4 border-t border-[#141414]/8 text-xs text-[#141414]/60 leading-relaxed tabular-nums">
              <strong className="text-[#141414]">10-Year Rule Modeling:</strong> Traditional balances are converted into today&rsquo;s dollars and spread evenly over 10 years ({formatCurrency(analysis.annualTradDistribution)}/yr nominal) on top of the heir&rsquo;s {formatCurrency(heirBaseIncome)} income using 2026 {heirFilingStatus} federal brackets, preventing inflation from artificially pushing heirs into higher brackets.
            </div>
          </div>
        </div>
      </section>

      {/* Section 03: Conversion Arbitrage Diagnosis & Estate Pillars */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            03. Strategic Arbitrage &amp; Succession Pillars
          </h3>
          <p className="text-sm text-[#141414]/60">
            Evaluates whether your current plan leaves tax-trapped balances for heirs or locks in favorable bracket arbitrage.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#141414]/8">
          {/* Adaptive Strategic Feedback */}
          <div className="lg:col-span-6 p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${
                  analysis.isHighRateConversion
                    ? 'text-amber-700'
                    : analysis.isCurrentlyConverting
                    ? 'text-[#0F766E]'
                    : analysis.isHugeTradBalance
                    ? 'text-red-700'
                    : 'text-[#141414]/50'
                }`}
              />
              <h4 className="text-sm font-bold text-[#141414]">
                Adaptive Conversion Arbitrage Diagnosis
              </h4>
            </div>

            {analysis.isCurrentlyConverting && (
              <div className="grid grid-cols-2 gap-4 py-3 border-y border-[#141414]/8 tabular-nums">
                <div>
                  <div className="text-[11px] font-semibold text-[#141414]/45">
                    Your Avg. Conversion Bracket
                  </div>
                  <div className="text-xl font-bold text-[#141414] mt-0.5">
                    {analysis.avgConversionRate.toFixed(1)}%
                  </div>
                </div>
                <div className="border-l border-[#141414]/8 pl-4">
                  <div className="text-[11px] font-semibold text-[#141414]/45">
                    Est. Heir Deferred Rate
                  </div>
                  <div className="text-xl font-bold text-[#141414] mt-0.5">
                    {analysis.heirRatePct.toFixed(1)}%
                  </div>
                </div>
              </div>
            )}

            <div className="text-[13px] text-[#141414]/70 leading-relaxed space-y-3">
              {analysis.isHighRateConversion ? (
                <>
                  <p className="font-semibold text-amber-800">
                    Warning: Potential Reverse Arbitrage
                  </p>
                  <p>
                    Your current plan converts Traditional assets at an average marginal rate of{' '}
                    <strong className="text-[#141414]">{analysis.avgConversionRate.toFixed(1)}%</strong>,
                    while your heir&rsquo;s estimated tax rate on inherited Traditional dollars is{' '}
                    <strong className="text-[#141414]">{analysis.heirRatePct.toFixed(1)}%</strong>.
                  </p>
                  <p>
                    Paying a higher rate today shrinks your gross estate faster than it reduces heir taxes. Lowering annual conversion amounts or testing higher heir income assumptions helps locate the break-even bracket.
                  </p>
                </>
              ) : analysis.isCurrentlyConverting ? (
                <>
                  <p className="font-semibold text-[#0F766E]">
                    Favorable Tax Arbitrage Spread
                  </p>
                  <p>
                    You are converting at an average rate of{' '}
                    <strong className="text-[#141414]">{analysis.avgConversionRate.toFixed(1)}%</strong>{' '}
                    versus an estimated{' '}
                    <strong className="text-[#141414]">{analysis.heirRatePct.toFixed(1)}%</strong>{' '}
                    heir liquidation rate—locking in tax-free Roth compounding at a discount today.
                  </p>
                  <p>
                    Even if the headline gross balance looks slightly smaller, shifting tax-trapped Traditional dollars into Roth increases your family&rsquo;s after-tax purchasing power and flexibility.
                  </p>
                </>
              ) : analysis.isHugeTradBalance ? (
                <>
                  <p className="font-semibold text-red-700">
                    High Traditional Balance Concentration
                  </p>
                  <p>
                    With <strong className="text-[#141414]">{formatCurrency(analysis.targetYear.traditionalBalance)}</strong>{' '}
                    remaining in Traditional accounts at age {legacyAge}, mandatory 10-year liquidation pushes your beneficiary into elevated marginal brackets (est.{' '}
                    <strong className="text-[#141414]">{analysis.heirRatePct.toFixed(1)}%</strong>).
                  </p>
                  <p>
                    Consider enabling the optional Gap Year &amp; Roth Strategy or checking whether lower-bracket retirement years before age 73 offer room for partial Roth conversions.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[#141414]">
                    Balanced Succession Profile
                  </p>
                  <p>
                    Your remaining balances at age {legacyAge} keep estimated heir taxes to{' '}
                    <strong className="text-[#141414]">{analysis.effectiveEstateTaxRate.toFixed(1)}%</strong>{' '}
                    of the gross estate. Remember that a lower gross balance does not mean a worse outcome if your effective inheritance tax rate is meaningfully lower.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Core Estate Planning Pillars */}
          <div className="lg:col-span-6 p-6 sm:p-8 space-y-5">
            <h4 className="text-sm font-bold text-[#141414]">
              Key Estate Transfer Rules
            </h4>

            <div className="space-y-4 text-[13px] text-[#141414]/65 leading-relaxed">
              <div className="space-y-0.5">
                <div className="font-semibold text-[#4F46E5]">Step-Up in Cost Basis (Brokerage)</div>
                <p>
                  Taxable brokerage holdings reset their cost basis to fair market value at death, eliminating federal capital gains tax on all unrealized lifetime appreciation.
                </p>
              </div>

              <div className="space-y-0.5 pt-3 border-t border-[#141414]/8">
                <div className="font-semibold text-[#141414]">SECURE Act 10-Year Rule (Traditional)</div>
                <p>
                  Most non-spouse beneficiaries must fully empty inherited Traditional 401(k)/IRA accounts within 10 years, stacking distributions onto their own peak earning years.
                </p>
              </div>

              <div className="space-y-0.5 pt-3 border-t border-[#141414]/8">
                <div className="font-semibold text-[#C2410C]">Tax-Free Compounding Window (Roth)</div>
                <p>
                  Inherited Roth accounts grow tax-free during the entire 10-year window with zero federal tax upon withdrawal—shielding heirs from future legislative tax-rate hikes.
                </p>
              </div>

              {analysis.showNqdcRow && (
                <div className="space-y-0.5 pt-3 border-t border-[#141414]/8">
                  <div className="font-semibold text-[#0F766E]">
                    Income in Respect of a Decedent (NQDC)
                  </div>
                  <p>
                    Undistributed NQDC balances receive no step-up in basis and are taxed as ordinary income to beneficiaries upon payout according to the employer plan&rsquo;s death-benefit terms.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Cross-Navigation Footer */}
      <section className="pt-8 border-t border-[#141414]/10">
        <div className="bg-white rounded-2xl border border-[#141414]/8 px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-semibold text-[#141414]">
              Explore strategies and full tax formulas
            </h4>
            <p className="text-xs text-[#141414]/60 leading-relaxed mt-0.5">
              Review account trade-offs in Education or inspect the 2026 federal brackets, NIIT, and Medicare IRMAA tables in Methodology.
            </p>
          </div>
          <div className="flex items-center gap-5 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => onNavigateTab('education')}
              className="text-xs font-semibold text-[#141414]/70 hover:text-[#141414] underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap"
            >
              Read Planning Guide
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('methodology')}
              className="text-xs font-semibold text-[#141414]/70 hover:text-[#141414] underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap"
            >
              View Methodology
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
