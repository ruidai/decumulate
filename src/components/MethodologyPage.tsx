import React, { useState, useMemo, useEffect } from 'react';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { FilingStatus, SimulationParams } from '../types';
import {
  IRMAA_BRACKETS_2026,
  IRS_LIMITS_2026,
  LTCG_BRACKETS,
  NIIT_THRESHOLDS,
  RMD_TABLE,
  SENIOR_STANDARD_DEDUCTION_65,
  STANDARD_DEDUCTION,
  TAX_BRACKETS,
} from '../constants';
import { getIrs401kLimits } from '../lib/simulation';

interface MethodologyPageProps {
  params: SimulationParams;
  onNavigateTab: (tab: 'dashboard' | 'inputs' | 'education' | 'legacy') => void;
}

type ReferenceTab = 'brackets' | 'niit_irmaa' | 'irs_caps' | 'ss_rmd';

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

const PIPELINE_STEPS = [
  {
    step: '01',
    phase: 'Cash Needs',
    title: 'Spending & One-Time Events',
    detail:
      'Base spending and one-time events (entered in today’s dollars) scale by (1 + inflationRate)^t. Expenses add to cash outflows; inflows add to cash available.',
  },
  {
    step: '02',
    phase: 'Earned Income',
    title: 'W-2, 401(k) & Optional NQDC Deferrals',
    detail:
      'During working years, W-2 grows at incomeIncreaseRate. Pre-tax Traditional 401(k) (capped by indexed IRC 402(g) + catch-up) and any enabled NQDC elections reduce taxable wages.',
  },
  {
    step: '03',
    phase: 'Mandatory & Planned',
    title: 'Social Security, RMDs & NQDC Payouts',
    detail:
      'Social Security begins at ssStartAge (inflation-indexed). Age 73+ RMDs divide Traditional balance by the IRS Uniform Lifetime divisor and deduct immediately from Traditional. Any vested NQDC tranche pays Balance / RemainingYears.',
  },
  {
    step: '04',
    phase: 'Optional Strategy',
    title: 'Gap Year Roth Conversions',
    detail:
      'When Gap Year & Roth Strategy is active, the inflation-adjusted conversion target (capped at remaining Traditional balance) is deducted from Traditional immediately, taxed as ordinary income, and transferred to Roth.',
  },
  {
    step: '05',
    phase: 'Brokerage Yield & IRMAA',
    title: 'Dividends & 2-Year Lookback IRMAA',
    detail:
      'Brokerage balances generate annual qualified and ordinary dividends. Starting at age 65 (when enabled), Medicare Part B & D IRMAA surcharges are computed from MAGI two years prior.',
  },
  {
    step: '06',
    phase: 'Unified Tax Engine',
    title: 'Federal Brackets, 3.8% NIIT & State Tax',
    detail:
      'Evaluates SS Combined Income (up to 85% taxable), 2026 standard deduction (+ age 65+ senior bonus), stacked ordinary + LTCG brackets, 3.8% NIIT above $250k/$200k MAGI, and working/retirement state tax.',
  },
  {
    step: '07',
    phase: 'Exact Cash Balancing',
    title: 'Withdrawal Gross-Up or Surplus Routing',
    detail:
      'Deficits pull from Brokerage first, then Roth/Traditional (respecting Avoid Early Penalty under 59½) via a unified 45-iteration binary search covering federal tax, SS feedback, NIIT, state tax, and 10% penalties. Surpluses fund Mega Backdoor Roth up to 415(c), then Brokerage.',
  },
  {
    step: '08',
    phase: 'Reinvestment',
    title: 'Basis Updates & Roth Transfer',
    detail:
      'Surplus deposits and reinvested net dividends increase Brokerage cost basis dollar-for-dollar; Brokerage sales reduce basis proportionally. Converted amounts complete transfer into Roth.',
  },
  {
    step: '09',
    phase: 'Compounding',
    title: 'End-of-Year & Mid-Year Market Growth',
    detail:
      'Existing balances compound at marketGrowthRate (Brokerage at exact price growth p = (g − d) / (1 + d)). New current-year paycheck contributions earn half-year growth (mid-year deposit average).',
  },
] as const;

const TAX_LIMITATIONS = [
  {
    title: 'State Progressive Brackets, Local Taxes & SALT',
    detail:
      'State income taxes are modeled using your configurable Working and Retirement effective rates (with optional Social Security exemption) rather than all 50 progressive state brackets, municipal taxes (e.g., NYC), state-specific pension exclusions, or federal SALT deduction caps.',
  },
  {
    title: 'Internal Fund Capital Gains Distributions',
    detail:
      'Annual qualified and ordinary dividends are modeled, but unscheduled year-end capital gains distributions from actively managed mutual funds are excluded.',
  },
  {
    title: 'Qualified Charitable Distributions (QCDs)',
    detail:
      'Satisfying age-70½+/73+ RMDs through direct tax-free charitable transfers (QCDs) to lower AGI and Medicare IRMAA MAGI is not modeled.',
  },
  {
    title: 'NQDC FICA Timing (IRC 3121(v)(2)), 409A Penalties & Credit Risk',
    detail:
      'Because Decumulate models income taxes rather than payroll FICA taxes, FICA on W-2 wages and NQDC vesting is excluded. Real-world NQDC plans also carry strict IRC 409A compliance rules (20% penalty + interest on violations) and remain unfunded corporate obligations exposed to employer creditor risk.',
  },
] as const;

const STRUCTURAL_LIMITATIONS = [
  {
    title: 'Constant Return & Sequence of Returns Risk',
    detail:
      'The engine applies a deterministic constant annual growth rate. Real markets are volatile: a major drawdown early in retirement (Sequence Risk) can significantly reduce portfolio longevity even if the multi-decade average return matches your assumption.',
  },
  {
    title: 'Inherited IRAs & SECURE Act 10-Year Rule',
    detail:
      'The primary age-100 projection tracks your lifetime balances and does not simulate multi-generational heir cash flows. A point-in-time estimate of heir liquidation taxes under the 10-year rule is provided separately in the Legacy & Succession tab.',
  },
  {
    title: 'Health Savings Accounts (HSAs)',
    detail:
      'Triple-tax-advantaged HSA contributions, compounding, and qualified medical reimbursements are not modeled as a standalone bucket.',
  },
  {
    title: 'Alternative Minimum Tax (AMT)',
    detail:
      'Specialized federal tax regimes including AMT preference items (such as ISO spreads) and itemized deduction phaseouts are outside the scope of this model.',
  },
  {
    title: 'Social Security Claiming & Offset Provisions',
    detail:
      'Social Security assumes the full-career annual benefit you enter, indexed by inflation. Spousal/survivor claiming coordination, earnings-test withholding before Full Retirement Age, and legacy WEP/GPO adjustments are not modeled.',
  },
  {
    title: 'Household Earner & Same-Age Assumption (MFJ)',
    detail:
      'Married Filing Jointly automatically scales 401(k), 415(c), and Medicare IRMAA enrollee counts to 2× assuming two participating spouses of the same age. Single-earner households or spouses with large age gaps should adjust manual limits accordingly.',
  },
] as const;

export const MethodologyPage: React.FC<MethodologyPageProps> = ({
  params,
  onNavigateTab,
}) => {
  const [referenceTab, setReferenceTab] = useState<ReferenceTab>('brackets');
  const [inspectedStatus, setInspectedStatus] = useState<FilingStatus>(params.filingStatus);

  useEffect(() => {
    setInspectedStatus(params.filingStatus);
  }, [params.filingStatus]);

  const totalDividendYield = params.qualifiedDividendRate + params.ordinaryDividendRate;
  const brokeragePriceGrowth = Math.max(
    -0.99,
    (params.marketGrowthRate - totalDividendYield) / (1 + totalDividendYield)
  );

  const yearsToRetirement = Math.max(0, params.retirementAge - params.currentAge);
  const retirementInflationFactor = Math.pow(1 + params.inflationRate, yearsToRetirement);

  const currentAgeIrsLimits = useMemo(
    () => getIrs401kLimits(params.currentAge, 1, inspectedStatus),
    [params.currentAge, inspectedStatus]
  );

  const brackets = TAX_BRACKETS[inspectedStatus];
  const ltcgBrackets = LTCG_BRACKETS[inspectedStatus];
  const irmaaBrackets = IRMAA_BRACKETS_2026[inspectedStatus];
  const stdDeduction = STANDARD_DEDUCTION[inspectedStatus];
  const niitThreshold = NIIT_THRESHOLDS[inspectedStatus];
  const earners = inspectedStatus === 'MFJ' ? 2 : 1;

  const rmdEntries = useMemo(
    () =>
      Object.entries(RMD_TABLE).map(([ageStr, divisor]) => ({
        age: Number(ageStr),
        divisor,
        pct: (100 / divisor).toFixed(2),
      })),
    []
  );

  return (
    <div className="space-y-12 pb-20 max-w-6xl">
      {/* Editorial Header & Live Engine Snapshot */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <p className="text-xs font-semibold text-[#141414]/45 tracking-wide">
              Simulation Architecture · Tax Engine &amp; Disclosures
            </p>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-[#141414] [text-wrap:balance]">
              How the simulation engine calculates every year
            </h2>
            <p className="text-base text-[#141414]/65 leading-relaxed">
              Decumulate runs an annual deterministic cash-flow and tax model from your current age through age 100—incorporating 2026 federal brackets, 3.8% NIIT, configurable state tax rates, 2-year lookback Medicare IRMAA, and exact withdrawal gross-up solvers.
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

        {/* Live Model Context Bar (Unboxed Metadata) */}
        <div className="pt-4 border-t border-[#141414]/10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#141414]/55 tabular-nums">
          <span>
            Baseline: <strong className="text-[#141414] font-semibold">2026 Federal (IRS Rev. Proc. 2025-32) + 3.8% NIIT</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            State Tax:{' '}
            <strong className="text-[#141414] font-semibold">
              {(params.workingStateTaxRate * 100).toFixed(1)}% work / {(params.retirementStateTaxRate * 100).toFixed(1)}% retire
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Medicare IRMAA:{' '}
            <strong className="text-[#141414] font-semibold">
              {params.enableIrmaa ? 'Active (Age 65+)' : 'Off'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Total return: <strong className="text-[#141414] font-semibold">{(params.marketGrowthRate * 100).toFixed(2)}%</strong>{' '}
            (Brokerage price {(brokeragePriceGrowth * 100).toFixed(2)}% + {(totalDividendYield * 100).toFixed(2)}% div.)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Inflation: <strong className="text-[#141414] font-semibold">{(params.inflationRate * 100).toFixed(1)}%/yr</strong>
          </span>
        </div>
      </section>

      {/* Section 01: Annual Simulation Pipeline */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            01. Annual Simulation Pipeline
          </h3>
          <p className="text-sm text-[#141414]/60">
            Every simulated year from age {params.currentAge} to 100 executes sequentially in this exact 9-step order so cash flows, taxes, surcharges, and compounding stay mathematically reconciled.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 divide-[#141414]/8">
            {PIPELINE_STEPS.map((item, idx) => {
              const isTopRow = idx < 3;
              const isColStart = idx % 3 === 0;
              return (
                <div
                  key={item.step}
                  className={[
                    'p-6 space-y-2',
                    !isTopRow ? 'md:border-t md:border-[#141414]/8' : '',
                    !isColStart ? 'md:border-l md:border-[#141414]/8' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tabular-nums">
                    <span className="text-[#141414]/40 uppercase tracking-wider">
                      {item.phase}
                    </span>
                    <span className="text-[#141414]/35 font-mono">STEP {item.step}</span>
                  </div>
                  <h4 className="text-sm font-bold text-[#141414]">{item.title}</h4>
                  <p className="text-[13px] text-[#141414]/65 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Core Mathematical Invariants Strip */}
          <div className="border-t border-[#141414]/8 bg-[#F5F5F4]/45 px-6 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#4F46E5]">
                Invariant A · Exact Total-Return Parity
              </div>
              <div className="font-mono text-xs text-[#141414] bg-white border border-[#141414]/8 rounded-xl px-3.5 py-2.5 tabular-nums">
                p = (g − d) / (1 + d) = {(brokeragePriceGrowth * 100).toFixed(3)}%
              </div>
              <p className="text-xs text-[#141414]/60 leading-relaxed tabular-nums">
                Because dividends <span className="font-mono">d</span> ({(totalDividendYield * 100).toFixed(2)}%) enter cash flow and reinvest before end-of-year appreciation, solving{' '}
                <span className="font-mono">(1 + d)(1 + p) = 1 + g</span> guarantees Brokerage earns the exact same{' '}
                {(params.marketGrowthRate * 100).toFixed(2)}% pre-tax total return as Traditional, Roth, and NQDC—with zero dividend double-counting.
              </p>
            </div>

            <div className="space-y-2 lg:border-l lg:border-[#141414]/8 lg:pl-6">
              <div className="text-xs font-semibold text-[#141414]">
                Invariant B · Unified Withdrawal Gross-Up Solver
              </div>
              <div className="font-mono text-xs text-[#141414] bg-white border border-[#141414]/8 rounded-xl px-3.5 py-2.5">
                w − ΔTotalTax(w) − Penalty(w) = Deficit
              </div>
              <p className="text-xs text-[#141414]/60 leading-relaxed">
                Whenever spending plus IRMAA exceeds inflows, a unified 45-iteration binary search solves for the exact gross Brokerage or Traditional withdrawal <span className="font-mono">w</span>—capturing federal ordinary brackets, Social Security taxability feedback, LTCG stacking, 3.8% NIIT, state tax, and 10% early penalties to sub-cent precision.
              </p>
            </div>

            <div className="space-y-2 lg:border-l lg:border-[#141414]/8 lg:pl-6">
              <div className="text-xs font-semibold text-[#0F766E]">
                Invariant C · 2-Year IRMAA Lookback &amp; NIIT
              </div>
              <div className="font-mono text-xs text-[#141414] bg-white border border-[#141414]/8 rounded-xl px-3.5 py-2.5">
                NIIT = 3.8% × min(NII, max(0, MAGI − T))
              </div>
              <p className="text-xs text-[#141414]/60 leading-relaxed">
                NIIT thresholds ($250k MFJ / $200k Single) are statutorily unindexed, so RMDs, conversions, and withdrawals raising MAGI can push dividends and LTCG into the 3.8% surtax. Starting at age 65, Medicare IRMAA uses exact <span className="font-mono">MAGI_(t−2)</span> against inflation-indexed 2026 CMS tiers.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 02: Live Statutory & Tax Reference Tables */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-xl font-bold tracking-tight text-[#141414]">
              02. Statutory Tables &amp; 2026 Baselines
            </h3>
            <p className="text-sm text-[#141414]/60">
              Inspect the exact federal brackets, 3.8% NIIT rules, official 2026 CMS Medicare IRMAA tiers, IRS retirement caps, and RMD divisors built into the engine.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-end">
            <div
              role="tablist"
              aria-label="Statutory reference tables"
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-[#141414]/10 rounded-xl"
            >
              {(
                [
                  { id: 'brackets', label: 'Tax & LTCG' },
                  { id: 'niit_irmaa', label: 'NIIT & IRMAA' },
                  { id: 'irs_caps', label: '401(k) & 415(c)' },
                  { id: 'ss_rmd', label: 'SS & RMDs' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={referenceTab === tab.id}
                  onClick={() => setReferenceTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    referenceTab === tab.id
                      ? 'bg-[#141414] text-white'
                      : 'text-[#141414]/60 hover:text-[#141414]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Filing status for reference tables"
              className="inline-flex items-center gap-1 p-1 bg-white border border-[#141414]/10 rounded-xl"
            >
              {(['MFJ', 'Single'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setInspectedStatus(status)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    inspectedStatus === status
                      ? 'bg-[#0F766E] text-white'
                      : 'text-[#141414]/60 hover:text-[#141414]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden">
          {/* Tab 1: Ordinary & LTCG Brackets */}
          {referenceTab === 'brackets' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#141414]/8">
              <div className="lg:col-span-7 p-6 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-[#141414]">
                    2026 Federal Ordinary Income Brackets ({inspectedStatus})
                  </h4>
                  <p className="text-xs text-[#141414]/55 mt-0.5 tabular-nums">
                    2026 standard deduction: <strong className="text-[#141414]">{formatCurrency(stdDeduction)}</strong> (+{formatCurrency(SENIOR_STANDARD_DEDUCTION_65[inspectedStatus])} at age 65+) →{' '}
                    <strong className="text-[#141414]">{formatCurrency(stdDeduction * retirementInflationFactor)}</strong> base at age {params.retirementAge}
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#141414]/8 text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                        <th className="py-2.5 pr-4">Rate</th>
                        <th className="py-2.5 px-4 text-right">2026 Taxable Income</th>
                        <th className="py-2.5 pl-4 text-right">
                          Age {params.retirementAge} Indexed
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#141414]/6 text-[13px] tabular-nums">
                      {brackets.map((b, i) => {
                        const next = brackets[i + 1];
                        const range2026 = next
                          ? `${formatCurrency(b.threshold)} – ${formatCurrency(next.threshold)}`
                          : `Over ${formatCurrency(b.threshold)}`;
                        const rangeRet = next
                          ? `${formatCurrency(b.threshold * retirementInflationFactor)} – ${formatCurrency(next.threshold * retirementInflationFactor)}`
                          : `Over ${formatCurrency(b.threshold * retirementInflationFactor)}`;
                        return (
                          <tr key={b.rate}>
                            <td className="py-2.5 pr-4 font-semibold text-[#141414]">
                              {(b.rate * 100).toFixed(0)}%
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#141414]/75">
                              {range2026}
                            </td>
                            <td className="py-2.5 pl-4 text-right text-[#141414]/55">
                              {rangeRet}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-[#141414]">
                      2026 LTCG &amp; Qualified Dividends ({inspectedStatus})
                    </h4>
                    <p className="text-xs text-[#141414]/55 mt-0.5">
                      Applied on top of taxable ordinary income using the same inflation indexing.
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#141414]/8 text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                          <th className="py-2.5 pr-3">Rate</th>
                          <th className="py-2.5 px-3 text-right">2026 Stacked Range</th>
                          <th className="py-2.5 pl-3 text-right">Age {params.retirementAge}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#141414]/6 text-[13px] tabular-nums">
                        {ltcgBrackets.map((b, i) => {
                          const next = ltcgBrackets[i + 1];
                          const range2026 = next
                            ? `${formatCurrency(b.threshold)} – ${formatCurrency(next.threshold)}`
                            : `Over ${formatCurrency(b.threshold)}`;
                          const rangeRet = next
                            ? `Up to ${formatCurrency(next.threshold * retirementInflationFactor)}`
                            : `Over ${formatCurrency(b.threshold * retirementInflationFactor)}`;
                          return (
                            <tr key={b.rate}>
                              <td
                                className="py-3 pr-3 font-semibold"
                                style={{ color: b.rate === 0 ? '#0F766E' : '#4F46E5' }}
                              >
                                {(b.rate * 100).toFixed(0)}%
                              </td>
                              <td className="py-3 px-3 text-right text-[#141414]/75">
                                {range2026}
                              </td>
                              <td className="py-3 pl-3 text-right text-[#141414]/55">
                                {rangeRet}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="pt-4 border-t border-[#141414]/8 space-y-2 text-xs text-[#141414]/60 leading-relaxed">
                  <p>
                    <strong className="text-[#141414]">Bracket Creep Protection:</strong> Ordinary brackets, LTCG thresholds, and the standard deduction multiply by{' '}
                    <span className="font-mono text-[#141414]">(1 + {(params.inflationRate * 100).toFixed(1)}%)^t</span> each year.
                  </p>
                  <p>
                    <strong className="text-[#141414]">Effective State Tax:</strong> Applied directly to non-Roth taxable income using your Working ({(params.workingStateTaxRate * 100).toFixed(1)}%) and Retirement ({(params.retirementStateTaxRate * 100).toFixed(1)}%) rates ({params.exemptSocialSecurityFromStateTax ? 'Social Security exempt' : 'Social Security taxed'}).
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: 3.8% NIIT & Official 2026 CMS Medicare IRMAA */}
          {referenceTab === 'niit_irmaa' && (
            <div className="divide-y divide-[#141414]/8">
              <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                <div className="md:col-span-5 space-y-2">
                  <div className="text-xs font-semibold text-[#4F46E5]">
                    IRC §1411 · Net Investment Income Tax
                  </div>
                  <h4 className="text-sm font-bold text-[#141414]">
                    3.8% Surtax Above {formatCurrency(niitThreshold)} MAGI ({inspectedStatus})
                  </h4>
                  <p className="text-xs text-[#141414]/60 leading-relaxed">
                    Applies automatically to the lesser of Net Investment Income (qualified dividends + ordinary dividends + realized brokerage gains) or MAGI exceeding the statutory threshold.
                  </p>
                </div>
                <div className="md:col-span-7 md:border-l md:border-[#141414]/8 md:pl-6 space-y-2 text-xs text-[#141414]/65 leading-relaxed">
                  <p>
                    <strong className="text-[#141414]">Not Inflation-Indexed (IRC §1411(b)):</strong> Unlike federal tax brackets and IRMAA, individual thresholds ($250,000 MFJ / $200,000 Single) have been frozen in nominal dollars since 2013 (only estates &amp; trusts are indexed). At {(params.inflationRate * 100).toFixed(1)}% inflation, {formatCurrency(niitThreshold)} shrinks to <strong className="text-[#141414] tabular-nums">{formatCurrency(niitThreshold / Math.pow(1 + params.inflationRate, 20))}</strong> in today&rsquo;s purchasing power in 20 years.
                  </p>
                  <p>
                    <strong className="text-[#141414]">Stacking Interaction:</strong> Traditional withdrawals, RMDs, Roth conversions, and NQDC payouts are excluded from NII directly, <em>but</em> they raise MAGI and can push existing brokerage dividends and capital gains over the fixed NIIT threshold.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#141414]">
                      Official 2026 CMS Medicare Part B &amp; Part D IRMAA Tiers ({inspectedStatus})
                    </h4>
                    <p className="text-xs text-[#141414]/55 mt-0.5">
                      Assessed starting at age 65 based on MAGI from 2 years prior. Both thresholds and monthly surcharges index by inflation each year; MFJ covers 2 Medicare enrollees (2× per-person surcharge).
                    </p>
                  </div>
                  <span className="text-xs text-[#141414]/55 tabular-nums shrink-0">
                    Enrollees modeled: <strong className="text-[#141414]">{earners}</strong>
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[660px]">
                    <thead>
                      <tr className="border-b border-[#141414]/8 text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                        <th className="py-2.5 pr-4">2-Yr Lookback MAGI (2026 $)</th>
                        <th className="py-2.5 px-4 text-right">Part B / mo</th>
                        <th className="py-2.5 px-4 text-right">Part D / mo</th>
                        <th className="py-2.5 px-4 text-right">Per Person / yr</th>
                        <th className="py-2.5 pl-4 text-right">
                          {inspectedStatus} Annual ({earners}×)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#141414]/6 text-[13px] tabular-nums">
                      {irmaaBrackets.map((tier, idx) => {
                        const next = irmaaBrackets[idx + 1];
                        const isLast = idx === irmaaBrackets.length - 1;
                        const label =
                          idx === 0
                            ? `Up to ${formatCurrency(next.threshold)}`
                            : isLast
                            ? `${formatCurrency(tier.threshold)} or more`
                            : `${formatCurrency(tier.threshold + 1)} – ${formatCurrency(next.threshold)}`;
                        const perPersonAnnual = (tier.partBMonthly + tier.partDMonthly) * 12;
                        const householdAnnual = perPersonAnnual * earners;
                        return (
                          <tr key={tier.threshold}>
                            <td className="py-2.5 pr-4 font-medium text-[#141414]">{label}</td>
                            <td className="py-2.5 px-4 text-right text-[#141414]/70">
                              ${tier.partBMonthly.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#141414]/70">
                              ${tier.partDMonthly.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#141414]/70">
                              {formatCurrency(perPersonAnnual)}
                            </td>
                            <td
                              className={`py-2.5 pl-4 text-right font-semibold ${
                                householdAnnual > 0 ? 'text-[#C2410C]' : 'text-[#0F766E]'
                              }`}
                            >
                              {formatCurrency(householdAnnual)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <p className="text-xs text-[#141414]/55 leading-relaxed pt-2 border-t border-[#141414]/8">
                  <strong className="text-[#141414]">Cliff Behavior:</strong> IRMAA is a cliff surcharge—exceeding a bracket by $1 triggers the full tier for that calendar year. If a simulation begins at age 64 or 65+ without prior simulated years, the first 1–2 years estimate lookback MAGI from your starting income/spending profile.
                </p>
              </div>
            </div>
          )}

          {/* Tab 3: IRS 401(k) & 415(c) Caps */}
          {referenceTab === 'irs_caps' && (
            <div className="p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[#141414]">
                    2026 IRS Defined Contribution Limits &amp; Statutory COLA Rounding ({inspectedStatus})
                  </h4>
                  <p className="text-xs text-[#141414]/55 mt-0.5">
                    Per IRC §415(d), limits inflate annually and floor to official IRS step increments. MFJ multiplies per-individual caps by 2× (two participating spouses).
                  </p>
                </div>
                <div className="text-xs text-[#141414]/60 tabular-nums shrink-0">
                  Age {params.currentAge} max elective:{' '}
                  <strong className="text-[#141414]">
                    {formatCurrency(currentAgeIrsLimits.maxElectiveDeferral)}
                  </strong>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[680px]">
                  <thead>
                    <tr className="border-b border-[#141414]/8 text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                      <th className="py-3 pr-4">Provision</th>
                      <th className="py-3 px-4">Eligibility</th>
                      <th className="py-3 px-4 text-right">Per Person (2026)</th>
                      <th className="py-3 px-4 text-right">
                        {inspectedStatus} ({earners}×)
                      </th>
                      <th className="py-3 pl-4 text-right">COLA Rounding Step</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#141414]/6 text-[13px] tabular-nums">
                    <tr>
                      <td className="py-3.5 pr-4 font-semibold text-[#141414]">
                        IRC 402(g) Elective Deferral
                      </td>
                      <td className="py-3.5 px-4 text-[#141414]/65">All working ages</td>
                      <td className="py-3.5 px-4 text-right text-[#141414]/75">
                        {formatCurrency(IRS_LIMITS_2026.electiveDeferral)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-[#141414]">
                        {formatCurrency(IRS_LIMITS_2026.electiveDeferral * earners)}
                      </td>
                      <td className="py-3.5 pl-4 text-right text-[#141414]/60">$500 floor</td>
                    </tr>
                    <tr>
                      <td className="py-3.5 pr-4 font-semibold text-[#141414]">
                        IRC 414(v) Standard Catch-Up
                      </td>
                      <td className="py-3.5 px-4 text-[#141414]/65">Ages 50–59 &amp; 64+</td>
                      <td className="py-3.5 px-4 text-right text-[#141414]/75">
                        +{formatCurrency(IRS_LIMITS_2026.catchUp50)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-[#141414]">
                        +{formatCurrency(IRS_LIMITS_2026.catchUp50 * earners)}
                      </td>
                      <td className="py-3.5 pl-4 text-right text-[#141414]/60">$500 floor</td>
                    </tr>
                    <tr>
                      <td className="py-3.5 pr-4 font-semibold text-[#C2410C]">
                        SECURE 2.0 Super Catch-Up
                      </td>
                      <td className="py-3.5 px-4 text-[#141414]/65">Ages 60–63 only</td>
                      <td className="py-3.5 px-4 text-right text-[#141414]/75">
                        +{formatCurrency(IRS_LIMITS_2026.superCatchUp60to63)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-[#141414]">
                        +{formatCurrency(IRS_LIMITS_2026.superCatchUp60to63 * earners)}
                      </td>
                      <td className="py-3.5 pl-4 text-right text-[#141414]/60">$250 floor</td>
                    </tr>
                    <tr>
                      <td className="py-3.5 pr-4 font-semibold text-[#141414]">
                        IRC 415(c) Total Plan Additions
                      </td>
                      <td className="py-3.5 px-4 text-[#141414]/65">
                        Base 402(g) + Mega Backdoor Roth
                      </td>
                      <td className="py-3.5 px-4 text-right text-[#141414]/75">
                        {formatCurrency(IRS_LIMITS_2026.total415c)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-[#141414]">
                        {formatCurrency(IRS_LIMITS_2026.total415c * earners)}
                      </td>
                      <td className="py-3.5 pl-4 text-right text-[#141414]/60">$1,000 floor</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="pt-4 border-t border-[#141414]/8 text-xs text-[#141414]/60 leading-relaxed">
                <strong className="text-[#141414]">How Mega Backdoor Room is Computed:</strong> Catch-up deferrals sit <em>above</em> the IRC 415(c) ceiling, so only base 402(g) deferrals reduce Mega Backdoor space:{' '}
                <span className="font-mono text-[#141414]">
                  MegaBackdoorCap = total415c − min(actual401k, base402g)
                </span>
                . Contributions are additionally bounded by W-2 income (for pre-tax 401(k)) and positive after-tax surplus (for Mega Backdoor Roth).
              </div>
            </div>
          )}

          {/* Tab 4: Social Security & RMD Table */}
          {referenceTab === 'ss_rmd' && (
            <div className="divide-y divide-[#141414]/8">
              <div className="p-6 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-[#141414]">
                    Social Security Combined Income Formula ({inspectedStatus})
                  </h4>
                  <p className="text-xs text-[#141414]/55 mt-0.5">
                    Combined Income = Ordinary Gross (including RMDs, Roth conversions &amp; any NQDC payouts) + Qualified Dividends + Realized Capital Gains + 50% of Social Security.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-1 tabular-nums">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#0F766E]">0% Taxable Tier</div>
                    <div className="text-lg font-bold text-[#141414]">
                      Up to {inspectedStatus === 'MFJ' ? '$32,000' : '$25,000'}
                    </div>
                    <p className="text-xs text-[#141414]/60 leading-relaxed">
                      None of your Social Security benefit is included in federal ordinary income.
                    </p>
                  </div>

                  <div className="space-y-1 md:border-l md:border-[#141414]/8 md:pl-6">
                    <div className="text-xs font-semibold text-[#141414]">Up to 50% Taxable Tier</div>
                    <div className="text-lg font-bold text-[#141414]">
                      {inspectedStatus === 'MFJ' ? '$32,000 – $44,000' : '$25,000 – $34,000'}
                    </div>
                    <p className="text-xs text-[#141414]/60 leading-relaxed">
                      50¢ of each dollar above the lower threshold becomes taxable, capped at 50% of total SS benefits.
                    </p>
                  </div>

                  <div className="space-y-1 md:border-l md:border-[#141414]/8 md:pl-6">
                    <div className="text-xs font-semibold text-[#C2410C]">Up to 85% Taxable Tier</div>
                    <div className="text-lg font-bold text-[#141414]">
                      Over {inspectedStatus === 'MFJ' ? '$44,000' : '$34,000'}
                    </div>
                    <p className="text-xs text-[#141414]/60 leading-relaxed">
                      85¢ of each additional dollar above the upper threshold becomes taxable, capped at 85% of total SS benefits. Thresholds are unindexed per federal statute.
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-6 space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#141414]">
                      IRS Uniform Lifetime Table (Age 73–100 RMD Divisors)
                    </h4>
                    <p className="text-xs text-[#141414]/55 mt-0.5">
                      Starting at age 73, mandatory distribution equals <span className="font-mono text-[#141414]">TraditionalBalance / Divisor</span>.
                    </p>
                  </div>
                  <div className="text-xs text-[#141414]/55 tabular-nums">
                    Starts at <strong className="text-[#141414]">3.77%</strong> (age 73) →{' '}
                    <strong className="text-[#141414]">15.63%</strong> (age 100)
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-x-4 gap-y-2 pt-1 tabular-nums">
                  {rmdEntries.map((row) => (
                    <div
                      key={row.age}
                      className="flex items-center justify-between py-1.5 border-b border-[#141414]/6 text-xs"
                    >
                      <span className="font-semibold text-[#141414]">Age {row.age}</span>
                      <span className="text-[#141414]/60">
                        {row.divisor.toFixed(1)}{' '}
                        <span className="text-[#141414]/40">({row.pct}%)</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 03: Model Scope & Technical Limitations (No filter tabs — clean 2-column split) */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            03. Self-Critique &amp; Technical Limitations
          </h3>
          <p className="text-sm text-[#141414]/60">
            Every forecasting model trades complexity for clarity. Account for these remaining omitted tax rules and structural assumptions before making real-world decisions.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#141414]/8">
            <div className="p-6 sm:p-8 space-y-5">
              <div className="pb-3 border-b border-[#141414]/8">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#C2410C]">
                  Tax Complexities Not Modeled
                </div>
                <p className="text-xs text-[#141414]/55 mt-1">
                  Specialized tax rules and payroll taxes excluded from annual tax totals.
                </p>
              </div>
              <div className="space-y-5">
                {TAX_LIMITATIONS.map((item, idx) => (
                  <div key={item.title} className="space-y-1">
                    <h4 className="text-[13px] font-bold text-[#141414]">
                      <span className="text-[#141414]/35 font-mono mr-2 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {item.title}
                    </h4>
                    <p className="text-[13px] text-[#141414]/65 leading-relaxed pl-6">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5">
              <div className="pb-3 border-b border-[#141414]/8">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#141414]/60">
                  Structural &amp; Behavioral Assumptions
                </div>
                <p className="text-xs text-[#141414]/55 mt-1">
                  Market, demographic, and account-type simplifications inherent in a deterministic model.
                </p>
              </div>
              <div className="space-y-5">
                {STRUCTURAL_LIMITATIONS.map((item, idx) => (
                  <div key={item.title} className="space-y-1">
                    <h4 className="text-[13px] font-bold text-[#141414]">
                      <span className="text-[#141414]/35 font-mono mr-2 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {item.title}
                    </h4>
                    <p className="text-[13px] text-[#141414]/65 leading-relaxed pl-6">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 04: Legal Disclaimer & Indemnification */}
      <section className="pt-8 border-t border-[#141414]/10 space-y-6">
        <div className="bg-red-50/70 rounded-2xl border border-red-200/80 p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3 text-red-800">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <h3 className="text-lg font-bold tracking-tight">
              04. Legal Disclaimer &amp; Indemnification
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 text-[13px] text-red-950/75 leading-relaxed">
            <div className="space-y-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-red-800">
                Not Financial Advice
              </h4>
              <p>
                This tool is provided &ldquo;AS IS&rdquo; for educational and illustrative purposes only. Calculations rely on simplified assumptions and should not be used as the sole basis for any financial, tax, or legal decisions. The creator is not a financial advisor, CPA, or attorney.
              </p>
            </div>

            <div className="space-y-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-red-800">
                No Warranties
              </h4>
              <p>
                There are no warranties, expressed or implied, regarding the accuracy, completeness, or reliability of the results provided by this simulation. Future market performance, tax laws, and inflation rates are unpredictable; actual outcomes will vary, potentially significantly.
              </p>
            </div>

            <div className="space-y-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-red-800">
                Indemnification
              </h4>
              <p>
                By using this tool, you agree to indemnify, defend, and hold harmless the creator, developers, and hosting services from any and all claims, losses, liabilities, or damages (including legal fees) arising from your use of or reliance on this simulation. You assume full and sole responsibility for your financial decisions and outcomes.
              </p>
            </div>

            <div className="space-y-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-red-800">
                Professional Consultation
              </h4>
              <p>
                Tax laws are complex, highly individual, and subject to frequent legislative change. Always consult a qualified tax professional, CPA, or Certified Financial Planner (CFP) before making major retirement, tax, deferred compensation, or estate planning decisions.
              </p>
            </div>
          </div>
        </div>

        {/* Cross-Navigation Footer */}
        <div className="bg-white rounded-2xl border border-[#141414]/8 px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-semibold text-[#141414]">
              Want strategy context behind these mechanics?
            </h4>
            <p className="text-xs text-[#141414]/60 leading-relaxed mt-0.5">
              Review the interactive account comparison, cash-flow routing guide, and 401(k), Early Retirement Bridge, and Roth planning playbooks in Education.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('education')}
            className="text-xs font-semibold text-[#141414]/75 hover:text-[#141414] underline underline-offset-4 transition-colors shrink-0 self-start sm:self-center cursor-pointer whitespace-nowrap"
          >
            Read Planning Guide
          </button>
        </div>
      </section>
    </div>
  );
};
