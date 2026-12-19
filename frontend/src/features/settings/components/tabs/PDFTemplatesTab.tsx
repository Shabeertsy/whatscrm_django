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
  Copy,
  Printer,
  ChevronDown,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  CompanyDetails,
  coreApi,
  PDFTemplate,
  PDFTemplatePayload,
  TermsAndConditions,
} from '../../../../api/core';
import { getPipelines, Pipeline } from '../../../pipeline/api';
import { ConfirmDialog } from '../../../../components/shared/ConfirmDialog';
import {
  PDF_TEMPLATE_CATEGORIES,
  renderPdfTemplateHtml,
} from '../../utils/pdfTemplateDefaults';
import { PDFTemplateModal } from '../modals/PDFTemplateModal';

export function PDFTemplatesTab() {
  const [templates, setTemplates] = useState<PDFTemplate[]>([]);
  const [company, setCompany] = useState<CompanyDetails | null>(null);
  const [termsList, setTermsList] = useState<TermsAndConditions[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<PDFTemplate | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PDFTemplate | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [tplRes, compRes, termsRes, pipeData] = await Promise.all([
        coreApi.listPDFTemplates(),
        coreApi.getCompanyDetails().catch(() => ({ data: null })),
        coreApi.listTerms().catch(() => ({ data: [] })),
        getPipelines().catch(() => []),
      ]);
      const tplData = tplRes.data;
      setTemplates(Array.isArray(tplData) ? tplData : (tplData as any).results ?? []);
      setCompany(compRes.data || null);
      const tData = termsRes.data;
      setTermsList(Array.isArray(tData) ? tData : (tData as any).results ?? []);
      setPipelines(Array.isArray(pipeData) ? pipeData : []);
    } catch {
      toast.error('Failed to load PDF templates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredTemplates = useMemo(() => {
    return templates.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.document_title.toLowerCase().includes(q) ||
        (item.category_display && item.category_display.toLowerCase().includes(q))
      );
    });
  }, [templates, searchQuery, categoryFilter]);

  const getPreviewHtml = (tpl: PDFTemplate) => {
    const linkedPipeline =
      pipelines.find((p) => p.pdf_template === tpl.id) ||
      pipelines.find((p) => p.is_active) ||
      pipelines[0] ||
      null;
    const linked = tpl.terms_policy
      ? termsList.find((t) => t.id === tpl.terms_policy) || null
      : linkedPipeline?.terms_policy
        ? termsList.find((t) => t.id === linkedPipeline.terms_policy) || null
        : termsList.find((t) => t.is_default && t.is_active) ||
        termsList.find((t) => t.is_active) ||
        null;

    return renderPdfTemplateHtml({
      htmlTemplate: tpl.html_template,
      documentTitle: tpl.document_title,
      accentColor: tpl.accent_color,
      footerMotto: tpl.footer_motto,
      showLogo: tpl.show_logo,
      showSignatures: tpl.show_signatures,
      visibleFields: tpl.visible_fields,
      pipelineFieldConfigs: tpl.pipeline_field_configs,
      company,
      termsPolicy: linked,
      pipeline: linkedPipeline,
    });
  };

  const handleSave = async (payload: PDFTemplatePayload) => {
    try {
      if (editTarget) {
        await coreApi.updatePDFTemplate(editTarget.id, payload);
        toast.success('PDF template updated');
      } else {
        await coreApi.createPDFTemplate(payload);
        toast.success('PDF template created');
      }
      await loadAll();
    } catch (error) {
      toast.error('Failed to save PDF template');
      throw error;
    }
  };

  const handleDuplicate = async (tpl: PDFTemplate) => {
    try {
      await coreApi.createPDFTemplate({
        name: `${tpl.name} (Copy)`,
        category: tpl.category,
        document_title: tpl.document_title,
        accent_color: tpl.accent_color,
        page_size: tpl.page_size,
        html_template: tpl.html_template,
        visible_fields: tpl.visible_fields,
        pipeline_field_configs: tpl.pipeline_field_configs,
        terms_policy: tpl.terms_policy,
        footer_motto: tpl.footer_motto,
        show_logo: tpl.show_logo,
        show_signatures: tpl.show_signatures,
        is_active: tpl.is_active,
        is_default: false,
      });
      toast.success('Template duplicated');
      await loadAll();
    } catch {
      toast.error('Failed to duplicate template');
    }
  };

  const handleSetDefault = async (tpl: PDFTemplate) => {
    if (tpl.is_default) return;
    try {
      await coreApi.updatePDFTemplate(tpl.id, { is_default: true });
      toast.success(`"${tpl.name}" set as default`);
      await loadAll();
    } catch {
      toast.error('Failed to set default template');
    }
  };

  const handleToggleActive = async (tpl: PDFTemplate) => {
    setTogglingId(tpl.id);
    try {
      await coreApi.updatePDFTemplate(tpl.id, { is_active: !tpl.is_active });
      setTemplates((prev) =>
        prev.map((t) => (t.id === tpl.id ? { ...t, is_active: !tpl.is_active } : t))
      );
      toast.success(`Template ${!tpl.is_active ? 'activated' : 'deactivated'}`);
    } catch {
      toast.error('Failed to update status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      await coreApi.deletePDFTemplate(deleteTargetId);
      setTemplates((prev) => prev.filter((t) => t.id !== deleteTargetId));
      toast.success('PDF template deleted');
      setDeleteTargetId(null);
    } catch {
      toast.error('Failed to delete PDF template');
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
            PDF Templates
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
              {templates.length}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage printable order forms, booking vouchers, and invoice layouts.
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
          New Template
        </button>
      </div>

      {/* Search & Category Filter */}
      {templates.length > 0 && (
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
              {PDF_TEMPLATE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          <span className="text-xs">Loading...</span>
        </div>
      ) : filteredTemplates.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <FileText className="h-7 w-7 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            No PDF templates found
          </p>
          <button
            type="button"
            onClick={() => {
              setEditTarget(null);
              setModalOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#007e3a] hover:bg-[#00602d] text-white text-xs font-semibold rounded-lg transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New Template
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredTemplates.map((tpl) => (
            <div
              key={tpl.id}
              className={`p-4 bg-white dark:bg-slate-900 transition ${tpl.is_active ? '' : 'opacity-70'
                }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {tpl.name}
                    </h3>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {tpl.category_display || tpl.category}
                    </span>
                    {tpl.is_default && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-[#007e3a] dark:text-emerald-400">
                        Default
                      </span>
                    )}
                    <span className="text-[11px] font-mono text-slate-400">{tpl.page_size}</span>
                    {!tpl.is_active && (
                      <span className="text-[11px] text-slate-400">Inactive</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-3">
                    <span>Title: {tpl.document_title}</span>
                    <span>
                      Terms: {tpl.terms_policy_title || 'Default Active Policy'}
                    </span>
                    {pipelines.filter((p) => p.pdf_template === tpl.id).length > 0 && (
                      <span className="text-[#007e3a] dark:text-emerald-400 font-medium">
                        Pipelines:{' '}
                        {pipelines
                          .filter((p) => p.pdf_template === tpl.id)
                          .map((p) => p.name)
                          .join(', ')}
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(tpl)}
                    title="Preview"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <Eye className="h-4 w-4" />
                  </button>


                  <button
                    type="button"
                    onClick={() => handleDuplicate(tpl)}
                    title="Duplicate"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <Copy className="h-4 w-4" />
                  </button>

                  {!tpl.is_default && (
                    <button
                      type="button"
                      onClick={() => handleSetDefault(tpl)}
                      title="Set as default"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={togglingId === tpl.id}
                    onClick={() => handleToggleActive(tpl)}
                    title={tpl.is_active ? 'Deactivate' : 'Activate'}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#007e3a] hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
                  >
                    {tpl.is_active ? (
                      <ToggleRight className="h-4 w-4 text-[#007e3a] dark:text-emerald-400" />
                    ) : (
                      <ToggleLeft className="h-4 w-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditTarget(tpl);
                      setModalOpen(true);
                    }}
                    title="Edit"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTargetId(tpl.id)}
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

      {/* Editor Modal */}
      {modalOpen && (
        <PDFTemplateModal
          initial={editTarget}
          company={company}
          termsList={termsList}
          pipelines={pipelines}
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
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {previewTarget.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {previewTarget.category_display} • {previewTarget.page_size}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTarget(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6 bg-slate-100 dark:bg-slate-950">
              <div
                className="mx-auto bg-white shadow-md p-6 [&_p]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-xs [&_h3]:font-bold"
                style={{ maxWidth: previewTarget.page_size === 'Letter' ? 816 : 794 }}
                dangerouslySetInnerHTML={{ __html: getPreviewHtml(previewTarget) }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteTargetId}
        title="Delete PDF Template"
        description="Are you sure you want to delete this PDF template? This action cannot be undone."
        confirmLabel="Delete"
        isLoading={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
}
