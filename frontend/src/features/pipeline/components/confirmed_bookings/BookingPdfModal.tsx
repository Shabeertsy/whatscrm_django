import React, { useEffect, useMemo, useState } from 'react';
import { X, Download, Loader2, ChevronDown } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  CompanyDetails,
  coreApi,
  PDFTemplate,
  TermsAndConditions,
} from '../../../../api/core';
import { ConfirmedBooking, Pipeline } from '../../api';
import {
  downloadPdfDocument,
  renderPdfTemplateHtml,
} from '../../../settings/utils/pdfTemplateDefaults';

interface BookingPdfModalProps {
  booking: ConfirmedBooking | null;
  pipelines: Pipeline[];
  onClose: () => void;
}

export function BookingPdfModal({
  booking,
  pipelines,
  onClose,
}: BookingPdfModalProps) {
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [templates, setTemplates] = useState<PDFTemplate[]>([]);
  const [company, setCompany] = useState<CompanyDetails | null>(null);
  const [termsList, setTermsList] = useState<TermsAndConditions[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedTermsId, setSelectedTermsId] = useState<string>('');

  const bookingPipeline = useMemo(() => {
    const handleDownloadPdf = async () => {
    if (!renderedHtml || downloading || !booking) return;
    setDownloading(true);
    try {
      const docType = (selectedTemplate?.document_title || 'Invoice').trim();
      const contactLabel = (
        booking.contact_name ||
        booking.manual_contact ||
        booking.contact_phone ||
        booking.name ||
        'Booking'
      ).trim();

      const now = new Date();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = String(now.getDate()).padStart(2, '0');
      const mon = months[now.getMonth()];
      const year = now.getFullYear();
      const rawHours = now.getHours();
      const ampm = rawHours >= 12 ? 'PM' : 'AM';
      const hours = String(rawHours % 12 || 12).padStart(2, '0');
      const mins = String(now.getMinutes()).padStart(2, '0');
      const readableDateTime = `${day}-${mon}-${year}_${hours}-${mins}_${ampm}`;

      const docTitle = `${docType} - ${contactLabel}`;
      const filename = `${docType}_${contactLabel}_${readableDateTime}`;

      await downloadPdfDocument(
        renderedHtml,
        docTitle,
        selectedTemplate?.page_size || 'A4',
        filename
      );
    } catch {
      toast.error('Failed to download PDF');
    } finally {
      setDownloading(false);
    }
  };

  if (!booking) return null;
    return (
      pipelines.find(
        (p) => p.id === booking.pipeline || p.name === booking.confirmed_pipeline_name
      ) || null
    );
  }, [booking, pipelines]);

  useEffect(() => {
    if (!booking) return;
    let active = true;
    setLoading(true);

    Promise.all([
      coreApi.listPDFTemplates(),
      coreApi.getCompanyDetails().catch(() => ({ data: null })),
      coreApi.listTerms().catch(() => ({ data: [] })),
    ])
      .then(([tplRes, compRes, termsRes]) => {
        if (!active) return;
        const tplList: PDFTemplate[] = (
          Array.isArray(tplRes.data) ? tplRes.data : (tplRes.data as any)?.results || []
        ).filter((t: PDFTemplate) => t.is_active);
        const tList: TermsAndConditions[] = (
          Array.isArray(termsRes.data) ? termsRes.data : (termsRes.data as any)?.results || []
        ).filter((t: TermsAndConditions) => t.is_active);

        setTemplates(tplList);
        setCompany(compRes.data || null);
        setTermsList(tList);

        // Auto-resolve template: Pipeline's template -> Default template -> first template
        const preferredTpl =
          (bookingPipeline?.pdf_template &&
            tplList.find((t) => t.id === bookingPipeline.pdf_template)) ||
          tplList.find((t) => t.is_default) ||
          tplList[0] ||
          null;
        setSelectedTemplateId(preferredTpl?.id || '');

        // Auto-resolve terms: Pipeline's terms -> Template's terms -> Default active terms -> first active
        const preferredTerms =
          (bookingPipeline?.terms_policy &&
            tList.find((t) => t.id === bookingPipeline.terms_policy)) ||
          (preferredTpl?.terms_policy &&
            tList.find((t) => t.id === preferredTpl.terms_policy)) ||
          tList.find((t) => t.is_default) ||
          tList[0] ||
          null;
        setSelectedTermsId(preferredTerms?.id || '');
      })
      .catch(() => {
        if (active) toast.error('Failed to load PDF template');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [booking, bookingPipeline]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || templates[0] || null,
    [templates, selectedTemplateId]
  );

  const selectedTerms = useMemo(() => {
    if (selectedTermsId) {
      return termsList.find((t) => t.id === selectedTermsId) || null;
    }
    return termsList.find((t) => t.is_default) || termsList[0] || null;
  }, [termsList, selectedTermsId]);

  const renderedHtml = useMemo(() => {
    if (!booking || !selectedTemplate) return '';
    return renderPdfTemplateHtml({
      htmlTemplate: selectedTemplate.html_template,
      documentTitle: selectedTemplate.document_title,
      accentColor: selectedTemplate.accent_color,
      footerMotto: selectedTemplate.footer_motto,
      showLogo: selectedTemplate.show_logo,
      showSignatures: selectedTemplate.show_signatures,
      visibleFields: selectedTemplate.visible_fields,
      pipelineFieldConfigs: selectedTemplate.pipeline_field_configs,
      company,
      termsPolicy: selectedTerms,
      pipeline: bookingPipeline,
      booking,
    });
  }, [booking, selectedTemplate, selectedTerms, company, bookingPipeline]);

  const handleDownloadPdf = async () => {
    if (!renderedHtml || downloading || !booking) return;
    setDownloading(true);
    try {
      const docType = (selectedTemplate?.document_title || 'Invoice').trim();
      const contactLabel = (
        booking.contact_name ||
        booking.manual_contact ||
        booking.contact_phone ||
        booking.name ||
        'Booking'
      ).trim();

      const now = new Date();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = String(now.getDate()).padStart(2, '0');
      const mon = months[now.getMonth()];
      const year = now.getFullYear();
      const rawHours = now.getHours();
      const ampm = rawHours >= 12 ? 'PM' : 'AM';
      const hours = String(rawHours % 12 || 12).padStart(2, '0');
      const mins = String(now.getMinutes()).padStart(2, '0');
      const readableDateTime = `${day}-${mon}-${year}_${hours}-${mins}_${ampm}`;

      const docTitle = `${docType} - ${contactLabel}`;
      const filename = `${docType}_${contactLabel}_${readableDateTime}`;

      await downloadPdfDocument(
        renderedHtml,
        docTitle,
        selectedTemplate?.page_size || 'A4',
        filename
      );
    } catch {
      toast.error('Failed to download PDF');
    } finally {
      setDownloading(false);
    }
  };

  if (!booking) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Booking Document
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {booking.name}
              {bookingPipeline ? ` • ${bookingPipeline.name}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Template Switcher */}
            {templates.length > 0 && (
              <div className="relative">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="h-8 pl-3 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 appearance-none focus:outline-none focus:border-[#007e3a]"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            )}

            {/* Terms Switcher */}
            {termsList.length > 0 && (
              <div className="relative">
                <select
                  value={selectedTermsId}
                  onChange={(e) => setSelectedTermsId(e.target.value)}
                  className="h-8 pl-3 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 appearance-none focus:outline-none focus:border-[#007e3a]"
                >
                  <option value="">Default Terms</option>
                  {termsList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            )}

            <button
              type="button"
              disabled={!renderedHtml || downloading}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-[#007e3a] hover:bg-[#00602d] disabled:opacity-50 text-white text-xs font-semibold transition"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {downloading ? 'Generating PDF...' : 'Download PDF'}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Document Preview */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100 dark:bg-slate-950">
          {loading ? (
            <div className="flex items-center justify-center h-full text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              <span className="text-xs">Preparing document...</span>
            </div>
          ) : !selectedTemplate ? (
            <div className="flex items-center justify-center h-full text-xs text-slate-500">
              No active PDF template configured in Settings.
            </div>
          ) : (
            <div
              className="mx-auto bg-white shadow-md p-6 [&_p]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-xs [&_h3]:font-bold"
              style={{ maxWidth: selectedTemplate.page_size === 'Letter' ? 816 : 794 }}
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

