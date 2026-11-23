import React, { useState, useRef, useEffect } from 'react';
import { Calendar, ChevronDown, X, Check } from 'lucide-react';
import { TimeframeOption } from '../types';

interface PipelineDateFilterProps {
  timeframe: TimeframeOption;
  startDate?: string;
  endDate?: string;
  onDateFilterChange: (timeframe: TimeframeOption, startDate?: string, endDate?: string) => void;
}

export function PipelineDateFilter({
  timeframe,
  startDate = '',
  endDate = '',
  onDateFilterChange,
}: PipelineDateFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Local draft states inside popover
  const [draftTimeframe, setDraftTimeframe] = useState<TimeframeOption>(timeframe);
  const [draftStartDate, setDraftStartDate] = useState(startDate);
  const [draftEndDate, setDraftEndDate] = useState(endDate);

  // Sync draft state with props when opening
  useEffect(() => {
    if (isOpen) {
      setDraftTimeframe(timeframe);
      setDraftStartDate(startDate);
      setDraftEndDate(endDate);
    }
  }, [isOpen, timeframe, startDate, endDate]);

  // Click outside listener
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Format button label
  const getButtonLabel = () => {
    if (startDate && endDate) {
      if (startDate === endDate) return startDate;
      return `${startDate} → ${endDate}`;
    }
    if (startDate) return `From ${startDate}`;
    if (endDate) return `Until ${endDate}`;

    switch (timeframe) {
      case 'daily':
      case 'today':
        return 'Today';
      case 'yesterday':
        return 'Yesterday';
      case 'weekly':
        return 'This Week';
      case 'monthly':
        return 'This Month';
      default:
        return 'All Time';
    }
  };

  const isFiltered = (timeframe !== 'all' && timeframe !== 'custom') || !!startDate || !!endDate;

  const handleApply = () => {
    if (draftStartDate || draftEndDate) {
      onDateFilterChange('custom', draftStartDate, draftEndDate);
    } else {
      onDateFilterChange(draftTimeframe, '', '');
    }
    setIsOpen(false);
  };

  const handleReset = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDraftTimeframe('all');
    setDraftStartDate('');
    setDraftEndDate('');
    onDateFilterChange('all', '', '');
    setIsOpen(false);
  };

  const handlePresetSelect = (preset: TimeframeOption) => {
    setDraftTimeframe(preset);
    setDraftStartDate('');
    setDraftEndDate('');
    onDateFilterChange(preset, '', '');
    setIsOpen(false);
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`h-[38px] text-[13px] font-medium rounded-md px-3 border flex items-center gap-2 transition-all cursor-pointer ${
          isFiltered
            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-[#007e3a] text-[#007e3a] dark:text-emerald-400 font-semibold shadow-xs'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
        }`}
        title="Filter deals by date"
      >
        <Calendar className="h-3.5 w-3.5 text-slate-400 dark:text-slate-400 shrink-0" />
        <span className="whitespace-nowrap">{getButtonLabel()}</span>

        {isFiltered ? (
          <span
            role="button"
            tabIndex={0}
            onClick={handleReset}
            className="p-0.5 rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 transition-colors"
            title="Clear date filter"
          >
            <X className="h-3 w-3" />
          </span>
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        )}
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <div className="absolute right-0 top-full mt-1.5 w-[360px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#007e3a]" />
              Filter by Date
            </span>
            {isFiltered && (
              <button
                type="button"
                onClick={handleReset}
                className="text-[11px] font-medium text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
              >
                Clear filter
              </button>
            )}
          </div>

          {/* 2-Pane Body */}
          <div className="flex divide-x divide-slate-100 dark:divide-slate-800">
            {/* Left: Quick Presets */}
            <div className="w-[130px] p-2 space-y-0.5 shrink-0 bg-slate-50/30 dark:bg-slate-900/30">
              <p className="px-2 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Presets
              </p>
              {[
                { id: 'all' as TimeframeOption, label: 'All Time' },
                { id: 'today' as TimeframeOption, label: 'Today' },
                { id: 'yesterday' as TimeframeOption, label: 'Yesterday' },
                { id: 'weekly' as TimeframeOption, label: 'This Week' },
                { id: 'monthly' as TimeframeOption, label: 'This Month' },
              ].map(preset => {
                const isActive =
                  !draftStartDate &&
                  !draftEndDate &&
                  (draftTimeframe === preset.id || (preset.id === 'today' && draftTimeframe === 'daily'));

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetSelect(preset.id)}
                    className={`w-full text-left px-2 py-1.5 text-xs rounded-md font-medium transition-colors cursor-pointer flex items-center justify-between ${
                      isActive
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-[#007e3a] dark:text-emerald-400 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span>{preset.label}</span>
                    {isActive && <Check className="h-3 w-3 text-[#007e3a] dark:text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Right: Custom Date Range */}
            <div className="flex-1 p-3 flex flex-col justify-between">
              <div>
                <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  Custom Range
                </p>

                <div className="space-y-2">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400 block mb-1">
                      From
                    </label>
                    <input
                      type="date"
                      value={draftStartDate}
                      onChange={e => {
                        setDraftStartDate(e.target.value);
                        setDraftTimeframe('custom');
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a] transition-colors"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400 block mb-1">
                      To
                    </label>
                    <input
                      type="date"
                      value={draftEndDate}
                      min={draftStartDate || undefined}
                      onChange={e => {
                        setDraftEndDate(e.target.value);
                        setDraftTimeframe('custom');
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a] transition-colors"
                    />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-3.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 font-medium rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  disabled={!draftStartDate && !draftEndDate}
                  className="px-3 py-1 bg-[#007e3a] hover:bg-[#006830] disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-md text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                >
                  Apply Range
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
