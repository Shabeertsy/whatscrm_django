import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { PipelineField } from "../api";
import { PipelineFieldsEditor } from "./PipelineFieldsEditor";
import { PipelineLinkSelect } from "./PipelineLinkSelect";
import { coreApi, PDFTemplate, TermsAndConditions } from "../../../api/core";

interface Props {
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    description: string;
    extra_fields?: PipelineField[];
    pdf_template?: string | null;
    terms_policy?: string | null;
  }) => Promise<boolean>;
}

export function CreatePipelineModal({ onClose, onSubmit }: Props) {
  const [form, setForm] = useState({ name: "", description: "" });
  const [extraFields, setExtraFields] = useState<PipelineField[]>([]);
  const [pdfTemplate, setPdfTemplate] = useState<string>("");
  const [termsPolicy, setTermsPolicy] = useState<string>("");
  const [pdfTemplates, setPdfTemplates] = useState<PDFTemplate[]>([]);
  const [termsList, setTermsList] = useState<TermsAndConditions[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([
      coreApi.listPDFTemplates().catch(() => ({ data: [] })),
      coreApi.listTerms().catch(() => ({ data: [] })),
    ]).then(([tplRes, termsRes]) => {
      const tpls = Array.isArray(tplRes.data) ? tplRes.data : (tplRes.data as any)?.results || [];
      const terms = Array.isArray(termsRes.data) ? termsRes.data : (termsRes.data as any)?.results || [];
      setPdfTemplates(tpls.filter((t: PDFTemplate) => t.is_active));
      setTermsList(terms.filter((t: TermsAndConditions) => t.is_active));
    });
  }, []);

  const handleSubmit = async () => {
    if (!form.name.trim()) return;
    setIsSubmitting(true);
    try {
      const ok = await onSubmit({
        name: form.name.trim(),
        description: form.description.trim(),
        extra_fields: extraFields,
        pdf_template: pdfTemplate || null,
        terms_policy: termsPolicy || null,
      });
      if (ok) {
        setForm({ name: "", description: "" });
        setExtraFields([]);
        setPdfTemplate("");
        setTermsPolicy("");
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200 dark:border-slate-800">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between flex-shrink-0">
          <div>
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">Create New Pipeline</h3>
            <p className="text-xs text-slate-500 mt-0.5">Set up pipeline details, PDF template, terms, and custom deal fields</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 min-h-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Pipeline Details + PDF & Terms */}
            <div className="lg:col-span-5 space-y-5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Pipeline Name *
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:border-[#007e3a] focus:ring-1 focus:ring-[#007e3a]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Description
                </label>
                <textarea
                  value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#007e3a] focus:ring-1 focus:ring-[#007e3a] min-h-[84px]"
                />
              </div>

              {/* PDF Template & Terms Linking */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Confirmed Booking PDF &amp; Terms
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Choose which invoice template and terms policy this pipeline uses.
                  </p>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      PDF Template
                    </label>
                    <PipelineLinkSelect
                      value={pdfTemplate}
                      onChange={setPdfTemplate}
                      placeholder="Use Default PDF Template"
                      openDirection="up"
                      options={pdfTemplates.map((t) => ({
                        value: t.id,
                        label: t.name,
                        sublabel: t.category_display,
                        badge: t.is_default ? "Default" : undefined,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Terms &amp; Conditions
                    </label>
                    <PipelineLinkSelect
                      value={termsPolicy}
                      onChange={setTermsPolicy}
                      placeholder="Use Template / Default Terms"
                      openDirection="up"
                      options={termsList.map((t) => ({
                        value: t.id,
                        label: t.title,
                        sublabel: t.category_display,
                        badge: t.is_default ? "Default" : undefined,
                      }))}
                    />
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-400 pt-1">
                A default &ldquo;Incoming Leads&rdquo; stage will be created automatically.
              </p>
            </div>

            {/* Right Column: Custom Deal Fields */}
            <div className="lg:col-span-7 lg:border-l lg:border-slate-100 lg:dark:border-slate-800 lg:pl-6">
              <PipelineFieldsEditor
                fields={extraFields}
                onChange={setExtraFields}
              />
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3 flex-shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!form.name.trim() || isSubmitting}
            className="px-5 py-2 bg-[#007e3a] hover:bg-[#00662f] text-white text-sm font-bold rounded-lg transition-colors disabled:opacity-50 shadow-sm"
          >
            {isSubmitting ? "Creating..." : "Create Pipeline"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default CreatePipelineModal;
