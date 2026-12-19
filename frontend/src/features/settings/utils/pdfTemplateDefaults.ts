import { coreApi, type CompanyDetails, type PDFPageSize, type PDFTemplateCategory, type TermsAndConditions } from '../../../api/core';
import type { ConfirmedBooking, Pipeline, PipelineField } from '../../pipeline/api';
import { normalizeContentToHtml } from './richText';

export const PDF_TEMPLATE_CATEGORIES: { value: PDFTemplateCategory; label: string }[] = [
  { value: 'invoice', label: 'Invoice / Receipt' },
  { value: 'order_form', label: 'Order Form' },
  { value: 'vehicle_booking', label: 'Vehicle Booking' },
  { value: 'hotel_booking', label: 'Hotel Booking' },
  { value: 'boat_booking', label: 'Boat Booking' },
  { value: 'custom', label: 'Custom Template' },
];

export const DEFAULT_ORDER_FORM_HTML = `<div style="font-family: Arial, Helvetica, sans-serif; color: #111827; border: 1.5px solid #1f2937; padding: 14px 16px; background: #ffffff; max-width: 794px; margin: 0 auto;">
  <!-- Header -->
  <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px;">
    <tr>
      <td style="width: 140px; vertical-align: middle; text-align: left;">
        {{company_logo_block}}
      </td>
      <td style="vertical-align: middle; text-align: right;">
        <div style="font-size: 22px; font-weight: 700; color: {{accent_color}}; line-height: 1.2;">{{company_name}}</div>
        <div style="font-size: 11px; color: #374151; margin-top: 2px;">{{company_address}}</div>
        <div style="font-size: 11px; font-weight: 700; color: #111827; margin-top: 2px;">Ph: {{company_phone}}</div>
      </td>
    </tr>
  </table>

  <!-- Title Bar -->
  <table style="width: 100%; border-collapse: collapse; border-top: 1.5px solid #1f2937; border-bottom: 1.5px solid #1f2937; margin-bottom: 10px;">
    <tr>
      <td style="width: 28%; padding: 6px 4px; font-size: 12px; font-weight: 700; text-align: left;">No. {{order_number}}</td>
      <td style="width: 44%; padding: 6px 4px; font-size: 15px; font-weight: 700; letter-spacing: 1.5px; color: {{accent_color}}; text-align: center; text-transform: uppercase;">{{document_title}}</td>
      <td style="width: 28%; padding: 6px 4px; font-size: 12px; font-weight: 700; text-align: right;">Date: {{order_date}}</td>
    </tr>
  </table>

  <!-- Booking Details Table (dynamically rendered from Pipeline & Confirmed Booking fields) -->
  {{booking_details_table}}

  <!-- Terms & Conditions -->
  <div style="font-size: 10.5px; line-height: 1.45; color: #1f2937; margin-bottom: 20px;">
    {{terms_and_conditions}}
  </div>

  <!-- Signatures -->
  {{signatures_block}}

  <!-- Motto Footer -->
  <div style="border-top: 1px solid #1f2937; padding-top: 6px; margin-top: 10px; text-align: center; font-size: 11px; font-weight: 700; color: {{accent_color}};">
    {{footer_motto}}
  </div>
</div>`;

export const PDF_TEMPLATE_VARIABLES: { key: string; label: string }[] = [
  { key: '{{booking_details_table}}', label: 'Booking Table (Dynamic)' },
  { key: '{{company_name}}', label: 'Company Name' },
  { key: '{{company_address}}', label: 'Company Address' },
  { key: '{{company_phone}}', label: 'Company Phone' },
  { key: '{{company_logo_block}}', label: 'Company Logo' },
  { key: '{{document_title}}', label: 'Document Title' },
  { key: '{{order_number}}', label: 'Ref / No.' },
  { key: '{{order_date}}', label: 'Date' },
  { key: '{{contact_name}}', label: 'Party / Guest Name' },
  { key: '{{contact_phone}}', label: 'Phone Number' },
  { key: '{{deal_name}}', label: 'Deal / Booking' },
  { key: '{{booking_value}}', label: 'Booking Value' },
  { key: '{{pipeline_name}}', label: 'Pipeline Name' },
  { key: '{{stage_title}}', label: 'Stage' },
  { key: '{{confirmed_date}}', label: 'Confirmed Date' },
  { key: '{{booking_note}}', label: 'Notes' },
  { key: '{{terms_and_conditions}}', label: 'Terms & Conditions' },
  { key: '{{signatures_block}}', label: 'Signatures' },
  { key: '{{footer_motto}}', label: 'Footer Motto' },
  { key: '{{accent_color}}', label: 'Accent Color' },
];

export interface PdfFieldDescriptor {
  key: string;
  label: string;
  isStandard: boolean;
}

export const STANDARD_BOOKING_FIELDS: PdfFieldDescriptor[] = [
  { key: 'contact_name', label: 'Name of Party', isStandard: true },
  { key: 'contact_phone', label: 'Phone Number', isStandard: true },
  { key: 'deal_name', label: 'Booking / Deal', isStandard: true },
  { key: 'booking_value', label: 'Total Amount', isStandard: true },
  { key: 'pipeline_name', label: 'Pipeline', isStandard: true },
  { key: 'stage_title', label: 'Stage', isStandard: true },
  { key: 'confirmed_date', label: 'Confirmed Date', isStandard: true },
  { key: 'booking_note', label: 'Notes', isStandard: true },
];

const DEFAULT_STANDARD_KEYS = ['contact_name', 'contact_phone', 'deal_name', 'booking_value'];

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'AED ',
  SAR: 'SAR ',
  SGD: 'S$',
  AUD: 'A$',
};

function formatCurrency(value: number | string | undefined | null, currencyCode?: string): string {
  const num = Number(value || 0);
  const symbol = CURRENCY_SYMBOLS[currencyCode || 'INR'] || `${currencyCode || '₹'} `;
  return `${symbol}${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatExtraValue(rawVal: unknown): string {
  if (rawVal === undefined || rawVal === null) return '';
  if (typeof rawVal === 'object') {
    const obj = rawVal as Record<string, unknown>;
    return String(obj.name || obj.label || obj.username || obj.title || JSON.stringify(obj));
  }
  return String(rawVal);
}

export function collectPipelineFields(pipeline?: Pipeline | null, booking?: ConfirmedBooking | null): PipelineField[] {
  const map = new Map<string, PipelineField>();
  if (pipeline) {
    (pipeline.extra_fields || []).forEach((f) => {
      if (f?.key && !map.has(f.key)) {
        map.set(f.key, f);
      }
    });
    (pipeline.stages || []).forEach((s) => {
      (s.extra_fields || []).forEach((f) => {
        if (f?.key && !map.has(f.key)) {
          map.set(f.key, f);
        }
      });
    });
  }
  if (booking?.extra_data && typeof booking.extra_data === 'object') {
    Object.keys(booking.extra_data).forEach((k) => {
      if (!k.startsWith('_') && !map.has(k)) {
        map.set(k, {
          key: k,
          label: k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          type: 'text',
        });
      }
    });
  }
  return Array.from(map.values());
}

export function getAvailablePdfFields(
  pipeline?: Pipeline | null,
  booking?: ConfirmedBooking | null
): PdfFieldDescriptor[] {
  const extraFields = collectPipelineFields(pipeline, booking).map((f) => ({
    key: `extra.${f.key}`,
    label: f.label || f.key,
    isStandard: false,
  }));
  return [...STANDARD_BOOKING_FIELDS, ...extraFields];
}

const FALLBACK_TERMS_HTML = `
<p><strong>Payment Terms</strong></p>
<p>All invoices are due within <strong>15 days</strong> of the billing date unless otherwise stated in the agreement. Late payments may incur an additional charge on the outstanding amount.</p>
<p><strong>Mode of Payment</strong></p>
<p>Payments can be made via <strong>bank transfer, UPI, or cheque</strong>. Please include the order/invoice reference number for faster processing.</p>
<p><strong>Taxes</strong></p>
<p>All applicable taxes, including <strong>GST</strong>, will be charged as per government regulations.</p>
<p><strong>Refunds &amp; Adjustments</strong></p>
<p>Refunds (if applicable) will be processed within 10 business days after verification and approval.</p>
`;

const SAFE_PDF_TAGS = new Set([
  'div', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'p', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's',
  'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'hr',
  'img', 'a',
]);

export function sanitizePdfHtml(rawHtml: string): string {
  if (!rawHtml || typeof DOMParser === 'undefined') return rawHtml || '';
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  const clean = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (['script', 'style', 'iframe', 'object', 'embed'].includes(tag)) {
          el.remove();
          continue;
        }
        if (!SAFE_PDF_TAGS.has(tag)) {
          clean(el);
          const frag = doc.createDocumentFragment();
          while (el.firstChild) frag.appendChild(el.firstChild);
          el.replaceWith(frag);
          continue;
        }
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on')) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (tag === 'img' && name === 'src') {
            const v = attr.value.trim();
            if (!/^https?:\/\//i.test(v) && !v.startsWith('/') && !/^data:image\//i.test(v)) {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          if (tag === 'a' && name === 'href') {
            const v = attr.value.trim();
            if (!/^https?:\/\//i.test(v) && !/^mailto:/i.test(v)) {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          if (!['style', 'colspan', 'rowspan', 'alt', 'width', 'height'].includes(name)) {
            if (!(tag === 'img' && name === 'src') && !(tag === 'a' && name === 'href')) {
              el.removeAttribute(attr.name);
            }
          }
        }
        clean(el);
      } else if (child.nodeType === Node.COMMENT_NODE) {
        child.parentNode?.removeChild(child);
      }
    }
  };

  clean(doc.body);
  return doc.body.innerHTML;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatCompanyAddress(company?: CompanyDetails | null): string {
  if (!company) return 'Company Address';
  const parts = [
    company.address_line_1,
    company.address_line_2,
    company.city,
    company.state,
    company.country,
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Company Address';
}

function formatDateDisplay(dateStr?: string | null): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  if (Number.isNaN(d.getTime())) return String(dateStr || '');
  return `${String(d.getDate()).padStart(2, '0')}/${String(
    d.getMonth() + 1
  ).padStart(2, '0')}/${d.getFullYear()}`;
}

export interface RenderPdfPreviewOptions {
  htmlTemplate: string;
  documentTitle?: string;
  accentColor?: string;
  footerMotto?: string;
  showLogo?: boolean;
  showSignatures?: boolean;
  visibleFields?: string[];
  pipelineFieldConfigs?: Record<string, string[]>;
  company?: CompanyDetails | null;
  termsPolicy?: TermsAndConditions | null;
  pipeline?: Pipeline | null;
  booking?: ConfirmedBooking | null;
}

export function renderPdfTemplateHtml(opts: RenderPdfPreviewOptions): string {
  const accentColor = /^#[0-9a-fA-F]{3,8}$/.test(opts.accentColor || '')
    ? (opts.accentColor as string)
    : '#8B1E1E';
  const companyName = opts.company?.company_name?.trim() || 'Company Name';
  const companyAddress = formatCompanyAddress(opts.company);
  const companyPhone =
    opts.company?.phone?.trim() ||
    opts.company?.whatsapp_number?.trim() ||
    '+91 00000 00000';
  const footerMotto =
    opts.footerMotto?.trim() ||
    opts.company?.tagline?.trim() ||
    '';

  const logoBlock =
    opts.showLogo !== false
      ? opts.company?.logo_url
        ? `<img src="${escapeHtml(opts.company.logo_url)}" alt="${escapeHtml(companyName)}" style="max-height: 64px; max-width: 130px; object-fit: contain; display: block;" />`
        : `<div style="width: 110px; height: 56px; border: 1px dashed #9ca3af; display: flex; align-items: center; justify-content: center; font-size: 10px; color: #6b7280;">LOGO</div>`
      : '';

  const signaturesBlock =
    opts.showSignatures !== false
      ? `<table style="width: 100%; border-collapse: collapse; margin-top: 24px; margin-bottom: 10px; font-size: 11.5px;">
          <tr>
            <td style="width: 50%; text-align: center; vertical-align: bottom; padding-right: 24px;">
              <div style="border-bottom: 1px solid #1f2937; width: 82%; margin: 28px auto 6px auto;"></div>
              <div>Booked By (Name &amp; Signature)</div>
            </td>
            <td style="width: 50%; text-align: center; vertical-align: bottom; padding-left: 24px;">
              <div style="font-weight: 700; margin-bottom: 24px;">For ${escapeHtml(companyName)}</div>
              <div style="border-bottom: 1px solid #1f2937; width: 82%; margin: 0 auto 6px auto;"></div>
              <div>Authorized Signature</div>
            </td>
          </tr>
        </table>`
      : '';

  const termsHtml = opts.termsPolicy?.content
    ? normalizeContentToHtml(opts.termsPolicy.content)
    : FALLBACK_TERMS_HTML;

  const booking = opts.booking;
  const pipeline = opts.pipeline;
  const currency = opts.company?.currency || 'INR';

  const orderNumber = booking?.id ? booking.id.slice(0, 8).toUpperCase() : '423';
  const orderDate = formatDateDisplay(booking?.confirmed_at);
  const contactName = booking
    ? booking.contact_name || booking.manual_contact || booking.deal_name || booking.name || '—'
    : 'Sample Guest / Party';
  const contactPhone = booking ? booking.contact_phone || '—' : '+91 98765 43210';
  const dealName = booking ? booking.deal_name || booking.name || '—' : 'Sample Booking';
  const bookingValue = booking
    ? formatCurrency(booking.value, currency)
    : formatCurrency(15000, currency);
  const pipelineName = booking?.confirmed_pipeline_name || pipeline?.name || 'Default Pipeline';
  const stageTitle = booking?.confirmed_stage_title || 'Confirmed';
  const confirmedDate = formatDateDisplay(booking?.confirmed_at);
  const bookingNote = booking?.note || (booking ? '—' : 'Special guest requests');

  // Build value lookup map for standard + pipeline extra fields
  const standardValueMap: Record<string, string> = {
    contact_name: contactName,
    contact_phone: contactPhone,
    deal_name: dealName,
    booking_value: bookingValue,
    pipeline_name: pipelineName,
    stage_title: stageTitle,
    confirmed_date: confirmedDate,
    booking_note: bookingNote,
  };

  const pipelineFields = collectPipelineFields(pipeline, booking);
  const extraValueMap: Record<string, string> = {};
  pipelineFields.forEach((f) => {
    if (booking) {
      const val = formatExtraValue(booking.extra_data?.[f.key]);
      extraValueMap[f.key] = val.trim() ? val : '—';
    } else {
      if (f.type === 'date') extraValueMap[f.key] = orderDate;
      else if (f.type === 'number') extraValueMap[f.key] = '2';
      else if (f.type === 'select' && f.options?.length) extraValueMap[f.key] = f.options[0];
      else extraValueMap[f.key] = `Sample ${f.label}`;
    }
  });

  // Determine ordered rows for {{booking_details_table}}
  const allDescriptors = getAvailablePdfFields(pipeline, booking);
  const descriptorMap = new Map(allDescriptors.map((d) => [d.key, d]));

  const pipelineId = pipeline?.id || (booking?.pipeline ? String(booking.pipeline) : undefined);
  const perPipelineFields =
    pipelineId && opts.pipelineFieldConfigs && Array.isArray(opts.pipelineFieldConfigs[pipelineId])
      ? opts.pipelineFieldConfigs[pipelineId]
      : undefined;

  const configuredFields =
    perPipelineFields && perPipelineFields.length > 0
      ? perPipelineFields
      : opts.visibleFields;

  let keysToRender: string[];
  if (configuredFields && configuredFields.length > 0) {
    keysToRender = configuredFields.filter((k) => descriptorMap.has(k));
  } else {
    const extraKeys = pipelineFields.map((f) => `extra.${f.key}`);
    keysToRender = [...DEFAULT_STANDARD_KEYS, ...extraKeys];
    if (booking?.note?.trim()) {
      keysToRender.push('booking_note');
    }
  }

  const rowsHtml = keysToRender
    .map((key) => {
      const desc = descriptorMap.get(key);
      const label = desc?.label || key;
      const val = key.startsWith('extra.')
        ? extraValueMap[key.slice(6)] ?? '—'
        : standardValueMap[key] ?? '—';
      return `<tr>
        <td style="width: 44%; border: 1px solid #1f2937; padding: 6px 8px; font-weight: 700;">${escapeHtml(label)}</td>
        <td style="width: 56%; border: 1px solid #1f2937; padding: 6px 8px;">${escapeHtml(val)}</td>
      </tr>`;
    })
    .join('\n');

  const bookingDetailsTable = `<table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 14px;">
    ${rowsHtml}
  </table>`;

  const replacements: Record<string, string> = {
    '{{booking_details_table}}': bookingDetailsTable,
    '{{company_logo_block}}': logoBlock,
    '{{company_name}}': escapeHtml(companyName),
    '{{company_address}}': escapeHtml(companyAddress),
    '{{company_phone}}': escapeHtml(companyPhone),
    '{{accent_color}}': accentColor,
    '{{document_title}}': escapeHtml(opts.documentTitle?.trim() || 'INVOICE'),
    '{{order_number}}': escapeHtml(orderNumber),
    '{{order_date}}': escapeHtml(orderDate),
    '{{party_name}}': escapeHtml(contactName),
    '{{party_phone}}': escapeHtml(contactPhone),
    '{{contact_name}}': escapeHtml(contactName),
    '{{contact_phone}}': escapeHtml(contactPhone),
    '{{deal_name}}': escapeHtml(dealName),
    '{{booking_value}}': escapeHtml(bookingValue),
    '{{pipeline_name}}': escapeHtml(pipelineName),
    '{{stage_title}}': escapeHtml(stageTitle),
    '{{confirmed_date}}': escapeHtml(confirmedDate),
    '{{booking_note}}': escapeHtml(bookingNote),
    '{{terms_and_conditions}}': termsHtml,
    '{{signatures_block}}': signaturesBlock,
    '{{footer_motto}}': escapeHtml(footerMotto),
  };

  Object.entries(extraValueMap).forEach(([key, val]) => {
    replacements[`{{extra.${key}}}`] = escapeHtml(val);
  });

  let output = opts.htmlTemplate || DEFAULT_ORDER_FORM_HTML;
  // Upgrade legacy hardcoded vehicle table blocks on the fly so Pipeline Fields work seamlessly
  if (!output.includes('{{booking_details_table}}') && output.includes('{{vehicle_capacity}}')) {
    output = output.replace(
      /<!--\s*Order Details Table\s*-->[\s\S]*?<\/table>/i,
      '{{booking_details_table}}'
    );
    if (!output.includes('{{booking_details_table}}')) {
      output = output.replace(
        /<table[^>]*>[\s\S]*?\{\{vehicle_capacity\}\}[\s\S]*?<\/table>/i,
        '{{booking_details_table}}'
      );
    }
  }
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  // Clean up any unresolved {{extra.*}} tokens
  output = output.replace(/\{\{extra\.[^}]+\}\}/g, '—');

  return sanitizePdfHtml(output);
}

export async function downloadPdfDocument(options: {
  bookingId: string;
  templateId?: string | null;
  termsId?: string | null;
  pageSize?: PDFPageSize;
  fallbackFilename?: string;
}): Promise<void> {
  const response = await coreApi.downloadPDF({
    booking_id: options.bookingId,
    template_id: options.templateId || undefined,
    terms_id: options.termsId || undefined,
    page_size: options.pageSize || 'A4',
    tz_offset: -new Date().getTimezoneOffset(),
  });

  const contentDisposition =
    (response.headers?.['content-disposition'] as string | undefined) || '';
  const match = contentDisposition.match(/filename="?([^"]+)"?/i);
  const serverFilename = match?.[1]?.trim();

  const rawFallback =
    (options.fallbackFilename || 'document')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[_.-]+|[_.-]+$/g, '') || 'document';
  const finalFilename =
    serverFilename ||
    (rawFallback.toLowerCase().endsWith('.pdf') ? rawFallback : `${rawFallback}.pdf`);

  const blob = new Blob([response.data], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
