import { useEffect, useState } from "react";
import { AppNotification, notificationsApi } from "../api/notifications";

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  isLoading: boolean;
  hasLoaded: boolean;
}

const initialState: NotificationState = {
  notifications: [],
  unreadCount: 0,
  isLoading: false,
  hasLoaded: false,
};

type Listener = () => void;

class NotificationStore {
  private state: NotificationState = initialState;
  private listeners = new Set<Listener>();

  getState = () => this.state;

  setState = (next: Partial<NotificationState> | ((s: NotificationState) => Partial<NotificationState>)) => {
    const patch = typeof next === "function" ? next(this.state) : next;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  };

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  fetchNotifications = async (showLoader = false) => {
    if (showLoader) this.setState({ isLoading: true });
    try {
      const data = await notificationsApi.list({ limit: 20 });
      this.setState({
        notifications: (data.results || []).slice(0, 20),
        unreadCount: data.unread_count ?? 0,
        isLoading: false,
        hasLoaded: true,
      });
    } catch (err) {
      console.error("[Notifications] Failed to load:", err);
      if (showLoader) this.setState({ isLoading: false });
    }
  };

  refreshUnreadCount = async () => {
    try {
      const data = await notificationsApi.unreadCount();
      this.setState({ unreadCount: data.unread_count ?? 0 });
    } catch {
      // silent
    }
  };

  pushNotification = (notif: AppNotification) => {
    this.setState((s) => {
      const exists = s.notifications.some((n) => n.id === notif.id);
      if (exists) return s;
      return {
        notifications: [notif, ...s.notifications].slice(0, 20),
        unreadCount: notif.is_read ? s.unreadCount : s.unreadCount + 1,
      };
    });
  };

  markAsRead = async (id: string) => {
    const target = this.state.notifications.find((n) => n.id === id);
    if (target && !target.is_read) {
      this.setState((s) => ({
        notifications: s.notifications.map((n) =>
          n.id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n
        ),
        unreadCount: Math.max(0, s.unreadCount - 1),
      }));
    }
    try {
      const res = await notificationsApi.markRead(id);
      this.setState({ unreadCount: res.unread_count });
    } catch (err) {
      console.error("[Notifications] markAsRead error:", err);
    }
  };

  markAllAsRead = async () => {
    const nowIso = new Date().toISOString();
    this.setState((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, is_read: true, read_at: n.read_at || nowIso })),
      unreadCount: 0,
    }));
    try {
      await notificationsApi.markAllRead();
    } catch (err) {
      console.error("[Notifications] markAllAsRead error:", err);
    }
  };

  removeNotification = async (id: string) => {
    const target = this.state.notifications.find((n) => n.id === id);
    this.setState((s) => ({
      notifications: s.notifications.filter((n) => n.id !== id),
      unreadCount: target && !target.is_read ? Math.max(0, s.unreadCount - 1) : s.unreadCount,
    }));
    try {
      const res = await notificationsApi.remove(id);
      this.setState({ unreadCount: res.unread_count });
      await this.fetchNotifications(false);
    } catch (err) {
      console.error("[Notifications] remove error:", err);
      await this.fetchNotifications(false);
    }
  };
}

export const notificationStore = new NotificationStore();

export function useNotificationStore() {
  const [state, setState] = useState(notificationStore.getState);

  useEffect(() => {
    return notificationStore.subscribe(() => {
      setState(notificationStore.getState());
    });
  }, []);

  return [state, notificationStore] as const;
}
