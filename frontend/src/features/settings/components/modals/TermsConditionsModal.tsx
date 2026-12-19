import React, { useState } from 'react';
import { X, AlertTriangle, Loader2, ChevronDown } from 'lucide-react';
import type { TermsAndConditions, TermsAndConditionsPayload, TermsCategory } from '../../../../api/core';
import { RichTextEditor } from '../ui/RichTextEditor';
import { htmlToPlainText, normalizeContentToHtml } from '../../utils/richText';

export const TERMS_CATEGORIES: { value: TermsCategory; label: string }[] = [
  { value: 'general', label: 'General Terms' },
  { value: 'booking', label: 'Booking Policy' },
  { value: 'hotel_booking', label: 'Hotel Booking' },
  { value: 'vehicle_booking', label: 'Vehicle Booking' },
  { value: 'boat_booking', label: 'Boat Booking' },
  { value: 'cancellation', label: 'Cancellation & Refund' },
  { value: 'privacy', label: 'Privacy Policy' },
  { value: 'payment', label: 'Payment Terms' },
  { value: 'checkin', label: 'Check-In & Stay Rules' },
  { value: 'custom', label: 'Custom Policy' },
];

export function TermsConditionsModal({
  initial,
  onClose,
  onSave,
}: {
  initial?: TermsAndConditions | null;
  onClose: () => void;
  onSave: (payload: TermsAndConditionsPayload) => Promise<void>;
}) {
  const isEdit = !!initial;
  const [form, setForm] = useState<TermsAndConditionsPayload>(
    initial
      ? {
          title: initial.title,
          category: initial.category,
          version: initial.version || '1.0',
          effective_date: initial.effective_date || '',
          summary: initial.summary || '',
          content: normalizeContentToHtml(initial.content),
          is_active: initial.is_active,
          is_default: initial.is_default,
          sort_order: initial.sort_order ?? 0,
        }
      : {
          title: '',
          category: 'booking',
          version: '1.0',
          effective_date: new Date().toISOString().slice(0, 10),
          summary: '',
          content: '',
          is_active: true,
          is_default: false,
          sort_order: 0,
        }
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setError('Title is required.');
      return;
    }
    if (!htmlToPlainText(form.content).trim()) {
      setError('Content cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        ...form,
        title: form.title.trim(),
        summary: form.summary?.trim() || '',
        effective_date: form.effective_date ? form.effective_date : null,
      });
      onClose();
    } catch {
      setError('Failed to save terms & conditions.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007e3a]/20 focus:border-[#007e3a] transition';
  const labelClass =
    'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Sticky Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            {isEdit ? 'Edit Terms & Conditions' : 'New Terms & Conditions'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 2-Column Workspace */}
        <form
          id="terms-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
        >
          {/* Left: Document Title & CKEditor-like Rich Text Editor */}
          <div className="flex-1 min-w-0 overflow-y-auto p-6 space-y-5">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <div>
              <label className={labelClass}>
                Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Content <span className="text-rose-500">*</span>
              </label>
              <RichTextEditor
                value={form.content}
                onChange={(html) => setForm((f) => ({ ...f, content: html }))}
                minHeight={380}
              />
            </div>
          </div>

          {/* Right: Policy Properties Sidebar */}
          <div className="w-full lg:w-80 xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 p-6 overflow-y-auto space-y-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Policy Details
            </h4>

            <div>
              <label className={labelClass}>Category</label>
              <div className="relative">
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as TermsCategory }))}
                  className={`${inputClass} appearance-none pr-9`}
                >
                  {TERMS_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Version</label>
                <input
                  type="text"
                  value={form.version || ''}
                  onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Effective Date</label>
                <input
                  type="date"
                  value={form.effective_date || ''}
                  onChange={(e) => setForm((f) => ({ ...f, effective_date: e.target.value }))}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Summary</label>
              <textarea
                rows={3}
                maxLength={500}
                value={form.summary || ''}
                onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007e3a]/20 focus:border-[#007e3a] transition resize-none"
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-left transition hover:border-slate-300 dark:hover:border-slate-600"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Active</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Available for use</div>
                </div>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                    form.is_active ? 'bg-[#007e3a]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      form.is_active ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, is_default: !f.is_default }))}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-left transition hover:border-slate-300 dark:hover:border-slate-600"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Default Policy</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Primary terms</div>
                </div>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                    form.is_default ? 'bg-[#007e3a]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      form.is_default ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          </div>
        </form>

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-9 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="terms-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 h-9 bg-[#007e3a] hover:bg-[#00602d] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isEdit ? 'Save Changes' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  );
}
