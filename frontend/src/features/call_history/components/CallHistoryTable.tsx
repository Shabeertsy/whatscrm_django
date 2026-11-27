import React from 'react';
import {
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  PhoneOff,
  Clock,
  MessageSquareText,
  Pencil,
  Trash2,
  Loader2,
  PhoneCall,
  User,
} from 'lucide-react';
import type { CallHistoryItem, CallType } from '../../../api/callHistory';

interface CallHistoryTableProps {
  records: CallHistoryItem[];
  loading: boolean;
  onEditRemark: (item: CallHistoryItem) => void;
  onDelete: (id: string) => void;
}

const CALL_TYPE_META: Record<
  CallType,
  { label: string; icon: React.ComponentType<{ className?: string }>; badgeClass: string }
> = {
  incoming: {
    label: 'Incoming',
    icon: PhoneIncoming,
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800/50',
  },
  outgoing: {
    label: 'Outgoing',
    icon: PhoneOutgoing,
    badgeClass:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-400 dark:border-blue-800/50',
  },
  missed: {
    label: 'Missed',
    icon: PhoneMissed,
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/20 dark:text-rose-400 dark:border-rose-800/50',
  },
  rejected: {
    label: 'Rejected',
    icon: PhoneOff,
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-800/50',
  },
};

function getInitials(name: string) {
  if (!name) return '?';
  return name
    .split(' ')
    .filter(Boolean)
    .map(part => part[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

function formatCallDateTime(iso: string) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CallHistoryTable({
  records,
  loading,
  onEditRemark,
  onDelete,
}: CallHistoryTableProps) {
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 bg-white dark:bg-slate-900 rounded-lg">
        <Loader2 className="h-8 w-8 animate-spin text-[#007e3a]" />
        <span className="text-sm font-medium text-slate-500">Loading call history...</span>
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 border-dashed m-4">
        <div className="w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-800 flex items-center justify-center">
          <PhoneCall className="h-8 w-8 text-slate-300 dark:text-slate-600" />
        </div>
        <div className="text-center">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 mb-1">
            No call history found
          </h3>
          <p className="text-xs text-slate-500 max-w-sm">
            Calls synced from the mobile app will appear here automatically.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto w-full custom-scrollbar">
      <table className="w-full text-xs xl:text-sm text-left">
        <thead>
          <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20">
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Contact
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Phone Number
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Type
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Duration
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Agent
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Call Time
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Remark
            </th>
            <th className="px-4 xl:px-6 py-2.5 text-right text-[11px] xl:text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 bg-white dark:bg-slate-900">
          {records.map(item => {
            const displayName =
              item.contact_name || item.matched_contact_name || 'Unknown Caller';
            const hasName = Boolean(item.contact_name || item.matched_contact_name);
            const meta = CALL_TYPE_META[item.call_type] || CALL_TYPE_META.outgoing;
            const TypeIcon = meta.icon;

            return (
              <tr
                key={item.id}
                className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors group"
              >
                <td className="px-4 xl:px-6 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 xl:h-9 xl:w-9 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 flex items-center justify-center text-xs font-semibold flex-shrink-0">
                      {hasName ? getInitials(displayName) : <User className="h-4 w-4 opacity-75" />}
                    </div>
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 text-xs xl:text-sm">
                        <span>{displayName}</span>
                        {item.contact && (
                          <span
                            title="Linked to CRM Contact"
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800/50 uppercase tracking-wider"
                          >
                            CRM
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </td>

                <td className="px-4 xl:px-6 py-3 whitespace-nowrap">
                  <div className="text-xs xl:text-sm text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    <span>{item.phone_number}</span>
                  </div>
                </td>

                <td className="px-4 xl:px-6 py-3 whitespace-nowrap">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border ${meta.badgeClass}`}
                  >
                    <TypeIcon className="h-3 w-3" />
                    {meta.label}
                  </span>
                </td>

                <td className="px-4 xl:px-6 py-3 whitespace-nowrap">
                  <div className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    <span>{item.duration_formatted || `${item.duration}s`}</span>
                  </div>
                </td>

                <td className="px-4 xl:px-6 py-3 whitespace-nowrap text-xs text-slate-600 dark:text-slate-400">
                  {item.agent_name || item.agent_email || '—'}
                </td>

                <td className="px-4 xl:px-6 py-3 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                  {formatCallDateTime(item.called_at)}
                </td>

                <td className="px-4 xl:px-6 py-3 max-w-[260px]">
                  <button
                    type="button"
                    onClick={() => onEditRemark(item)}
                    className="text-left group/remark flex items-start gap-1.5 w-full rounded-md px-2 py-1 -mx-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    title="Click to edit remark"
                  >
                    <MessageSquareText className="h-3.5 w-3.5 text-slate-400 group-hover/remark:text-[#007e3a] mt-0.5 flex-shrink-0" />
                    {item.remark ? (
                      <span className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2 break-words">
                        {item.remark}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 italic group-hover/remark:text-[#007e3a]">
                        Add remark...
                      </span>
                    )}
                  </button>
                </td>

                <td className="px-4 xl:px-6 py-3 whitespace-nowrap text-right">
                  <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => onEditRemark(item)}
                      className="p-1.5 text-slate-400 hover:text-[#007e3a] hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-md transition-colors"
                      title="Edit Remark"
                    >
                      <Pencil className="h-3.5 w-3.5 xl:h-4 xl:w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors"
                      title="Delete Call Record"
                    >
                      <Trash2 className="h-3.5 w-3.5 xl:h-4 xl:w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

