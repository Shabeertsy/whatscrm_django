import React from 'react';

export type SettingsTab =
  | 'whatsapp'
  | 'proxy_urls'
  | 'ai_providers'
  | 'locations'
  | 'departments'
  | 'users'
  | 'permissions'
  | 'property_share'
  | 'company_details'
  | 'terms_conditions'
  | 'pdf_templates';

export interface TabMeta {
  id: SettingsTab;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}
