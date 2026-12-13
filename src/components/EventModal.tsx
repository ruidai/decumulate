import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { ArrowDownToLine, Plus, Trash2, X, Zap } from 'lucide-react';
import { OneTimeEvent } from '../types';

interface EventModalProps {
  age: number;
  currentAge: number;
  inflationRate: number;
  existingEvents: OneTimeEvent[];
  onAddEvent: (event: OneTimeEvent) => void;
  onRemoveEvent: (id: string) => void;
  onClose: () => void;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

export const EventModal: React.FC<EventModalProps> = ({
  age,
  currentAge,
  inflationRate,
  existingEvents,
  onAddEvent,
  onRemoveEvent,
  onClose,
}) => {
  const [eventName, setEventName] = useState('');
  const [eventAmount, setEventAmount] = useState(100000);
  const [eventType, setEventType] = useState<'expense' | 'inflow'>('expense');

  const yearsDiff = Math.max(0, age - currentAge);
  const inflationFactor = Math.pow(1 + inflationRate, yearsDiff);
  const projectedNominal = eventAmount * inflationFactor;

  const handleAdd = () => {
    if (eventAmount <= 0) return;
    onAddEvent({
      id: Math.random().toString(36).slice(2, 11),
      age,
      name: eventName.trim() || (eventType === 'expense' ? 'Major Expense' : 'Cash Inflow'),
      amount: eventType === 'expense' ? -eventAmount : eventAmount,
      type: eventType,
    });
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-[#141414]/40 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        className="relative bg-white w-full max-w-md rounded-2xl border border-[#141414]/10 shadow-2xl overflow-hidden z-10"
      >
        <div className="p-6 border-b border-[#141414]/8 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold tracking-tight text-[#141414]">
              Financial Events · Age {age}
            </h3>
            <p className="text-xs text-[#141414]/50 mt-0.5">
              Enter amounts in today&rsquo;s dollars—Decumulate automatically adjusts for inflation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#141414]/5 text-[#141414]/50 hover:text-[#141414] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {existingEvents.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#141414]/45">
                Scheduled at Age {age}
              </div>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {existingEvents.map((e) => (
                  <div
                    key={e.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#F5F5F4] border border-[#141414]/8"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {e.type === 'expense' ? (
                        <ArrowDownToLine className="w-4 h-4 text-red-600 shrink-0" />
                      ) : (
                        <Zap className="w-4 h-4 text-[#0F766E] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#141414] truncate">
                          {e.name}
                        </div>
                        <div className="text-[11px] text-[#141414]/55 tabular-nums">
                          {formatCurrency(Math.abs(e.amount))} today ({formatCurrency(Math.abs(e.amount) * inflationFactor)} at age {age})
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveEvent(e.id)}
                      className="p-1.5 rounded-lg hover:bg-red-50 text-[#141414]/40 hover:text-red-600 transition-colors cursor-pointer"
                      aria-label={`Remove ${e.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F5F5F4] rounded-xl border border-[#141414]/8">
              <button
                type="button"
                onClick={() => setEventType('expense')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  eventType === 'expense'
                    ? 'bg-[#141414] text-white'
                    : 'text-[#141414]/60 hover:text-[#141414]'
                }`}
              >
                One-Time Expense
              </button>
              <button
                type="button"
                onClick={() => setEventType('inflow')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  eventType === 'inflow'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#141414]/60 hover:text-[#141414]'
                }`}
              >
                Cash Inflow
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#141414]/65 block">
                Event Name
              </label>
              <input
                type="text"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                placeholder={eventType === 'expense' ? 'e.g., College Tuition, Home Remodel' : 'e.g., Inheritance, Home Downsize'}
                className="w-full px-3.5 py-2.5 bg-[#F5F5F4] rounded-xl border border-[#141414]/10 text-sm text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]/15"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#141414]/65 block">
                Amount (Today&rsquo;s Dollars)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[#141414]/45">
                  $
                </span>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={eventAmount}
                  onChange={(e) => setEventAmount(Math.max(0, Number(e.target.value)))}
                  className="w-full pl-7 pr-3.5 py-2.5 bg-[#F5F5F4] rounded-xl border border-[#141414]/10 text-sm font-semibold tabular-nums text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]/15"
                />
              </div>
              {yearsDiff > 0 && (
                <p className="text-[11px] text-[#141414]/55 tabular-nums">
                  Projected at age {age} ({(inflationRate * 100).toFixed(1)}% inflation):{' '}
                  <strong className="text-[#141414]">{formatCurrency(projectedNominal)}</strong>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleAdd}
              className="w-full py-2.5 rounded-xl bg-[#141414] hover:bg-[#141414]/90 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add {eventType === 'expense' ? 'Expense' : 'Inflow'} at Age {age}
            </button>
          </div>
        </div>
      </motion.div>
    </div>,
    document.body
  );
};
