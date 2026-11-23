import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { PipelineStage } from '../../pipeline/api';
import { StageCountMap } from '../types';

interface PipelineStageCardsProps {
  stages: PipelineStage[];
  stageCounts: StageCountMap;
  selectedStageId: string;
  onStageSelect: (stageId: string) => void;
  totalDeals?: number;
  loading?: boolean;
}

export function PipelineStageCards({
  stages,
  stageCounts,
  selectedStageId,
  onStageSelect,
  loading = false,
}: PipelineStageCardsProps) {
  if (loading || stages.length === 0) return null;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
      {stages.map(stage => {
        const isSelected = selectedStageId === stage.id;
        const stageInfo = stageCounts[stage.id] || { count: 0, value: 0 };
        const count = stageInfo.count;
        const value = stageInfo.value;

        return (
          <button
            key={stage.id}
            type="button"
            onClick={() => onStageSelect(isSelected ? 'all' : stage.id)}
            className={`text-left p-3 rounded-lg border transition-all cursor-pointer relative group ${
              isSelected
                ? 'bg-white dark:bg-slate-900 border-[#007e3a] dark:border-emerald-500 shadow-xs ring-1 ring-[#007e3a]/15'
                : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-xs'
            }`}
            title={isSelected ? 'Click to show all stages' : `Click to filter by ${stage.title}`}
          >
            {/* Header: Dot + Stage Title + Conf Badge */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: stage.color || '#94a3b8' }}
                />
                <span
                  className={`text-xs truncate transition-colors ${
                    isSelected
                      ? 'font-semibold text-slate-900 dark:text-white'
                      : 'font-medium text-slate-600 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white'
                  }`}
                >
                  {stage.title}
                </span>
              </div>

              {stage.is_confirmed && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 text-[9.5px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/60 dark:border-emerald-800/60 rounded-full shrink-0"
                  title="Confirmed Stage"
                >
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  <span>Conf</span>
                </span>
              )}
            </div>

            {/* Metrics: Deal Count & Pipeline Value */}
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <span className="text-lg font-bold text-slate-900 dark:text-white leading-none">
                  {count}
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                  {count === 1 ? 'deal' : 'deals'}
                </span>
              </div>

              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                ₹{value.toLocaleString('en-IN')}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

