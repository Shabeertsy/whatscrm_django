import React from 'react';
import { X } from 'lucide-react';
import type { CallHistoryItem } from '../../../api/callHistory';

interface RemarkModalProps {
  callItem: CallHistoryItem | null;
  remarkText: string;
  saving: boolean;
  onRemarkChange: (text: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function RemarkModal({
  callItem,
  remarkText,
  saving,
  onRemarkChange,
  onClose,
  onSave,
}: RemarkModalProps) {
  if (!callItem) return null;

  const displayName = callItem.contact_name || callItem.matched_contact_name || callItem.phone_number;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">
              Call Remark
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-sm">
              {displayName} · {callItem.phone_number}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-3">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Remark Details
          </label>
          <textarea
            autoFocus
            rows={5}
            value={remarkText}
            onChange={e => onRemarkChange(e.target.value)}
            onKeyDown={e => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                onSave();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Add remark about this call (outcome, follow-up, customer request)..."
            disabled={saving}
            className="w-full text-sm p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#007e3a] transition-colors resize-y"
          />
          <p className="text-[11px] text-slate-400">
            Tip: Press Ctrl+Enter (or Cmd+Enter) to save quickly.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-slate-50/50 dark:bg-slate-800/30 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="px-5 py-2 rounded-lg text-sm font-medium text-white bg-[#007e3a] hover:bg-[#006830] transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Remark'}
          </button>
        </div>
      </div>
    </div>
  );
}

