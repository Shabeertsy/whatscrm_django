import React from 'react';
import { PhoneCall, Clock } from 'lucide-react';
import type { CallHistoryStats as CallHistoryStatsType } from '../../../api/callHistory';

interface CallHistoryStatsProps {
  loading: boolean;
  stats: CallHistoryStatsType;
}

function formatTotalTalkTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function CallHistoryStats({ loading, stats }: CallHistoryStatsProps) {
  if (loading && stats.total_calls === 0) return null;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800 p-4 flex items-center gap-3">
        <div className="h-10 w-10 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center flex-shrink-0">
          <PhoneCall className="h-5 w-5 text-slate-700 dark:text-slate-300" />
        </div>
        <div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">{stats.total_calls}</p>
          <p className="text-xs text-slate-500 font-medium">Total Calls</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800 p-4 flex items-center gap-3">
        <div className="h-10 w-10 rounded-md bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center flex-shrink-0">
          <Clock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
        </div>
        <div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">
            {formatTotalTalkTime(stats.total_duration)}
          </p>
          <p className="text-xs text-slate-500 font-medium">Total Duration</p>
        </div>
      </div>
    </div>
  );
}
