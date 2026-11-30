
import { apiClient } from './client';

const BASE = '/messaging';

// Types 
export interface ContactMin {
  id: string;
  wa_id: string;
  phone: string;
  name: string;
  profile_pic_url: string;
  is_saved: boolean;
  tags: string[];
  stage_color?: string | null;
  stage_name?: string | null;
  stage_order?: number | null;
  active_deal_id?: string | null;
  location_id?: string | null;
  location_name?: string | null;
}

export interface LastMessage {
  body: string;
  direction: 'inbound' | 'outbound';
  msg_type: string;
  media_url?: string;
  related_room_uuid?: string | null;
}

export interface Conversation {
  id: string;
  contact: ContactMin;
  instance: string | null;
  instance_name: string | null;
  assigned_agent: string | null;
  assigned_agents?: string[];
  agent_name: string | null;
  department_id?: string | null;
  department_name?: string | null;
  assigned_role?: string | null;
  assigned_roles?: string[];
  is_department?: boolean;
  location_id?: string | null;
  location_name?: string | null;
  status: 'open' | 'pending' | 'resolved' | 'snoozed';
  unread_count: number;
  last_message: LastMessage | null;
  last_message_at: string | null;
  last_inbound_at: string | null;
  ai_active: boolean;
  interactive_active?: boolean;
}

export interface AssignableAgent {
  id: string;
  name: string;
  email: string;
  user_type: string;
  location_id: string | null;
  location_name: string | null;
  department_id?: string | null;
  department_name?: string | null;
}

export interface InteractiveSelectedData {
  key: string;
  label: string;
  value: string;
  description?: string;
}

export interface InteractiveData {
  type?: 'nfm_reply' | 'list_reply' | 'button_reply' | 'interactive_buttons' | 'interactive_list' | string;
  flow_name?: string;
  title?: string;
  description?: string;
  body_text?: string;
  selected_data?: InteractiveSelectedData[];
  raw_fields?: Record<string, any>;
  [key: string]: any;
}

export interface Message {
  id: string;
  conversation: string;
  wa_message_id: string;
  direction: 'inbound' | 'outbound';
  msg_type: string;
  body: string;
  media_url: string;
  related_room_uuid?: string | null;
  replied_to_message?: {
    id: string;
    body: string;
    msg_type: string;
    media_url?: string;
    sent_by_name: string | null;
  } | null;
  sent_by: string | null;
  sent_by_name: string | null;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  reaction?: string | null;
  interactive_data?: InteractiveData | null;
}

export interface ConversationDetail extends Conversation {
}

export interface PaginatedMessages {
  count: number;
  next: string | null;
  previous: string | null;
  results: Message[];
}

export interface PaginatedConversations {
  count: number;
  next: string | null;
  previous: string | null;
  results: Conversation[];
}

export interface CustomMessage {
  id: string;
  title: string;
  text: string;
  owner: string | null;
  created_at: string;
  updated_at: string;
}

export interface MediaLibraryItem {
  id: string;
  name: string;
  file_url: string;
  storage_path?: string;
  media_type: 'image' | 'video' | 'audio' | 'document';
  mime_type?: string;
  file_size: number;
  created_at: string;
  updated_at: string;
}


export interface FlowExecution {
  id: string;
  flow_name: string;
  status: string;
  current_node_title: string;
  started_at: string;
  resume_at: string | null;
  contact_name: string;
  contact_phone: string;
  conversation_id: string | null;
}

//  API Functions 
export const messagingApi = {
  /** List conversations — optionally filter by status / assigned / instance / stage / search */
  listConversations(params?: { status?: string; search?: string; limit?: number; offset?: number; assigned?: string; agent_id?: string; instance?: string; stage?: string }) {
    return apiClient.get<PaginatedConversations>(`${BASE}/conversations/`, { params });
  },

  /** List agents that the current user can assign conversations to */
  listAssignableAgents(params?: { location?: string }) {
    return apiClient.get<AssignableAgent[]>(`${BASE}/conversations/assignable-agents/`, { params });
  },

  /** Load full conversation with messages */
  getConversation(id: string) {
    return apiClient.get<ConversationDetail>(`${BASE}/conversations/${id}/`);
  },

  /** Get paginated messages for a conversation */
  getConversationMessages(id: string, limit: number = 50, offset: number = 0) {
    return apiClient.get<PaginatedMessages>(`${BASE}/conversations/${id}/messages/`, { params: { limit, offset } });
  },

  /** Send an outbound message */
  sendMessage(conversationId: string, payload: {
    body?: string;
    msg_type?: string;
    media_url?: string;
    storage_path?: string;
    related_room_uuid?: string | null;
    reply_to_message_id?: string | null;
    interactive_options?: { id: string; label: string; action_type?: string }[];
    header_image_url?: string;
    footer_text?: string;
    /** Context (filters, selected options) saved server-side for button callbacks */
    share_context?: Record<string, any>;
  }) {
    return apiClient.post<Message>(`${BASE}/conversations/${conversationId}/send/`, payload);
  },

  /** Trigger initial property share in background */
  sendInitialShare(payload: {
    conversation_ids: string[];
    rooms: any[];
    filters?: Record<string, any>;
    share_options: Record<string, boolean>;
    use_interactive?: boolean;
    available_room_uuids?: string[];
  }) {
    return apiClient.post<{ status: string; message: string; conversation_count: number; room_count: number }>(
      `${BASE}/initial-share/`,
      payload
    );
  },

  /** Get property share configuration */
  getPropertyShareConfig() {
    return apiClient.get<import('../features/settings/types/shareSettings').PropertyShareConfig>(`${BASE}/share-settings/`);
  },

  /** Update property share configuration */
  updatePropertyShareConfig(payload: Partial<import('../features/settings/types/shareSettings').PropertyShareConfig>) {
    return apiClient.patch<import('../features/settings/types/shareSettings').PropertyShareConfig>(`${BASE}/share-settings/`, payload);
  },

  /** Mark conversation as read (reset unread_count) */
  markRead(conversationId: string) {
    return apiClient.post(`${BASE}/conversations/${conversationId}/mark-read/`);
  },

  /** Get all active automation flows for the user */
  getActiveFlows() {
    return apiClient.get<FlowExecution[]>(`${BASE}/active-flows/`);
  },

  /** Cancel a global active automation flow */
  cancelFlow(executionId: string) {
    return apiClient.post(`${BASE}/active-flows/${executionId}/cancel/`);
  },

  /** Cancel all global active automation flows */
  cancelAllFlows() {
    return apiClient.post<{ status: string, count: number }>(`${BASE}/active-flows/cancel-all/`);
  },

  /** Start a conversation with a new number via template */
  startConversation(payload: { phone: string; instance_id: string; template_name: string; template_language?: string; body?: string; name?: string; save_contact?: boolean }) {
    return apiClient.post<{ conversation: Conversation; message: Message }>(`${BASE}/conversations/start/`, payload);
  },

  /** Delete a message */
  deleteMessage(messageId: string) {
    return apiClient.delete(`${BASE}/messages/${messageId}/`);
  },

  /** Update conversation status, assigned agent/dept, ai_active, or interactive_active */
  updateConversation(conversationId: string, data: {
    status?: string;
    assigned_agent?: string | null;
    department_id?: string;
    department_role?: string | null;
    department_roles?: string[];
    ai_active?: boolean;
    interactive_active?: boolean;
  }) {
    return apiClient.patch(`${BASE}/conversations/${conversationId}/`, data);
  },

  /** Delete a conversation */
  deleteConversation(conversationId: string) {
    return apiClient.delete(`${BASE}/conversations/${conversationId}/`);
  },


  /** Save a ghost contact as a real contact */
  saveContact(contactId: string, name: string, tags: string[] = []) {
    return apiClient.post(`${BASE}/contacts/${contactId}/save/`, { name, tags, source: 'manual' });
  },

  /** Upload media to backend and get URL */
  uploadMedia(file: File, conversationId?: string) {
    const formData = new FormData();
    formData.append('file', file);
    if (conversationId) formData.append('conversation_id', conversationId);

    return apiClient.post<{ url: string; path: string; type: string; filename: string; size: number }>(`${BASE}/upload/`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
  },

  /** Custom Messages */
  listCustomMessages() {
    return apiClient.get<CustomMessage[]>(`${BASE}/custom-messages/`);
  },
  createCustomMessage(data: { title: string; text: string }) {
    return apiClient.post<CustomMessage>(`${BASE}/custom-messages/`, data);
  },
  updateCustomMessage(id: string, data: { title: string; text: string }) {
    return apiClient.patch<CustomMessage>(`${BASE}/custom-messages/${id}/`, data);
  },
  deleteCustomMessage(id: string) {
    return apiClient.delete(`${BASE}/custom-messages/${id}/`);
  },

  /** Media Library */
  listMediaLibrary(params?: { media_type?: string; search?: string }) {
    return apiClient.get<MediaLibraryItem[]>(`${BASE}/media-library/`, { params });
  },
  resolveMediaUrl(storagePath: string) {
    return apiClient.get<{ url: string }>(`${BASE}/media-library/resolve-url/`, { params: { path: storagePath } });
  },
  createMediaItem(data: { name: string; file_url: string; media_type?: string; storage_path?: string; mime_type?: string; file_size?: number }) {
    return apiClient.post<MediaLibraryItem>(`${BASE}/media-library/`, data);
  },
  uploadToMediaLibrary(file: File, name?: string, mediaType?: string) {
    const formData = new FormData();
    formData.append('file', file);
    if (name) formData.append('name', name);
    if (mediaType) formData.append('media_type', mediaType);
    return apiClient.post<MediaLibraryItem>(`${BASE}/media-library/`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
  },
  deleteMediaItem(id: string) {
    return apiClient.delete(`${BASE}/media-library/${id}/`);
  },
};

