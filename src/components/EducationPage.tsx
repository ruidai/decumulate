import React, { useState, useMemo } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { SimulationParams, SimulationResult } from '../types';
import { LTCG_BRACKETS, STANDARD_DEDUCTION } from '../constants';
import { getIrs401kLimits } from '../lib/simulation';

interface EducationPageProps {
  params: SimulationParams;
  results: SimulationResult;
  onNavigateTab: (tab: 'dashboard' | 'inputs' | 'legacy' | 'methodology') => void;
}

type FlowMode = 'surplus' | 'drawdown';
type PlaybookId = 'stacking' | 'bridge' | 'roth' | 'nqdc';

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

const ACCOUNT_BUCKETS = [
  {
    name: 'Brokerage',
    subtitle: 'Taxable investment account',
    accent: '#4F46E5',
    contribution: 'After-tax dollars',
    growthDrag: 'Annual dividend tax; price return = total return minus dividend yield',
    withdrawalTax: '0% / 15% / 20% LTCG on gains only (cost basis is tax-free)',
    earlyPenalty: 'None at any age',
    rmd: 'None',
    estate: 'Full step-up in basis (prior gains tax-free to heirs)',
  },
  {
    name: 'Traditional 401(k) / IRA',
    subtitle: 'Pre-tax retirement account',
    accent: '#141414',
    contribution: 'Pre-tax (lowers today’s taxable pay)',
    growthDrag: 'None (tax-deferred growth)',
    withdrawalTax: 'Ordinary income (10%–37% brackets)',
    earlyPenalty: '10% penalty before age 59½',
    rmd: 'Mandatory starting age 73',
    estate: '10-year heir liquidation at heir’s ordinary rates',
  },
  {
    name: 'Roth 401(k) / IRA',
    subtitle: 'Tax-free retirement account',
    accent: '#C2410C',
    contribution: 'After-tax (Mega Backdoor or Roth conversions)',
    growthDrag: 'None (100% tax-free compounding)',
    withdrawalTax: '0% tax-free',
    earlyPenalty: 'Modeled penalty-free as liquidity bridge',
    rmd: 'None during lifetime',
    estate: 'Tax-free to heirs with 10 years of tax-free growth',
  },
  {
    name: 'NQDC (Optional)',
    subtitle: 'Employer-sponsored executive plan (IRC 409A)',
    accent: '#0F766E',
    contribution: 'Pre-tax W-2 deferral (no IRS 402(g) cap)',
    growthDrag: 'None (compounds at full market return)',
    withdrawalTax: '100% ordinary income on principal AND growth',
    earlyPenalty: 'None before age 59½',
    rmd: 'Fixed election schedule (Lump Sum, 5-yr, or 10-yr)',
    estate: 'Income in Respect of a Decedent (IRD); no step-up',
  },
] as const;

export const EducationPage: React.FC<EducationPageProps> = ({
  params,
  results,
  onNavigateTab,
}) => {
  const [flowMode, setFlowMode] = useState<FlowMode>('surplus');
  const [activePlaybook, setActivePlaybook] = useState<PlaybookId>('stacking');

  const irsLimits = useMemo(
    () => getIrs401kLimits(params.currentAge, 1, params.filingStatus),
    [params.currentAge, params.filingStatus]
  );

  const ltcg = LTCG_BRACKETS[params.filingStatus];
  const stdDed = STANDARD_DEDUCTION[params.filingStatus];
  const realReturnPct = ((params.marketGrowthRate - params.inflationRate) * 100).toFixed(1);
  const enabledNqdcCount = params.nqdcPlans.filter((p) => p.enabled !== false).length;
  const firstRetirementYear = results.years.find((y) => y.age === params.retirementAge);

  const playbooks: Record<
    PlaybookId,
    {
      label: string;
      title: string;
      summary: string;
      whenItWins: string[];
      watchOutFor: string[];
      howModeled: string;
      liveNote: string;
    }
  > = {
    stacking: {
      label: '401(k) & Mega Backdoor',
      title: 'Building Tax-Advantaged Wealth While Working',
      summary:
        'Using both pre-tax 401(k) deferrals and (if your employer allows) after-tax Mega Backdoor Roth contributions moves more of your paycheck out of taxable accounts into tax-sheltered compounding.',
      whenItWins: [
        'Checking "Max IRS" automatically tracks annual inflation increases plus age 50+ ($8,000) and age 60–63 ($11,250) catch-ups.',
        'Mega Backdoor Roth fills remaining employer plan room after your regular 401(k)—with no income limits.',
        'Married Filing Jointly doubles per-person limits assuming two working spouses participate.',
      ],
      watchOutFor: [
        'Mega Backdoor Roth only invests actual leftover cash after taxes and spending.',
        'Employer matching contributions reduce your real-world Mega Backdoor room dollar-for-dollar.',
        'Age 50+ and 60–63 catch-up limits sit on top of the total plan cap, so they never shrink Mega Backdoor room.',
      ],
      howModeled:
        'Decumulate grows both your contributions and official IRS caps each working year with inflation.',
      liveNote: `For ${params.filingStatus} at age ${params.currentAge}: 2026 401(k) cap is ${formatCurrency(irsLimits.maxElectiveDeferral)} and total plan cap is ${formatCurrency(irsLimits.total415c)}.`,
    },
    bridge: {
      label: 'Early Retirement Bridge',
      title: 'Living on Your Portfolio Before Age 59½',
      summary:
        'Tapping Traditional 401(k) or IRA accounts before age 59½ normally adds a 10% federal penalty on top of income tax. Retiring early depends on bridging those years with Brokerage and Roth savings.',
      whenItWins: [
        'Keeping "Avoid Early Penalty" ON draws Brokerage first, then Roth, before touching Traditional prior to 59½.',
        'Low ordinary income in early retirement unlocks the 0% capital gains bracket on brokerage sales.',
        'Only the profit portion of each brokerage sale is taxed—your original cost basis comes out tax-free.',
      ],
      watchOutFor: [
        'Part-time wages or Roth conversions fill lower tax brackets first and shrink your 0% capital gains room.',
        'Running out of Brokerage and Roth before age 59½ forces penalized Traditional withdrawals (marked in red on the chart).',
        'Large one-time expenses (college, home purchase) during bridge years can temporarily spike capital gains tax.',
      ],
      howModeled:
        'During deficit years, Decumulate withdraws the exact amount needed to cover both spending and the tax generated by the withdrawal.',
      liveNote:
        params.retirementAge < 60
          ? `Retiring at age ${params.retirementAge} gives you ${60 - params.retirementAge} pre-59½ bridge years (${params.avoidEarlyPenalty ? 'penalty avoidance ON' : 'penalty avoidance OFF'}).`
          : `Retiring at age ${params.retirementAge} avoids pre-59½ early-withdrawal penalties altogether.`,
    },
    roth: {
      label: 'Gap Year & Roth',
      title: 'Optional Low-Income Windows & Roth Conversions',
      summary:
        'Moving money from Traditional to Roth lets you pay a smaller tax rate today in exchange for tax-free growth, lower age-73 Required Minimum Distributions (RMDs), and a cleaner inheritance.',
      whenItWins: [
        'Your conversion tax rate today (e.g., 12%–22%) is lower than your expected RMD bracket after age 73 or your heirs’ bracket.',
        'You have enough Brokerage cash to pay conversion taxes without triggering high capital gains rates.',
        'A large Traditional balance would otherwise force RMDs far above what you actually need to spend.',
      ],
      watchOutFor: [
        'Converting at a higher tax bracket today than you would pay later permanently reduces net wealth.',
        'Taking an unpaid gap year gives up peak salary and savings—the lost growth can outweigh tax savings.',
        'Conversions count toward MAGI and can trigger Medicare IRMAA surcharges starting 2 years later (from age 63 onward).',
      ],
      howModeled:
        'Turn on Gap Year & Roth Strategy in the sidebar to test custom ages and conversion targets, then check Legacy to compare rates.',
      liveNote: params.enableGapYear
        ? `Currently ON (ages ${params.gapYearStartAge}–${params.gapYearStartAge + params.gapYearDuration - 1}, converting ${formatCurrency(params.annualRothConversion)}/yr in today’s dollars).`
        : 'Currently OFF—toggle it on in the sidebar whenever you want to compare conversion scenarios.',
    },
    nqdc: {
      label: 'NQDC (Optional)',
      title: 'Executive Deferred Compensation — For Eligible Employer Plans',
      summary:
        'Available only at companies offering a Nonqualified Deferred Compensation plan. Lets eligible high earners defer salary pre-tax beyond 401(k) limits and receive payouts later without a 10% early penalty.',
      whenItWins: [
        'Deferring pay out of peak brackets (32%–37%) and receiving payouts in lower retirement brackets (12%–24%).',
        'Spreading payouts across 5- or 10-year schedules to avoid bracket cliffs and Medicare IRMAA spikes.',
        'Creating penalty-free income between early retirement and age 59½.',
      ],
      watchOutFor: [
        '100% of NQDC growth is taxed as ordinary income—never lower capital gains rates.',
        'Overlapping payouts in one year can push capital gains into 15%–20% and trigger 3.8% NIIT or IRMAA.',
        'Funds remain an unsecured employer promise (subject to company bankruptcy risk) and get no step-up in basis at death.',
      ],
      howModeled:
        'Add or toggle individual NQDC elections under Advanced Options to compare each deferral against investing in a taxable brokerage.',
      liveNote:
        enabledNqdcCount > 0
          ? `Your plan currently models ${enabledNqdcCount} active NQDC ${enabledNqdcCount === 1 ? 'election' : 'elections'}.`
          : 'No NQDC elections configured (optional—only relevant if your employer offers one).',
    },
  };

  const currentPlaybook = playbooks[activePlaybook];

  const surplusSteps = [
    {
      step: '1',
      title: 'Pre-Tax 401(k) Deferrals',
      color: '#141414',
      detail:
        'During working years, Traditional 401(k) deferrals (up to indexed IRS limits, plus any optional employer NQDC elections) are deducted pre-tax from W-2 wages before federal ordinary income tax is calculated.',
    },
    {
      step: '2',
      title: 'Federal Taxes & Annual Spending',
      color: '#6366F1',
      detail:
        'Ordinary income tax, dividend tax, and inflation-adjusted spending (plus any planned one-time expenses) are paid from after-tax cash flow.',
    },
    {
      step: '3',
      title: 'Mega Backdoor Roth (Working Years)',
      color: '#F27D26',
      detail:
        'Positive cash surplus first funds your after-tax Mega Backdoor Roth target, up to remaining IRS 415(c) plan space for your filing status.',
    },
    {
      step: '4',
      title: 'Taxable Brokerage Reinvestment',
      color: '#0D9488',
      detail:
        'Every remaining dollar of surplus—along with after-tax reinvested dividends—flows into your Brokerage account and increases your cost basis dollar-for-dollar.',
    },
  ];

  const drawdownSteps = params.avoidEarlyPenalty
    ? [
        {
          step: '1',
          title: 'Taxable Brokerage (Exact LTCG Gross-Up)',
          color: '#6366F1',
          detail:
            'Always tapped first. Decumulate calculates the exact gross sale needed so proceeds cover both your cash deficit and the resulting 0%/15%/20% capital gains tax—reducing cost basis proportionally.',
        },
        {
          step: '2',
          title: 'Roth Accounts (Before Age 59½) · Traditional (Age 59½+)',
          color: '#F27D26',
          detail:
            'With "Avoid Early Penalty" ON, Roth is drawn second before age 59½ to bypass the 10% federal penalty. Starting at age 59½, Traditional moves ahead of Roth so tax-free Roth keeps compounding.',
        },
        {
          step: '3',
          title: 'Traditional Accounts (Before Age 59½) · Roth (Age 59½+)',
          color: '#141414',
          detail:
            'Drawn last if prior buckets are exhausted. Traditional withdrawals solve for exact ordinary tax (plus 10% penalty if under 59½) so net after-tax proceeds match your exact cash gap.',
        },
      ]
    : [
        {
          step: '1',
          title: 'Taxable Brokerage (Exact LTCG Gross-Up)',
          color: '#6366F1',
          detail:
            'Always tapped first. Decumulate solves for the exact sale amount needed to cover both the spending deficit and any capital gains tax on the realized gain portion.',
        },
        {
          step: '2',
          title: 'Traditional 401(k) / IRA (Exact Ordinary Gross-Up)',
          color: '#141414',
          detail:
            'With "Avoid Early Penalty" OFF, Traditional is tapped second at all ages. Withdrawals are grossed up for exact ordinary income tax—plus a 10% penalty if taken before age 59½.',
        },
        {
          step: '3',
          title: 'Roth 401(k) / IRA',
          color: '#F27D26',
          detail:
            'Preserved until last so tax-free compounding continues as long as possible. Every dollar withdrawn covers a full dollar of spending with zero tax impact.',
        },
      ];

  const activeSteps = flowMode === 'surplus' ? surplusSteps : drawdownSteps;

  return (
    <div className="space-y-12 pb-20 max-w-6xl">
      {/* Editorial Header & Live Plan Context */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <p className="text-xs font-semibold text-[#141414]/45 tracking-wide">
              Financial Planning Reference · Tax-Aware Forecasting
            </p>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-[#141414] [text-wrap:balance]">
              How your accounts, cash flows, and tax brackets work together
            </h2>
            <p className="text-base text-[#141414]/65 leading-relaxed">
              Long-term wealth depends on how wages, spending, market returns, inflation, and federal tax rules interact across decades. Use this guide to understand every lever in Decumulate—from 401(k) and taxable investing to early-retirement drawdowns, optional Roth conversions, and estate transfer.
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

        {/* Live Context Bar (Unboxed Metadata) */}
        <div className="pt-4 border-t border-[#141414]/10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#141414]/55 tabular-nums">
          <span>
            Active profile: <strong className="text-[#141414] font-semibold">{params.filingStatus === 'MFJ' ? 'Married Filing Jointly' : 'Single'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Horizon: <strong className="text-[#141414] font-semibold">Age {params.currentAge} → 100</strong> (Retire {params.retirementAge})
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Real return: <strong className="text-[#141414] font-semibold">{realReturnPct}%</strong> ({(params.marketGrowthRate * 100).toFixed(1)}% nominal)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            2026 401(k) / 415(c): <strong className="text-[#141414] font-semibold">{formatCurrency(irsLimits.maxElectiveDeferral)} / {formatCurrency(irsLimits.total415c)}</strong>
          </span>
          {firstRetirementYear && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Projected at age {params.retirementAge}: <strong className="text-[#141414] font-semibold">{formatCurrency(firstRetirementYear.totalBalance)}</strong>
              </span>
            </>
          )}
        </div>
      </section>

      {/* Section 1: The Four Account Buckets Matrix */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            01. Core account types &amp; tax treatment
          </h3>
          <p className="text-sm text-[#141414]/60 max-w-3xl">
            Every account in Decumulate earns the exact same pre-tax total return ({(params.marketGrowthRate * 100).toFixed(1)}%/yr). The difference in lifetime wealth comes from when taxes are paid, which bracket applies, and how distributions interact.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="border-b border-[#141414]/8 bg-[#F5F5F4]/60">
                  <th className="py-3.5 px-5 text-xs font-semibold text-[#141414]/60 w-[20%]">Account</th>
                  <th className="py-3.5 px-4 text-xs font-semibold text-[#141414]/60 w-[16%]">Contributions</th>
                  <th className="py-3.5 px-4 text-xs font-semibold text-[#141414]/60 w-[16%]">Annual Drag</th>
                  <th className="py-3.5 px-4 text-xs font-semibold text-[#141414]/60 w-[18%]">Withdrawal Tax</th>
                  <th className="py-3.5 px-4 text-xs font-semibold text-[#141414]/60 w-[14%]">Before 59½</th>
                  <th className="py-3.5 px-5 text-xs font-semibold text-[#141414]/60 w-[16%]">RMDs &amp; Legacy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141414]/6 text-[13px] leading-snug">
                {ACCOUNT_BUCKETS.map((bucket) => (
                  <tr key={bucket.name} className="hover:bg-[#F5F5F4]/40 transition-colors align-top">
                    <td className="py-4 px-5">
                      <div className="font-semibold" style={{ color: bucket.accent }}>
                        {bucket.name}
                      </div>
                      <div className="text-[11px] text-[#141414]/50 mt-0.5">{bucket.subtitle}</div>
                    </td>
                    <td className="py-4 px-4 text-[#141414]/70">{bucket.contribution}</td>
                    <td className="py-4 px-4 text-[#141414]/70">{bucket.growthDrag}</td>
                    <td className="py-4 px-4 text-[#141414]/80 font-medium">{bucket.withdrawalTax}</td>
                    <td className="py-4 px-4 text-[#141414]/70">{bucket.earlyPenalty}</td>
                    <td className="py-4 px-5 text-[#141414]/70">
                      <div>{bucket.rmd}</div>
                      <div className="text-[11px] text-[#141414]/50 mt-1">{bucket.estate}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 2: Interactive Cash Flow & Drawdown Engine */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-xl font-bold tracking-tight text-[#141414]">
              02. Annual cash-flow order
            </h3>
            <p className="text-sm text-[#141414]/60 max-w-2xl">
              Each year, Decumulate reconciles wages, Social Security, RMDs, dividends, and financial events against spending and taxes—then routes surpluses or funds gaps automatically.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Cash flow direction"
            className="inline-flex items-center gap-1 p-1 bg-white border border-[#141414]/10 rounded-xl shrink-0 self-start sm:self-end"
          >
            <button
              type="button"
              role="tab"
              aria-selected={flowMode === 'surplus'}
              onClick={() => setFlowMode('surplus')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                flowMode === 'surplus'
                  ? 'bg-[#141414] text-white'
                  : 'text-[#141414]/60 hover:text-[#141414]'
              }`}
            >
              Surplus (Saving)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={flowMode === 'drawdown'}
              onClick={() => setFlowMode('drawdown')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                flowMode === 'drawdown'
                  ? 'bg-[#141414] text-white'
                  : 'text-[#141414]/60 hover:text-[#141414]'
              }`}
            >
              Shortfall (Funding Gap)
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 p-6 md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-5 mb-6 border-b border-[#141414]/8">
            <div className="text-sm font-semibold text-[#141414]">
              {flowMode === 'surplus'
                ? 'When annual inflows exceed spending + taxes'
                : `When spending + taxes exceed annual inflows (Avoid Early Penalty: ${params.avoidEarlyPenalty ? 'ON' : 'OFF'})`}
            </div>
            <div className="text-xs text-[#141414]/50">
              {flowMode === 'surplus'
                ? enabledNqdcCount > 0
                  ? '401(k) & NQDC → Mega Backdoor → Brokerage'
                  : '401(k) → Mega Backdoor → Brokerage'
                : params.avoidEarlyPenalty
                ? 'Under 59½: Brokerage → Roth → Traditional · 59½+: Brokerage → Traditional → Roth'
                : 'All ages: Brokerage → Traditional → Roth'}
            </div>
          </div>

          <div className={`grid grid-cols-1 ${activeSteps.length === 4 ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-6`}>
            {activeSteps.map((item) => (
              <div key={item.step} className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-6 h-6 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums"
                    style={{ backgroundColor: item.color }}
                  >
                    {item.step}
                  </span>
                  <h4 className="text-sm font-semibold text-[#141414] leading-snug">
                    {item.title}
                  </h4>
                </div>
                <p className="text-[13px] text-[#141414]/65 leading-relaxed">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Interactive Planning Playbooks */}
      <section className="space-y-5">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            03. Strategy playbooks &amp; trade-offs
          </h3>
          <p className="text-sm text-[#141414]/60 max-w-3xl">
            Explore key planning scenarios Decumulate is built to evaluate—starting with everyday retirement accounts and extending to specialized options—including when each lever builds wealth and where common pitfalls hide.
          </p>
        </div>

        {/* Playbook Selector */}
        <div
          role="tablist"
          aria-label="Financial planning playbooks"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-white border border-[#141414]/10 rounded-xl w-fit max-w-full"
        >
          {(Object.keys(playbooks) as PlaybookId[]).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activePlaybook === id}
              onClick={() => setActivePlaybook(id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activePlaybook === id
                  ? id === 'nqdc'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-[#141414] text-white'
                  : 'text-[#141414]/60 hover:text-[#141414]'
              }`}
            >
              {playbooks[id].label}
            </button>
          ))}
        </div>

        {/* Playbook Content Surface */}
        <div className="bg-white rounded-2xl border border-[#141414]/8 p-6 md:p-8 space-y-6">
          <div className="space-y-2 max-w-3xl">
            <h4 className="text-lg md:text-xl font-bold tracking-tight text-[#141414]">
              {currentPlaybook.title}
            </h4>
            <p className="text-sm text-[#141414]/65 leading-relaxed">
              {currentPlaybook.summary}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-6 border-t border-[#141414]/8">
            <div className="space-y-3">
              <div className="text-xs font-semibold text-emerald-700">
                When it works in your favor
              </div>
              <ul className="space-y-3 text-[13px] text-[#141414]/70 leading-relaxed">
                {currentPlaybook.whenItWins.map((point, idx) => (
                  <li key={idx} className="flex gap-3">
                    <span className="text-xs font-bold text-emerald-700 tabular-nums shrink-0 mt-0.5">
                      0{idx + 1}.
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-semibold text-amber-700">
                Trade-offs &amp; pitfalls to watch
              </div>
              <ul className="space-y-3 text-[13px] text-[#141414]/70 leading-relaxed">
                {currentPlaybook.watchOutFor.map((point, idx) => (
                  <li key={idx} className="flex gap-3">
                    <span className="text-xs font-bold text-amber-700 tabular-nums shrink-0 mt-0.5">
                      0{idx + 1}.
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-[#141414]/8 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <div className="text-xs font-semibold text-[#141414]">
                In your current simulation
              </div>
              <p className="text-xs text-[#141414]/65 leading-relaxed">
                {currentPlaybook.liveNote} {currentPlaybook.howModeled}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateTab('legacy')}
                className="text-xs font-semibold text-[#141414]/65 hover:text-[#141414] underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap"
              >
                Check Legacy Impact
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('dashboard')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F5F5F4] hover:bg-[#141414]/10 text-[#141414] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Inspect Charts
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: How Federal Taxes Stack */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            04. How federal taxes stack each year
          </h3>
          <p className="text-sm text-[#141414]/60 max-w-3xl">
            Capital gains and qualified dividends do not sit in their own separate silo—they stack directly on top of your taxable ordinary income. Understanding this stack explains why a Roth conversion, RMD, or extra ordinary income can change the tax rate on a brokerage sale in the same year.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 p-6 md:p-8 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#141414]">
                Layer 1 · Ordinary Income (Base)
              </div>
              <p className="text-[13px] text-[#141414]/65 leading-relaxed">
                W-2 salary (net of pre-tax deferrals), Traditional withdrawals, RMDs, Roth conversions, taxable Social Security (up to 85%), ordinary dividends, and any optional NQDC payouts.
              </p>
              <div className="pt-2 text-xs text-[#141414]/55 tabular-nums">
                2026 {params.filingStatus} standard deduction: <strong className="text-[#141414]">{formatCurrency(stdDed)}</strong> (indexed with inflation)
              </div>
            </div>

            <div className="space-y-2 lg:border-l lg:border-[#141414]/8 lg:pl-6">
              <div className="text-xs font-semibold text-[#4F46E5]">
                Layer 2 · LTCG &amp; Qualified Dividends (Stacked on Top)
              </div>
              <p className="text-[13px] text-[#141414]/65 leading-relaxed">
                Realized brokerage gains and qualified dividends start filling brackets where taxable ordinary income ends—taxed at 0%, 15%, or 20%, plus a 3.8% NIIT surtax if MAGI exceeds {params.filingStatus === 'MFJ' ? '$250k' : '$200k'} (fixed by law, never inflation-adjusted).
              </p>
              <div className="pt-2 text-xs text-[#141414]/55 tabular-nums">
                2026 {params.filingStatus} 0% ceiling: <strong className="text-[#141414]">{formatCurrency(ltcg[1].threshold)}</strong> · 20% starts at <strong className="text-[#141414]">{formatCurrency(ltcg[2].threshold)}</strong>
              </div>
            </div>

            <div className="space-y-2 lg:border-l lg:border-[#141414]/8 lg:pl-6">
              <div className="text-xs font-semibold text-red-600">
                Layer 3 · Early Withdrawal Penalty (Conditional)
              </div>
              <p className="text-[13px] text-[#141414]/65 leading-relaxed">
                A flat 10% federal penalty applies strictly to Traditional 401(k)/IRA withdrawals before age 59½. Brokerage sales, Roth draws, and IRC 409A NQDC payouts are exempt.
              </p>
              <div className="pt-2 text-xs text-[#141414]/55">
                Controlled by the <strong className="text-[#141414]">Avoid Early Penalty</strong> option in Advanced Options.
              </div>
            </div>
          </div>

          {/* Visual Tax Stack Bar */}
          <div className="pt-5 border-t border-[#141414]/8 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#141414]/50">
              <span>Bottom of stack ($0)</span>
              <span>Stacked taxable income flow →</span>
            </div>
            <div className="h-9 w-full rounded-xl overflow-hidden flex text-[11px] font-semibold">
              <div className="bg-[#141414]/10 text-[#141414]/75 flex items-center justify-center px-3 w-[16%] truncate">
                Std. Ded.
              </div>
              <div className="bg-[#141414] text-white flex items-center justify-center px-3 w-[44%] truncate">
                Ordinary Income (10%–37%)
              </div>
              <div className="bg-[#6366F1] text-white flex items-center justify-center px-3 w-[28%] truncate">
                LTCG &amp; Qual. Div (0% / 15% / 20%)
              </div>
              <div className="bg-[#F27D26]/20 text-[#9A3412] flex items-center justify-center px-3 w-[12%] truncate">
                Roth (0%)
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 5: Plain-English Glossary */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-xl font-bold tracking-tight text-[#141414]">
            05. Plain-English glossary
          </h3>
          <p className="text-sm text-[#141414]/60">
            Quick, jargon-free definitions of the six terms that drive most retirement tax surprises.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 divide-[#141414]/8">
          {[
            {
              term: 'Cost Basis',
              meaning:
                'What you originally paid for your brokerage investments (plus reinvested dividends). When you sell, you only pay capital gains tax on profit above your cost basis.',
            },
            {
              term: 'Marginal vs. Effective Rate',
              meaning:
                'Marginal is the tax rate on your next dollar earned; effective is your average rate across all income. Moving into a higher bracket never raises taxes on your lower dollars.',
            },
            {
              term: 'Required Minimum Distribution (RMD)',
              meaning:
                'Mandatory annual withdrawals from Traditional 401(k)/IRA accounts starting at age 73 so the IRS can finally collect taxes on pre-tax savings.',
            },
            {
              term: 'Roth Conversion',
              meaning:
                'Voluntarily moving money from Traditional to Roth and paying ordinary income tax now so future growth and withdrawals stay tax-free.',
            },
            {
              term: 'Step-Up in Basis',
              meaning:
                'When heirs inherit a taxable brokerage account, its cost basis resets to market value at death—wiping out capital gains tax on your lifetime profit.',
            },
            {
              term: 'Medicare IRMAA',
              meaning:
                'Extra monthly Medicare Part B & D premiums at age 65+ if your income 2 years prior exceeded CMS thresholds ($218k MFJ / $109k Single in 2026).',
            },
          ].map((item, idx) => (
            <div
              key={item.term}
              className={[
                'p-5 space-y-1.5',
                idx >= 3 ? 'md:border-t md:border-[#141414]/8' : '',
                idx % 3 !== 0 ? 'md:border-l md:border-[#141414]/8' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <h4 className="text-xs font-bold text-[#141414]">{item.term}</h4>
              <p className="text-[12.5px] text-[#141414]/65 leading-relaxed">{item.meaning}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 5: Core Forecasting Principles & Privacy */}
      <section className="pt-8 border-t border-[#141414]/10 space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-[#141414]">
              1. Optimize lifetime wealth, not single-year taxes
            </h4>
            <p className="text-[13px] text-[#141414]/65 leading-relaxed">
              Paying slightly more tax in one year can leave you wealthier if it keeps capital compounding longer, avoids a 10% early penalty, or prevents a steeper bracket spike later. Always compare total net worth and purchasing power across multiple ages.
            </p>
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-[#141414]">
              2. Judge long horizons in today’s dollars
            </h4>
            <p className="text-[13px] text-[#141414]/65 leading-relaxed">
              At {(params.inflationRate * 100).toFixed(1)}% annual inflation, nominal balances at age 85 or 100 look much larger than their real buying power. Pin key years on the Dashboard to inspect the inflation-adjusted Purchasing Power beneath Total Assets.
            </p>
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-[#141414]">
              3. Stress-test transitions &amp; one-time events
            </h4>
            <p className="text-[13px] text-[#141414]/65 leading-relaxed">
              Click any age on the chart to pin it or add major expenses and inflows (college, real estate, windfalls). Check the Annual Tax Obligation and Gap Funded breakdown to spot bracket cliffs early.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#141414]/8 px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <ShieldCheck className="w-5 h-5 text-[#141414]/60 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <h4 className="text-sm font-semibold text-[#141414]">Local-first privacy</h4>
              <p className="text-xs text-[#141414]/60 leading-relaxed mt-0.5">
                Every calculation runs exclusively in your browser—your balances and assumptions are never sent to a server. Your scenario is encoded in your browser URL so you can bookmark or share it directly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('methodology')}
            className="text-xs font-semibold text-[#141414]/70 hover:text-[#141414] underline underline-offset-4 transition-colors shrink-0 self-start sm:self-center cursor-pointer whitespace-nowrap"
          >
            Read Full Methodology
          </button>
        </div>
      </section>
    </div>
  );
};
