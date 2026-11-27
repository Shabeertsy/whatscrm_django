import { apiClient } from './client';

export type CallType = 'incoming' | 'outgoing' | 'missed' | 'rejected';

export interface CallHistoryItem {
  id: string;
  contact: string | null;
  matched_contact_name: string | null;
  contact_name: string;
  phone_number: string;
  call_type: CallType;
  duration: number;
  duration_formatted: string;
  called_at: string;
  remark: string;
  external_id: string;
  agent: string | null;
  agent_name: string | null;
  agent_email: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallHistoryStats {
  total_calls: number;
  total_duration: number;
  incoming_count: number;
  outgoing_count: number;
  missed_count: number;
  rejected_count: number;
}

export interface CallHistoryListResponse {
  count: number;
  next: string | null;
  previous: string | null;
  current_page: number;
  total_pages: number;
  page_size: number;
  stats: CallHistoryStats;
  results: CallHistoryItem[];
}

export interface CallHistoryFiltersParams {
  page?: number;
  page_size?: number;
  search?: string;
  call_type?: string;
  agent?: string;
  has_remark?: string;
  date_from?: string;
  date_to?: string;
}

export const callHistoryApi = {
  list: (params?: CallHistoryFiltersParams) =>
    apiClient.get<CallHistoryListResponse>('/voice/call-history/', { params }),

  get: (id: string) =>
    apiClient.get<CallHistoryItem>(`/voice/call-history/${id}/`),

  create: (payload: Partial<CallHistoryItem>) =>
    apiClient.post<CallHistoryItem>('/voice/call-history/', payload),

  updateRemark: (id: string, remark: string) =>
    apiClient.patch<CallHistoryItem>(`/voice/call-history/${id}/`, { remark }),

  update: (id: string, payload: Partial<CallHistoryItem>) =>
    apiClient.patch<CallHistoryItem>(`/voice/call-history/${id}/`, payload),

  delete: (id: string) =>
    apiClient.delete(`/voice/call-history/${id}/`),
};
