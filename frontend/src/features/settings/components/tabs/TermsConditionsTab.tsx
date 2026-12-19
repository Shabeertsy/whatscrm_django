import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  Search,
  Loader2,
  Pencil,
  Trash2,
  ToggleLeft,
  ToggleRight,
  Eye,
  Star,
  X,
  ChevronDown,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  coreApi,
  TermsAndConditions,
  TermsAndConditionsPayload,
} from '../../../../api/core';
import { ConfirmDialog } from '../../../../components/shared/ConfirmDialog';
import { CopyButton } from '../ui/CopyButton';
import { TERMS_CATEGORIES, TermsConditionsModal } from '../modals/TermsConditionsModal';
import { htmlToPlainText, normalizeContentToHtml } from '../../utils/richText';

export function TermsConditionsTab() {
  const [termsList, setTermsList] = useState<TermsAndConditions[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<TermsAndConditions | null>(null);
  const [previewTarget, setPreviewTarget] = useState<TermsAndConditions | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const fetchTerms = async () => {
    setLoading(true);
    try {
      const res = await coreApi.listTerms();
      const data = res.data;
      setTermsList(Array.isArray(data) ? data : (data as any).results ?? []);
    } catch {
      toast.error('Failed to load terms & conditions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTerms();
  }, []);

  const filteredTerms = useMemo(() => {
    return termsList.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        (item.summary && item.summary.toLowerCase().includes(q)) ||
        item.content.toLowerCase().includes(q)
      );
    });
  }, [termsList, searchQuery, categoryFilter]);

  const handleSave = async (payload: TermsAndConditionsPayload) => {
    try {
      if (editTarget) {
        await coreApi.updateTerms(editTarget.id, payload);
        toast.success('Terms & Conditions updated');
      } else {
        await coreApi.createTerms(payload);
        toast.success('Terms & Conditions created');
      }
      await fetchTerms();
    } catch (error) {
      toast.error('Failed to save terms & conditions');
      throw error;
    }
  };

  const handleToggleActive = async (item: TermsAndConditions) => {
    setTogglingId(item.id);
    try {
      await coreApi.updateTerms(item.id, { is_active: !item.is_active });
      setTermsList((prev) =>
        prev.map((t) => (t.id === item.id ? { ...t, is_active: !item.is_active } : t))
      );
      toast.success(`Policy ${!item.is_active ? 'activated' : 'deactivated'}`);
    } catch {
      toast.error('Failed to update status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSetDefault = async (item: TermsAndConditions) => {
    if (item.is_default) return;
    try {
      await coreApi.updateTerms(item.id, { is_default: true });
      await fetchTerms();
      toast.success(`"${item.title}" set as default`);
    } catch {
      toast.error('Failed to set default policy');
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      await coreApi.deleteTerms(deleteTargetId);
      setTermsList((prev) => prev.filter((t) => t.id !== deleteTargetId));
      toast.success('Terms & Conditions deleted');
      setDeleteTargetId(null);
    } catch {
      toast.error('Failed to delete terms & conditions');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            Terms & Conditions
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
              {termsList.length}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage booking policies, cancellation rules, and legal terms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditTarget(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#007e3a] hover:bg-[#00602d] text-white text-xs font-semibold rounded-lg transition"
        >
          <Plus className="h-4 w-4" />
          Add Terms
        </button>
      </div>

      {/* Search & Category Filter */}
      {termsList.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search..."
              className="w-full h-9 pl-9 pr-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007e3a]/25 focus:border-[#007e3a] transition"
            />
          </div>
          <div className="relative">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 pl-3 pr-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 appearance-none focus:outline-none focus:ring-2 focus:ring-[#007e3a]/25 focus:border-[#007e3a] transition"
            >
              <option value="all">All Categories</option>
              {TERMS_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      )}

      {/* List / Empty / Loading */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          <span className="text-xs">Loading...</span>
        </div>
      ) : filteredTerms.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <FileText className="h-7 w-7 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {searchQuery || categoryFilter !== 'all'
              ? 'No matching policies found'
              : 'No terms & conditions added'}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {searchQuery || categoryFilter !== 'all'
              ? 'Try clearing your search or category filter.'
              : 'Create a policy to manage your booking and legal terms.'}
          </p>
          {!searchQuery && categoryFilter === 'all' && (
            <button
              type="button"
              onClick={() => {
                setEditTarget(null);
                setModalOpen(true);
              }}
              className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#007e3a] hover:bg-[#00602d] text-white text-xs font-semibold rounded-lg transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Terms
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredTerms.map((item) => (
            <div
              key={item.id}
              className={`p-4 bg-white dark:bg-slate-900 transition ${
                item.is_active ? '' : 'opacity-70'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </h3>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {item.category_display || item.category}
                    </span>
                    {item.is_default && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-[#007e3a] dark:text-emerald-400">
                        Default
                      </span>
                    )}
                    {item.version && (
                      <span className="text-[11px] font-mono text-slate-400">
                        v{item.version}
                      </span>
                    )}
                    {!item.is_active && (
                      <span className="text-[11px] text-slate-400">Inactive</span>
                    )}
                  </div>

                  {item.summary ? (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{item.summary}</p>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 whitespace-pre-line">
                      {htmlToPlainText(item.content)}
                    </p>
                  )}

                  {item.effective_date && (
                    <div className="text-[11px] text-slate-400 pt-0.5">
                      Effective: {item.effective_date}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0 self-end sm:self-start">
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(item)}
                    title="Preview"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <Eye className="h-4 w-4" />
                  </button>

                  <CopyButton text={htmlToPlainText(item.content)} label="Terms text" />

                  {!item.is_default && (
                    <button
                      type="button"
                      onClick={() => handleSetDefault(item)}
                      title="Set as default"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={togglingId === item.id}
                    onClick={() => handleToggleActive(item)}
                    title={item.is_active ? 'Deactivate' : 'Activate'}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#007e3a] hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
                  >
                    {item.is_active ? (
                      <ToggleRight className="h-4 w-4 text-[#007e3a] dark:text-emerald-400" />
                    ) : (
                      <ToggleLeft className="h-4 w-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditTarget(item);
                      setModalOpen(true);
                    }}
                    title="Edit"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTargetId(item.id)}
                    title="Delete"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      {modalOpen && (
        <TermsConditionsModal
          initial={editTarget}
          onClose={() => {
            setModalOpen(false);
            setEditTarget(null);
          }}
          onSave={handleSave}
        />
      )}

      {/* Preview Modal */}
      {previewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0 pr-4">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                  {previewTarget.title}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {previewTarget.category_display}
                  {previewTarget.version ? ` • v${previewTarget.version}` : ''}
                  {previewTarget.effective_date ? ` • Effective ${previewTarget.effective_date}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <CopyButton text={htmlToPlainText(previewTarget.content)} label="Terms text" />
                <button
                  type="button"
                  onClick={() => setPreviewTarget(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {previewTarget.summary && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                  {previewTarget.summary}
                </div>
              )}
              <div
                className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mt-4 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-3.5 [&_h2]:mb-1.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-2.5 [&_li]:mb-1 [&_blockquote]:border-l-4 [&_blockquote]:border-[#007e3a]/50 [&_blockquote]:pl-4 [&_blockquote]:py-1 [&_blockquote]:my-3 [&_blockquote]:text-slate-600 [&_blockquote]:dark:text-slate-300 [&_blockquote]:italic [&_a]:text-[#007e3a] [&_a]:underline [&_hr]:my-4 [&_hr]:border-slate-200 [&_hr]:dark:border-slate-700"
                dangerouslySetInnerHTML={{ __html: normalizeContentToHtml(previewTarget.content) }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteTargetId}
        title="Delete Terms & Conditions"
        description="Are you sure you want to delete this policy? This action cannot be undone."
        confirmLabel="Delete"
        isLoading={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
}
