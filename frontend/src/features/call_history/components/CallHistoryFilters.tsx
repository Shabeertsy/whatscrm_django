import React from 'react';
import { Search, X } from 'lucide-react';

interface CallHistoryFiltersProps {
  search: string;
  onSearchChange: (val: string) => void;
  callType: string;
  onCallTypeChange: (val: string) => void;
  hasRemark: string;
  onHasRemarkChange: (val: string) => void;
  dateFrom: string;
  onDateFromChange: (val: string) => void;
  dateTo: string;
  onDateToChange: (val: string) => void;
  onReset: () => void;
}

export function CallHistoryFilters({
  search,
  onSearchChange,
  callType,
  onCallTypeChange,
  hasRemark,
  onHasRemarkChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  onReset,
}: CallHistoryFiltersProps) {
  const hasActiveFilters = Boolean(search || callType || hasRemark || dateFrom || dateTo);

  return (
    <div className="flex flex-wrap gap-3 items-center bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200/60 dark:border-slate-800">
      <div className="flex-1 min-w-[220px] relative group">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 group-focus-within:text-[#007e3a] transition-colors" />
        <input
          type="text"
          value={search}
          onChange={e => onSearchChange(e.target.value)}
          placeholder="Search name, phone, remark, or agent..."
          className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/50 rounded-md text-[13px] text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-[#007e3a] transition-colors"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={callType}
          onChange={e => onCallTypeChange(e.target.value)}
          className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/50 rounded-md text-[13px] text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#007e3a] transition-colors cursor-pointer"
        >
          <option value="">All Call Types</option>
          <option value="incoming">Incoming</option>
          <option value="outgoing">Outgoing</option>
          <option value="missed">Missed</option>
          <option value="rejected">Rejected</option>
        </select>

        <select
          value={hasRemark}
          onChange={e => onHasRemarkChange(e.target.value)}
          className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/50 rounded-md text-[13px] text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#007e3a] transition-colors cursor-pointer"
        >
          <option value="">All Remarks</option>
          <option value="true">With Remark</option>
          <option value="false">No Remark</option>
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={e => onDateFromChange(e.target.value)}
          title="From date"
          className="px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/50 rounded-md text-[13px] text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#007e3a] transition-colors"
        />

        <input
          type="date"
          value={dateTo}
          onChange={e => onDateToChange(e.target.value)}
          title="To date"
          className="px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/50 rounded-md text-[13px] text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#007e3a] transition-colors"
        />

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

