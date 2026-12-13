import React from 'react';
import { motion } from 'motion/react';
import { X, ArrowRight, Check, Info } from 'lucide-react';
import { RothOptimizationResult } from '../lib/rothOptimizer';

interface RothOptimizerModalProps {
  result: RothOptimizationResult;
  onApplyRecommended: () => void;
  onDisableConversions: () => void;
  onOpenLegacy: () => void;
  onClose: () => void;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

const formatSigned = (value: number) =>
  `${value >= 0 ? '+' : '−'}${formatCurrency(Math.abs(value))}`;

export const RothOptimizerModal: React.FC<RothOptimizerModalProps> = ({
  result,
  onApplyRecommended,
  onDisableConversions,
  onOpenLegacy,
  onClose,
}) => {
  const isFound = result.status === 'found';
  const rec = result.recommended;
  const base = result.baseline;
  const curr = result.current;

  const isAlreadyOptimal =
    isFound &&
    curr.enabled &&
    curr.startAge === rec.startAge &&
    curr.duration === rec.duration &&
    curr.annualConversion === rec.annualConversion;

  const showCurrentColumn =
    curr.enabled &&
    !isAlreadyOptimal &&
    Math.abs(curr.netToHeirs - base.netToHeirs) > 100;

  const endAge = rec.startAge + rec.duration - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 6 }}
        transition={{ duration: 0.16 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl border border-[#141414]/10 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="px-6 pt-6 pb-5 border-b border-[#141414]/8 flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#141414]/45 tracking-wide">
              Roth Conversion Analysis · Legacy Age {result.legacyAge} · {result.heirFilingStatus} Heir ({formatCurrency(result.heirBaseIncome)}/yr)
            </p>
            <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-[#141414] [text-wrap:balance]">
              {result.headline}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close optimizer"
            className="p-1.5 rounded-lg text-[#141414]/45 hover:text-[#141414] hover:bg-[#141414]/5 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* Primary Verdict Strip */}
          {isFound ? (
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#141414]/8">
              <div className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
                  Projected Legacy Gain vs. No Conversions
                </span>
                <div className="text-3xl font-bold text-[#0F766E] tabular-nums tracking-tight">
                  {formatSigned(result.gainVsBaseline)}
                </div>
                <p className="text-xs text-[#141414]/55 tabular-nums">
                  {formatSigned(result.gainVsBaselineReal)} in today&rsquo;s purchasing power · Ages {rec.startAge}–{endAge} ({rec.duration} {rec.duration === 1 ? 'yr' : 'yrs'})
                </p>
              </div>
              {showCurrentColumn && Math.abs(result.gainVsCurrent) >= 1000 && (
                <div className="sm:text-right space-y-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                    vs. Current Setting
                  </span>
                  <div className="text-lg font-bold text-[#141414] tabular-nums">
                    {formatSigned(result.gainVsCurrent)}
                  </div>
                  <p className="text-[11px] text-[#141414]/50 tabular-nums">
                    Currently {formatCurrency(curr.annualConversion)}/yr (ages {curr.startAge}–{curr.startAge + curr.duration - 1})
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2 pb-6 border-b border-[#141414]/8">
              <p className="text-sm text-[#141414]/75 leading-relaxed">
                {result.summary}
              </p>
              {curr.enabled && result.gainVsCurrent > 1000 && (
                <p className="text-xs font-semibold text-[#0F766E] tabular-nums">
                  Turning off your current {formatCurrency(curr.annualConversion)}/yr conversion recovers {formatSigned(result.gainVsCurrent)} ({formatSigned(result.gainVsCurrentReal)} today&rsquo;s $) in Net to Heirs.
                </p>
              )}
            </div>
          )}

          {/* Side-by-side Metrics Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#141414]/10 text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                  <th className="py-2 pr-3">Metric (through Age {result.legacyAge})</th>
                  <th className="py-2 px-3 text-right">No Conversions</th>
                  {showCurrentColumn && (
                    <th className="py-2 px-3 text-right">Current</th>
                  )}
                  {isFound && (
                    <th className="py-2 pl-3 text-right text-[#0F766E]">Recommended</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141414]/6 text-[13px] tabular-nums">
                <tr>
                  <td className="py-2.5 pr-3 font-semibold text-[#141414]">Net to Heirs</td>
                  <td className="py-2.5 px-3 text-right text-[#141414]/75 font-medium">
                    {formatCurrency(base.netToHeirs)}
                  </td>
                  {showCurrentColumn && (
                    <td className="py-2.5 px-3 text-right text-[#141414]/75">
                      {formatCurrency(curr.netToHeirs)}
                    </td>
                  )}
                  {isFound && (
                    <td className="py-2.5 pl-3 text-right font-bold text-[#0F766E]">
                      {formatCurrency(rec.netToHeirs)}
                    </td>
                  )}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-[#141414]/65">Net to Heirs (Today&rsquo;s $)</td>
                  <td className="py-2.5 px-3 text-right text-[#141414]/65">
                    {formatCurrency(base.netToHeirsReal)}
                  </td>
                  {showCurrentColumn && (
                    <td className="py-2.5 px-3 text-right text-[#141414]/65">
                      {formatCurrency(curr.netToHeirsReal)}
                    </td>
                  )}
                  {isFound && (
                    <td className="py-2.5 pl-3 text-right font-semibold text-[#0F766E]">
                      {formatCurrency(rec.netToHeirsReal)}
                    </td>
                  )}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-[#141414]/65">Estimated Heir Tax</td>
                  <td className="py-2.5 px-3 text-right text-[#141414]/65">
                    {formatCurrency(base.estimatedHeirTax)}
                  </td>
                  {showCurrentColumn && (
                    <td className="py-2.5 px-3 text-right text-[#141414]/65">
                      {formatCurrency(curr.estimatedHeirTax)}
                    </td>
                  )}
                  {isFound && (
                    <td className="py-2.5 pl-3 text-right text-[#141414]">
                      {formatCurrency(rec.estimatedHeirTax)}
                    </td>
                  )}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-[#141414]/65">Cumulative RMDs</td>
                  <td className="py-2.5 px-3 text-right text-[#141414]/65">
                    {formatCurrency(base.totalRmdPaidToLegacy)}
                  </td>
                  {showCurrentColumn && (
                    <td className="py-2.5 px-3 text-right text-[#141414]/65">
                      {formatCurrency(curr.totalRmdPaidToLegacy)}
                    </td>
                  )}
                  {isFound && (
                    <td className="py-2.5 pl-3 text-right text-[#141414]">
                      {formatCurrency(rec.totalRmdPaidToLegacy)}
                    </td>
                  )}
                </tr>
                {(base.totalIrmaaToLegacy > 0 || rec.totalIrmaaToLegacy > 0 || curr.totalIrmaaToLegacy > 0) && (
                  <tr>
                    <td className="py-2.5 pr-3 text-[#141414]/65">Lifetime Medicare IRMAA</td>
                    <td className="py-2.5 px-3 text-right text-[#141414]/65">
                      {formatCurrency(base.totalIrmaaToLegacy)}
                    </td>
                    {showCurrentColumn && (
                      <td className="py-2.5 px-3 text-right text-[#141414]/65">
                        {formatCurrency(curr.totalIrmaaToLegacy)}
                      </td>
                    )}
                    {isFound && (
                      <td className="py-2.5 pl-3 text-right text-[#141414]">
                        {formatCurrency(rec.totalIrmaaToLegacy)}
                      </td>
                    )}
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Why Section */}
          <div className="space-y-2.5 pt-2 border-t border-[#141414]/8">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#141414]/50">
              {isFound ? 'Why this strategy wins' : 'Why conversions hurt in this scenario'}
            </h4>
            <ul className="space-y-2">
              {result.reasons.map((reason, idx) => (
                <li
                  key={idx}
                  className="text-[13px] text-[#141414]/75 leading-relaxed flex items-start gap-2.5"
                >
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#141414]/35 shrink-0" />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Practical Caveat */}
          {result.caveat && (
            <div className="flex items-start gap-2.5 pt-4 border-t border-[#141414]/8 text-xs text-[#141414]/60 leading-relaxed">
              <Info className="w-4 h-4 text-[#141414]/40 shrink-0 mt-0.5" />
              <p>{result.caveat}</p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-[#F5F5F4]/70 border-t border-[#141414]/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={onOpenLegacy}
            className="text-xs font-semibold text-[#141414]/65 hover:text-[#141414] inline-flex items-center gap-1 transition-colors cursor-pointer self-start sm:self-center"
          >
            Adjust heir assumptions in Legacy
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-2.5 self-end sm:self-center">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#141414]/70 hover:text-[#141414] hover:bg-[#141414]/5 transition-colors cursor-pointer"
            >
              Close
            </button>

            {isFound ? (
              isAlreadyOptimal ? (
                <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E]/10 text-[#0F766E] text-xs font-semibold">
                  <Check className="w-3.5 h-3.5" />
                  Already Applied
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onApplyRecommended}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#141414] text-white text-xs font-semibold hover:bg-[#141414]/90 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Apply Strategy
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )
            ) : curr.enabled ? (
              <button
                type="button"
                onClick={onDisableConversions}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#141414] text-white text-xs font-semibold hover:bg-[#141414]/90 transition-colors cursor-pointer whitespace-nowrap"
              >
                Turn Off Conversions
              </button>
            ) : null}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
