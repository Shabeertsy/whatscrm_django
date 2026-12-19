import { apiClient } from './client';

export interface ProxyURL {
  id: string;
  name: string;
  url: string;
  is_active: boolean;
  created_at: string;
}

export interface ProxyURLPayload {
  name: string;
  url: string;
  is_active?: boolean;
}

export interface CompanyDetails {
  id: string;
  company_name: string;
  legal_name: string;
  tagline: string;
  logo: string | null;
  logo_url: string | null;
  email: string;
  phone: string;
  alternate_phone: string;
  whatsapp_number: string;
  website: string;
  address_line_1: string;
  address_line_2: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
  tax_id: string;
  registration_number: string;
  currency: string;
  invoice_footer: string;
  created_at: string;
  updated_at: string;
}

export type CompanyDetailsPayload = Partial<Omit<CompanyDetails, 'id' | 'logo' | 'logo_url' | 'created_at' | 'updated_at'>> & {
  logo?: File | null;
  remove_logo?: boolean;
};

export type TermsCategory =
  | 'general'
  | 'booking'
  | 'hotel_booking'
  | 'vehicle_booking'
  | 'boat_booking'
  | 'cancellation'
  | 'privacy'
  | 'payment'
  | 'checkin'
  | 'custom';

export interface TermsAndConditions {
  id: string;
  title: string;
  category: TermsCategory;
  category_display: string;
  version: string;
  effective_date: string | null;
  summary: string;
  content: string;
  is_active: boolean;
  is_default: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface TermsAndConditionsPayload {
  title: string;
  category: TermsCategory;
  version?: string;
  effective_date?: string | null;
  summary?: string;
  content: string;
  is_active?: boolean;
  is_default?: boolean;
  sort_order?: number;
}

export type PDFTemplateCategory =
  | 'order_form'
  | 'vehicle_booking'
  | 'hotel_booking'
  | 'boat_booking'
  | 'invoice'
  | 'custom';

export type PDFPageSize = 'A4' | 'Letter';

export interface PDFTemplate {
  id: string;
  name: string;
  category: PDFTemplateCategory;
  category_display: string;
  document_title: string;
  accent_color: string;
  page_size: PDFPageSize;
  html_template: string;
  visible_fields: string[];
  pipeline_field_configs: Record<string, string[]>;
  terms_policy: string | null;
  terms_policy_title: string | null;
  footer_motto: string;
  show_logo: boolean;
  show_signatures: boolean;
  is_active: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface PDFTemplatePayload {
  name: string;
  category: PDFTemplateCategory;
  document_title?: string;
  accent_color?: string;
  page_size?: PDFPageSize;
  html_template: string;
  visible_fields?: string[];
  pipeline_field_configs?: Record<string, string[]>;
  terms_policy?: string | null;
  footer_motto?: string;
  show_logo?: boolean;
  show_signatures?: boolean;
  is_active?: boolean;
  is_default?: boolean;
}

export const coreApi = {
  // Proxy URLs
  listProxyURLs: () => apiClient.get<ProxyURL[]>('/core/proxy-urls/'),
  createProxyURL: (payload: ProxyURLPayload) => apiClient.post<ProxyURL>('/core/proxy-urls/', payload),
  updateProxyURL: (id: string, payload: Partial<ProxyURLPayload>) => apiClient.patch<ProxyURL>(`/core/proxy-urls/${id}/`, payload),
  deleteProxyURL: (id: string) => apiClient.delete(`/core/proxy-urls/${id}/`),
  toggleProxyURLActive: async (id: string) => {
    return apiClient.patch<ProxyURL>(`/core/proxy-urls/${id}/`, { is_active: true });
  },

  // Company Details
  getCompanyDetails: () => apiClient.get<CompanyDetails>('/core/company-details/'),
  updateCompanyDetails: (payload: CompanyDetailsPayload) => {
    if (payload.logo instanceof File) {
      const formData = new FormData();
      Object.entries(payload).forEach(([key, value]) => {
        if (value === undefined || value === null) return;
        if (value instanceof File) {
          formData.append(key, value);
        } else {
          formData.append(key, String(value));
        }
      });
      return apiClient.patch<CompanyDetails>('/core/company-details/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    const { logo: _ignored, ...jsonPayload } = payload;
    return apiClient.patch<CompanyDetails>('/core/company-details/', jsonPayload);
  },

  // Terms & Conditions
  listTerms: (params?: { category?: string; is_active?: boolean }) =>
    apiClient.get<TermsAndConditions[]>('/core/terms-conditions/', { params }),
  createTerms: (payload: TermsAndConditionsPayload) =>
    apiClient.post<TermsAndConditions>('/core/terms-conditions/', payload),
  updateTerms: (id: string, payload: Partial<TermsAndConditionsPayload>) =>
    apiClient.patch<TermsAndConditions>(`/core/terms-conditions/${id}/`, payload),
  deleteTerms: (id: string) =>
    apiClient.delete(`/core/terms-conditions/${id}/`),

  // PDF Templates
  listPDFTemplates: (params?: { category?: string; is_active?: boolean }) =>
    apiClient.get<PDFTemplate[]>('/core/pdf-templates/', { params }),
  createPDFTemplate: (payload: PDFTemplatePayload) =>
    apiClient.post<PDFTemplate>('/core/pdf-templates/', payload),
  updatePDFTemplate: (id: string, payload: Partial<PDFTemplatePayload>) =>
    apiClient.patch<PDFTemplate>(`/core/pdf-templates/${id}/`, payload),
  deletePDFTemplate: (id: string) =>
    apiClient.delete(`/core/pdf-templates/${id}/`),
  downloadPDF: (payload: {
    booking_id: string;
    template_id?: string | null;
    terms_id?: string | null;
    page_size?: PDFPageSize;
    tz_offset?: number;
  }) => apiClient.post<Blob>('/core/pdf/download/', payload, { responseType: 'blob' }),
};
