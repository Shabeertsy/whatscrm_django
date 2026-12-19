import { apiClient } from './client';

export type AICallLanguage = 'ml-IN' | 'hi-IN' | 'en-IN';
export type AICallStatus =
  | 'queued'
  | 'ringing'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'busy'
  | 'no_answer';
export type AILeadStatus = 'hot' | 'warm' | 'cold' | 'not_interested' | 'callback' | '';

export interface AICallTranscriptEntry {
  role: 'user' | 'assistant';
  text: string;
}

export interface AICallItem {
  id: string;
  provider: 'plivo' | 'exotel';
  request_uuid: string;
  call_sid: string;
  phone_number: string;
  language: AICallLanguage;
  status: AICallStatus;
  duration: number;
  duration_formatted: string;
  hangup_cause: string;
  contact: string | null;
  matched_contact_name: string | null;
  deal: string | null;
  call_history: string | null;
  initiated_by: string | null;
  initiated_by_name: string | null;
  customer_name: string;
  pickup_location: string;
  destinations: string;
  travel_date: string;
  num_days: number | null;
  num_people: number | null;
  vehicle_type: string;
  needs_hotel: boolean | null;
  budget: string;
  quoted_price: string;
  lead_status: AILeadStatus;
  remarks: string;
  trip_saved: boolean;
  transcript: AICallTranscriptEntry[];
  recording_url: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AICallListResponse {
  count: number;
  next: string | null;
  previous: string | null;
  current_page: number;
  total_pages: number;
  page_size: number;
  results: AICallItem[];
}

export interface AICallTriggerPayload {
  contact_id?: string;
  deal_id?: string;
  phone_number?: string;
  language?: AICallLanguage;
  whatsapp_text?: string;
}

export interface AICallFiltersParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: AICallStatus | '';
  lead_status?: AILeadStatus;
  language?: AICallLanguage | '';
}

export const aiCallsApi = {
  list: (params?: AICallFiltersParams) =>
    apiClient.get<AICallListResponse>('/voice/ai-calls/', { params }),

  get: (id: string) =>
    apiClient.get<AICallItem>(`/voice/ai-calls/${id}/`),

  trigger: (payload: AICallTriggerPayload) =>
    apiClient.post<AICallItem>('/voice/ai-calls/trigger/', payload),
};

