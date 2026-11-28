import { apiClient } from "./client";

export type RecipientMode =
  | "assigned_agent"
  | "owner"
  | "assigned_and_owner"
  | "location_users";

export type OffsetUnit = "days" | "weeks" | "months";

export type TriggerMode = "exact_offset" | "within";

export interface AppNotification {
  id: string;
  category: string;
  title: string;
  message: string;
  metadata?: {
    rule_id?: string;
    field_key?: string;
    field_label?: string;
    date?: string;
    offset_days?: number;
    pipeline_id?: string | null;
    stage_id?: string | null;
    deal_name?: string;
    contact_name?: string;
  };
  deal_id: string | null;
  conversation_id: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface DateNotificationRule {
  id: string;
  pipeline: string;
  pipeline_name?: string;
  stage: string | null;
  stage_title?: string | null;
  field_key: string;
  field_label: string;
  trigger_mode?: TriggerMode;
  offset_days: number;
  offset_value?: number;
  offset_unit?: OffsetUnit;
  use_exact_time?: boolean;
  notify_time: string;
  timezone_name: string;
  recipient_mode: RecipientMode;
  title_template: string;
  body_template: string;
  is_active: boolean;
  pending_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface DiscoveredDateField {
  key: string;
  label: string;
  source: "pipeline" | "stage" | "detected";
  stage_id: string | null;
  stage_title: string | null;
}

export interface PipelineDateDiscoveryResponse {
  pipeline_id: string;
  pipeline_name: string;
  date_fields: DiscoveredDateField[];
  rules: DateNotificationRule[];
}

export interface NotificationListResponse {
  results: AppNotification[];
  unread_count: number;
  count?: number;
  page?: number;
  page_size?: number;
  total_pages?: number;
}

export const notificationsApi = {
  list: async (params?: {
    unread?: boolean;
    limit?: number;
    page?: number;
    page_size?: number;
    search?: string;
  }) => {
    const res = await apiClient.get<NotificationListResponse>("/notifications/", {
      params: {
        ...(params?.unread ? { unread: "true" } : {}),
        ...(params?.limit ? { limit: params.limit } : {}),
        ...(params?.page ? { page: params.page } : {}),
        ...(params?.page_size ? { page_size: params.page_size } : {}),
        ...(params?.search ? { search: params.search } : {}),
      },
    });
    return res.data;
  },

  unreadCount: async () => {
    const res = await apiClient.get<{ unread_count: number }>("/notifications/unread-count/");
    return res.data;
  },

  markRead: async (id: string) => {
    const res = await apiClient.post<{ notification: AppNotification; unread_count: number }>(
      `/notifications/${id}/read/`
    );
    return res.data;
  },

  markAllRead: async () => {
    const res = await apiClient.post<{ marked_read: number; unread_count: number }>(
      "/notifications/mark-all-read/"
    );
    return res.data;
  },

  remove: async (id: string) => {
    const res = await apiClient.delete<{ unread_count: number }>(`/notifications/${id}/`);
    return res.data;
  },

  listRules: async (pipelineId?: string) => {
    const res = await apiClient.get<DateNotificationRule[]>("/notifications/rules/", {
      params: pipelineId ? { pipeline: pipelineId } : undefined,
    });
    return res.data;
  },

  createRule: async (payload: Partial<DateNotificationRule>) => {
    const res = await apiClient.post<DateNotificationRule>("/notifications/rules/", payload);
    return res.data;
  },

  updateRule: async (id: string, payload: Partial<DateNotificationRule>) => {
    const res = await apiClient.patch<DateNotificationRule>(`/notifications/rules/${id}/`, payload);
    return res.data;
  },

  deleteRule: async (id: string) => {
    await apiClient.delete(`/notifications/rules/${id}/`);
  },

  discoverPipelineDateFields: async (pipelineId: string) => {
    const res = await apiClient.get<PipelineDateDiscoveryResponse>(
      `/notifications/pipelines/${pipelineId}/date-fields/`
    );
    return res.data;
  },

  syncFieldRule: async (payload: {
    pipeline: string;
    stage?: string | null;
    field_key: string;
    field_label: string;
    enabled: boolean;
    offset_days?: number;
    notify_time?: string;
    timezone_name?: string;
    recipient_mode?: RecipientMode;
  }) => {
    const res = await apiClient.post("/notifications/rules/sync-field/", payload);
    return res.data;
  },

  dispatchNow: async () => {
    const res = await apiClient.post<{
      processed_reminders: number;
      created_notifications: number;
      pending_upcoming?: number;
    }>("/notifications/dispatch-now/");
    return res.data;
  },
};

