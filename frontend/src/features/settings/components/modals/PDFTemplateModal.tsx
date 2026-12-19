import React, { useMemo, useState } from 'react';
import { X, AlertTriangle, Loader2, ChevronDown, Printer, ArrowUp, ArrowDown } from 'lucide-react';
import type {
  CompanyDetails,
  PDFPageSize,
  PDFTemplate,
  PDFTemplateCategory,
  PDFTemplatePayload,
  TermsAndConditions,
} from '../../../../api/core';
import type { Pipeline } from '../../../pipeline/api';
import {
  DEFAULT_ORDER_FORM_HTML,
  getAvailablePdfFields,
  PDF_TEMPLATE_CATEGORIES,
  renderPdfTemplateHtml,
} from '../../utils/pdfTemplateDefaults';

export function PDFTemplateModal({
  initial,
  company,
  termsList,
  pipelines,
  onClose,
  onSave,
}: {
  initial?: PDFTemplate | null;
  company?: CompanyDetails | null;
  termsList: TermsAndConditions[];
  pipelines: Pipeline[];
  onClose: () => void;
  onSave: (payload: PDFTemplatePayload) => Promise<void>;
}) {
  const isEdit = !!initial;
  const [form, setForm] = useState<PDFTemplatePayload>(
    initial
      ? {
        name: initial.name,
        category: initial.category,
        document_title: initial.document_title || 'INVOICE',
        accent_color: initial.accent_color || '#8B1E1E',
        page_size: initial.page_size || 'A4',
        html_template: initial.html_template || DEFAULT_ORDER_FORM_HTML,
        visible_fields: initial.visible_fields || [],
        pipeline_field_configs: initial.pipeline_field_configs || {},
        terms_policy: initial.terms_policy || null,
        footer_motto: initial.footer_motto || '',
        show_logo: initial.show_logo,
        show_signatures: initial.show_signatures,
        is_active: initial.is_active,
        is_default: initial.is_default,
      }
      : {
        name: '',
        category: 'invoice',
        document_title: 'INVOICE',
        accent_color: '#8B1E1E',
        page_size: 'A4',
        html_template: DEFAULT_ORDER_FORM_HTML,
        visible_fields: [],
        pipeline_field_configs: {},
        terms_policy: null,
        footer_motto: company?.tagline || '',
        show_logo: true,
        show_signatures: true,
        is_active: true,
        is_default: false,
      }
  );

  // Default preview pipeline: one linked to this template, else active pipeline, else first pipeline
  const [previewPipelineId, setPreviewPipelineId] = useState<string>(() => {
    if (initial?.id) {
      const linked = pipelines.find((p) => p.pdf_template === initial.id);
      if (linked) return linked.id;
    }
    const active = pipelines.find((p) => p.is_active);
    return active?.id || pipelines[0]?.id || '';
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const previewPipeline = useMemo(
    () => pipelines.find((p) => p.id === previewPipelineId) || null,
    [pipelines, previewPipelineId]
  );

  const availableFields = useMemo(
    () => getAvailablePdfFields(previewPipeline),
    [previewPipeline]
  );

  const selectedPolicy = useMemo(() => {
    if (form.terms_policy) {
      return termsList.find((t) => t.id === form.terms_policy) || null;
    }
    if (previewPipeline?.terms_policy) {
      return termsList.find((t) => t.id === previewPipeline.terms_policy) || null;
    }
    return termsList.find((t) => t.is_default && t.is_active) || termsList.find((t) => t.is_active) || null;
  }, [form.terms_policy, previewPipeline, termsList]);

  const renderedPreview = useMemo(
    () =>
      renderPdfTemplateHtml({
        htmlTemplate: form.html_template,
        documentTitle: form.document_title,
        accentColor: form.accent_color,
        footerMotto: form.footer_motto,
        showLogo: form.show_logo,
        showSignatures: form.show_signatures,
        visibleFields: form.visible_fields,
        pipelineFieldConfigs: form.pipeline_field_configs,
        company,
        termsPolicy: selectedPolicy,
        pipeline: previewPipeline,
      }),
    [form, company, selectedPolicy, previewPipeline]
  );

  const currentPipelineFields = useMemo(() => {
    if (!previewPipelineId) return form.visible_fields || [];
    const perPipeline = form.pipeline_field_configs?.[previewPipelineId];
    if (Array.isArray(perPipeline)) return perPipeline;
    return form.visible_fields || [];
  }, [previewPipelineId, form.pipeline_field_configs, form.visible_fields]);

  const visibleSet = useMemo(
    () => new Set(currentPipelineFields),
    [currentPipelineFields]
  );

  const isCustomFieldMode = currentPipelineFields.length > 0;

  const orderedFieldsForUi = useMemo(() => {
    const customFirst = [
      ...availableFields.filter((f) => !f.isStandard),
      ...availableFields.filter((f) => f.isStandard),
    ];
    if (!isCustomFieldMode) return customFirst;
    const map = new Map(customFirst.map((f) => [f.key, f]));
    const selected = currentPipelineFields
      .map((k) => map.get(k))
      .filter((x): x is NonNullable<typeof x> => !!x);
    const unselected = customFirst.filter((f) => !visibleSet.has(f.key));
    return [...selected, ...unselected];
  }, [availableFields, currentPipelineFields, isCustomFieldMode, visibleSet]);

  const toggleField = (fieldKey: string) => {
    setForm((f) => {
      let nextHtml = f.html_template;
      if (!nextHtml.includes('{{booking_details_table}}') && nextHtml.includes('{{vehicle_capacity}}')) {
        nextHtml = DEFAULT_ORDER_FORM_HTML;
      }
      const existing = previewPipelineId
        ? f.pipeline_field_configs?.[previewPipelineId] ?? f.visible_fields ?? []
        : f.visible_fields ?? [];
      const baseList =
        existing.length > 0
          ? existing
          : orderedFieldsForUi.map((af) => af.key);
      const nextList =
        existing.length === 0
          ? baseList.filter((k) => k !== fieldKey)
          : existing.includes(fieldKey)
            ? existing.filter((k) => k !== fieldKey)
            : [...existing, fieldKey];

      if (!previewPipelineId) {
        return { ...f, html_template: nextHtml, visible_fields: nextList };
      }
      return {
        ...f,
        html_template: nextHtml,
        pipeline_field_configs: {
          ...(f.pipeline_field_configs || {}),
          [previewPipelineId]: nextList,
        },
      };
    });
  };

  const moveField = (fieldKey: string, dir: -1 | 1) => {
    setForm((f) => {
      const existing = previewPipelineId
        ? f.pipeline_field_configs?.[previewPipelineId] ?? f.visible_fields ?? []
        : f.visible_fields ?? [];
      const current =
        existing.length > 0 ? [...existing] : orderedFieldsForUi.map((af) => af.key);
      const idx = current.indexOf(fieldKey);
      if (idx === -1) return f;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= current.length) return f;
      [current[idx], current[targetIdx]] = [current[targetIdx], current[idx]];

      if (!previewPipelineId) {
        return { ...f, visible_fields: current };
      }
      return {
        ...f,
        pipeline_field_configs: {
          ...(f.pipeline_field_configs || {}),
          [previewPipelineId]: current,
        },
      };
    });
  };

  const resetCurrentPipelineFields = () => {
    setForm((f) => {
      if (!previewPipelineId) {
        return { ...f, visible_fields: [] };
      }
      const nextConfigs = { ...(f.pipeline_field_configs || {}) };
      delete nextConfigs[previewPipelineId];
      return {
        ...f,
        visible_fields: [],
        pipeline_field_configs: nextConfigs,
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Template name is required.');
      return;
    }
    if (!form.html_template.trim()) {
      setError('HTML template content cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        ...form,
        name: form.name.trim(),
        document_title: form.document_title?.trim() || 'INVOICE',
        terms_policy: form.terms_policy || null,
      });
      onClose();
    } catch {
      setError('Failed to save PDF template.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007e3a]/20 focus:border-[#007e3a] transition';
  const labelClass = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-[1340px] h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            {isEdit ? 'Edit PDF Template' : 'New PDF Template'}
          </h3>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main 2-Pane Workspace */}
        <form
          id="pdf-template-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
        >
          {/* Left: Live Preview */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-100/70 dark:bg-slate-950">
            {error && (
              <div className="mx-5 mt-4 flex items-center gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 sm:p-7">
              <div
                className="mx-auto bg-white shadow-md rounded-xs p-5 sm:p-6 [&_p]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-xs [&_h3]:font-bold"
                style={{ maxWidth: form.page_size === 'Letter' ? 816 : 794 }}
                dangerouslySetInnerHTML={{ __html: renderedPreview }}
              />
            </div>
          </div>

          {/* Right: Template Settings Sidebar */}
          <div className="w-full lg:w-84 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-5 overflow-y-auto space-y-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Template Settings
            </h4>

            <div>
              <label className={labelClass}>
                Template Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Category</label>
              <div className="relative">
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, category: e.target.value as PDFTemplateCategory }))
                  }
                  className={`${inputClass} appearance-none pr-8`}
                >
                  {PDF_TEMPLATE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className={labelClass}>Document Title</label>
              <input
                type="text"
                value={form.document_title || ''}
                onChange={(e) => setForm((f) => ({ ...f, document_title: e.target.value }))}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Page Size</label>
                <div className="relative">
                  <select
                    value={form.page_size || 'A4'}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, page_size: e.target.value as PDFPageSize }))
                    }
                    className={`${inputClass} appearance-none pr-8`}
                  >
                    <option value="A4">A4</option>
                    <option value="Letter">Letter</option>
                  </select>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className={labelClass}>Accent Color</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={form.accent_color || '#8B1E1E'}
                    onChange={(e) => setForm((f) => ({ ...f, accent_color: e.target.value }))}
                    className="h-9 w-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-0.5 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={form.accent_color || '#8B1E1E'}
                    onChange={(e) => setForm((f) => ({ ...f, accent_color: e.target.value }))}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className={labelClass}>Terms &amp; Conditions Policy</label>
              <div className="relative">
                <select
                  value={form.terms_policy || ''}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, terms_policy: e.target.value || null }))
                  }
                  className={`${inputClass} appearance-none pr-8`}
                >
                  <option value="">Use Pipeline / Default Policy</option>
                  {termsList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className={labelClass}>Footer Motto</label>
              <input
                type="text"
                value={form.footer_motto || ''}
                onChange={(e) => setForm((f) => ({ ...f, footer_motto: e.target.value }))}
                className={inputClass}
              />
            </div>

            {/* Pipeline Context & Dynamic Table Field Customization */}
            {pipelines.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Pipeline Fields
                  </h4>
                  {isCustomFieldMode && (
                    <button
                      type="button"
                      onClick={resetCurrentPipelineFields}
                      className="text-[11px] font-medium text-[#007e3a] hover:underline"
                    >
                      Auto All
                    </button>
                  )}
                </div>

                <div>
                  <label className={labelClass}>Configure for Pipeline</label>
                  <div className="relative">
                    <select
                      value={previewPipelineId}
                      onChange={(e) => setPreviewPipelineId(e.target.value)}
                      className={`${inputClass} appearance-none pr-8`}
                    >
                      {pipelines.map((p) => {
                        const hasCustom = (form.pipeline_field_configs?.[p.id]?.length || 0) > 0;
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name}{hasCustom ? ' (Custom Fields)' : ''}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                <div className="space-y-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-2">
                  {orderedFieldsForUi.map((field, orderIdx) => {
                    const checked = !isCustomFieldMode || visibleSet.has(field.key);
                    const activeList = isCustomFieldMode
                      ? currentPipelineFields
                      : orderedFieldsForUi.map((f) => f.key);
                    const idx = activeList.indexOf(field.key);
                    return (
                      <div
                        key={field.key}
                        className="flex items-center justify-between gap-2 px-2 py-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleField(field.key)}
                            className="h-3.5 w-3.5 rounded accent-[#007e3a]"
                          />
                          <span className="text-xs text-slate-700 dark:text-slate-300 truncate">
                            {field.label}
                          </span>
                          {!field.isStandard && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                              Custom
                            </span>
                          )}
                        </label>
                        {checked && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={(isCustomFieldMode ? idx : orderIdx) <= 0}
                              onClick={() => moveField(field.key, -1)}
                              className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={(isCustomFieldMode ? idx : orderIdx) >= activeList.length - 1}
                              onClick={() => moveField(field.key, 1)}
                              className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              {[
                { key: 'show_logo' as const, label: 'Show Company Logo' },
                { key: 'show_signatures' as const, label: 'Show Signature Block' },
                { key: 'is_active' as const, label: 'Active' },
                { key: 'is_default' as const, label: 'Default Template' },
              ].map((toggle) => (
                <button
                  key={toggle.key}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, [toggle.key]: !f[toggle.key] }))}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-left"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    {toggle.label}
                  </span>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${form[toggle.key] ? 'bg-[#007e3a]' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${form[toggle.key] ? 'translate-x-4.5' : 'translate-x-0.5'
                        }`}
                    />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </form>

        {/* Footer */}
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
            form="pdf-template-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 h-9 bg-[#007e3a] hover:bg-[#00602d] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isEdit ? 'Save Changes' : 'Create Template'}
          </button>
        </div>
      </div>
    </div>
  );
}
