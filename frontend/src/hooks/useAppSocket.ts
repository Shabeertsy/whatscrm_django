import { useEffect, useRef } from "react";
import { tokenService } from "../api/token";
import { messagingStore } from "../store/messagingStore";
import { notificationStore } from "../store/notificationStore";
import { messagingApi, type Message } from "../api/messaging";
import type { AppNotification } from "../api/notifications";
import { showToast } from "../utils/toast";

const WS_BASE = import.meta.env.VITE_WS_BASE_URL || "ws://127.0.0.1:8000";

function showBrowserNotification(title: string, body: string) {
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "granted") {
    new Notification(title, { body });
  } else if (Notification.permission !== "denied") {
    Notification.requestPermission().then((permission) => {
      if (permission === "granted") {
        new Notification(title, { body });
      }
    });
  }
}

/**
 * Global authenticated WebSocket hook mounted in DashboardLayout.
 * Handles both real-time Inbox messaging updates and custom-field date Notifications.
 */
export function useAppSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connect = () => {
    const token = tokenService.getAccess();
    if (!token) return;

    const ws = new WebSocket(`${WS_BASE}/ws/inbox/?token=${token}`);
    wsRef.current = ws;

    ws.onopen = () => {
      messagingStore.setConnected(true);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (data.type === "notifications_refresh") {
          notificationStore.fetchNotifications(false);
          return;
        }

        if (data.type === "notification" && data.notification) {
          const notif = data.notification as AppNotification;
          notificationStore.pushNotification(notif);

          if (document.hidden) {
            showBrowserNotification(notif.title, notif.message);
          } else {
            showToast(notif.title, notif.message, "success");
          }
          return;
        }

        if (data.type === "new_message") {
          const { message, conversation_id, contact_name, contact_phone } = data;
          const convIdStr = String(conversation_id);
          const activeId = messagingStore.getState().activeConversationId;

          messagingStore.pushMessage(conversation_id, message);

          const convExists = messagingStore
            .getState()
            .conversations.some((c) => String(c.id) === convIdStr);
          if (!convExists) {
            messagingApi
              .getConversation(convIdStr)
              .then((res) => {
                if (res?.data) {
                  const newConv = { ...res.data, id: String(res.data.id) };
                  messagingStore.setState((s) => ({
                    conversations: [
                      newConv,
                      ...s.conversations.filter((c) => String(c.id) !== convIdStr),
                    ],
                  }));
                }
              })
              .catch(console.error);
          } else {
            messagingStore.updateConversationMeta(conversation_id, {
              last_message: {
                body: message.body,
                direction: message.direction,
                msg_type: message.msg_type,
              },
              last_message_at: message.timestamp,
              unread_count:
                String(activeId) === convIdStr
                  ? 0
                  : (messagingStore
                      .getState()
                      .conversations.find((c) => String(c.id) === convIdStr)
                      ?.unread_count ?? 0) + 1,
            });
          }

          if (message.direction === "inbound" && String(activeId) !== String(conversation_id)) {
            const contactName = contact_name || contact_phone || "Customer";
            const notificationBody =
              message.msg_type === "text" ? message.body : `Sent a ${message.msg_type}`;

            if (document.hidden) {
              showBrowserNotification(`New message from ${contactName}`, notificationBody);
            } else {
              showToast(`New from ${contactName}`, notificationBody, "success");
            }
          }
        }

        if (data.type === "conversation_update") {
          const { conversation } = data;
          messagingStore.updateConversationMeta(conversation.id, conversation);
        }

        if (data.type === "delete_message") {
          const { conversation_id, message_id } = data as {
            conversation_id: string;
            message_id: string;
          };
          messagingStore.removeMessage(conversation_id, message_id);
        }

        if (data.type === "message_status_update") {
          const { conversation_id, message_id, status, error } = data as {
            conversation_id: string;
            message_id: string;
            status: string;
            error?: string;
          };
          messagingStore.updateMessage(conversation_id, message_id, { status: status as any });
          if (status === "failed" && error) {
            showToast("Message Failed", error, "error");
          }
        }

        if (data.type === "message_update") {
          const { conversation_id, message } = data as {
            conversation_id: string;
            message: Message;
          };
          messagingStore.updateMessage(conversation_id, message.id, message);
        }
      } catch (err) {
        console.warn("[App WS] Parse error:", err);
      }
    };

    ws.onerror = (err) => {
      console.warn("[App WS] Error:", err);
    };

    ws.onclose = (event) => {
      messagingStore.setConnected(false);
      if (event.code !== 1000) {
        reconnectTimer.current = setTimeout(connect, 3000);
      }
    };
  };

  useEffect(() => {
    connect();
    notificationStore.fetchNotifications(false);

    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (wsRef.current) {
        wsRef.current.close(1000, "Component unmounted");
      }
    };
  }, []);
}

export default useAppSocket;

