import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Building2, ChevronDown, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { coreApi, CompanyDetails, CompanyDetailsPayload } from '../../../../api/core';

interface CompanyFormState {
  company_name: string;
  legal_name: string;
  tagline: string;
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
}

const EMPTY_FORM: CompanyFormState = {
  company_name: '',
  legal_name: '',
  tagline: '',
  email: '',
  phone: '',
  alternate_phone: '',
  whatsapp_number: '',
  website: '',
  address_line_1: '',
  address_line_2: '',
  city: '',
  state: '',
  country: '',
  postal_code: '',
  tax_id: '',
  registration_number: '',
  currency: 'INR',
  invoice_footer: '',
};

const CURRENCIES = [
  { value: 'INR', label: 'INR — Indian Rupee (₹)' },
  { value: 'USD', label: 'USD — US Dollar ($)' },
  { value: 'EUR', label: 'EUR — Euro (€)' },
  { value: 'GBP', label: 'GBP — British Pound (£)' },
  { value: 'AED', label: 'AED — UAE Dirham' },
  { value: 'SAR', label: 'SAR — Saudi Riyal' },
  { value: 'SGD', label: 'SGD — Singapore Dollar' },
  { value: 'AUD', label: 'AUD — Australian Dollar' },
];

function toFormState(data: CompanyDetails): CompanyFormState {
  return {
    company_name: data.company_name || '',
    legal_name: data.legal_name || '',
    tagline: data.tagline || '',
    email: data.email || '',
    phone: data.phone || '',
    alternate_phone: data.alternate_phone || '',
    whatsapp_number: data.whatsapp_number || '',
    website: data.website || '',
    address_line_1: data.address_line_1 || '',
    address_line_2: data.address_line_2 || '',
    city: data.city || '',
    state: data.state || '',
    country: data.country || '',
    postal_code: data.postal_code || '',
    tax_id: data.tax_id || '',
    registration_number: data.registration_number || '',
    currency: data.currency || 'INR',
    invoice_footer: data.invoice_footer || '',
  };
}

export function CompanyDetailsTab() {
  const [form, setForm] = useState<CompanyFormState>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<CompanyFormState>(EMPTY_FORM);
  const [existingLogoUrl, setExistingLogoUrl] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof CompanyFormState, string>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadDetails = async () => {
    setLoading(true);
    try {
      const res = await coreApi.getCompanyDetails();
      const mapped = toFormState(res.data);
      setForm(mapped);
      setInitialForm(mapped);
      setExistingLogoUrl(res.data.logo_url || null);
      setLogoFile(null);
      setLogoPreview(null);
      setRemoveLogo(false);
      setFieldErrors({});
    } catch {
      toast.error('Failed to load company details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetails();
  }, []);

  useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  const handleFieldChange = (field: keyof CompanyFormState, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const acceptLogoFile = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select a valid image file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Logo image must be under 5 MB');
      return;
    }
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
    setRemoveLogo(false);
  };

  const handleLogoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    acceptLogoFile(e.target.files?.[0]);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    acceptLogoFile(e.dataTransfer.files?.[0]);
  };

  const handleRemoveLogo = () => {
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(null);
    setLogoPreview(null);
    setRemoveLogo(true);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleReset = () => {
    setForm(initialForm);
    setFieldErrors({});
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(null);
    setLogoPreview(null);
    setRemoveLogo(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const isDirty =
    JSON.stringify(form) !== JSON.stringify(initialForm) ||
    logoFile !== null ||
    removeLogo;

  const validate = (): boolean => {
    const errors: Partial<Record<keyof CompanyFormState, string>> = {};
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Enter a valid email address';
    }
    const website = form.website.trim();
    if (website) {
      try {
        const normalized = /^https?:\/\//i.test(website) ? website : `https://${website}`;
        new URL(normalized);
      } catch {
        errors.website = 'Enter a valid URL';
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSaving(true);
    try {
      const normalizedWebsite =
        form.website.trim() && !/^https?:\/\//i.test(form.website.trim())
          ? `https://${form.website.trim()}`
          : form.website.trim();

      const payload: CompanyDetailsPayload = {
        ...form,
        email: form.email.trim(),
        website: normalizedWebsite,
      };
      if (logoFile) {
        payload.logo = logoFile;
      } else if (removeLogo) {
        payload.remove_logo = true;
      }
      const res = await coreApi.updateCompanyDetails(payload);
      const updated = toFormState(res.data);
      setForm(updated);
      setInitialForm(updated);
      setExistingLogoUrl(res.data.logo_url || null);
      if (logoPreview) URL.revokeObjectURL(logoPreview);
      setLogoFile(null);
      setLogoPreview(null);
      setRemoveLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.success('Company details saved');
    } catch (err: any) {
      const data = err?.response?.data;
      if (data && typeof data === 'object') {
        const mappedErrors: Partial<Record<keyof CompanyFormState, string>> = {};
        Object.entries(data).forEach(([k, v]) => {
          mappedErrors[k as keyof CompanyFormState] = Array.isArray(v) ? String(v[0]) : String(v);
        });
        setFieldErrors(mappedErrors);
      }
      toast.error('Please review the highlighted fields');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin mr-2" />
        <span className="text-xs">Loading...</span>
      </div>
    );
  }

  const displayedLogo = removeLogo ? null : logoPreview || existingLogoUrl;

  const inputBase =
    'w-full h-10 px-3.5 rounded-lg border bg-slate-50/60 dark:bg-slate-900/80 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#007e3a]/20 focus:border-[#007e3a] transition';
  const getInputClass = (field: keyof CompanyFormState) =>
    `${inputBase} ${
      fieldErrors[field]
        ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500/20 focus:border-rose-500'
        : 'border-slate-200 dark:border-slate-700/80'
    }`;
  const labelClass = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';

  return (
    <form onSubmit={handleSave} className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Company Details
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Organization profile, contact information, address, and billing details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isDirty && (
            <button
              type="button"
              onClick={handleReset}
              className="px-3.5 h-9 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Discard
            </button>
          )}
          <button
            type="submit"
            disabled={saving || !isDirty}
            className="inline-flex items-center gap-1.5 px-4 h-9 bg-[#007e3a] hover:bg-[#00602d] disabled:opacity-45 text-white text-xs font-semibold rounded-lg transition cursor-pointer disabled:cursor-not-allowed"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save Changes
          </button>
        </div>
      </div>

      {/* Section 1: Business Profile */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 pb-8 border-b border-slate-200/80 dark:border-slate-800">
        <div className="xl:col-span-4 space-y-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Business Profile
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Company identity and logo shown on documents and messages.
          </p>
        </div>

        <div className="xl:col-span-8 space-y-5">
          {/* Logo Uploader */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border transition ${
              isDragging
                ? 'border-[#007e3a] bg-[#007e3a]/5'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20'
            }`}
          >
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                {displayedLogo ? (
                  <img
                    src={displayedLogo}
                    alt="Company Logo"
                    className="h-full w-full object-contain p-1.5"
                  />
                ) : (
                  <Building2 className="h-6 w-6 text-slate-300 dark:text-slate-600" />
                )}
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Company Logo
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  PNG, JPG, WEBP, or SVG up to 5 MB. Drag & drop or browse.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
              >
                <Upload className="h-3.5 w-3.5 text-slate-500" />
                {displayedLogo ? 'Replace' : 'Upload'}
              </button>
              {displayedLogo && (
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  className="px-3 h-8 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 transition"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Company Name</label>
              <input
                type="text"
                value={form.company_name}
                onChange={(e) => handleFieldChange('company_name', e.target.value)}
                className={getInputClass('company_name')}
              />
            </div>
            <div>
              <label className={labelClass}>Legal Name</label>
              <input
                type="text"
                value={form.legal_name}
                onChange={(e) => handleFieldChange('legal_name', e.target.value)}
                className={getInputClass('legal_name')}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Tagline</label>
              <input
                type="text"
                value={form.tagline}
                onChange={(e) => handleFieldChange('tagline', e.target.value)}
                className={getInputClass('tagline')}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Contact Information */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 pb-8 border-b border-slate-200/80 dark:border-slate-800">
        <div className="xl:col-span-4 space-y-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Contact Information
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Primary channels for customer support and inquiries.
          </p>
        </div>

        <div className="xl:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => handleFieldChange('email', e.target.value)}
              className={getInputClass('email')}
            />
            {fieldErrors.email && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">{fieldErrors.email}</p>
            )}
          </div>
          <div>
            <label className={labelClass}>Website</label>
            <input
              type="text"
              value={form.website}
              onChange={(e) => handleFieldChange('website', e.target.value)}
              className={getInputClass('website')}
            />
            {fieldErrors.website && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">{fieldErrors.website}</p>
            )}
          </div>
          <div>
            <label className={labelClass}>Phone</label>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => handleFieldChange('phone', e.target.value)}
              className={getInputClass('phone')}
            />
          </div>
          <div>
            <label className={labelClass}>Alternate Phone</label>
            <input
              type="tel"
              value={form.alternate_phone}
              onChange={(e) => handleFieldChange('alternate_phone', e.target.value)}
              className={getInputClass('alternate_phone')}
            />
          </div>
          <div>
            <label className={labelClass}>WhatsApp Number</label>
            <input
              type="tel"
              value={form.whatsapp_number}
              onChange={(e) => handleFieldChange('whatsapp_number', e.target.value)}
              className={getInputClass('whatsapp_number')}
            />
          </div>
        </div>
      </div>

      {/* Section 3: Address */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 pb-8 border-b border-slate-200/80 dark:border-slate-800">
        <div className="xl:col-span-4 space-y-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Business Address
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Registered office or primary operating location.
          </p>
        </div>

        <div className="xl:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={labelClass}>Address Line 1</label>
            <input
              type="text"
              value={form.address_line_1}
              onChange={(e) => handleFieldChange('address_line_1', e.target.value)}
              className={getInputClass('address_line_1')}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Address Line 2</label>
            <input
              type="text"
              value={form.address_line_2}
              onChange={(e) => handleFieldChange('address_line_2', e.target.value)}
              className={getInputClass('address_line_2')}
            />
          </div>
          <div>
            <label className={labelClass}>City</label>
            <input
              type="text"
              value={form.city}
              onChange={(e) => handleFieldChange('city', e.target.value)}
              className={getInputClass('city')}
            />
          </div>
          <div>
            <label className={labelClass}>State / Province</label>
            <input
              type="text"
              value={form.state}
              onChange={(e) => handleFieldChange('state', e.target.value)}
              className={getInputClass('state')}
            />
          </div>
          <div>
            <label className={labelClass}>Postal Code</label>
            <input
              type="text"
              value={form.postal_code}
              onChange={(e) => handleFieldChange('postal_code', e.target.value)}
              className={getInputClass('postal_code')}
            />
          </div>
          <div>
            <label className={labelClass}>Country</label>
            <input
              type="text"
              value={form.country}
              onChange={(e) => handleFieldChange('country', e.target.value)}
              className={getInputClass('country')}
            />
          </div>
        </div>
      </div>

      {/* Section 4: Tax & Billing */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-4 space-y-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Tax & Billing
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Tax identifiers, currency, and invoice footer text.
          </p>
        </div>

        <div className="xl:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>Tax / GST ID</label>
            <input
              type="text"
              value={form.tax_id}
              onChange={(e) => handleFieldChange('tax_id', e.target.value)}
              className={`${getInputClass('tax_id')} font-mono`}
            />
          </div>
          <div>
            <label className={labelClass}>Registration Number</label>
            <input
              type="text"
              value={form.registration_number}
              onChange={(e) => handleFieldChange('registration_number', e.target.value)}
              className={`${getInputClass('registration_number')} font-mono`}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Default Currency</label>
            <div className="relative">
              <select
                value={form.currency}
                onChange={(e) => handleFieldChange('currency', e.target.value)}
                className={`${getInputClass('currency')} appearance-none pr-9`}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Invoice Footer Note</label>
            <textarea
              rows={3}
              value={form.invoice_footer}
              onChange={(e) => handleFieldChange('invoice_footer', e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/80 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#007e3a]/20 focus:border-[#007e3a] transition"
            />
          </div>
        </div>
      </div>

      {/* Bottom Save Bar when dirty */}
      {isDirty && (
        <div className="flex items-center justify-between pt-5 border-t border-slate-200 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            You have unsaved changes.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="px-3.5 h-9 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Discard
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 h-9 bg-[#007e3a] hover:bg-[#00602d] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
