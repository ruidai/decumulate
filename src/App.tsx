import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, 
  AreaChart, Area, BarChart, Bar, ReferenceLine, ReferenceArea,
  PieChart, Pie, Cell, ReferenceDot
} from 'recharts';
import { 
  Calculator, Info, TrendingUp, ShieldAlert, Wallet, Calendar, 
  ChevronRight, HelpCircle, ArrowRight, DollarSign, 
  Users, Briefcase, GraduationCap, ChevronLeft, MousePointer2,
  History, Layers, Heart, Key, ShieldCheck,
  Plus, Trash2, Zap, ArrowDownToLine, X, Sliders, LayoutDashboard
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

import { SimulationParams, SimulationResult, YearData, OneTimeEvent, NqdcElection, NqdcDistributionSchedule } from './types';
import { DEFAULT_PARAMS, TAX_BRACKETS, STANDARD_DEDUCTION } from './constants';
import { runSimulation, calculateTax, getIrs401kLimits } from './lib/simulation';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const formatCurrency = (value: number) => 
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);

const TooltipPortal = ({ content, targetRect }: { content: string, targetRect: DOMRect }) => {
  return createPortal(
    <div 
      className="fixed z-[9999] px-3 py-2 bg-[#141414] text-white text-[10px] rounded-lg shadow-2xl pointer-events-none transform -translate-x-1/2 -translate-y-full mb-2 w-60 text-center leading-snug border border-white/10"
      style={{ 
        left: targetRect.left + targetRect.width / 2, 
        top: targetRect.top - 4
      }}
    >
      {content}
    </div>,
    document.body
  );
};

const formatAxisCurrency = (v: number) => {
  if (v === 0) return '$0';
  if (Math.abs(v) >= 1_000_000) return `$${+(v / 1_000_000).toFixed(1)}M`;
  return `$${Math.round(v / 1_000)}k`;
};

const AppTooltip = ({ content, children, className }: { content: string, children: React.ReactNode, className?: string }) => {
  const [show, setShow] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const handleEnter = () => {
    if (ref.current) {
      setRect(ref.current.getBoundingClientRect());
      setShow(true);
    }
  };

  return (
    <div 
      ref={ref}
      onMouseEnter={handleEnter}
      onMouseLeave={() => setShow(false)}
      className={cn("inline-flex items-center", className)}
    >
      {children}
      {show && rect && <TooltipPortal content={content} targetRect={rect} />}
    </div>
  );
};

const NumericInput = ({ 
  value, 
  onChange, 
  label, 
  tooltip, 
  prefix = "$",
  indicatorColor,
  indicatorStyle = "solid",
  disabled = false,
  headerAction,
  className = "" 
}: { 
  value: number, 
  onChange: (val: number) => void, 
  label?: React.ReactNode, 
  tooltip?: string,
  prefix?: string,
  indicatorColor?: string,
  indicatorStyle?: "solid" | "hollow",
  disabled?: boolean,
  headerAction?: React.ReactNode,
  className?: string
}) => {
  const [inputValue, setInputValue] = useState("");
  const [isFocused, setIsFocused] = useState(false);

  // Synchronize local string with prop only when not focused
  useEffect(() => {
    if (!isFocused) {
      setInputValue(new Intl.NumberFormat('en-US').format(value));
    }
  }, [value, isFocused]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const rawValue = e.target.value;
    
    // Update local string immediately so cursor doesn't jump
    setInputValue(rawValue);

    // Parse numeric value for the parent state
    const numericString = rawValue.replace(/,/g, '');
    const parsed = parseFloat(numericString);
    
    if (!isNaN(parsed)) {
      onChange(parsed);
    } else if (numericString === "" || numericString === "$") {
      onChange(0);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    // Cleanup formatting on blur
    setInputValue(new Intl.NumberFormat('en-US').format(value));
  };

  const handleFocus = () => {
    setIsFocused(true);
  };

  return (
    <div className={className}>
      {label && (
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {indicatorColor && (
              <div 
                className={cn(
                  "w-2.5 h-2.5 rounded-full shrink-0",
                  indicatorStyle === "hollow" ? "bg-transparent border-2 border-dotted" : ""
                )}
                style={{ 
                  backgroundColor: indicatorStyle === "solid" ? indicatorColor : undefined,
                  borderColor: indicatorColor
                }}
              />
            )}
            <label className="block text-xs font-medium">{label}</label>
            {tooltip && (
              <AppTooltip content={tooltip}>
                <Info className="w-3 h-3 text-[#141414]/30 cursor-help shrink-0" />
              </AppTooltip>
            )}
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </div>
      )}
      <div className="relative group">
        {prefix && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#141414]/30 font-medium pointer-events-none group-focus-within:text-[#141414]">
            {prefix}
          </span>
        )}
        <input 
          type="text" 
          value={inputValue}
          disabled={disabled}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onChange={handleInputChange}
          className={cn(
            "w-full bg-[#F5F5F4] border-none rounded-lg py-2 text-sm tabular-nums focus:ring-2 focus:ring-[#141414] transition-all",
            prefix ? "pl-6 pr-3" : "px-3",
            disabled && "opacity-65 cursor-not-allowed text-[#141414]/60"
          )}
          placeholder="0"
        />
      </div>
    </div>
  );
};

const getGapFundingSources = (data: YearData, avoidEarlyPenalty: boolean) => {
  const ordered = avoidEarlyPenalty && data.age < 59.5
    ? [
        { key: 'brokerage', label: 'Brokerage', amount: data.withdrawnFromBrokerage, color: '#6366F1' },
        { key: 'roth', label: 'Roth', amount: data.withdrawnFromRoth, color: '#F27D26' },
        { key: 'traditional', label: 'Traditional', amount: data.withdrawnFromTraditional, color: '#141414' },
      ]
    : [
        { key: 'brokerage', label: 'Brokerage', amount: data.withdrawnFromBrokerage, color: '#6366F1' },
        { key: 'traditional', label: 'Traditional', amount: data.withdrawnFromTraditional, color: '#141414' },
        { key: 'roth', label: 'Roth', amount: data.withdrawnFromRoth, color: '#F27D26' },
      ];
  return ordered.filter((s) => Math.round(s.amount) > 0);
};

const MobileDetailSection = ({ data, enableNqdc, avoidEarlyPenalty }: { data: YearData | null; enableNqdc: boolean; avoidEarlyPenalty: boolean }) => {
  const totalInflow = data
    ? data.income +
      data.rmdAmount +
      (data.nqdcDistribution || 0) +
      data.withdrawnFromTraditional +
      data.ssIncome +
      data.qualifiedDividends +
      data.ordinaryDividends +
      (data.events?.filter((e: any) => e.type === 'inflow').reduce((acc: number, e: any) => acc + Math.abs(e.amount), 0) || 0)
    : 0;
  const totalNet = data ? totalInflow - data.spending - data.taxPaid : 0;
  const liquidSurplus = data
    ? totalNet - (data.traditional401kContribution || 0) - (data.nqdcContribution || 0)
    : 0;
  const showNqdc = enableNqdc || (data && data.nqdcBalance > 0);

  return (
    <div className="mt-2 pt-2 border-t border-[#141414]/5 h-[180px] shrink-0 overflow-y-auto scrollbar-thin flex flex-col">
      {data ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40">Age {data.age}</span>
              <span className="text-xs font-bold text-[#141414] tabular-nums">{data.year}</span>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40">Total Assets</span>
              <p className="text-xs font-bold text-[#F27D26] tabular-nums">{formatCurrency(data.totalBalance)}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="p-1.5 bg-[#141414]/5 rounded-lg overflow-hidden flex flex-col">
              <div className="flex items-center gap-1 mb-0.5">
                <div className="w-1.5 h-1.5 rounded-full bg-[#141414]" />
                <p className="text-[8px] text-[#141414]/60 font-bold uppercase tracking-wider">Traditional</p>
              </div>
              <p className="text-[11px] font-bold text-[#141414] truncate tabular-nums">{formatCurrency(data.traditionalBalance)}</p>
            </div>
            <div className="p-1.5 bg-[#F27D26]/5 rounded-lg overflow-hidden flex flex-col">
              <div className="flex items-center gap-1 mb-0.5">
                <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26]" />
                <p className="text-[8px] text-[#F27D26]/80 font-bold uppercase tracking-wider">Roth</p>
              </div>
              <p className="text-[11px] font-bold text-[#F27D26] truncate tabular-nums">{formatCurrency(data.rothBalance)}</p>
            </div>
            <div className="p-1.5 bg-[#6366F1]/5 rounded-lg overflow-hidden flex flex-col">
              <div className="flex items-center gap-1 mb-0.5">
                <div className="w-1.5 h-1.5 rounded-full bg-[#6366F1]" />
                <p className="text-[8px] text-[#6366F1]/80 font-bold uppercase tracking-wider">Brokerage</p>
              </div>
              <p className="text-[11px] font-bold text-[#6366F1] truncate tabular-nums">{formatCurrency(data.brokerageBalance)}</p>
            </div>
            {showNqdc && (
              <div className="p-1.5 bg-[#0D9488]/5 rounded-lg overflow-hidden flex flex-col border border-[#0D9488]/15">
                <div className="flex items-center gap-1 mb-0.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#0D9488]" />
                  <p className="text-[8px] text-[#0D9488] font-bold uppercase tracking-wider">NQDC</p>
                </div>
                <p className="text-[11px] font-bold text-[#0D9488] truncate tabular-nums">{formatCurrency(data.nqdcBalance || 0)}</p>
              </div>
            )}
            <div className={cn("p-1.5 bg-emerald-50 rounded-lg overflow-hidden flex flex-col border border-emerald-100", showNqdc && "col-span-2")}>
              <div className="flex items-center gap-1 mb-0.5">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                <p className="text-[8px] text-emerald-700 font-bold uppercase tracking-wider">Purchasing Power</p>
              </div>
              <p className="text-[11px] font-bold text-emerald-700 truncate tabular-nums">{(data.purchasingPower * 100).toFixed(0)}% of Today</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-[#141414]/5 text-[11px]">
            <div className="flex justify-between items-center">
              <span className="text-[#141414]/50">Income</span>
              <span className="font-bold text-[#141414] tabular-nums">{formatCurrency(totalInflow)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-[#141414]/50">Spending</span>
              <span className="font-bold text-[#F27D26] tabular-nums">{formatCurrency(data.spending)}</span>
            </div>
            {data.nqdcDistribution > 0 && (
              <div className="flex justify-between items-center col-span-2 text-[#0D9488]">
                <span className="font-medium">NQDC Payout (Ordinary)</span>
                <span className="font-bold tabular-nums">{formatCurrency(data.nqdcDistribution)}</span>
              </div>
            )}
            <div className="flex flex-col gap-0.5 col-span-2">
              <div className="flex justify-between items-center">
                <span className="text-[#141414]/50">Taxes & Penalties</span>
                <span className="font-bold text-red-500 tabular-nums">{formatCurrency(data.taxPaid)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 pl-1.5 opacity-80 text-[9px] font-medium text-[#141414]/60 tabular-nums">
                <span>Ordinary: {formatCurrency(data.ordinaryTaxPaid)}</span>
                {data.capitalGainsTaxPaid > 0 && <span>CapGains: {formatCurrency(data.capitalGainsTaxPaid)}</span>}
                {data.earlyWithdrawalPenalty > 0 && (
                  <span className="font-bold text-red-500 flex items-center gap-0.5">
                    <ShieldAlert className="w-2 h-2" />
                    Penalty: {formatCurrency(data.earlyWithdrawalPenalty)}
                  </span>
                )}
              </div>
            </div>
            <div className="flex justify-between items-center col-span-2 py-0.5 bg-[#141414]/3 px-1 rounded">
              <span className="text-[#141414]/50 font-bold">Annual Cash Flow Net</span>
              <span className={`font-bold tabular-nums ${totalNet >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                {formatCurrency(totalNet)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-[#141414]/40 italic">Effective Rate</span>
              <span className="font-bold text-[#141414]/70 tabular-nums">{data.effectiveRate.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-[#141414]/40 italic">Marginal Rate</span>
              <span className="font-bold text-[#141414]/70 tabular-nums">{data.marginalRate.toFixed(0)}%</span>
            </div>
          </div>

          {data.events && data.events.length > 0 && (
            <div className="pt-1.5 border-t border-[#141414]/5 space-y-1">
              <p className="text-[9px] font-bold text-[#141414]/40 uppercase tracking-widest mb-0.5">Yearly Events</p>
              {data.events.map(e => (
                <div key={e.id} className="flex justify-between items-center p-1 bg-[#141414]/5 rounded text-[10px]">
                  <div className="flex items-center gap-1">
                    {e.type === 'expense' ? <ArrowDownToLine className="w-2.5 h-2.5 text-red-500" /> : <Zap className="w-2.5 h-2.5 text-green-600" />}
                    <span className="font-bold truncate max-w-[120px]">{e.name}</span>
                  </div>
                  <span className={cn("font-bold tabular-nums", e.amount < 0 ? "text-red-500" : "text-green-600")}>
                    {formatCurrency(Math.abs(e.amount))}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-1.5 border-t border-[#141414]/5 space-y-0.5 text-[9px]">
            {data.traditional401kContribution > 0 && (
              <div className="flex justify-between items-center text-[#141414]/50">
                <span>Trad. 401k Contribution</span>
                <span className="font-bold tabular-nums">{formatCurrency(data.traditional401kContribution)}</span>
              </div>
            )}
            {data.nqdcContribution > 0 && (
              <div className="flex justify-between items-center text-[#0D9488]">
                <span>NQDC Deferral (Pre-Tax)</span>
                <span className="font-bold tabular-nums">{formatCurrency(data.nqdcContribution)}</span>
              </div>
            )}
            {data.megaRothContribution > 0 && (
              <div className="flex justify-between items-center text-[#F27D26]/70">
                <span>Mega Backdoor Roth</span>
                <span className="font-bold tabular-nums">{formatCurrency(data.megaRothContribution)}</span>
              </div>
            )}
            {(() => {
              const brokerageSurplus = Math.max(0, liquidSurplus - (data.megaRothContribution || 0));
              const fundingSources = getGapFundingSources(data, avoidEarlyPenalty);
              const totalFunded = fundingSources.reduce((acc, s) => acc + s.amount, 0);
              const hasWithdrawals = fundingSources.length > 0;

              return (
                <>
                  {brokerageSurplus > 0 && !hasWithdrawals && (
                    <div className="flex justify-between items-center text-[#6366F1]/70">
                      <span>Brokerage Investment</span>
                      <span className="font-bold tabular-nums">{formatCurrency(brokerageSurplus)}</span>
                    </div>
                  )}
                  {hasWithdrawals && (
                    <div className="space-y-1 pt-1">
                      <div className="flex justify-between items-center text-[10px] font-bold text-[#141414]">
                        <span>Gap Funded</span>
                        <span className="tabular-nums">{formatCurrency(totalFunded)}</span>
                      </div>
                      {fundingSources.map((source, idx) => (
                        <div
                          key={source.key}
                          className="flex justify-between items-center text-[10px]"
                          style={{ color: source.color }}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full text-[8px] font-bold text-white flex items-center justify-center shrink-0 tabular-nums"
                              style={{ backgroundColor: source.color }}
                            >
                              {idx + 1}
                            </span>
                            <span className="font-medium truncate">{source.label}</span>
                          </div>
                          <span className="font-bold tabular-nums shrink-0">{formatCurrency(source.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      ) : (
        <div className="h-full flex items-center justify-center bg-[#141414]/3 rounded-xl border border-dashed border-[#141414]/10 p-3">
          <div className="text-center py-4">
            <MousePointer2 className="w-4 h-4 text-[#141414]/20 mx-auto mb-1 animate-bounce" />
            <p className="text-xs font-bold text-[#141414]/60">Tap or drag on chart</p>
            <p className="text-[10px] text-[#141414]/40 mt-0.5 leading-normal">to inspect yearly decumulation details</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  const [params, setParams] = useState<SimulationParams>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const initialParams: SimulationParams = { ...DEFAULT_PARAMS, nqdcPlans: [], events: [] };
    
    (Object.keys(DEFAULT_PARAMS) as Array<keyof typeof DEFAULT_PARAMS>).forEach((key) => {
      if (key === 'nqdcPlans') return;
      const val = urlParams.get(key);
      if (val !== null) {
        const defaultValue = DEFAULT_PARAMS[key];
        if (typeof defaultValue === 'number') {
          const parsed = parseFloat(val);
          if (!isNaN(parsed) && Number.isFinite(parsed)) {
            (initialParams as any)[key] = parsed;
          }
        } else if (typeof defaultValue === 'boolean') {
          (initialParams as any)[key] = val === 'true';
        } else if (key === 'filingStatus') {
          if (val === 'MFJ' || val === 'Single') {
            initialParams.filingStatus = val;
          }
        } else {
          (initialParams as any)[key] = val;
        }
      }
    });

    const isValidSchedule = (s: unknown): s is NqdcDistributionSchedule =>
      s === 'lump_sum' || s === '5_year' || s === '10_year';

    const nqdcPlansParam = urlParams.get('nqdcPlans');
    if (nqdcPlansParam !== null) {
      let parsedPlans: unknown = null;
      try {
        parsedPlans = JSON.parse(nqdcPlansParam);
      } catch {
        try {
          parsedPlans = JSON.parse(decodeURIComponent(nqdcPlansParam));
        } catch {
          parsedPlans = null;
        }
      }
      if (Array.isArray(parsedPlans)) {
        initialParams.nqdcPlans = parsedPlans
          .filter((item): item is Record<string, any> => item !== null && typeof item === 'object')
          .map((item, idx) => {
            const contrib = typeof item.contribution === 'number' && Number.isFinite(item.contribution) ? Math.max(0, item.contribution) : 0;
            const contribAge = typeof item.contributionAge === 'number' && Number.isFinite(item.contributionAge)
              ? Math.max(initialParams.currentAge, Math.min(94, Math.round(item.contributionAge)))
              : initialParams.currentAge;
            const minVest = Math.max(initialParams.currentAge + 5, contribAge + 1);
            const vestAge = typeof item.vestingAge === 'number' && Number.isFinite(item.vestingAge)
              ? Math.max(minVest, Math.min(100, Math.round(item.vestingAge)))
              : minVest;
            return {
              id: typeof item.id === 'string' && item.id.trim() ? item.id : `nqdc-${idx}-${Date.now()}`,
              enabled: item.enabled !== false,
              contribution: contrib,
              contributionAge: contribAge,
              vestingAge: vestAge,
              distributionSchedule: isValidSchedule(item.distributionSchedule) ? item.distributionSchedule : '5_year',
            };
          });
      }
    } else if (urlParams.get('enableNqdc') === 'true') {
      // Backwards-compatible migration for legacy single-NQDC URLs
      const legacyContribution = parseFloat(urlParams.get('nqdcContribution') || '100000');
      const legacyContribAge = parseFloat(urlParams.get('nqdcContributionAge') || String(initialParams.currentAge));
      const legacyVestingAge = parseFloat(urlParams.get('nqdcVestingAge') || String(initialParams.currentAge + 5));
      const legacySchedule = urlParams.get('nqdcDistributionSchedule');
      const contribAge = Number.isFinite(legacyContribAge)
        ? Math.max(initialParams.currentAge, Math.min(94, Math.round(legacyContribAge)))
        : initialParams.currentAge;
      const minVest = Math.max(initialParams.currentAge + 5, contribAge + 1);
      const vestAge = Number.isFinite(legacyVestingAge)
        ? Math.max(minVest, Math.min(100, Math.round(legacyVestingAge)))
        : minVest;
      initialParams.nqdcPlans = [
        {
          id: 'nqdc-legacy-1',
          enabled: true,
          contribution: Number.isFinite(legacyContribution) ? Math.max(0, legacyContribution) : 100000,
          contributionAge: contribAge,
          vestingAge: vestAge,
          distributionSchedule: isValidSchedule(legacySchedule) ? legacySchedule : '5_year',
        },
      ];
    }

    const eventsParam = urlParams.get('events');
    if (eventsParam !== null) {
      try {
        const parsedEvents = JSON.parse(eventsParam);
        if (Array.isArray(parsedEvents)) {
          initialParams.events = parsedEvents;
        }
      } catch {
        try {
          const parsedEvents = JSON.parse(decodeURIComponent(eventsParam));
          if (Array.isArray(parsedEvents)) {
            initialParams.events = parsedEvents;
          }
        } catch {
          initialParams.events = [];
        }
      }
    }
    
    return initialParams;
  });

  const [activeTab, setActiveTab] = useState<'dashboard' | 'inputs' | 'education' | 'methodology' | 'legacy'>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const tab = urlParams.get('tab');
    if (tab === 'dashboard' || tab === 'inputs' || tab === 'education' || tab === 'methodology' || tab === 'legacy') return tab as any;
    
    return 'dashboard';
  });

  const [legacyAge, setLegacyAge] = useState<number>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const val = urlParams.get('legacyAge');
    if (val !== null) {
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed)) return Math.min(100, Math.max(1, parsed));
    }
    return 100;
  });

  const [heirBaseIncome, setHeirBaseIncome] = useState<number>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const val = urlParams.get('heirBaseIncome');
    if (val !== null) {
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed)) return Math.min(500000, Math.max(0, parsed));
    }
    return 100000;
  });
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [hoveredData, setHoveredData] = useState<any>(null);
  const [lockedAge, setLockedAge] = useState<number | null>(null);
  const [editingEvent, setEditingEvent] = useState<{ age: number } | null>(null);
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);
  const [mobileAgeLimit, setMobileAgeLimit] = useState<number>(85);
  const [isChartsExpanded, setIsChartsExpanded] = useState<boolean>(false);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeTab]);

  const getXAxisTicks = (data: any[], isMobile: boolean) => {
    if (!data || data.length === 0) return undefined;
    const minAge = data[0].age;
    const maxAge = data[data.length - 1].age;
    const range = maxAge - minAge;
    
    // Heuristic for available pixel width
    const estimatedWidth = isMobile ? windowWidth - 80 : (windowWidth - 420);
    const pxPerYear = estimatedWidth / range;

    let step = 1;
    if (pxPerYear < 25) step = 5;
    if (pxPerYear < 8) step = 10;

    const ticks = [];
    for (let age = minAge; age <= maxAge; age++) {
      if ((age - minAge) % step === 0) {
        ticks.push(age);
      }
    }
    // Ensure end age is visible
    if (ticks[ticks.length - 1] !== maxAge && pxPerYear > 5) {
      ticks.push(maxAge);
    }
    return ticks;
  };

  const results = useMemo(() => runSimulation(params), [params]);

  const chartMaxAge = isChartsExpanded ? 100 : Math.max(85, params.currentAge + 1);

  const visibleYears = useMemo(() => {
    return results.years.filter(y => y.age <= chartMaxAge);
  }, [results.years, chartMaxAge]);

  const toggleChartsExpanded = () => {
    setIsChartsExpanded(prev => {
      const next = !prev;
      if (!next && lockedAge !== null && lockedAge > 85) {
        setLockedAge(null);
      }
      return next;
    });
  };

  const renderChartExpandButton = () => {
    if (params.currentAge >= 85) return null;
    const label = isChartsExpanded ? 'Collapse all charts to age 85' : 'Expand all charts to age 100';
    return (
      <AppTooltip content={label} className="flex items-stretch shrink-0">
        <button
          type="button"
          onClick={toggleChartsExpanded}
          aria-label={label}
          className={cn(
            "w-8 rounded-xl border transition-all flex flex-col items-center justify-center gap-1 cursor-pointer group",
            isChartsExpanded
              ? "bg-[#141414]/5 border-[#141414]/15 text-[#141414]/70 hover:bg-[#141414]/10 hover:text-[#141414]"
              : "bg-[#F5F5F4]/80 border-[#141414]/10 text-[#141414]/45 hover:bg-[#141414]/8 hover:text-[#141414]"
          )}
        >
          {isChartsExpanded ? (
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
          ) : (
            <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          )}
          <span className="text-[9px] font-bold tabular-nums leading-none opacity-70 group-hover:opacity-100">
            {isChartsExpanded ? '85' : '100'}
          </span>
        </button>
      </AppTooltip>
    );
  };

  const mobileYears = useMemo(() => {
    return results.years.filter(y => y.age <= mobileAgeLimit);
  }, [results.years, mobileAgeLimit]);

  const CustomXAxisTick = (props: any) => {
    const { x, y, payload } = props;
    const is85 = payload.value === 85 && mobileAgeLimit === 85;
    const is100 = payload.value === 100 && mobileAgeLimit === 100;
    const isInteractive = is85 || is100;
    
    return (
      <g 
        transform={`translate(${x},${y})`}
        onClick={(e) => {
          if (isInteractive) {
            e.stopPropagation();
            setMobileAgeLimit(is85 ? 100 : 85);
          }
        }}
        className={isInteractive ? "cursor-pointer" : ""}
        style={{ pointerEvents: 'all' }}
      >
        {isInteractive && (
          <rect 
            x={-24} 
            y={-2} 
            width={48} 
            height={20} 
            fill={is85 ? "rgba(242, 125, 38, 0.08)" : "rgba(99, 102, 241, 0.08)"} 
            stroke={is85 ? "rgba(242, 125, 38, 0.2)" : "rgba(99, 102, 241, 0.2)"}
            strokeWidth={1}
            rx={4}
            className="animate-pulse"
          />
        )}
        <text
          x={0}
          y={12}
          textAnchor="middle"
          fill={is85 ? "#F27D26" : is100 ? "#6366F1" : "#141414"}
          fontSize={isInteractive ? 11 : 10}
          fontWeight={isInteractive ? "bold" : "normal"}
        >
          {is85 ? "85 ➜" : is100 ? "100 ↩" : payload.value}
        </text>
      </g>
    );
  };

  const defaultYearData = useMemo(() => 
    results.years.find(y => y.age === params.currentAge) || results.years[0]
  , [results.years, params.currentAge]);

  // Sync hoveredData with lockedAge or fallback to default
  useEffect(() => {
    if (lockedAge !== null) {
      const data = results.years.find(y => y.age === lockedAge);
      if (data) setHoveredData(data);
    } else if (!hoveredData || !results.years.some(y => y.age === hoveredData.age)) {
      setHoveredData(defaultYearData);
    }
  }, [lockedAge, results.years, defaultYearData]);

  useEffect(() => {
    const urlParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (key === 'events' || key === 'nqdcPlans') {
        urlParams.set(key, JSON.stringify(value));
      } else if (typeof value === 'number') {
        const safeNum = Number.isFinite(value)
          ? value
          : (DEFAULT_PARAMS[key as keyof typeof DEFAULT_PARAMS] as number ?? 0);
        urlParams.set(key, String(safeNum));
      } else {
        urlParams.set(key, String(value));
      }
    });
    urlParams.set('legacyAge', String(legacyAge));
    urlParams.set('heirBaseIncome', String(heirBaseIncome));
    urlParams.set('tab', activeTab);
    const newUrl = `${window.location.pathname}?${urlParams.toString()}`;
    window.history.replaceState(null, '', newUrl);
  }, [params, activeTab, legacyAge, heirBaseIncome]);

  const EventModal = () => {
    if (!editingEvent) return null;
    const yearData = results.years.find(y => y.age === editingEvent.age);
    const existingEvents = params.events.filter(e => e.age === editingEvent.age);
    
    const [eventName, setEventName] = useState("");
    const [eventAmount, setEventAmount] = useState(100000);
    const [eventType, setEventType] = useState<'expense' | 'inflow'>('expense');

    const yearsDiff = editingEvent.age - params.currentAge;
    const inflationAdjusted = eventAmount / Math.pow(1 + params.inflationRate, yearsDiff);

    const handleAdd = () => {
      if (eventAmount <= 0) return;
      const newEvent: OneTimeEvent = {
        id: Math.random().toString(36).substr(2, 9),
        age: editingEvent.age,
        name: eventName || (eventType === 'expense' ? 'Large Expense' : 'Inflow'),
        amount: eventType === 'expense' ? -eventAmount : eventAmount,
        type: eventType
      };
      setParams(prev => ({ ...prev, events: [...prev.events, newEvent] }));
      setEditingEvent(null);
    };

    const handleRemove = (id: string) => {
      setParams(prev => ({ ...prev, events: prev.events.filter(e => e.id !== id) }));
    };

    return createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setEditingEvent(null)}
          className="absolute inset-0 bg-[#141414]/40 backdrop-blur-sm"
        />
        <motion.div 
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-[#141414]/10"
        >
          <div className="p-6 pb-4 border-b border-[#141414]/5 flex items-center justify-between">
            <div>
              <h3 className="text-xl font-bold tracking-tight">Financial Event</h3>
              <p className="text-sm text-[#141414]/50">Plan for Age {editingEvent.age} ({yearData?.year})</p>
            </div>
            <button 
              onClick={() => setEditingEvent(null)}
              className="p-2 hover:bg-[#141414]/5 rounded-xl transition-colors"
            >
              <X className="w-5 h-5 text-[#141414]/40" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            <div className="flex p-1 bg-[#141414]/5 rounded-xl gap-1">
              <button 
                onClick={() => setEventType('expense')}
                className={cn(
                  "flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2",
                  eventType === 'expense' ? "bg-white text-[#141414] shadow-sm" : "text-[#141414]/40 hover:text-[#141414]/60"
                )}
              >
                <ArrowDownToLine className="w-3.5 h-3.5" /> Expense
              </button>
              <button 
                onClick={() => setEventType('inflow')}
                className={cn(
                  "flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2",
                  eventType === 'inflow' ? "bg-white text-green-600 shadow-sm" : "text-[#141414]/40 hover:text-[#141414]/60"
                )}
              >
                <Zap className="w-3.5 h-3.5" /> Inflow
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-[#141414]/40 mb-1.5">Event Name (Optional)</label>
                <input 
                  type="text"
                  placeholder="e.g. World Cruise, Son's Wedding, Inheritance"
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  className="w-full bg-[#F5F5F4] border-none rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div className="space-y-1.5">
                <NumericInput 
                  label="Amount"
                  value={eventAmount}
                  onChange={setEventAmount}
                  className="w-full"
                />
                {yearsDiff > 0 && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#141414]/5 rounded-lg border border-[#141414]/5">
                    <Info className="w-3.5 h-3.5 text-[#141414]/40" />
                    <p className="text-[10px] font-medium text-[#141414]/50">
                      Equal to ~<span className="font-bold text-[#141414]">{formatCurrency(inflationAdjusted)}</span> in today's dollars (at {(params.inflationRate * 100).toFixed(1)}% inflation)
                    </p>
                  </div>
                )}
              </div>
            </div>

            {existingEvents.length > 0 && (
              <div className="space-y-2 pt-4 border-t border-[#141414]/5">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40">Active Events at this Age</p>
                {existingEvents.map(e => (
                  <div key={e.id} className="flex items-center justify-between p-3 bg-[#141414]/5 rounded-xl">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold">{e.name}</span>
                      <span className={cn("text-[10px] font-medium", e.amount < 0 ? "text-red-500" : "text-green-600")}>
                        {formatCurrency(Math.abs(e.amount))} {e.amount < 0 ? 'Expense' : 'Inflow'}
                      </span>
                    </div>
                    <button 
                      onClick={() => handleRemove(e.id)}
                      className="p-2 hover:bg-red-50 text-red-400 hover:text-red-500 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-6 pt-0">
            <button 
              onClick={handleAdd}
              className="w-full bg-[#141414] text-white py-3 rounded-xl font-bold text-sm shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Add Event
            </button>
          </div>
        </motion.div>
      </div>,
      document.body
    );
  };

  const firstPenaltyAge = useMemo(() => results.years.find(y => y.earlyWithdrawalPenalty > 0)?.age, [results]);

  const handleParamChange = (key: keyof SimulationParams, value: any) => {
    setParams(prev => {
      const newParams = { ...prev, [key]: value };
      
      // Helper to estimate FRA benefit (at age 67)
      const getFRABenefit = (income: number) => Math.min(48000, income * 0.35);
      
      // Helper to get age multiplier (FRA = 67)
      const getAgeMultiplier = (age: number) => {
        if (age === 67) return 1.0;
        if (age < 67) {
          // ~6.67% reduction per year for first 3 years, then ~5%
          const yearsEarly = 67 - age;
          const reduction = yearsEarly <= 3 ? yearsEarly * 0.0667 : (3 * 0.0667) + (yearsEarly - 3) * 0.05;
          return 1.0 - reduction;
        } else {
          // 8% increase per year
          return 1.0 + (age - 67) * 0.08;
        }
      };

      // Smart default for Social Security benefit when income or age changes
      if (key === 'currentIncome' || key === 'ssStartAge') {
        const income = key === 'currentIncome' ? value : prev.currentIncome;
        const age = key === 'ssStartAge' ? value : prev.ssStartAge;
        
        const fraBenefit = getFRABenefit(income);
        const multiplier = getAgeMultiplier(age);
        const estimatedBenefit = fraBenefit * multiplier;
        
        newParams.ssAnnualBenefit = Math.round(estimatedBenefit / 500) * 500;
      }

      // Smart proportional inflation rate adjustment when market scenario changes (Fisher Effect)
      if (key === 'marketGrowthRate') {
        const marketRate = parseFloat(value);
        if (!isNaN(marketRate)) {
          // Baseline: 7.0% nominal return -> 2.5% inflation. Slope ~0.22 based on long-term macro asset return correlation
          const propInflation = Math.min(0.06, Math.max(0.015, 0.025 + (marketRate - 0.07) * 0.22));
          newParams.inflationRate = Math.round(propInflation * 1000) / 1000;
        }
      }

      // Adjust 401(k) and Mega Backdoor defaults/caps when Filing Status switches between MFJ and Single
      if (key === 'filingStatus' && (value === 'MFJ' || value === 'Single') && value !== prev.filingStatus) {
        const prevLimits = getIrs401kLimits(prev.currentAge, 1, prev.filingStatus);
        const nextLimits = getIrs401kLimits(prev.currentAge, 1, value);

        if (!prev.maxOutTraditional401k) {
          if (
            prev.traditional401kContribution === prevLimits.maxElectiveDeferral ||
            prev.traditional401kContribution > nextLimits.maxElectiveDeferral
          ) {
            newParams.traditional401kContribution = nextLimits.maxElectiveDeferral;
          }
        }

        const prevBase401k = prev.maxOutTraditional401k
          ? prevLimits.base402g
          : Math.min(Math.max(0, prev.traditional401kContribution || 0), prevLimits.base402g);
        const prevMaxMega = Math.max(0, prevLimits.total415c - prevBase401k);

        const nextBase401k = newParams.maxOutTraditional401k
          ? nextLimits.base402g
          : Math.min(Math.max(0, newParams.traditional401kContribution || 0), nextLimits.base402g);
        const nextMaxMega = Math.max(0, nextLimits.total415c - nextBase401k);

        if (!prev.maxOutMegaBackdoorRoth) {
          if (
            prev.megaBackdoorRothAmount === prevMaxMega ||
            prev.megaBackdoorRothAmount > nextMaxMega
          ) {
            newParams.megaBackdoorRothAmount = nextMaxMega;
          }
        }
      }

      // Enforce NQDC timing invariants across all elections when currentAge changes
      if (key === 'currentAge' && typeof value === 'number' && !isNaN(value)) {
        newParams.nqdcPlans = prev.nqdcPlans.map((plan) => {
          const contribAge = isNaN(plan.contributionAge) || plan.contributionAge < value ? value : plan.contributionAge;
          const minVesting = Math.max(value + 5, contribAge + 1);
          const vestAge = isNaN(plan.vestingAge) || plan.vestingAge < minVesting ? minVesting : plan.vestingAge;
          return { ...plan, contributionAge: contribAge, vestingAge: vestAge };
        });
      }
      
      return newParams;
    });
  };

  const handleAddNqdcPlan = () => {
    setParams(prev => {
      const last = prev.nqdcPlans[prev.nqdcPlans.length - 1];
      const nextContribAge = last
        ? Math.min(94, Math.max(prev.currentAge, (isNaN(last.contributionAge) ? prev.currentAge : last.contributionAge) + 1))
        : prev.currentAge;
      const minVest = Math.max(prev.currentAge + 5, nextContribAge + 1);
      const nextVestAge = last
        ? Math.min(100, Math.max(minVest, isNaN(last.vestingAge) ? minVest : last.vestingAge))
        : Math.min(100, Math.max(minVest, prev.retirementAge));
      const newPlan: NqdcElection = {
        id: `nqdc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        enabled: true,
        contribution: last ? last.contribution : 100000,
        contributionAge: nextContribAge,
        vestingAge: nextVestAge,
        distributionSchedule: last ? last.distributionSchedule : '5_year',
      };
      return { ...prev, nqdcPlans: [...prev.nqdcPlans, newPlan] };
    });
  };

  const handleUpdateNqdcPlan = (id: string, updates: Partial<NqdcElection>) => {
    setParams(prev => ({
      ...prev,
      nqdcPlans: prev.nqdcPlans.map(plan => {
        if (plan.id !== id) return plan;
        const next = { ...plan, ...updates };
        if (updates.contributionAge !== undefined && !isNaN(updates.contributionAge)) {
          const minVest = Math.max(prev.currentAge + 5, updates.contributionAge + 1);
          if (isNaN(next.vestingAge) || next.vestingAge < minVest) {
            next.vestingAge = minVest;
          }
        }
        return next;
      }),
    }));
  };

  const handleRemoveNqdcPlan = (id: string) => {
    setParams(prev => ({
      ...prev,
      nqdcPlans: prev.nqdcPlans.filter(plan => plan.id !== id),
    }));
  };

  const currentCalendarYear = new Date().getFullYear();
  const enabledNqdcPlans = useMemo(
    () => params.nqdcPlans.filter(plan => plan.enabled !== false),
    [params.nqdcPlans]
  );
  const hasNqdc = enabledNqdcPlans.length > 0;

  // Merge overlapping or adjacent NQDC payout windows across all enabled elections for clean chart shading
  const nqdcPayoutRanges = useMemo(() => {
    const raw = enabledNqdcPlans
      .filter(plan => (plan.contribution || 0) > 0)
      .map(plan => {
        const effContrib = Math.max(params.currentAge, isNaN(plan.contributionAge) ? params.currentAge : plan.contributionAge);
        const minVest = Math.max(params.currentAge + 5, effContrib + 1);
        const effVest = Math.max(minVest, isNaN(plan.vestingAge) ? minVest : plan.vestingAge);
        const years = plan.distributionSchedule === 'lump_sum' ? 1 : plan.distributionSchedule === '10_year' ? 10 : 5;
        return { start: effVest, end: effVest + years - 1 };
      })
      .sort((a, b) => a.start - b.start);

    const merged: Array<{ start: number; end: number }> = [];
    for (const r of raw) {
      const last = merged[merged.length - 1];
      if (last && r.start <= last.end + 1) {
        last.end = Math.max(last.end, r.end);
      } else {
        merged.push({ ...r });
      }
    }
    return merged;
  }, [enabledNqdcPlans, params.currentAge]);

  const nqdcRequestedByAge = useMemo(() => {
    const totals = new Map<number, number>();
    for (const plan of enabledNqdcPlans) {
      const effContrib = Math.max(params.currentAge, isNaN(plan.contributionAge) ? params.currentAge : plan.contributionAge);
      const amt = Math.max(0, plan.contribution || 0);
      totals.set(effContrib, (totals.get(effContrib) || 0) + amt);
    }
    return totals;
  }, [enabledNqdcPlans, params.currentAge]);

  const currentYearIrsLimits = useMemo(
    () => getIrs401kLimits(params.currentAge, 1, params.filingStatus),
    [params.currentAge, params.filingStatus]
  );
  const currentYearBase401kUsed = params.maxOutTraditional401k
    ? currentYearIrsLimits.base402g
    : Math.min(Math.max(0, params.traditional401kContribution || 0), currentYearIrsLimits.base402g);
  const currentYearMaxMegaBackdoor = Math.max(0, currentYearIrsLimits.total415c - currentYearBase401kUsed);

  const getInputValue = (val: number) => (isNaN(val) ? '' : val);

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#F5F5F4] text-[#141414] font-sans flex flex-col md:flex-row">
      {/* Mobile Carousel - Only shown on mobile when activeTab is 'dashboard' */}
      <div className={cn("md:hidden bg-[#F5F5F4] border-b border-[#141414]/10 shadow-sm", activeTab === 'dashboard' ? "block" : "hidden")}>
        <div className="relative h-[63vh] min-h-[590px] max-h-[700px] overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={carouselIndex}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.2 }}
              className="h-full p-2.5 pb-9"
            >
              {carouselIndex === 0 && (
                <div className="bg-white p-3 rounded-2xl border border-[#141414]/5 shadow-sm h-full flex flex-col">
                  <div className="mb-1 flex items-center justify-between">
                    <div className="flex flex-col">
                      <h3 className="text-xs font-bold tracking-tight">Projected Asset Balances</h3>
                      <p className="text-[9px] text-[#141414]/50">Growth over time (Tap or drag chart to inspect)</p>
                    </div>
                    <button 
                      onClick={() => setMobileAgeLimit(mobileAgeLimit === 85 ? 100 : 85)}
                      className="px-2 py-0.5 bg-[#141414]/5 hover:bg-[#141414]/10 active:bg-[#141414]/15 rounded-full text-[9px] font-bold text-[#141414]/70 transition-all flex items-center gap-1 border border-[#141414]/5 shrink-0"
                    >
                      Age: <span className="text-[#F27D26] font-extrabold">{mobileAgeLimit === 85 ? "30-85" : "30-100"}</span>
                    </button>
                  </div>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <LineChart 
                        data={mobileYears}
                        onMouseMove={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onClick={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onTouchMove={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#14141410" />
                        <XAxis 
                          dataKey="age" 
                          type="number" 
                          domain={['dataMin', 'dataMax']} 
                          ticks={getXAxisTicks(mobileYears, true)}
                          axisLine={false} 
                          tickLine={false} 
                          tick={<CustomXAxisTick />}
                        />
                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10}} tickFormatter={(v) => `$${v/1000000}M`} />
                        {params.enableGapYear && (
                          <ReferenceArea 
                            {...({
                              x1: params.gapYearStartAge - 0.5,
                              x2: params.gapYearStartAge + params.gapYearDuration - 0.5,
                              stroke: "none",
                              fill: "#F27D26",
                              fillOpacity: 0.05
                            } as any)}
                          />
                        )}
                        {nqdcPayoutRanges.filter(r => r.start <= mobileAgeLimit).map((range) => (
                          <ReferenceArea
                            key={`mobile-bal-nqdc-${range.start}-${range.end}`}
                            {...({
                              x1: range.start - 0.5,
                              x2: Math.min(mobileAgeLimit, range.end + 0.5),
                              stroke: "none",
                              fill: "#0D9488",
                              fillOpacity: 0.08
                            } as any)}
                          />
                        ))}
                        <ReferenceLine x={73} stroke="#141414" strokeDasharray="3 3" opacity={0.3} label={{ value: 'RMD', position: 'insideTopLeft', fontSize: 8, fill: '#141414' }} />
                        <Line type="monotone" dataKey="traditionalBalance" stroke="#141414" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="rothBalance" stroke="#F27D26" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="brokerageBalance" stroke="#6366F1" strokeWidth={2} dot={false} />
                        {hasNqdc && (
                          <Line type="monotone" dataKey="nqdcBalance" stroke="#0D9488" strokeWidth={2} dot={false} />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  
                  {<MobileDetailSection data={hoveredData} enableNqdc={hasNqdc} avoidEarlyPenalty={params.avoidEarlyPenalty} />}
                </div>
              )}
              {carouselIndex === 1 && (
                <div className="grid grid-cols-2 gap-3 h-full">
                  <div className="bg-white p-3.5 rounded-2xl border border-[#141414]/5 shadow-sm flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 text-[#141414]/50 mb-1">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#F27D26]" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">Total RMD</span>
                    </div>
                    <div className="text-lg font-extrabold text-[#141414] tabular-nums">{formatCurrency(results.totalRmdPaid)}</div>
                  </div>
                  <div className="bg-white p-3.5 rounded-2xl border border-[#141414]/5 shadow-sm flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 text-[#141414]/50 mb-1">
                      <DollarSign className="w-3.5 h-3.5 text-red-500" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">Total Tax</span>
                    </div>
                    <div className="text-lg font-extrabold text-[#141414] tabular-nums">{formatCurrency(results.totalTaxPaid)}</div>
                  </div>
                  <div className="bg-white p-3.5 rounded-2xl border border-[#141414]/5 shadow-sm flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 text-[#141414]/50 mb-1">
                      <Wallet className="w-3.5 h-3.5 text-[#6366F1]" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">Final Bal</span>
                    </div>
                    <div className="text-lg font-extrabold text-[#141414] tabular-nums">{formatCurrency(results.finalBalance)}</div>
                  </div>
                  <div className="bg-white p-3.5 rounded-2xl border border-[#141414]/5 shadow-sm flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 text-[#141414]/50 mb-1">
                      <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">RMD Start</span>
                    </div>
                    <div className="text-lg font-extrabold text-[#141414] tabular-nums">Age 73</div>
                  </div>
                </div>
              )}
              {carouselIndex === 2 && (
                <div className="bg-white p-3 rounded-2xl border border-[#141414]/5 shadow-sm h-full flex flex-col">
                  <div className="mb-1 flex items-center justify-between">
                    <div className="flex flex-col">
                      <h3 className="text-xs font-bold tracking-tight">Annual Tax Obligation</h3>
                      <p className="text-[9px] text-[#141414]/50">Yearly tax paid (Tap chart to inspect)</p>
                    </div>
                    <button 
                      onClick={() => setMobileAgeLimit(mobileAgeLimit === 85 ? 100 : 85)}
                      className="px-2 py-0.5 bg-[#141414]/5 hover:bg-[#141414]/10 active:bg-[#141414]/15 rounded-full text-[9px] font-bold text-[#141414]/70 transition-all flex items-center gap-1 border border-[#141414]/5 shrink-0"
                    >
                      Age: <span className="text-[#F27D26] font-extrabold">{mobileAgeLimit === 85 ? "30-85" : "30-100"}</span>
                    </button>
                  </div>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart 
                        data={mobileYears}
                        onMouseMove={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onClick={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onTouchMove={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#14141410" />
                        <Tooltip 
                          cursor={{ fill: '#141414', fillOpacity: 0.04 }}
                          content={() => null}
                        />
                        <XAxis 
                          dataKey="age" 
                          type="number" 
                          domain={['dataMin', 'dataMax']} 
                          ticks={getXAxisTicks(mobileYears, true)}
                          axisLine={false} 
                          tickLine={false} 
                          tick={<CustomXAxisTick />}
                        />
                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10}} tickFormatter={(v) => `$${v/100}k`} />
                        {params.enableGapYear && (
                          <ReferenceArea 
                            {...({
                              x1: params.gapYearStartAge - 0.5,
                              x2: params.gapYearStartAge + params.gapYearDuration - 0.5,
                              stroke: "none",
                              fill: "#F27D26",
                              fillOpacity: 0.05
                            } as any)}
                          />
                        )}
                        {nqdcPayoutRanges.filter(r => r.start <= mobileAgeLimit).map((range) => (
                          <ReferenceArea
                            key={`mobile-tax-nqdc-${range.start}-${range.end}`}
                            {...({
                              x1: range.start - 0.5,
                              x2: Math.min(mobileAgeLimit, range.end + 0.5),
                              stroke: "none",
                              fill: "#0D9488",
                              fillOpacity: 0.08
                            } as any)}
                          />
                        ))}
                        <ReferenceLine x={73} stroke="#141414" strokeDasharray="3 3" opacity={0.3} label={{ value: 'RMD', position: 'insideTopLeft', fontSize: 8, fill: '#141414' }} />
                        <Bar dataKey="taxPaid" fill="#141414" radius={[2, 2, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  {<MobileDetailSection data={hoveredData} enableNqdc={hasNqdc} avoidEarlyPenalty={params.avoidEarlyPenalty} />}
                </div>
              )}
              {carouselIndex === 3 && (
                <div className="bg-white p-3 rounded-2xl border border-[#141414]/5 shadow-sm h-full flex flex-col">
                  <div className="mb-1 flex items-center justify-between">
                    <div className="flex flex-col">
                      <h3 className="text-xs font-bold tracking-tight">RMD Impact</h3>
                      <p className="text-[9px] text-[#141414]/50">Required distributions starting age 73</p>
                    </div>
                    <button 
                      onClick={() => setMobileAgeLimit(mobileAgeLimit === 85 ? 100 : 85)}
                      className="px-2 py-0.5 bg-[#141414]/5 hover:bg-[#141414]/10 active:bg-[#141414]/15 rounded-full text-[9px] font-bold text-[#141414]/70 transition-all flex items-center gap-1 border border-[#141414]/5 shrink-0"
                    >
                      Age: <span className="text-[#F27D26] font-extrabold">{mobileAgeLimit === 85 ? "70-85" : "70-100"}</span>
                    </button>
                  </div>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <LineChart 
                        data={mobileYears.filter(y => y.age >= 70)}
                        onMouseMove={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onClick={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onTouchMove={(e: any) => {
                          if (e && e.activeLabel) {
                            const dataPoint = mobileYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#14141410" />
                        <XAxis 
                          dataKey="age" 
                          axisLine={false} 
                          tickLine={false} 
                          tick={<CustomXAxisTick />}
                          ticks={getXAxisTicks(mobileYears.filter(y => y.age >= 70), true)}
                        />
                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10}} tickFormatter={(v) => `$${v/100}k`} />
                        <ReferenceLine x={73} stroke="#141414" strokeDasharray="3 3" opacity={0.3} label={{ value: 'RMD', position: 'insideTopLeft', fontSize: 8, fill: '#141414' }} />
                        <Line type="monotone" dataKey="rmdAmount" stroke="#F27D26" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {<MobileDetailSection data={hoveredData} enableNqdc={hasNqdc} avoidEarlyPenalty={params.avoidEarlyPenalty} />}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Carousel Controls */}
          <button 
            onClick={() => setCarouselIndex(prev => (prev === 0 ? 3 : prev - 1))}
            className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 bg-white/80 rounded-full flex items-center justify-center shadow-md z-10"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button 
            onClick={() => setCarouselIndex(prev => (prev === 3 ? 0 : prev + 1))}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 bg-white/80 rounded-full flex items-center justify-center shadow-md z-10"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {/* Dots */}
          <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-1.5">
            {[0, 1, 2, 3].map(i => (
              <button
                key={i}
                onClick={() => setCarouselIndex(i)}
                className={cn(
                  "w-1.5 h-1.5 rounded-full transition-all",
                  carouselIndex === i ? "bg-[#141414] w-3" : "bg-[#141414]/20"
                )}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Sidebar - Inputs */}
      <aside className={cn(
        "w-full md:w-80 md:h-full md:overflow-y-auto bg-white border-r border-[#141414]/10 p-6 pb-24 md:pb-6",
        activeTab === 'inputs' ? "block" : "hidden md:block"
      )}>
        <div className="hidden md:flex items-center gap-2.5 mb-8">
          <Calculator className="w-6 h-6 text-[#141414] shrink-0" />
          <div>
            <h1 className="text-xl font-bold tracking-tight leading-none">Decumulate</h1>
            <p className="text-[10px] font-medium text-[#141414]/45 mt-0.5">Financial Planning &amp; Forecasting</p>
          </div>
        </div>

        <div className="space-y-6">
          <section>
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#141414]/50 mb-4">Personal Info</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Current Age</label>
                <input 
                  type="number" 
                  value={getInputValue(params.currentAge)} 
                  onChange={(e) => handleParamChange('currentAge', parseInt(e.target.value))}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Retirement Age</label>
                <input 
                  type="number" 
                  value={getInputValue(params.retirementAge)} 
                  onChange={(e) => handleParamChange('retirementAge', parseInt(e.target.value))}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Filing Status</label>
                <select 
                  value={params.filingStatus} 
                  onChange={(e) => handleParamChange('filingStatus', e.target.value)}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="MFJ">Married Filing Jointly</option>
                  <option value="Single">Single</option>
                </select>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#141414]/50 mb-4">Balances & Income</h2>
            <div className="space-y-4">
              <NumericInput 
                value={params.currentBrokerageBalance}
                onChange={(val) => handleParamChange('currentBrokerageBalance', val)}
                label="Brokerage Balance"
                indicatorColor="#6366F1"
                tooltip="This represents your taxable investment account. Withdrawals from this account are subject to long-term capital gains tax based on your cost basis."
              />
              <NumericInput 
                value={params.currentBrokerageBasis}
                onChange={(val) => handleParamChange('currentBrokerageBasis', val)}
                label="Brokerage Cost Basis"
                tooltip="The total amount you invested into the brokerage account. Only the gains (balance minus basis) are taxed when you withdraw."
              />
              <NumericInput 
                value={params.currentTraditionalBalance}
                onChange={(val) => handleParamChange('currentTraditionalBalance', val)}
                label="Traditional 401k/IRA"
                indicatorColor="#141414"
              />
              <NumericInput 
                value={params.currentRothBalance}
                onChange={(val) => handleParamChange('currentRothBalance', val)}
                label="Roth 401k/IRA"
                indicatorColor="#F27D26"
              />
              <NumericInput 
                value={params.currentIncome}
                onChange={(val) => handleParamChange('currentIncome', val)}
                label="Current Annual Income"
                tooltip="Your gross annual W-2 wages, growing by the 'Annual Income Increase %' each working year until retirement (or adjusted during an optional gap-year window)."
              />
              <div>
                <label className="block text-xs font-medium mb-1">Annual Income Increase (%)</label>
                <input 
                  type="number" 
                  step="0.1"
                  value={getInputValue(params.incomeIncreaseRate * 100)} 
                  onChange={(e) => handleParamChange('incomeIncreaseRate', parseFloat(e.target.value) / 100)}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <NumericInput 
                value={params.annualSpending}
                onChange={(val) => handleParamChange('annualSpending', val)}
                label="Annual Spending (Today's $)"
              />
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-4">
              <AppTooltip content="Optional strategy module: model a temporary lower-income window and/or multi-year Traditional-to-Roth conversions to optimize lifetime tax brackets.">
                <h2 className="text-xs font-bold uppercase tracking-widest text-[#141414]/50 cursor-help border-b border-dotted border-[#141414]/15">Gap Year &amp; Roth Strategy</h2>
              </AppTooltip>
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={params.enableGapYear}
                  onChange={(e) => handleParamChange('enableGapYear', e.target.checked)}
                  className="w-4 h-4 rounded border-[#141414]/20 text-[#141414] focus:ring-[#141414]"
                />
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#141414]">Enable</span>
              </label>
            </div>
            <div className={cn("space-y-4 transition-opacity duration-200", !params.enableGapYear && "opacity-40 pointer-events-none")}>
              <div>
                <label className="block text-xs font-medium mb-1">Gap Year or Roth Conv. Start Age</label>
                <input 
                  type="number" 
                  value={getInputValue(params.gapYearStartAge)} 
                  onChange={(e) => handleParamChange('gapYearStartAge', parseInt(e.target.value))}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Duration (Years)</label>
                <input 
                  type="number" 
                  value={getInputValue(params.gapYearDuration)} 
                  onChange={(e) => handleParamChange('gapYearDuration', parseInt(e.target.value))}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <NumericInput 
                value={params.gapYearIncome}
                onChange={(val) => handleParamChange('gapYearIncome', val)}
                label="W-2 Income During Gap"
              />
              <NumericInput 
                value={params.annualRothConversion}
                onChange={(val) => handleParamChange('annualRothConversion', val)}
                label="Annual Roth Conversion"
              />
            </div>
          </section>

          <section>
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#141414]/50 mb-4">Social Security</h2>
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <AppTooltip content="Filing before Full Retirement Age (67) reduces benefits; filing after increases them by 8% per year up to age 70.">
                    <label className="block text-xs font-medium cursor-help border-b border-dotted border-[#141414]/10">SS Start Age</label>
                  </AppTooltip>
                </div>
                <input 
                  type="number" 
                  value={getInputValue(params.ssStartAge)} 
                  onChange={(e) => handleParamChange('ssStartAge', parseInt(e.target.value))}
                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <NumericInput 
                value={params.ssAnnualBenefit}
                onChange={(val) => handleParamChange('ssAnnualBenefit', val)}
                label="Annual Benefit (Today's $)"
                tooltip="Estimated as 35% of your current income (capped at $48k) at Full Retirement Age (67), then adjusted for your selected start age."
              />
              <p className="text-[9px] text-[#141414]/40 mt-1 italic">Smart default based on income and start age.</p>
            </div>
          </section>

          <section>
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#141414]/50 mb-4">Market & Inflation</h2>
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <AppTooltip content="Nominal annual investment return before inflation. Adjusting this automatically updates the expected inflation rate proportionally based on macro return correlations (Fisher Effect).">
                      <label className="block text-xs font-medium cursor-help border-b border-dotted border-[#141414]/10">Market Scenario</label>
                    </AppTooltip>
                  </div>
                  <span className={cn(
                    "text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full",
                    params.marketGrowthRate <= 0.05 ? "bg-slate-200 text-slate-700" :
                    params.marketGrowthRate <= 0.08 ? "bg-emerald-100 text-emerald-700" :
                    "bg-orange-100 text-orange-700"
                  )}>
                    {params.marketGrowthRate <= 0.05 ? "Conservative" :
                     params.marketGrowthRate <= 0.08 ? "Moderate" :
                     "High Growth"} ({(params.marketGrowthRate * 100).toFixed(1)}%)
                  </span>
                </div>
                <input 
                  type="range"
                  min="0.03"
                  max="0.10"
                  step="0.001"
                  value={params.marketGrowthRate}
                  onChange={(e) => handleParamChange('marketGrowthRate', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#141414]/10 rounded-lg appearance-none cursor-pointer accent-[#141414] mb-1"
                />
                <div className="flex justify-between text-[8px] font-bold text-[#141414]/30 uppercase tracking-tighter">
                  <span>3% Min</span>
                  <span>Moderate (7%)</span>
                  <span>10% Max</span>
                </div>
              </div>
              <div>
                <NumericInput 
                  value={params.inflationRate * 100}
                  onChange={(val) => handleParamChange('inflationRate', val / 100)}
                  label="Inflation Rate (%)"
                  prefix=""
                  indicatorColor="#141414"
                  indicatorStyle="hollow"
                  tooltip="Expected long-term annual Consumer Price Index (CPI) increase. Automatically adjusts proportionally when sliding the Market Scenario."
                />
                <p className="text-[9px] text-[#141414]/40 mt-1 italic">
                  Real return: <span className="font-bold text-[#141414]/70">{((params.marketGrowthRate - params.inflationRate) * 100).toFixed(1)}%</span> (Nominal {(params.marketGrowthRate * 100).toFixed(1)}% − Inflation {(params.inflationRate * 100).toFixed(1)}%)
                </p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#141414]/50 mb-4">Advanced Options</h2>
            <div className="space-y-4">
              <label className="flex items-start gap-3 cursor-pointer group">
                <div className="pt-0.5">
                  <input 
                    type="checkbox" 
                    checked={params.avoidEarlyPenalty}
                    onChange={(e) => handleParamChange('avoidEarlyPenalty', e.target.checked)}
                    className="w-4 h-4 rounded border-[#141414]/20 text-[#141414] focus:ring-[#141414]"
                  />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium group-hover:text-[#141414] transition-colors">Avoid 401k Early Penalty</span>
                    <AppTooltip content="If enabled, the engine will prioritize Roth withdrawals before Traditional ones if you are under 59.5, in order to avoid the 10% federal early withdrawal penalty.">
                      <HelpCircle className="w-3 h-3 text-[#141414]/30 cursor-help" />
                    </AppTooltip>
                  </div>
                  <p className="text-[9px] text-[#141414]/40 mt-0.5 leading-relaxed">Prioritizes Roth assets before Traditional ones when under age 59.5.</p>
                </div>
              </label>

              <NumericInput 
                value={params.qualifiedDividendRate * 100}
                onChange={(val) => handleParamChange('qualifiedDividendRate', val / 100)}
                label="Qualified Dividend Yield (%)"
                prefix=""
                tooltip="The portion of your brokerage investments that pays qualified dividends (taxed at LTCG rates). For a broad US market ETF like VTI, this is typically around 1.16%."
              />

              <NumericInput 
                value={params.ordinaryDividendRate * 100}
                onChange={(val) => handleParamChange('ordinaryDividendRate', val / 100)}
                label="Ordinary Dividend/Interest Yield (%)"
                prefix=""
                tooltip="The portion of your brokerage investments that pays ordinary dividends or interest (taxed at regular income rates). For a broad market fund, this is typically around 0.02%."
              />

              <div className="pt-2 border-t border-[#141414]/5 space-y-4">
                <div>
                  <NumericInput 
                    value={params.maxOutTraditional401k ? currentYearIrsLimits.maxElectiveDeferral : params.traditional401kContribution}
                    onChange={(val) => handleParamChange('traditional401kContribution', val)}
                    disabled={params.maxOutTraditional401k}
                    label="Annual Trad. 401k Contribution"
                    headerAction={
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={params.maxOutTraditional401k}
                          onChange={(e) => handleParamChange('maxOutTraditional401k', e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-[#141414]/25 text-[#141414] focus:ring-[#141414]"
                        />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#141414]/70 hover:text-[#141414] transition-colors">
                          Max IRS
                        </span>
                      </label>
                    }
                    tooltip="Annual pre-tax Traditional 401(k) deferral during working years. Both your contribution and the IRS 402(g) limit adjust annually by your inflation rate (IRS $500 COLA steps) and scale by filing status (Single: $24,500 in 2026, +$8,000 catch-up at 50+, +$11,250 at 60–63; MFJ: 2× household limit for two spouses — $49,000, +$16,000 at 50+, +$22,500 at 60–63; SECURE 2.0 requires Roth catch-ups for earners $150k+). Check 'Max IRS' to auto-track the full limit every year."
                  />
                  <p className="text-[10px] text-[#141414]/45 mt-1 leading-snug tabular-nums">
                    {params.maxOutTraditional401k
                      ? `Auto-maxed to ${formatCurrency(currentYearIrsLimits.maxElectiveDeferral)} (2026 ${params.filingStatus} limit${params.filingStatus === 'MFJ' ? ' · 2 spouses' : ''}${currentYearIrsLimits.catchUp > 0 ? ' incl. catch-up' : ''}) · grows with inflation & catch-ups`
                      : `Adjusted annually for inflation · 2026 ${params.filingStatus} cap: ${formatCurrency(currentYearIrsLimits.maxElectiveDeferral)}${params.filingStatus === 'MFJ' ? ` (2× ${formatCurrency(currentYearIrsLimits.perPersonMaxElectiveDeferral)})` : ''}${params.traditional401kContribution > currentYearIrsLimits.maxElectiveDeferral ? ' (capped at limit)' : ''}`}
                  </p>
                </div>

                <div>
                  <NumericInput 
                    value={params.maxOutMegaBackdoorRoth ? currentYearMaxMegaBackdoor : params.megaBackdoorRothAmount}
                    onChange={(val) => handleParamChange('megaBackdoorRothAmount', val)}
                    disabled={params.maxOutMegaBackdoorRoth}
                    label="Mega Backdoor Roth Amount"
                    headerAction={
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={params.maxOutMegaBackdoorRoth}
                          onChange={(e) => handleParamChange('maxOutMegaBackdoorRoth', e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-[#141414]/25 text-[#141414] focus:ring-[#141414]"
                        />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#141414]/70 hover:text-[#141414] transition-colors">
                          Max IRS
                        </span>
                      </label>
                    }
                    tooltip="After-tax Mega Backdoor Roth contribution funded from cash surplus during working years. Both your contribution and the IRS 415(c) total plan limit adjust annually by your inflation rate ($1,000 COLA steps) and scale by filing status (Single: $72,000 in 2026; MFJ: $144,000 for two spouses). Remaining room equals the 415(c) cap minus your base 402(g) deferral (age 50+/60–63 catch-ups sit above 415(c); assumes $0 employer match). Check 'Max IRS' to auto-fill all available 415(c) room each year."
                  />
                  <p className="text-[10px] text-[#141414]/45 mt-1 leading-snug tabular-nums">
                    {params.maxOutMegaBackdoorRoth
                      ? `Auto-maxed to ${formatCurrency(currentYearMaxMegaBackdoor)} (2026 ${params.filingStatus} 415(c) room${params.filingStatus === 'MFJ' ? ' · 2 spouses' : ''}) · grows with inflation`
                      : `Adjusted annually for inflation · 2026 ${params.filingStatus} 415(c) room: ${formatCurrency(currentYearMaxMegaBackdoor)}${params.filingStatus === 'MFJ' ? ` (2× ${formatCurrency(currentYearIrsLimits.perPersonTotal415c)} cap)` : ''}${params.megaBackdoorRothAmount > currentYearMaxMegaBackdoor ? ' (capped at limit)' : ''}`}
                  </p>
                </div>
              </div>

              {/* Nonqualified Deferred Compensation (NQDC) Plans */}
              <div className="pt-4 border-t border-[#141414]/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <AppTooltip content="Nonqualified Deferred Compensation (IRC Section 409A). Add one or more annual pre-tax W-2 deferral elections. Each election is tracked independently, compounds at market return, and is taxed 100% as ordinary income upon distribution (never capital gains), with no 10% early withdrawal penalty before age 59.5.">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#141414]/70 cursor-help border-b border-dotted border-[#141414]/20">
                        NQDC Plans (409A)
                      </span>
                    </AppTooltip>
                    {params.nqdcPlans.length > 0 && (
                      <span className="text-[10px] font-bold text-[#0D9488] tabular-nums">
                        ({enabledNqdcPlans.length === params.nqdcPlans.length
                          ? params.nqdcPlans.length
                          : `${enabledNqdcPlans.length}/${params.nqdcPlans.length}`})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddNqdcPlan}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D9488]/10 text-[#0D9488] hover:bg-[#0D9488] hover:text-white text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add Election
                  </button>
                </div>

                {params.nqdcPlans.length === 0 ? (
                  <p className="text-[11px] text-[#141414]/45 leading-relaxed bg-[#F5F5F4]/70 border border-dashed border-[#141414]/15 rounded-xl px-3 py-2.5">
                    No NQDC elections configured. Click <span className="font-semibold text-[#0D9488]">Add Election</span> to model one or more annual IRC 409A pre-tax deferrals across working years.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {params.nqdcPlans.map((plan, index) => {
                      const isEnabled = plan.enabled !== false;
                      const effContribAge = Math.max(
                        params.currentAge,
                        isNaN(plan.contributionAge) ? params.currentAge : plan.contributionAge
                      );
                      const minVestAge = Math.max(params.currentAge + 5, effContribAge + 1);
                      const effVestAge = Math.max(
                        minVestAge,
                        isNaN(plan.vestingAge) ? minVestAge : plan.vestingAge
                      );
                      const contribYearData = results.years.find(y => y.age === effContribAge);
                      const totalRequestedThisAge = nqdcRequestedByAge.get(effContribAge) || 0;
                      const isZeroW2 = isEnabled && (plan.contribution || 0) > 0 && contribYearData && contribYearData.nqdcContribution === 0;
                      const isCappedW2 =
                        isEnabled &&
                        (plan.contribution || 0) > 0 &&
                        contribYearData &&
                        contribYearData.nqdcContribution > 0 &&
                        contribYearData.nqdcContribution + 0.5 < totalRequestedThisAge;

                      return (
                        <div
                          key={plan.id}
                          className={cn(
                            "p-3 bg-white border rounded-xl space-y-3 transition-colors",
                            isEnabled ? "border-[#141414]/10" : "border-[#141414]/6 bg-[#F5F5F4]/40"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={cn(
                                  "w-2 h-2 rounded-full shrink-0 transition-colors",
                                  isEnabled ? "bg-[#0D9488]" : "bg-[#141414]/25"
                                )}
                              />
                              <span
                                className={cn(
                                  "text-[11px] font-bold truncate transition-colors",
                                  isEnabled ? "text-[#141414]" : "text-[#141414]/45"
                                )}
                              >
                                Election #{index + 1}
                              </span>
                              <span className="text-[10px] text-[#141414]/40 tabular-nums shrink-0">
                                · Age {effContribAge} → {effVestAge}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isEnabled}
                                aria-label={`${isEnabled ? 'Disable' : 'Enable'} NQDC Election ${index + 1}`}
                                title={isEnabled ? 'Disable election' : 'Enable election'}
                                onClick={() => handleUpdateNqdcPlan(plan.id, { enabled: !isEnabled })}
                                className={cn(
                                  "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]",
                                  isEnabled ? "bg-[#0D9488]" : "bg-[#141414]/20"
                                )}
                              >
                                <span
                                  className={cn(
                                    "inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform",
                                    isEnabled ? "translate-x-3.5" : "translate-x-0.5"
                                  )}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveNqdcPlan(plan.id)}
                                aria-label={`Remove NQDC Election ${index + 1}`}
                                title="Delete election"
                                className="p-1 rounded-md text-[#141414]/35 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className={cn("space-y-3 transition-opacity duration-200", !isEnabled && "opacity-40 pointer-events-none")}>
                            <NumericInput
                              value={plan.contribution}
                              onChange={(val) => handleUpdateNqdcPlan(plan.id, { contribution: val })}
                              label="Pre-Tax Deferral"
                              tooltip="Pre-tax deferral deducted from your W-2 salary in this election's contribution year (total deferrals in the same year are capped at W-2 income remaining after your Traditional 401k contribution)."
                            />

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="block text-xs font-medium">Contrib. Age</label>
                                  <span className="text-[10px] text-[#141414]/40 tabular-nums">
                                    {currentCalendarYear + (effContribAge - params.currentAge)}
                                  </span>
                                </div>
                                <input
                                  type="number"
                                  min={params.currentAge}
                                  max={94}
                                  value={getInputValue(plan.contributionAge)}
                                  onChange={(e) => handleUpdateNqdcPlan(plan.id, { contributionAge: parseInt(e.target.value) })}
                                  onBlur={() => {
                                    if (isNaN(plan.contributionAge) || plan.contributionAge < params.currentAge) {
                                      handleUpdateNqdcPlan(plan.id, { contributionAge: params.currentAge });
                                    } else if (plan.contributionAge > 94) {
                                      handleUpdateNqdcPlan(plan.id, { contributionAge: 94 });
                                    }
                                  }}
                                  className="w-full bg-[#F5F5F4] border-none rounded-lg px-2.5 py-1.5 text-sm tabular-nums focus:ring-2 focus:ring-[#0D9488]"
                                />
                              </div>
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <AppTooltip content="Must be at least 5 years from your current age and after this election's contribution age.">
                                    <label className="block text-xs font-medium cursor-help border-b border-dotted border-[#141414]/15">Vesting Age</label>
                                  </AppTooltip>
                                  <span className="text-[10px] text-[#141414]/40 tabular-nums">
                                    {currentCalendarYear + (effVestAge - params.currentAge)}
                                  </span>
                                </div>
                                <input
                                  type="number"
                                  min={minVestAge}
                                  max={100}
                                  value={getInputValue(plan.vestingAge)}
                                  onChange={(e) => handleUpdateNqdcPlan(plan.id, { vestingAge: parseInt(e.target.value) })}
                                  onBlur={() => {
                                    if (isNaN(plan.vestingAge) || plan.vestingAge < minVestAge) {
                                      handleUpdateNqdcPlan(plan.id, { vestingAge: minVestAge });
                                    } else if (plan.vestingAge > 100) {
                                      handleUpdateNqdcPlan(plan.id, { vestingAge: 100 });
                                    }
                                  }}
                                  className={cn(
                                    "w-full bg-[#F5F5F4] border-none rounded-lg px-2.5 py-1.5 text-sm tabular-nums focus:ring-2 focus:ring-[#0D9488]",
                                    !isNaN(plan.vestingAge) && plan.vestingAge < minVestAge && "ring-2 ring-amber-500"
                                  )}
                                />
                              </div>
                            </div>

                            {!isNaN(plan.vestingAge) && plan.vestingAge < minVestAge && (
                              <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                                Vesting must be at least age {minVestAge} (5+ yrs out &amp; after contrib. age). Using age {minVestAge}.
                              </p>
                            )}

                            {isZeroW2 && (
                              <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                                No W-2 income available at age {effContribAge} (retired or $0 gap year), so deferral is $0.
                              </p>
                            )}

                            {isCappedW2 && contribYearData && (
                              <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug tabular-nums">
                                Age {effContribAge} deferrals capped at available W-2 income after 401(k): {formatCurrency(contribYearData.nqdcContribution)}.
                              </p>
                            )}

                            <div>
                              <label className="block text-[11px] font-medium text-[#141414]/70 mb-1">Distribution Schedule</label>
                              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F5F5F4] rounded-lg">
                                {([
                                  { id: 'lump_sum', label: 'Lump Sum' },
                                  { id: '5_year', label: '5 Years' },
                                  { id: '10_year', label: '10 Years' },
                                ] as const).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => handleUpdateNqdcPlan(plan.id, { distributionSchedule: opt.id })}
                                    className={cn(
                                      "py-1.5 px-1.5 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer",
                                      plan.distributionSchedule === opt.id
                                        ? "bg-[#0D9488] text-white shadow-xs"
                                        : "text-[#141414]/60 hover:text-[#141414]"
                                    )}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-[9px] text-[#141414]/45 leading-relaxed">
                      Each election compounds independently at market return before &amp; during payout. Principal + growth taxed 100% as ordinary income (not LTCG); no 10% early penalty.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="pt-6 border-t border-[#141414]/10">
            <div className="bg-[#F5F5F4] p-4 rounded-xl flex items-start gap-3">
              <ShieldAlert className="w-4 h-4 text-[#141414]/40 mt-0.5" />
              <div>
                <h4 className="text-[10px] font-bold uppercase tracking-wider text-[#141414]/60">Privacy First</h4>
                <p className="text-[10px] text-[#141414]/40 leading-relaxed mt-1">
                  Your financial data is processed entirely in your browser. No information is ever saved to a server or shared with third parties.
                </p>
              </div>
            </div>
          </section>
        </div>
      </aside>

      {/* Main Content */}
      <main className={cn(
        "flex-1 md:h-full md:overflow-y-auto p-4 md:p-8 pb-24 md:pb-8",
        (activeTab === 'education' || activeTab === 'methodology' || activeTab === 'legacy') ? "block" : "hidden md:block"
      )}>
        <nav className="hidden md:flex sticky top-0 z-40 bg-[#F5F5F4]/80 backdrop-blur-md gap-4 md:gap-8 mb-8 border-b border-[#141414]/10 overflow-x-auto whitespace-nowrap scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0 pt-4">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={cn(
              "hidden md:block pb-4 text-[10px] md:text-sm font-bold uppercase tracking-widest transition-colors shrink-0",
              activeTab === 'dashboard' ? "text-[#141414] border-b-2 border-[#141414]" : "text-[#141414]/40 hover:text-[#141414]"
            )}
          >
            Dashboard
          </button>
          <button 
            onClick={() => setActiveTab(prev => prev === 'legacy' ? 'dashboard' : 'legacy')}
            className={cn(
              "pb-4 text-[10px] md:text-sm font-bold uppercase tracking-widest transition-colors shrink-0",
              activeTab === 'legacy' ? "text-[#141414] border-b-2 border-[#141414]" : "text-[#141414]/40 hover:text-[#141414]"
            )}
          >
            Legacy
          </button>
          <button 
            onClick={() => setActiveTab(prev => prev === 'education' ? 'dashboard' : 'education')}
            className={cn(
              "pb-4 text-[10px] md:text-sm font-bold uppercase tracking-widest transition-colors shrink-0",
              activeTab === 'education' ? "text-[#141414] border-b-2 border-[#141414]" : "text-[#141414]/40 hover:text-[#141414]"
            )}
          >
            Education
          </button>
          <button 
            onClick={() => setActiveTab(prev => prev === 'methodology' ? 'dashboard' : 'methodology')}
            className={cn(
              "pb-4 text-[10px] md:text-sm font-bold uppercase tracking-widest transition-colors shrink-0",
              activeTab === 'methodology' ? "text-[#141414] border-b-2 border-[#141414]" : "text-[#141414]/40 hover:text-[#141414]"
            )}
          >
            Methodology
          </button>
        </nav>

        <div className="flex flex-col gap-8">
          {/* Dashboard Content - Hidden on mobile as it's in the carousel, but shown on desktop */}
          <div className={cn("space-y-8", activeTab === 'dashboard' ? "block" : "hidden")}>
            <div className="hidden md:block space-y-8">
              {/* Key Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                <div className="flex items-center gap-2 text-[#141414]/50 mb-2">
                  <Calendar className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">Timeline</span>
                </div>
                <div className="text-2xl font-bold">{73 - params.currentAge} Years</div>
                <p className="text-xs text-[#141414]/40 mt-1">Until RMD age (73)</p>
              </div>
              <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                <div className="flex items-center gap-2 text-[#141414]/50 mb-2">
                  <ShieldAlert className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">Total RMD Paid</span>
                </div>
                <div className="text-2xl font-bold">{formatCurrency(results.totalRmdPaid)}</div>
                <p className="text-xs text-[#141414]/40 mt-1">Projected total RMDs from age 73+</p>
              </div>
              <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                <div className="flex items-center gap-2 text-[#141414]/50 mb-2">
                  <DollarSign className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">Total Taxes Paid</span>
                </div>
                <div className="text-2xl font-bold">{formatCurrency(results.totalTaxPaid)}</div>
                <p className="text-xs text-[#141414]/40 mt-1">Lifetime federal tax obligation</p>
              </div>
              <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                <div className="flex items-center gap-2 text-[#141414]/50 mb-2">
                  <Wallet className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">Final Balance</span>
                </div>
                <div className="text-2xl font-bold">{formatCurrency(results.finalBalance)}</div>
                <p className="text-xs text-[#141414]/40 mt-1">Estimated legacy at age 100</p>
              </div>
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-8">
              <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                <div className="flex items-center justify-between mb-8">
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">Projected Asset Balances</h3>
                    <p className="text-sm text-[#141414]/50">
                      {hasNqdc
                        ? "Growth of Brokerage, Traditional, Roth, and NQDC accounts over time."
                        : "Growth of Brokerage, Traditional, and Roth accounts over time."}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full bg-[#141414]" />
                      <span className="text-xs font-medium">Traditional</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full bg-[#F27D26]" />
                      <span className="text-xs font-medium">Roth</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full bg-[#6366F1]" />
                      <span className="text-xs font-medium">Brokerage</span>
                    </div>
                    {hasNqdc && (
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-[#0D9488]" />
                        <span className="text-xs font-medium">NQDC</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-stretch gap-2 h-[400px]">
                  <div className="flex-1 min-w-0 h-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <LineChart 
                        data={visibleYears}
                        margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
                        onMouseMove={(e: any) => {
                          if (lockedAge === null && e && e.activeLabel) {
                            const dataPoint = visibleYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onClick={(e: any) => {
                          if (e && e.activeLabel) {
                            setLockedAge(prev => prev === e.activeLabel ? null : e.activeLabel);
                          }
                        }}
                        onMouseLeave={() => {
                          if (lockedAge === null) setHoveredData(defaultYearData);
                        }}
                        onTouchMove={(e: any) => {
                          if (lockedAge === null && e && e.activeLabel) {
                            const dataPoint = visibleYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onTouchEnd={() => {
                          if (lockedAge === null) setHoveredData(defaultYearData);
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#14141410" />
                        <XAxis 
                          dataKey="age" 
                          type="number" 
                          domain={['dataMin', 'dataMax']} 
                          ticks={getXAxisTicks(visibleYears, false)}
                          axisLine={false} 
                          tickLine={false} 
                          tick={{fontSize: 12}} 
                        />
                        <YAxis width={58} axisLine={false} tickLine={false} tick={{fontSize: 12}} tickFormatter={formatAxisCurrency} />
                        {params.enableGapYear && params.gapYearStartAge <= chartMaxAge && (
                          <ReferenceArea 
                            {...({
                              x1: params.gapYearStartAge - 0.5,
                              x2: Math.min(chartMaxAge, params.gapYearStartAge + params.gapYearDuration - 0.5),
                              stroke: "none",
                              fill: "#F27D26",
                              fillOpacity: 0.05,
                              label: { value: 'Roth Years', position: 'top', fontSize: 10, fill: '#F27D26', fontWeight: 'bold' }
                            } as any)}
                          />
                        )}
                        {nqdcPayoutRanges.filter(r => r.start <= chartMaxAge).map((range, idx) => (
                          <ReferenceArea
                            key={`desktop-bal-nqdc-${range.start}-${range.end}`}
                            {...({
                              x1: range.start - 0.5,
                              x2: Math.min(chartMaxAge, range.end + 0.5),
                              stroke: "none",
                              fill: "#0D9488",
                              fillOpacity: 0.08,
                              label: idx === 0
                                ? { value: 'NQDC Payout', position: 'insideTopRight', fontSize: 10, fill: '#0D9488', fontWeight: 'bold' }
                                : undefined
                            } as any)}
                          />
                        ))}
                        {params.ssStartAge <= chartMaxAge && (
                          <ReferenceLine 
                            x={params.ssStartAge} 
                            stroke="#059669" 
                            strokeDasharray="3 3" 
                            label={{ value: 'SS Start', position: 'insideTopLeft', fontSize: 10, fill: '#059669', fontWeight: 'bold' }} 
                          />
                        )}
                        {73 <= chartMaxAge && (
                          <ReferenceLine 
                            x={73} 
                            stroke="#141414" 
                            strokeDasharray="3 3" 
                            label={{ value: 'RMD Start', position: 'insideTopLeft', fontSize: 10, fill: '#141414', fontWeight: 'bold' }} 
                          />
                        )}
                        <Line type="monotone" dataKey="traditionalBalance" stroke="#141414" strokeWidth={3} dot={false} />
                        <Line type="monotone" dataKey="rothBalance" stroke="#F27D26" strokeWidth={3} dot={false} />
                        <Line type="monotone" dataKey="brokerageBalance" stroke="#6366F1" strokeWidth={3} dot={false} />
                        {hasNqdc && (
                          <Line type="monotone" dataKey="nqdcBalance" stroke="#0D9488" strokeWidth={3} dot={false} />
                        )}
                        <Line type="monotone" dataKey="inflationRef" stroke="#141414" strokeWidth={2} strokeDasharray="5 5" dot={false} />
                        {lockedAge !== null && lockedAge <= chartMaxAge && (
                          <ReferenceLine 
                            x={lockedAge} 
                            stroke="#141414" 
                            strokeWidth={2} 
                            strokeOpacity={0.8}
                          />
                        )}
                        {params.events.filter(event => event.age <= chartMaxAge).map(event => (
                          <ReferenceLine
                            key={event.id}
                            x={event.age}
                            stroke={event.type === 'expense' ? '#EF4444' : '#059669'}
                            strokeOpacity={hoveredData?.age === event.age ? 0.8 : 0.4}
                            strokeWidth={hoveredData?.age === event.age ? 3 : 2}
                          />
                        ))}
                        {params.events.filter(event => event.age <= chartMaxAge).map((event, idx, filteredEvents) => {
                          const dataPoint = visibleYears.find(y => y.age === event.age);
                          if (!dataPoint) return null;
                          const isHovered = hoveredData?.age === event.age;
                          const sameAgeIndex = filteredEvents.slice(0, idx).filter(e => e.age === event.age).length;
                          return (
                            <ReferenceDot
                              key={event.id}
                              x={event.age}
                              y={dataPoint.totalBalance}
                              r={isHovered ? 8 : 6}
                              fill={event.type === 'expense' ? '#EF4444' : '#059669'}
                              stroke="white"
                              strokeWidth={2}
                              label={isHovered ? (props: any) => {
                                const { viewBox } = props || {};
                                if (!viewBox || typeof viewBox.x !== 'number' || typeof viewBox.y !== 'number') return null;
                                const cx = viewBox.x + (viewBox.width || 0) / 2;
                                const dotTop = viewBox.y;
                                const dotBottom = viewBox.y + (viewBox.height || 0);
                                const labelY = dotBottom > 325
                                  ? Math.max(48, dotTop - 12 - sameAgeIndex * 18)
                                  : Math.max(dotBottom + 18, 48) + sameAgeIndex * 18;
                                const textAnchor =
                                  event.age <= params.currentAge + 2
                                    ? 'start'
                                    : event.age >= chartMaxAge - 2
                                    ? 'end'
                                    : 'middle';
                                const labelX =
                                  textAnchor === 'start' ? cx + 6 : textAnchor === 'end' ? cx - 6 : cx;
                                const color = event.type === 'expense' ? '#EF4444' : '#059669';
                                return (
                                  <text
                                    x={labelX}
                                    y={labelY}
                                    textAnchor={textAnchor}
                                    fill={color}
                                    fontSize={12}
                                    fontWeight="bold"
                                    stroke="white"
                                    strokeWidth={3.5}
                                    paintOrder="stroke"
                                  >
                                    {`${event.name}: ${formatCurrency(Math.abs(event.amount))}`}
                                  </text>
                                );
                              } : undefined}
                            />
                          );
                        })}
                        {firstPenaltyAge && firstPenaltyAge <= chartMaxAge && (
                          <ReferenceLine 
                            x={firstPenaltyAge} 
                            stroke="#EF4444" 
                            strokeDasharray="3 3"
                            label={(props: any) => {
                              const { viewBox } = props;
                              return (
                                <g className="cursor-help" title="Early Withdrawal Penalty Detected: A 10% federal penalty is applied to Traditional withdrawals before age 59.5.">
                                  <circle cx={viewBox.x} cy={viewBox.y + viewBox.height - 15} r="10" fill="#EF4444" />
                                  <text x={viewBox.x} y={viewBox.y + viewBox.height - 10} textAnchor="middle" fill="white" fontSize="14" fontWeight="bold">!</text>
                                </g>
                              );
                            }}
                          />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {renderChartExpandButton()}
                </div>

                {/* Detail Section Below Chart (Desktop) */}
                <div className="mt-8 pt-8 border-t border-[#141414]/5 min-h-[320px] relative">
                  {hoveredData && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                      {/* Column 1: Point In Time & Balances */}
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40 mb-1">Point In Time</span>
                            <span className="text-xl font-bold">Age {hoveredData.age} ({hoveredData.year})</span>
                          </div>
                          
                          <div className="flex gap-2">
                            <button 
                              onClick={() => setLockedAge(lockedAge === hoveredData.age ? null : hoveredData.age)}
                              className={cn(
                                "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all",
                                lockedAge === hoveredData.age 
                                  ? "bg-[#141414] text-white" 
                                  : "bg-[#141414]/5 text-[#141414]/40 hover:text-[#141414]/60"
                              )}
                            >
                              <MousePointer2 className="w-3 h-3" />
                              {lockedAge === hoveredData.age ? "Pinned" : "Pin Year"}
                            </button>
                            
                            <button 
                              onClick={() => setEditingEvent({ age: hoveredData.age })}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#141414]/5 text-[#141414]/40 hover:text-[#141414] hover:bg-[#141414]/10 text-[10px] font-bold uppercase tracking-widest transition-all"
                            >
                              <Plus className="w-3 h-3" />
                              {(() => {
                                const count = params.events.filter(e => e.age === hoveredData.age).length;
                                return count > 0 ? `${count} ${count === 1 ? 'EVENT' : 'EVENTS'}` : "Plan Event";
                              })()}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1 py-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-sm font-bold text-[#141414]">Total Assets</span>
                            <span className="text-lg font-black text-[#141414] tabular-nums">{formatCurrency(hoveredData.totalBalance)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#141414]/50">
                            <AppTooltip content="Shows your total assets in today's dollars and what $1.00 today is worth in that year after inflation.">
                              <span className="cursor-help border-b border-dotted border-[#141414]/15">
                                Purchasing Power ($1 = ${hoveredData.purchasingPower.toFixed(2)})
                              </span>
                            </AppTooltip>
                            <span className="font-semibold text-[#141414]/65 tabular-nums">
                              {formatCurrency(hoveredData.totalBalance * hoveredData.purchasingPower)} today
                            </span>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-3">
                          <div className="p-3 bg-[#141414]/5 rounded-xl border border-[#141414]/5">
                            <div className="flex items-center gap-2 mb-1">
                              <div className="w-2.5 h-2.5 rounded-full bg-[#141414]" />
                              <p className="text-[10px] font-bold text-[#141414]/40 uppercase tracking-wider">Traditional</p>
                            </div>
                            <p className="text-lg font-bold tabular-nums">{formatCurrency(hoveredData.traditionalBalance)}</p>
                          </div>
                          <div className="p-3 bg-[#F27D26]/5 rounded-xl border border-[#F27D26]/10">
                            <div className="flex items-center gap-2 mb-1">
                              <div className="w-2.5 h-2.5 rounded-full bg-[#F27D26]" />
                              <p className="text-[10px] font-bold text-[#F27D26]/40 uppercase tracking-wider">Roth</p>
                            </div>
                            <p className="text-lg font-bold text-[#F27D26] tabular-nums">{formatCurrency(hoveredData.rothBalance)}</p>
                          </div>
                          <div className="p-3 bg-[#6366F1]/5 rounded-xl border border-[#6366F1]/10">
                            <div className="flex items-center gap-2 mb-1">
                              <div className="w-2.5 h-2.5 rounded-full bg-[#6366F1]" />
                              <p className="text-[10px] font-bold text-[#6366F1]/40 uppercase tracking-wider">Brokerage</p>
                            </div>
                            <p className="text-lg font-bold text-[#6366F1] tabular-nums">{formatCurrency(hoveredData.brokerageBalance)}</p>
                          </div>
                          {(hasNqdc || hoveredData.nqdcBalance > 0) && (
                            <div className="p-3 bg-[#0D9488]/5 rounded-xl border border-[#0D9488]/15">
                              <div className="flex items-center gap-2 mb-1">
                                <div className="w-2.5 h-2.5 rounded-full bg-[#0D9488]" />
                                <AppTooltip content="Remaining Nonqualified Deferred Compensation balance. Compounds at market return; both principal and growth are taxed as ordinary income when distributed.">
                                  <p className="text-[10px] font-bold text-[#0D9488]/70 uppercase tracking-wider cursor-help border-b border-dotted border-[#0D9488]/25">NQDC</p>
                                </AppTooltip>
                              </div>
                              <p className="text-lg font-bold text-[#0D9488] tabular-nums">{formatCurrency(hoveredData.nqdcBalance || 0)}</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Column 2: Annual Inflows */}
                      <div className="space-y-4">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40 mb-1">Annual Inflows</span>
                          <span className="text-xl font-bold">Income Summary</span>
                        </div>
                        <div className="space-y-3">
                          <div className="flex flex-col py-3 border-b border-[#141414]/10">
                            <div className="flex justify-between items-center mb-2">
                              <span className="text-sm font-bold text-[#141414]">Total Gross Income</span>
                              <span className="text-sm font-black text-[#141414] tabular-nums">{formatCurrency(hoveredData.income + hoveredData.rmdAmount + (hoveredData.nqdcDistribution || 0) + hoveredData.withdrawnFromTraditional + hoveredData.ssIncome + hoveredData.qualifiedDividends + hoveredData.ordinaryDividends + (hoveredData.events?.filter((e: any) => e.type === 'inflow').reduce((acc: number, e: any) => acc + Math.abs(e.amount), 0) || 0))}</span>
                            </div>
                            
                            <div className="bg-[#141414]/5 p-3 rounded-xl space-y-2">
                              {hoveredData.income > 0 && (
                                <div className="flex justify-between items-center text-[11px]">
                                  <span className="text-[#141414]/50 font-bold uppercase tracking-tight flex items-center gap-2">
                                    <Briefcase className="w-3 h-3 text-[#141414]/30" /> W-2 Salary
                                  </span>
                                  <span className="font-bold tabular-nums">{formatCurrency(hoveredData.income)}</span>
                                </div>
                              )}
                              {hoveredData.nqdcDistribution > 0 && (
                                <div className="flex justify-between items-center text-[11px] text-[#0D9488]">
                                  <AppTooltip content="NQDC vested distribution under IRC Section 409A. Both deferred principal and accumulated investment growth are taxed 100% as ordinary income (never capital gains) with no 10% early withdrawal penalty.">
                                    <span className="font-bold uppercase tracking-tight flex items-center gap-2 cursor-help border-b border-dotted border-[#0D9488]/30">
                                      <Layers className="w-3 h-3 text-[#0D9488]/60" /> NQDC Distribution
                                    </span>
                                  </AppTooltip>
                                  <span className="font-bold tabular-nums">{formatCurrency(hoveredData.nqdcDistribution)}</span>
                                </div>
                              )}
                              {hoveredData.ssIncome > 0 && (
                                <div className="flex justify-between items-center text-[11px]">
                                  <span className="text-[#141414]/50 font-bold uppercase tracking-tight flex items-center gap-2">
                                    <Users className="w-3 h-3 text-[#141414]/30" /> Social Security
                                  </span>
                                  <span className="font-bold tabular-nums">{formatCurrency(hoveredData.ssIncome)}</span>
                                </div>
                              )}
                              {(hoveredData.rmdAmount > 0 || hoveredData.withdrawnFromTraditional > 0) && (
                                <div className="flex justify-between items-center text-[11px]">
                                  <span className="text-[#141414]/50 font-bold uppercase tracking-tight flex items-center gap-2">
                                    <History className="w-3 h-3 text-[#141414]/30" /> Retirement Distributions
                                  </span>
                                  <span className="font-bold tabular-nums">{formatCurrency(hoveredData.rmdAmount + hoveredData.withdrawnFromTraditional)}</span>
                                </div>
                              )}
                              {(hoveredData.qualifiedDividends > 0 || hoveredData.ordinaryDividends > 0) && (
                                <div className="flex justify-between items-center text-[11px]">
                                  <span className="text-[#141414]/50 font-bold uppercase tracking-tight flex items-center gap-2">
                                    <TrendingUp className="w-3 h-3 text-[#141414]/30" /> Dividends & Interest
                                  </span>
                                  <span className="font-bold tabular-nums">{formatCurrency(hoveredData.qualifiedDividends + hoveredData.ordinaryDividends)}</span>
                                </div>
                              )}
                              {hoveredData.events?.filter((e: any) => e.type === 'inflow').map((e: any) => (
                                <div key={e.id} className="flex justify-between items-center text-[11px] text-green-600">
                                  <span className="font-bold uppercase tracking-tight flex items-center gap-2">
                                    <Zap className="w-3 h-3 text-green-600/30" /> {e.name}
                                  </span>
                                  <span className="font-black tabular-nums">{formatCurrency(Math.abs(e.amount))}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Column 3: Annual Outflows & Savings */}
                      <div className="space-y-4">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40 mb-1">Annual Outflows</span>
                          <span className="text-xl font-bold">Spending & Savings</span>
                        </div>
                        <div className="space-y-3">
                          <div className="flex flex-col py-2 border-b border-[#141414]/5">
                            <div className="flex justify-between items-center">
                              <span className="text-sm text-[#141414]/60">Total Spending</span>
                              <span className="text-sm font-bold text-[#F27D26]">{formatCurrency(hoveredData.spending)}</span>
                            </div>
                            {hoveredData.events?.filter((e: any) => e.type === 'expense').length > 0 && (
                              <div className="flex flex-wrap gap-x-2 gap-y-1 mt-1">
                                {hoveredData.events?.filter((e: any) => e.type === 'expense').map((e: any) => (
                                  <span key={e.id} className="text-[10px] text-red-500 bg-red-50 px-1.5 py-0.5 rounded flex items-center gap-1 font-bold">
                                    <ArrowDownToLine className="w-2.5 h-2.5" /> {e.name}: {formatCurrency(Math.abs(e.amount))}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-col py-3 border-b border-[#141414]/10">
                            <div className="flex justify-between items-center mb-2">
                              <div className="flex items-center gap-2">
                                <AppTooltip content="Total annual federal tax obligation (Ordinary + Capital Gains + Penalties).">
                                  <span className="text-sm font-bold text-[#141414] cursor-help border-b border-dotted border-[#141414]/10">Total Taxes Paid</span>
                                </AppTooltip>
                              </div>
                              <span className="text-sm font-black text-red-500">{formatCurrency(hoveredData.taxPaid)}</span>
                            </div>
                            
                            <div className="bg-[#141414]/5 p-3 rounded-xl space-y-2">
                              <div className="flex justify-between items-center text-[11px]">
                                <span className="text-[#141414]/50 font-bold uppercase tracking-tight">Ordinary Income Tax</span>
                                <span className="font-bold">{formatCurrency(hoveredData.ordinaryTaxPaid)}</span>
                              </div>
                              <div className="space-y-1">
                                <div className="flex justify-between items-center text-[11px]">
                                  <AppTooltip content="Long-term capital gains and qualified dividends are taxed at lower preferential rates (0%, 15%, or 20%).">
                                    <span className="text-[#141414]/50 font-bold uppercase tracking-tight cursor-help border-b border-dotted border-[#141414]/10">LTCG / Qual. Div Tax</span>
                                  </AppTooltip>
                                  <span className="font-bold">{formatCurrency(hoveredData.capitalGainsTaxPaid)}</span>
                                </div>
                                {hoveredData.capitalGainsTaxPaid === 0 && hoveredData.taxableCapitalGains > 0 && (
                                  <p className="text-[9px] leading-tight text-[#141414]/40 italic ml-2 border-l border-[#141414]/10 pl-2">
                                    {formatCurrency(hoveredData.taxableCapitalGains)} in gains taxed at 0% because your total taxable income sits below the LTCG threshold.
                                  </p>
                                )}
                              </div>
                              {hoveredData.earlyWithdrawalPenalty > 0 && (
                                <div className="flex justify-between items-center text-[11px] text-red-500">
                                  <AppTooltip content="A 10% federal penalty applies to traditional retirement account withdrawals taken before age 59.5.">
                                    <span className="font-black uppercase tracking-tight cursor-help border-b border-dotted border-red-500/20">Early Penalty (10%)</span>
                                  </AppTooltip>
                                  <span className="font-black">{formatCurrency(hoveredData.earlyWithdrawalPenalty)}</span>
                                </div>
                              )}
                              <div className="pt-2 border-t border-[#141414]/5 flex justify-between items-center text-[10px]">
                                <div className="flex items-center gap-4">
                                  <div className="flex flex-col">
                                    <div className="flex items-center gap-1">
                                      <span className="text-[#141414]/30 font-black uppercase tracking-widest text-[8px]">Effective</span>
                                    </div>
                                    <AppTooltip content={hoveredData.earlyWithdrawalPenalty > 0 && hoveredData.effectiveRate > hoveredData.marginalRate 
                                      ? `Effective rate (${hoveredData.effectiveRate.toFixed(1)}%) is higher than your marginal bracket because it includes the 10% early withdrawal penalty.`
                                      : "Total tax paid divided by total taxable income."
                                    }>
                                      <span className={cn(
                                        "font-bold transition-colors cursor-help",
                                        hoveredData.earlyWithdrawalPenalty > 0 && hoveredData.effectiveRate > hoveredData.marginalRate ? "text-red-500" : "text-[#141414]/60"
                                      )}>
                                        {hoveredData.effectiveRate.toFixed(1)}%
                                      </span>
                                    </AppTooltip>
                                  </div>
                                  <div className="flex flex-col">
                                    <span className="text-[#141414]/30 font-black uppercase tracking-widest text-[8px]">Marginal</span>
                                    <AppTooltip content="The tax bracket of your highest dollar of ordinary income. Does not include penalties or LTCG rates.">
                                      <span className="font-bold text-[#141414]/60 cursor-help">{hoveredData.marginalRate.toFixed(0)}%</span>
                                    </AppTooltip>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <span className="text-[#141414]/30 font-black uppercase tracking-widest text-[8px] block">Taxable Basis</span>
                                  {(() => {
                                    const yearOffset = hoveredData.age - params.currentAge;
                                    const currentDeduction = STANDARD_DEDUCTION[params.filingStatus] || 0;
                                    const deductionValue = currentDeduction * Math.pow(1 + params.inflationRate, yearOffset);
                                    return (
                                      <AppTooltip content={`The total income amount used to calculate federal taxes after the standard deduction of ${formatCurrency(deductionValue)}. This is estimated by adjusting the current ${params.filingStatus} deduction (${formatCurrency(currentDeduction)}) for ${ (params.inflationRate * 100).toFixed(1)}% annual inflation.`}>
                                        <span className="font-bold text-[#141414]/60 cursor-help border-b border-dotted border-[#141414]/10">{formatCurrency(hoveredData.taxableIncome)}</span>
                                      </AppTooltip>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          </div>
                          
                          <div className="pt-2 border-t border-[#141414]/10">
                            {(() => {
                              const netVal =
                                hoveredData.income +
                                hoveredData.ssIncome +
                                hoveredData.rmdAmount +
                                (hoveredData.nqdcDistribution || 0) +
                                hoveredData.withdrawnFromTraditional +
                                hoveredData.qualifiedDividends +
                                hoveredData.ordinaryDividends +
                                (hoveredData.events?.filter((e: any) => e.type === 'inflow').reduce((acc: number, e: any) => acc + Math.abs(e.amount), 0) || 0) -
                                hoveredData.spending -
                                hoveredData.taxPaid;
                              const liquidSurplus = netVal - (hoveredData.traditional401kContribution || 0) - (hoveredData.nqdcContribution || 0);
                              const brokSurplus = Math.max(0, liquidSurplus - (hoveredData.megaRothContribution || 0));
                              const fundingSources = getGapFundingSources(hoveredData, params.avoidEarlyPenalty);
                              const totalFunded = fundingSources.reduce((acc, s) => acc + s.amount, 0);
                              const hasWithdrawals = fundingSources.length > 0;

                              return (
                                <>
                                  <div className="flex justify-between items-center mb-1">
                                    <span className="text-sm font-bold">Net Savings</span>
                                    <span className={`text-sm font-bold tabular-nums ${netVal >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                                      {formatCurrency(netVal)}
                                    </span>
                                  </div>

                                  <div className="space-y-1.5 mt-2">
                                    {hoveredData.traditional401kContribution > 0 && (
                                      <div className="flex justify-between items-center text-xs text-[#141414]/60">
                                        <div className="flex items-center gap-1.5">
                                          <div className="w-1.5 h-1.5 rounded-full bg-[#141414]" />
                                          <span>Traditional 401(k)</span>
                                        </div>
                                        <span className="font-bold tabular-nums">{formatCurrency(hoveredData.traditional401kContribution)}</span>
                                      </div>
                                    )}
                                    {hoveredData.nqdcContribution > 0 && (
                                      <div className="flex justify-between items-center text-xs text-[#0D9488]">
                                        <div className="flex items-center gap-1.5">
                                          <div className="w-1.5 h-1.5 rounded-full bg-[#0D9488]" />
                                          <span>NQDC Deferral (Pre-Tax)</span>
                                        </div>
                                        <span className="font-bold tabular-nums">{formatCurrency(hoveredData.nqdcContribution)}</span>
                                      </div>
                                    )}
                                    {hoveredData.megaRothContribution > 0 && (
                                      <div className="flex justify-between items-center text-xs text-[#F27D26]">
                                        <div className="flex items-center gap-1.5">
                                          <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26]" />
                                          <span>Mega Backdoor Roth</span>
                                        </div>
                                        <span className="font-bold tabular-nums">{formatCurrency(hoveredData.megaRothContribution)}</span>
                                      </div>
                                    )}
                                    {brokSurplus > 0 && !hasWithdrawals && (
                                      <div className="flex justify-between items-center text-xs text-[#6366F1]">
                                        <div className="flex items-center gap-1.5">
                                          <div className="w-1.5 h-1.5 rounded-full bg-[#6366F1]" />
                                          <span>Brokerage Investment</span>
                                        </div>
                                        <span className="font-bold tabular-nums">{formatCurrency(brokSurplus)}</span>
                                      </div>
                                    )}
                                    {hasWithdrawals && (
                                      <div className="space-y-1.5 pt-2 mt-2 border-t border-[#141414]/10">
                                        <div className="flex justify-between items-center">
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-sm font-bold text-[#141414]">Gap Funded</span>
                                            {params.avoidEarlyPenalty && hoveredData.age < 59.5 && (
                                              <AppTooltip content="Avoid 401k Early Penalty is enabled (under age 59.5), so Roth is drawn before Traditional.">
                                                <span className="text-[10px] font-medium text-[#F27D26] cursor-help border-b border-dotted border-[#F27D26]/40">
                                                  Penalty-avoid
                                                </span>
                                              </AppTooltip>
                                            )}
                                          </div>
                                          <span className="text-sm font-bold text-[#141414] tabular-nums">
                                            {formatCurrency(totalFunded)}
                                          </span>
                                        </div>
                                        {fundingSources.map((source, idx) => (
                                          <div
                                            key={source.key}
                                            className="flex justify-between items-center text-xs"
                                            style={{ color: source.color }}
                                          >
                                            <div className="flex items-center gap-1.5">
                                              <span
                                                className="w-3.5 h-3.5 rounded-full text-[9px] font-bold text-white flex items-center justify-center shrink-0 tabular-nums"
                                                style={{ backgroundColor: source.color }}
                                              >
                                                {idx + 1}
                                              </span>
                                              <span>{source.label}</span>
                                            </div>
                                            <span className="font-bold tabular-nums">{formatCurrency(source.amount)}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </>
                              );
                            })()}
                            {hoveredData.earlyWithdrawalPenalty > 0 && (
                              <div className="mt-2 p-2 bg-red-50 rounded-lg border border-red-100">
                                <div className="flex items-center gap-1.5 text-red-600 mb-0.5">
                                  <ShieldAlert className="w-3 h-3" />
                                  <span className="text-[9px] font-bold uppercase tracking-wider">Early Penalty Applied</span>
                                </div>
                                <div className="flex items-center justify-between text-[10px] font-bold text-red-600">
                                  <span>10% Federal Penalty:</span>
                                  <span>{formatCurrency(hoveredData.earlyWithdrawalPenalty)}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Planned Events Section removed per user request */}

              <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">Annual Tax Obligation</h3>
                    <p className="text-[10px] text-[#141414]/40 font-bold uppercase tracking-widest mt-0.5">Federal tax breakdown by age</p>
                  </div>
                </div>
                <div className="flex items-stretch gap-2 h-[240px]">
                  <div className="flex-1 min-w-0 h-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart 
                        data={visibleYears}
                        margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
                        onMouseMove={(e: any) => {
                          if (lockedAge === null && e && e.activeLabel) {
                            const dataPoint = visibleYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onClick={(e: any) => {
                          if (e && e.activeLabel) {
                            setLockedAge(prev => prev === e.activeLabel ? null : e.activeLabel);
                          }
                        }}
                        onMouseLeave={() => {
                          if (lockedAge === null) setHoveredData(defaultYearData);
                        }}
                        onTouchMove={(e: any) => {
                          if (lockedAge === null && e && e.activeLabel) {
                            const dataPoint = visibleYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onTouchEnd={() => {
                          if (lockedAge === null) setHoveredData(defaultYearData);
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#14141410" />
                        <Tooltip 
                          cursor={{ fill: '#141414', fillOpacity: 0.04 }}
                          contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                          labelFormatter={(age) => `Age ${age}`}
                          formatter={(v: number) => [formatCurrency(v), 'Tax Paid']}
                        />
                        <XAxis 
                          dataKey="age" 
                          type="number" 
                          domain={['dataMin', 'dataMax']} 
                          ticks={getXAxisTicks(visibleYears, false)}
                          axisLine={false} 
                          tickLine={false} 
                          tick={{fontSize: 12}} 
                        />
                        <YAxis width={58} axisLine={false} tickLine={false} tick={{fontSize: 12}} tickFormatter={formatAxisCurrency} />
                        {lockedAge !== null && lockedAge <= chartMaxAge && (
                          <ReferenceLine 
                            x={lockedAge} 
                            stroke="#141414" 
                            strokeWidth={2} 
                            strokeOpacity={0.8}
                          />
                        )}
                        {params.enableGapYear && params.gapYearStartAge <= chartMaxAge && (
                          <ReferenceArea 
                            {...({
                              x1: params.gapYearStartAge - 0.5,
                              x2: Math.min(chartMaxAge, params.gapYearStartAge + params.gapYearDuration - 0.5),
                              stroke: "none",
                              fill: "#F27D26",
                              fillOpacity: 0.05,
                              label: { value: 'Roth Years', position: 'top', fontSize: 10, fill: '#F27D26', fontWeight: 'bold' }
                            } as any)}
                          />
                        )}
                        {nqdcPayoutRanges.filter(r => r.start <= chartMaxAge).map((range, idx) => (
                          <ReferenceArea
                            key={`desktop-tax-nqdc-${range.start}-${range.end}`}
                            {...({
                              x1: range.start - 0.5,
                              x2: Math.min(chartMaxAge, range.end + 0.5),
                              stroke: "none",
                              fill: "#0D9488",
                              fillOpacity: 0.08,
                              label: idx === 0
                                ? { value: 'NQDC Payout', position: 'insideTopRight', fontSize: 10, fill: '#0D9488', fontWeight: 'bold' }
                                : undefined
                            } as any)}
                          />
                        ))}
                        <Bar dataKey="taxPaid" fill="#141414" radius={[2, 2, 0, 0]} name="Tax Paid" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  {renderChartExpandButton()}
                </div>
              </div>

              <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                <h3 className="text-lg font-bold tracking-tight mb-6">RMD Impact</h3>
                <div className="flex items-stretch gap-2 h-[300px]">
                  <div className="flex-1 min-w-0 h-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <LineChart 
                        data={visibleYears}
                        margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
                        onMouseMove={(e: any) => {
                          if (lockedAge === null && e && e.activeLabel) {
                            const dataPoint = visibleYears.find(y => y.age === e.activeLabel);
                            if (dataPoint) setHoveredData(dataPoint);
                          }
                        }}
                        onClick={(e: any) => {
                          if (e && e.activeLabel) {
                            setLockedAge(prev => prev === e.activeLabel ? null : e.activeLabel);
                          }
                        }}
                        onMouseLeave={() => {
                          if (lockedAge === null) setHoveredData(defaultYearData);
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#14141410" />
                        <XAxis 
                          dataKey="age" 
                          type="number"
                          domain={['dataMin', 'dataMax']}
                          axisLine={false} 
                          tickLine={false} 
                          tick={{fontSize: 12}} 
                          ticks={getXAxisTicks(visibleYears, false)}
                        />
                        <YAxis width={58} axisLine={false} tickLine={false} tick={{fontSize: 12}} tickFormatter={formatAxisCurrency} />
                        {73 <= chartMaxAge && (
                          <ReferenceLine 
                            x={73} 
                            stroke="#141414" 
                            strokeDasharray="3 3" 
                            label={{ value: 'RMD Start', position: 'insideTopLeft', fontSize: 10, fill: '#141414', fontWeight: 'bold' }} 
                          />
                        )}
                        {lockedAge !== null && lockedAge <= chartMaxAge && (
                          <ReferenceLine 
                            x={lockedAge} 
                            stroke="#141414" 
                            strokeWidth={2} 
                            strokeOpacity={0.8}
                          />
                        )}
                        <Tooltip 
                          contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                          labelFormatter={(age) => `Age ${age}`}
                          formatter={(v: number) => [formatCurrency(v), 'RMD Amount']}
                        />
                        <Line type="monotone" dataKey="rmdAmount" stroke="#F27D26" strokeWidth={3} dot={false} name="RMD Amount" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {renderChartExpandButton()}
                </div>
                <p className="text-xs text-[#141414]/40 mt-4">RMDs are mandatory withdrawals that can push you into higher tax brackets.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Education Content */}
          <div className={cn(
            "space-y-12 pb-20",
            activeTab === 'education' ? "block" : "hidden"
          )}>
            <section>
              <h2 className="text-3xl font-bold tracking-tight mb-6">Comprehensive Financial Planning &amp; Forecasting</h2>
              <p className="text-lg text-[#141414]/60 leading-relaxed max-w-3xl">
                Long-term wealth depends on how income, spending, market growth, inflation, and federal taxes interact across every stage of life. 
                Decumulate forecasts your full financial trajectory—from peak earning years through retirement drawdown and estate transfer—with optional levers like Roth conversions, gap years, and deferred compensation plans.
              </p>
            </section>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {/* Understanding RMDs */}
              <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm hover:shadow-md transition-shadow group">
                <div className="w-12 h-12 bg-[#141414]/5 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-[#141414] group-hover:text-white transition-colors">
                  <History className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">Understanding RMDs</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    Required Minimum Distributions (RMDs) are mandatory taxable withdrawals from Traditional 401(k) and IRA accounts beginning at age 73.
                  </p>
                  <p>
                    When pre-tax balances compound for decades, RMDs can exceed your actual spending needs—pushing later-life income into higher tax brackets and potentially triggering Medicare IRMAA surcharges.
                  </p>
                </div>
              </div>

              {/* Gap Years & Roth Conversions */}
              <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm hover:shadow-md transition-shadow group">
                <div className="w-12 h-12 bg-[#141414]/5 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-[#141414] group-hover:text-white transition-colors">
                  <TrendingUp className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">Gap Years &amp; Roth Conversions</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    As an optional strategy module, you can model moving funds from Traditional accounts into Roth accounts—paying tax now in exchange for tax-free compounding and smaller future RMDs.
                  </p>
                  <p>
                    Pairing conversions with early retirement or lower-income "Gap Year" windows lets you test whether filling lower brackets today improves your lifetime after-tax outcome.
                  </p>
                </div>
              </div>

              {/* Tax Diversification */}
              <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm hover:shadow-md transition-shadow group">
                <div className="w-12 h-12 bg-[#141414]/5 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-[#141414] group-hover:text-white transition-colors">
                  <Wallet className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">Tax Diversification</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    A dollar in a Traditional IRA, Roth account, taxable Brokerage, or NQDC plan carries a very different after-tax value depending on when and how it is spent.
                  </p>
                  <p>
                    Balancing assets across tax-deferred, tax-free, and capital-gains buckets gives you control over your annual tax bill and flexibility as spending needs evolve.
                  </p>
                </div>
              </div>

              {/* 401(k) & Mega Backdoor Roth */}
              <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm hover:shadow-md transition-shadow group">
                <div className="w-12 h-12 bg-[#141414]/5 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-[#141414] group-hover:text-white transition-colors">
                  <Key className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">401(k) &amp; Mega Backdoor Roth</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    During working years, pre-tax 401(k) deferrals lower your current taxable income, while after-tax Mega Backdoor Roth contributions channel extra savings directly into tax-free growth under IRS 415(c) limits.
                  </p>
                  <p>
                    Decumulate indexes both limits for inflation, scales them by filing status, and tracks age 50+ and 60–63 catch-up milestones automatically.
                  </p>
                </div>
              </div>

              {/* Sources of Income */}
              <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm hover:shadow-md transition-shadow group">
                <div className="w-12 h-12 bg-[#141414]/5 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-[#141414] group-hover:text-white transition-colors">
                  <Briefcase className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">Income &amp; Cash-Flow Streams</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    Every year of the forecast coordinates <strong>W-2 Wages</strong>, <strong>Social Security</strong>, <strong>Dividends</strong>, <strong>RMDs</strong>, <strong>NQDC Payouts</strong>, and custom <strong>Financial Events</strong>.
                  </p>
                  <p>
                    You can inspect any age on the timeline to see exactly how your income, taxes, spending, and portfolio inflows or withdrawals balance out.
                  </p>
                </div>
              </div>

              {/* Savings & Drawdown Hierarchy */}
              <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm">
                <div className="w-12 h-12 bg-[#141414]/5 rounded-2xl flex items-center justify-center mb-6">
                  <Layers className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">Savings &amp; Drawdown Order</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    When cash flow is positive, surpluses flow automatically into your accounts in priority order:
                  </p>
                  <ol className="list-decimal pl-5 space-y-2">
                    <li><strong>Traditional 401(k):</strong> Pre-tax deferrals reduce taxable income dollar-for-dollar.</li>
                    <li><strong>Mega Backdoor Roth:</strong> After-tax surplus builds tax-free Roth capital.</li>
                    <li><strong>Brokerage:</strong> Remaining surplus invests in taxable equities and funds future spending gaps first.</li>
                  </ol>
                </div>
              </div>

              {/* NQDC Plan (IRC 409A) */}
              <div className="bg-white p-8 rounded-3xl border border-[#0D9488]/15 shadow-sm hover:shadow-md transition-shadow group">
                <div className="w-12 h-12 bg-[#0D9488]/10 text-[#0D9488] rounded-2xl flex items-center justify-center mb-6 group-hover:bg-[#0D9488] group-hover:text-white transition-colors">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold tracking-tight mb-4">NQDC Plan Strategy (409A)</h3>
                <div className="space-y-4 text-[#141414]/60 text-sm leading-relaxed">
                  <p>
                    A <strong>Nonqualified Deferred Compensation (NQDC)</strong> plan lets high earners stack multi-year pre-tax salary deferrals above 401(k) limits, compounding at market returns with zero annual dividend drag until vesting.
                  </p>
                  <p>
                    <strong>Critical Tax Trade-off:</strong> Under IRC Section 409A, <strong>both principal and all investment growth are taxed as ordinary income</strong> upon distribution—never at capital gains rates. However, NQDC payouts carry <strong>no 10% early withdrawal penalty</strong> before age 59½, making 5- or 10-year schedules an effective bridge for early retirement or lower-income years.
                  </p>
                </div>
              </div>
            </div>

            <section className="pt-12 border-t border-[#141414]/10">
              <h2 className="text-2xl font-bold tracking-tight mb-6">The Trade-off: Taxes vs. Total Wealth</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6">
                  <p className="text-[#141414]/60 text-sm leading-relaxed">
                    Minimizing taxes in any single year does not always maximize lifetime net worth or real purchasing power. When stress-testing retirement timelines, deferred compensation, or optional Roth conversions, keep three core dynamics in mind:
                  </p>
                  <ul className="space-y-4">
                    <li className="flex gap-3">
                      <div className="w-5 h-5 rounded-full bg-[#141414]/5 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">1</div>
                      <div>
                        <p className="text-xs font-bold uppercase tracking-tight">Earnings Horizon</p>
                        <p className="text-[#141414]/60 text-xs leading-relaxed">Retiring earlier or taking an optional gap year reduces peak-earning contributions and compounding time, which often outweighs incremental tax savings.</p>
                      </div>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-5 h-5 rounded-full bg-[#141414]/5 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">2</div>
                      <div>
                        <p className="text-xs font-bold uppercase tracking-tight">Opportunity Cost of Prepaying Tax</p>
                        <p className="text-[#141414]/60 text-xs leading-relaxed">Paying taxes earlier—such as funding a Roth conversion from brokerage funds—reduces invested capital today. It only comes out ahead when future tax rates are meaningfully higher.</p>
                      </div>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-5 h-5 rounded-full bg-[#141414]/5 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">3</div>
                      <div>
                        <p className="text-xs font-bold uppercase tracking-tight">Early Liquidity &amp; The 59½ Rule</p>
                        <p className="text-[#141414]/60 text-xs leading-relaxed">Drawing from Traditional accounts before age 59½ triggers a 10% federal penalty. Building brokerage, Roth, or vested NQDC liquidity keeps early-retirement cash flow penalty-free.</p>
                      </div>
                    </li>
                  </ul>
                </div>
                <div className="bg-[#141414]/5 p-8 rounded-2xl border border-[#141414]/5">
                  <h3 className="text-sm font-bold uppercase tracking-widest mb-4">Forecasting Best Practices</h3>
                  <div className="space-y-4">
                    <div className="bg-white p-4 rounded-xl shadow-sm">
                      <p className="text-xs font-bold mb-1">Track Purchasing Power</p>
                      <p className="text-[#141414]/60 text-[11px] leading-relaxed">Compare projected balances in today's dollars alongside nominal totals to verify that your portfolio sustains real spending through decades of inflation.</p>
                    </div>
                    <div className="bg-white p-4 rounded-xl shadow-sm">
                      <p className="text-xs font-bold mb-1">Coordinate Tax Windows</p>
                      <p className="text-[#141414]/60 text-[11px] leading-relaxed">Balance pre-tax deferrals (401k, NQDC) in peak earning years with Social Security timing, optional Roth conversions, and RMD management after age 73.</p>
                    </div>
                    <div className="bg-white p-4 rounded-xl shadow-sm">
                      <p className="text-xs font-bold mb-1">Inspect Transition Years</p>
                      <p className="text-[#141414]/60 text-[11px] leading-relaxed">Pin key ages on the chart—retirement, NQDC vesting, Social Security start, or major one-time expenses—to verify net savings, marginal brackets, and drawdown order.</p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="pt-12 border-t border-[#141414]/10">
              <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm flex flex-col md:flex-row gap-8 items-center">
                <div className="w-16 h-16 bg-[#F5F5F4] rounded-2xl flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-8 h-8 text-[#141414]" />
                </div>
                <div>
                  <h3 className="text-xl font-bold mb-2">Your Privacy &amp; Data Security</h3>
                  <p className="text-[#141414]/60 text-sm leading-relaxed">
                    We believe financial planning should be private. All calculations are performed locally in your browser. 
                    Your balances, income, and personal details are <strong>never uploaded to a server</strong>, never saved in a database, 
                    and never shared with third parties. Your inputs stay in your browser URL so you can bookmark or share scenarios locally.
                  </p>
                </div>
              </div>
            </section>
          </div>
          
          {/* Legacy Content */}
          {activeTab === 'legacy' && (
            <div className="space-y-12 pb-20">
              <section>
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
                  <div className="flex-1">
                    <h2 className="text-3xl font-bold tracking-tight mb-2">Succession & Legacy</h2>
                    <p className="text-sm text-[#141414]/50">Evaluating the net inheritance value for your beneficiaries.</p>
                  </div>
                  <div className="flex flex-wrap items-end gap-6 h-full">
                    <div className="w-full md:w-64 bg-white p-4 rounded-2xl border border-[#141414]/10 shadow-sm self-stretch flex flex-col justify-center">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-[#141414]/40" />
                          <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40">Snapshot Age</span>
                        </div>
                        <span className="text-sm font-bold text-[#141414]">{legacyAge}</span>
                      </div>
                      <input 
                        type="range"
                        min={params.currentAge}
                        max={100}
                        value={legacyAge}
                        onChange={(e) => setLegacyAge(parseInt(e.target.value))}
                        className="w-full h-1.5 bg-[#141414]/5 rounded-lg appearance-none cursor-pointer accent-[#141414]"
                      />
                      <div className="flex justify-between mt-2">
                        <span className="text-[8px] font-bold text-[#141414]/30 uppercase">Today</span>
                        <span className="text-[8px] font-bold text-[#141414]/30 uppercase">Age 100</span>
                      </div>
                    </div>

                    <div className="w-full md:w-64 bg-white p-4 rounded-2xl border border-[#141414]/10 shadow-sm self-stretch flex flex-col justify-center">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-[#141414]/40" />
                          <AppTooltip content="Beneficiary's estimated annual taxable income. Used to calculate their marginal bracket for the required 10-year distribution of Traditional assets.">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-[#141414]/40 cursor-help border-b border-dotted border-[#141414]/10">Heir Income</span>
                          </AppTooltip>
                        </div>
                        <span className="text-sm font-bold text-[#141414]">{formatCurrency(heirBaseIncome)}</span>
                      </div>
                      <input 
                        type="range"
                        min={0}
                        max={500000}
                        step={5000}
                        value={heirBaseIncome}
                        onChange={(e) => setHeirBaseIncome(parseInt(e.target.value))}
                        className="w-full h-1.5 bg-[#141414]/5 rounded-lg appearance-none cursor-pointer accent-[#141414]"
                      />
                      <div className="flex justify-between mt-2">
                        <span className="text-[8px] font-bold text-[#141414]/30 uppercase">$0</span>
                        <span className="text-[8px] font-bold text-[#141414]/30 uppercase">$500k</span>
                      </div>
                    </div>
                  </div>
                </div>

                {(() => {
                  const targetYear = results.years.find(y => y.age === legacyAge) || results.years[results.years.length - 1];
                  const nqdcEstateBalance = targetYear.nqdcBalance || 0;
                  const grossEstate = targetYear.brokerageBalance + targetYear.rothBalance + targetYear.traditionalBalance + nqdcEstateBalance;
                  
                  // Calculate estimated heir tax rate using 10-year rule for Traditional IRA
                  const ANNUAL_DISTRIBUTION = targetYear.traditionalBalance / 10;
                  const HEIR_STATUS = 'Single';
                  
                  // Simple tax estimation for the heir
                  const baselineTaxable = Math.max(0, heirBaseIncome - STANDARD_DEDUCTION[HEIR_STATUS]);
                  const combinedTaxable = Math.max(0, heirBaseIncome + ANNUAL_DISTRIBUTION - STANDARD_DEDUCTION[HEIR_STATUS]);
                  
                  // We use inflationFactor=1 for a "today's dollars" estimation of brackets
                  const baseTax = calculateTax(baselineTaxable, HEIR_STATUS, 1).tax;
                  const combinedTax = calculateTax(combinedTaxable, HEIR_STATUS, 1).tax;
                  
                  const annualAdditionalTax = combinedTax - baseTax;
                  const tradEstimatedTax = annualAdditionalTax * 10;

                  // Undistributed NQDC at death is Income in Respect of a Decedent (IRD) — ordinary income, no step-up in basis
                  const nqdcCombinedTaxable = Math.max(0, heirBaseIncome + nqdcEstateBalance - STANDARD_DEDUCTION[HEIR_STATUS]);
                  const nqdcEstimatedTax = nqdcEstateBalance > 0
                    ? calculateTax(nqdcCombinedTaxable, HEIR_STATUS, 1).tax - baseTax
                    : 0;

                  const totalEstimatedTax = tradEstimatedTax + nqdcEstimatedTax;
                  const totalTaxDeferredEstate = targetYear.traditionalBalance + nqdcEstateBalance;
                  const HEIR_TAX_RATE = totalTaxDeferredEstate > 0 ? totalEstimatedTax / totalTaxDeferredEstate : 0.25;
                  
                  const estimatedHeirTax = totalEstimatedTax;
                  const netToHeirs = grossEstate - estimatedHeirTax;

                  const pieData = [
                    { name: 'Brokerage', value: targetYear.brokerageBalance, color: '#6366F1' },
                    { name: 'Roth', value: targetYear.rothBalance, color: '#F27D26' },
                    { name: 'Traditional', value: targetYear.traditionalBalance, color: '#141414' },
                    ...(hasNqdc || nqdcEstateBalance > 0
                      ? [{ name: 'NQDC', value: nqdcEstateBalance, color: '#0D9488' }]
                      : []),
                  ];

                  // Adaptive analysis logic
                  const conversionYears = results.years.filter(y => y.isConverting);
                  const isCurrentlyConverting = conversionYears.length > 0;
                  const avgConversionRate = isCurrentlyConverting 
                    ? conversionYears.reduce((acc, y) => acc + y.marginalRate, 0) / conversionYears.length 
                    : 0;
                  
                  const isHighRateConversion = isCurrentlyConverting && avgConversionRate > (HEIR_TAX_RATE * 100);
                  const isHugeTradBalance = targetYear.traditionalBalance > 2000000;

                  return (
                    <div className="grid grid-cols-1 gap-8">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                          <p className="text-[10px] uppercase tracking-widest text-[#141414]/40 font-bold mb-1">Gross Estate</p>
                          <p className="text-2xl font-bold tabular-nums">
                            {formatCurrency(grossEstate)}
                          </p>
                          <p className="text-[10px] text-[#141414]/40 mt-1">Total assets remaining at age {legacyAge}.</p>
                        </div>
                        <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                          <p className="text-[10px] uppercase tracking-widest text-[#141414]/40 font-bold mb-1">Tax Liability for Heirs</p>
                          <p className="text-2xl font-bold tabular-nums text-red-500">
                            {formatCurrency(estimatedHeirTax)}
                          </p>
                          <p className="text-[10px] text-[#141414]/40 mt-1 italic">
                            Est. {(HEIR_TAX_RATE * 100).toFixed(1)}% avg. tax on Traditional IRA (10-yr rule){nqdcEstateBalance > 0 ? ' + undistributed NQDC (IRD)' : ''}.
                          </p>
                        </div>
                        <div className="bg-white p-6 rounded-2xl border border-[#141414]/5 shadow-sm">
                          <p className="text-[10px] uppercase tracking-widest text-[#141414]/40 font-bold mb-1">Net to Heirs (True Value)</p>
                          <p className="text-2xl font-bold tabular-nums text-green-600">
                            {formatCurrency(netToHeirs)}
                          </p>
                          <p className="text-[10px] text-[#141414]/40 mt-1">What your beneficiaries actually keep.</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                        <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                          <h3 className="text-lg font-bold mb-6">Inheritance Composition (Age {legacyAge})</h3>
                          <div className="h-[300px]">
                            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                              <PieChart>
                                <Pie
                                  data={pieData}
                                  cx="50%"
                                  cy="50%"
                                  innerRadius={60}
                                  outerRadius={100}
                                  paddingAngle={5}
                                  dataKey="value"
                                >
                                  {pieData.map((entry) => (
                                    <Cell key={entry.name} fill={entry.color} />
                                  ))}
                                </Pie>
                                <Tooltip 
                                  formatter={(value: number) => formatCurrency(value)}
                                  contentStyle={{ backgroundColor: '#fff', borderRadius: '12px', border: '1px solid rgba(20,20,20,0.1)', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)' }}
                                />
                                <Legend />
                              </PieChart>
                            </ResponsiveContainer>
                          </div>
                        </div>

                        <div className="space-y-4">
                          <div className={cn(
                            "p-6 rounded-2xl border transition-all",
                            isHighRateConversion ? "bg-amber-50 border-amber-200" : "bg-white border-[#141414]/5"
                          )}>
                            <div className="flex items-center gap-3 mb-4">
                              <ShieldAlert className={cn("w-5 h-5", isHighRateConversion ? "text-amber-500" : "text-[#141414]/20")} />
                              <h3 className="font-bold">Adaptive Strategic Feedback</h3>
                            </div>
                            <div className="text-sm text-[#141414]/60 leading-relaxed space-y-3">
                              {isHighRateConversion ? (
                                <>
                                  <p className="text-amber-900 font-medium">Warning: Potential Reverse Arbitrage</p>
                                  <p>
                                    Your current simulation converts assets at an average tax rate of <strong>{avgConversionRate.toFixed(1)}%</strong>. 
                                    However, we estimate your heirs might pay <strong>{(HEIR_TAX_RATE * 100).toFixed(1)}%</strong> on inherited Traditional assets.
                                  </p>
                                  <p>
                                    By paying tax now at a higher rate, you are reducing the "Gross Estate" more than you are saving the heirs in future taxes. This is why your <strong>Net to Heirs</strong> may be lower compared to a no-conversion strategy.
                                  </p>
                                </>
                              ) : isCurrentlyConverting ? (
                                <>
                                  <p className="text-green-700 font-medium">Success: Tax Arbitrage Optimal</p>
                                  <p>
                                    You are converting at an average rate of <strong>{avgConversionRate.toFixed(1)}%</strong>, which is lower than or equal to the estimated <strong>{(HEIR_TAX_RATE * 100).toFixed(1)}%</strong> heir bracket.
                                  </p>
                                  <p>
                                    This "buys" future tax-free growth for your heirs at a discount today, maximizing their final purchasing power.
                                  </p>
                                </>
                              ) : isHugeTradBalance ? (
                                <>
                                  <p className="text-red-700 font-medium">Alert: The Traditional "Tax Bomb"</p>
                                  <p>
                                    With over {formatCurrency(2000000)} in Traditional IRA assets at age {legacyAge}, your heirs face a massive mandatory liquidation under the SECURE Act 10-year rule.
                                  </p>
                                  <p>
                                    Consider Roth conversions to shift this weight into tax-free buckets, even if it slightly reduces the gross number, to shield them from high future marginal brackets.
                                  </p>
                                </>
                              ) : (
                                <p>
                                  Your current plan balances tax-deferred growth with a manageable distribution for heirs. To optimize further, look at the "Arbitrage Gap" between your current tax bracket and your beneficiaries' likely future brackets.
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="bg-[#141414] text-white p-6 rounded-2xl shadow-xl">
                            <div className="flex items-center gap-3 mb-4 font-bold">
                              <Heart className="w-5 h-5 text-red-500" />
                              <h3>Estate Planning Pillars</h3>
                            </div>
                            <div className="space-y-4 text-xs text-white/70 leading-relaxed">
                              <p>
                                <strong className="text-white">Step-Up In Basis:</strong> Brokerage assets receive a "step-up" at death, making all prior gains tax-free for heirs.
                              </p>
                              <p>
                                <strong className="text-white">The 10-Year Rule:</strong> Most heirs must empty Traditional IRAs within 10 years, potentially pushing them into their highest career tax brackets.
                              </p>
                              <p>
                                <strong className="text-white">Roth Flexibility:</strong> Inherited Roth IRAs are tax-free and not subject to RMDs during the 10-year window, allowing for maximum compound growth.
                              </p>
                              <p>
                                <strong className="text-white">NQDC Plans (IRD):</strong> Undistributed NQDC balances receive no step-up in basis and are taxed as ordinary income (Income in Respect of a Decedent) to beneficiaries when paid out.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="bg-white p-8 rounded-3xl border border-[#141414]/5 shadow-sm">
                        <div className="flex items-center gap-3 mb-6 font-bold text-xl text-[#141414]">
                          <DollarSign className="w-6 h-6 text-[#141414]/20" />
                          <span>Advisor Perspective: Purchasing Power vs. Balance</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-sm leading-relaxed text-[#141414]/60">
                          <div className="space-y-4">
                            <p>
                              A lower "Net to Heirs" doesn't always mean a failed strategy. If you pay taxes at 24% today to avoid a 37% hit for your heirs later, you've saved them money in real terms, even if the absolute dollar amount in the account was slightly higher yesterday.
                            </p>
                          </div>
                          <div className="space-y-4">
                            <p>
                              The <strong>effective tax inheritance rate</strong> is the ultimate metric. By shifting from tax-trapped Traditional dollars to "clean" Roth dollars, you provide your family with flexibility and shield them from future legislative tax hikes.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </section>
            </div>
          )}


          {/* Methodology & Disclosures Content */}
          <div className={cn(
            "space-y-12 pb-20",
            activeTab === 'methodology' ? "block" : "hidden"
          )}>
            <section>
              <h2 className="text-3xl font-bold tracking-tight mb-8">Simulation Methodology & Logic</h2>
              <div className="grid grid-cols-1 gap-8">
                <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                  <div className="space-y-12">
                    <div className="space-y-6">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#141414]/5 flex items-center justify-center text-[10px] font-bold">01</div>
                        <h4 className="text-xs font-bold uppercase tracking-widest text-[#141414]/40">Predictions & Growth</h4>
                      </div>
                      <ul className="space-y-4 text-sm text-[#141414]/60">
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Income:</strong> W-2 income grows annually by the "Annual Income Increase %" until retirement (or adjusts during an optional gap-year window).</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Social Security:</strong> Assumes a full work history (since age 23) to estimate benefits. Benefits are adjusted for inflation annually.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Market:</strong> All account balances earn the same total annual "Market Growth Rate %" (compounded). For Brokerage accounts, price appreciation equals Market Growth Rate minus dividend yields so dividends are part of total return rather than double-counted.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Inflation:</strong> Spending needs, tax brackets, standard deductions, and 401(k)/Mega Backdoor contributions and IRS limits are adjusted annually by the "Inflation Rate %".</p>
                        </li>
                      </ul>
                    </div>

                    <div className="space-y-6">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#141414]/5 flex items-center justify-center text-[10px] font-bold">02</div>
                        <h4 className="text-xs font-bold uppercase tracking-widest text-[#141414]/40">Tax Logic</h4>
                      </div>
                      <ul className="space-y-4 text-sm text-[#141414]/60">
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Brackets:</strong> Uses current 2026 Federal Income Tax brackets (Single/MFJ) as the baseline. These brackets and standard deductions are adjusted annually by the "Inflation Rate %" to prevent "bracket creep" over time.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">SS Tax:</strong> Social Security is taxed based on "Combined Income" (AGI + 50% of SS). Up to 85% of benefits can be taxable.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Cap. Gains:</strong> Long-term capital gains tax is calculated on brokerage withdrawals based on the account's cost basis. It uses the 0% / 15% / 20% federal LTCG brackets, applied "on top" of ordinary income.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Dividends:</strong> Brokerage assets generate annual qualified and ordinary dividends. Ordinary dividends are taxed at regular income rates, while qualified dividends use the same "ladder" as LTCG (0%/15%/20%). Dividends are automatically reinvested, increasing the account's cost basis.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">NQDC (IRC 409A):</strong> Pre-tax NQDC deferrals reduce ordinary income in each election's contribution year and compound as independent tranches at the market growth rate without dividend drag. Upon vesting, both principal and all investment earnings are taxed 100% as ordinary income (never short-term or long-term capital gains), count toward Social Security Combined Income, stack beneath LTCG brackets, and are exempt from the 10% early withdrawal penalty before age 59.5. For 5- and 10-year schedules, each tranche's remaining balance continues compounding independently with recalculating annual installments.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Penalties:</strong> A 10% early withdrawal penalty is applied to Traditional withdrawals before age 59.5 (NQDC distributions are exempt under IRC 409A).</p>
                        </li>
                      </ul>
                    </div>

                    <div className="space-y-6">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#141414]/5 flex items-center justify-center text-[10px] font-bold">03</div>
                        <h4 className="text-xs font-bold uppercase tracking-widest text-[#141414]/40">Net Savings & Funding</h4>
                      </div>
                      <ul className="space-y-4 text-sm text-[#141414]/60">
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Savings:</strong> Any positive net savings (income &gt; spending + taxes) are automatically reinvested into the Brokerage account.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Funding Priority:</strong> When net savings are negative, the engine pulls from accounts in this order: 1. Brokerage &rarr; 2. Traditional &rarr; 3. Roth. However, if "Avoid Early Penalty" is enabled and the individual is under age 59.5, the engine prioritizes Roth before Traditional to bypass the 10% federal penalty.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">RMDs:</strong> Calculated starting at age 73 using the IRS Uniform Lifetime Table (Divisor decreases annually).</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">401(k) &amp; Mega Backdoor Indexing:</strong> Traditional 401(k) deferrals and Mega Backdoor Roth contributions adjust each working year with inflation and scale with filing status (1× per-individual limits for Single; 2× combined limits for Married Filing Jointly assuming two participating spouses). 2026 per-person baseline: $24,500 IRC 402(g) elective deferral ($49,000 MFJ) in $500 COLA steps, +$8,000 catch-up at age 50+ (+$16,000 MFJ), +$11,250 SECURE 2.0 super catch-up at ages 60–63 (+$22,500 MFJ), and $72,000 IRC 415(c) total plan limit ($144,000 MFJ) in $1,000 COLA steps. Catch-up deferrals sit above the 415(c) cap; enabling "Max IRS" automatically tracks these indexed limits and age catch-up milestones every year.</p>
                        </li>
                        <li>
                          <p><strong className="text-[#141414] text-xs uppercase tracking-tight">Conversions:</strong> Roth conversions are treated as taxable income and moved from Traditional to Roth accounts.</p>
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="pt-12 border-t border-[#141414]/10">
              <h2 className="text-3xl font-bold tracking-tight mb-8">Simulation Self-Critique & Technical Limitations</h2>
              <div className="grid grid-cols-1 gap-8">
                <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                  <h3 className="text-xl font-bold mb-4">Tax Complexities Not Modeled</h3>
                  <ul className="space-y-4 text-sm text-[#141414]/60">
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26] mt-1.5 shrink-0" />
                      <p><strong>State Income Taxes:</strong> This simulation models Federal Income Tax only. State taxes (ranging from 0% to 13%+) can significantly affect net cash flow, NQDC payouts, and the benefit of optional Roth conversions, especially when relocating between high-tax and low-tax states.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26] mt-1.5 shrink-0" />
                      <p><strong>Net Investment Income Tax (NIIT):</strong> The 3.8% surtax on investment income for high earners (MAGI &gt; $250k MFJ) is not included in the calculation.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26] mt-1.5 shrink-0" />
                      <p><strong>Internal Gains Distributions:</strong> While the model accounts for annual dividends, it does not model one-off internal capital gains distributions that active funds sometimes generate, creating additional tax drag.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26] mt-1.5 shrink-0" />
                      <p><strong>Medicare IRMAA:</strong> High income from RMDs, NQDC lump-sum payouts, or large Roth conversions can trigger Income-Related Monthly Adjustment Amounts (IRMAA), increasing Medicare Part B and D premiums by thousands per year.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#0D9488] mt-1.5 shrink-0" />
                      <p><strong>NQDC FICA Timing, 409A Penalties &amp; Credit Risk:</strong> Under IRC 3121(v)(2), FICA (Social Security &amp; Medicare) taxes on NQDC are typically assessed when earned/vested rather than at distribution; because Decumulate models federal income tax only, FICA is excluded. Real-world NQDC plans are also subject to strict IRC 409A distribution triggers (violations carry a 20% penalty plus interest) and remain unfunded corporate obligations exposed to employer bankruptcy/creditor risk.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#F27D26] mt-1.5 shrink-0" />
                      <p><strong>Qualified Charitable Distributions (QCDs):</strong> The model does not account for the ability to satisfy RMDs via tax-free distributions to charities, which is a common strategy for reducing taxable income.</p>
                    </li>
                  </ul>
                </div>

                <div className="bg-white p-8 rounded-2xl border border-[#141414]/5 shadow-sm">
                  <h3 className="text-xl font-bold mb-4">Structural Assumptions</h3>
                  <ul className="space-y-4 text-sm text-[#141414]/60">
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#141414] mt-1.5 shrink-0" />
                      <p><strong>Sequence of Returns Risk:</strong> The model assumes a constant growth rate. A market crash early in retirement (Sequence Risk) can drastically change the outcome, even if the average return matches the simulation.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#141414] mt-1.5 shrink-0" />
                      <p><strong>Inherited IRAs & SECURE Act:</strong> The model does not account for the "10-year rule" for non-spouse beneficiaries, which forces rapid liquidation and potentially high tax rates for heirs.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#141414] mt-1.5 shrink-0" />
                      <p><strong>Health Savings Accounts (HSAs):</strong> The "triple tax advantage" of HSAs is not modeled, though they represent a significant component of many retirement strategies.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#141414] mt-1.5 shrink-0" />
                      <p><strong>Alternative Minimum Tax (AMT):</strong> Complex tax situations involving AMT or specific state-level tax exclusions are beyond the scope of this simplified calculator.</p>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#141414] mt-1.5 shrink-0" />
                      <p><strong>Social Security Provisions:</strong> Complex rules like the Windfall Elimination Provision (WEP) or Government Pension Offset (GPO) are not considered.</p>
                    </li>
                  </ul>
                </div>
              </div>
            </section>

            <section className="pt-12 border-t border-[#141414]/10">
              <div className="bg-red-50 p-8 rounded-2xl border border-red-100">
                <div className="flex items-center gap-3 mb-4 text-red-700">
                  <ShieldAlert className="w-6 h-6" />
                  <h3 className="text-xl font-bold">Legal Disclaimer & Indemnification</h3>
                </div>
                <div className="space-y-4 text-sm text-red-700/80 leading-relaxed">
                  <p>
                    <strong>NOT FINANCIAL ADVICE:</strong> This tool is provided "AS IS" for educational and illustrative purposes only. The calculations are based on simplified assumptions and should not be used as the sole basis for any financial, tax, or legal decisions. The creator is not a financial advisor, CPA, or attorney.
                  </p>
                  <p>
                    <strong>NO WARRANTIES:</strong> There are no warranties, expressed or implied, regarding the accuracy, completeness, or reliability of the results provided by this simulation. Future market performance, tax laws, and inflation rates are unpredictable. Actual results will vary, potentially significantly, from these projections.
                  </p>
                  <p>
                    <strong>INDEMNIFICATION:</strong> By using this tool, you agree to indemnify, defend, and hold harmless the creator, developers, and hosting services from any and all claims, losses, liabilities, or damages (including legal fees) arising from your use of or reliance on this simulation. You assume full and sole responsibility for your financial decisions and outcomes.
                  </p>
                  <p>
                    <strong>PROFESSIONAL CONSULTATION:</strong> Tax laws are complex, highly individual, and subject to frequent change. Always consult with a qualified tax professional, CPA, or certified financial planner (CFP) before making major retirement, tax, deferred compensation, or estate planning decisions.
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
        <AnimatePresence>
          <EventModal />
        </AnimatePresence>
      </main>

      {/* Mobile Sticky Bottom Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-[#141414]/10 shadow-[0_-4px_12px_rgba(0,0,0,0.05)] px-4 py-2 flex flex-col gap-1.5 pb-safe">
        {/* Branding & Current Tab Name */}
        <div className="flex items-center justify-between border-b border-[#141414]/5 pb-1 px-1">
          <div className="flex items-center gap-1.5">
            <Calculator className="w-3.5 h-3.5 text-[#141414]" />
            <span className="text-[11px] font-extrabold tracking-tight text-[#141414]">Decumulate</span>
          </div>
          <span className="text-[8px] font-bold text-[#141414]/40 uppercase tracking-widest">
            {activeTab === 'dashboard' && 'Dashboard'}
            {activeTab === 'inputs' && 'Inputs & Strategy'}
            {activeTab === 'education' && 'Education'}
            {activeTab === 'methodology' && 'Methodology'}
            {activeTab === 'legacy' && 'Legacy & Succession'}
          </span>
        </div>

        {/* Tab Buttons */}
        <div className="grid grid-cols-5 gap-1">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={cn(
              "flex flex-col items-center justify-center py-1 rounded-xl transition-all",
              activeTab === 'dashboard' 
                ? "text-[#F27D26] bg-[#F27D26]/5 font-bold" 
                : "text-[#141414]/50 hover:text-[#141414]/80"
            )}
          >
            <LayoutDashboard className="w-5 h-5 mb-0.5" />
            <span className="text-[9px] tracking-tight">Dashboard</span>
          </button>

          <button
            onClick={() => setActiveTab('legacy')}
            className={cn(
              "flex flex-col items-center justify-center py-1 rounded-xl transition-all",
              activeTab === 'legacy' 
                ? "text-[#F27D26] bg-[#F27D26]/5 font-bold" 
                : "text-[#141414]/50 hover:text-[#141414]/80"
            )}
          >
            <Heart className="w-5 h-5 mb-0.5" />
            <span className="text-[9px] tracking-tight">Legacy</span>
          </button>

          <button
            onClick={() => setActiveTab('inputs')}
            className={cn(
              "flex flex-col items-center justify-center py-1 rounded-xl transition-all",
              activeTab === 'inputs' 
                ? "text-[#F27D26] bg-[#F27D26]/5 font-bold" 
                : "text-[#141414]/50 hover:text-[#141414]/80"
            )}
          >
            <Sliders className="w-5 h-5 mb-0.5" />
            <span className="text-[9px] tracking-tight">Inputs</span>
          </button>

          <button
            onClick={() => setActiveTab('education')}
            className={cn(
              "flex flex-col items-center justify-center py-1 rounded-xl transition-all",
              activeTab === 'education' 
                ? "text-[#F27D26] bg-[#F27D26]/5 font-bold" 
                : "text-[#141414]/50 hover:text-[#141414]/80"
            )}
          >
            <GraduationCap className="w-5 h-5 mb-0.5" />
            <span className="text-[9px] tracking-tight">Education</span>
          </button>

          <button
            onClick={() => setActiveTab('methodology')}
            className={cn(
              "flex flex-col items-center justify-center py-1 rounded-xl transition-all",
              activeTab === 'methodology' 
                ? "text-[#F27D26] bg-[#F27D26]/5 font-bold" 
                : "text-[#141414]/50 hover:text-[#141414]/80"
            )}
          >
            <Info className="w-5 h-5 mb-0.5" />
            <span className="text-[9px] tracking-tight">Method</span>
          </button>
        </div>
      </div>
    </div>
  );
}
