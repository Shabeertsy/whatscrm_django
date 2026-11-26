import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Calendar,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Inbox,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import PageHeader from "../../components/shared/PageHeader";
import { AppNotification, notificationsApi } from "../../api/notifications";
import { notificationStore } from "../../store/notificationStore";
import { useAuthStore } from "../../store/authStore";
import toast from "react-hot-toast";

function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get("highlight");
  const [authState] = useAuthStore();
  const isSuperuser = Boolean(authState?.user?.is_superuser);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [dispatching, setDispatching] = useState(false);

  const pageSize = 20;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await notificationsApi.list({
        page,
        page_size: pageSize,
        unread: filter === "unread",
        search: debouncedSearch || undefined,
      });
      setItems(res.results || []);
      setUnreadCount(res.unread_count ?? 0);
      setTotalCount(res.count ?? (res.results?.length || 0));
      setTotalPages(res.total_pages ?? 1);
    } catch (err) {
      console.error("Failed loading notifications:", err);
    } finally {
      setLoading(false);
    }
  }, [page, filter, debouncedSearch]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const handleMarkRead = async (notif: AppNotification) => {
    if (!notif.is_read) {
      setItems((prev) =>
        prev.map((n) =>
          n.id === notif.id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n
        )
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      await notificationStore.markAsRead(notif.id);
    }
  };

  const handleOpenTarget = async (e: React.MouseEvent, notif: AppNotification) => {
    e.stopPropagation();
    await handleMarkRead(notif);
    if (notif.deal_id) {
      navigate(`/pipeline-table?deal=${notif.deal_id}`);
    } else if (notif.conversation_id) {
      navigate(`/messaging?conversation=${notif.conversation_id}`);
    }
  };

  const handleMarkAllRead = async () => {
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((n) => ({ ...n, is_read: true, read_at: n.read_at || nowIso }))
    );
    setUnreadCount(0);
    await notificationStore.markAllAsRead();
    if (filter === "unread") {
      fetchList();
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const target = items.find((n) => n.id === id);
    setItems((prev) => prev.filter((n) => n.id !== id));
    if (target && !target.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    setTotalCount((c) => Math.max(0, c - 1));
    await notificationStore.removeNotification(id);
    await fetchList();
  };

  const handleDispatchNow = async () => {
    setDispatching(true);
    try {
      const res = await notificationsApi.dispatchNow();
      if (res.processed_reminders > 0) {
        toast.success(
          `Dispatched ${res.created_notifications} alerts (${res.processed_reminders} reminders triggered)`
        );
      } else if (res.pending_upcoming && res.pending_upcoming > 0) {
        toast.success(
          `No reminders due right now (${res.pending_upcoming} scheduled for upcoming dates)`
        );
      } else {
        toast.success("No due reminders to dispatch");
      }
      await Promise.all([fetchList(), notificationStore.fetchNotifications(false)]);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to dispatch notifications");
    } finally {
      setDispatching(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notifications"
        description="All date reminders and alerts across your pipelines and deals."
      >
        {isSuperuser && (
          <button
            type="button"
            onClick={handleDispatchNow}
            disabled={dispatching}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-medium rounded-lg transition-colors cursor-pointer shadow-xs disabled:opacity-50"
            title="Check and dispatch due date reminder notifications now"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#007e3a] ${dispatching ? "animate-spin" : ""}`} />
            <span>{dispatching ? "Checking..." : "Dispatch Notifications"}</span>
          </button>
        )}
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#007e3a] hover:bg-[#00662f] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shadow-xs"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Mark all read ({unreadCount})</span>
          </button>
        )}
      </PageHeader>

      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {(["all", "unread"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setFilter(tab);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                filter === tab
                  ? "bg-slate-900 dark:bg-slate-700 text-white"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {tab}
              {tab === "unread" && unreadCount > 0 ? ` (${unreadCount})` : ""}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notifications..."
            className="w-full pl-8 pr-8 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-xs text-slate-400">
            Loading notifications...
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 px-4 text-center">
            <Inbox className="h-9 w-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {filter === "unread" ? "No unread notifications" : "No notifications found"}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Date field reminders for your deals will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((notif) => (
              <div
                key={notif.id}
                onClick={() => handleMarkRead(notif)}
                className={`group px-4 py-3.5 flex items-start gap-3 cursor-pointer transition-colors ${
                  highlightId === notif.id
                    ? "bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-inset ring-[#007e3a]/30"
                    : notif.is_read
                    ? "bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    : "bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/35"
                }`}
              >
                <div className="h-9 w-9 rounded-full bg-emerald-100/80 dark:bg-emerald-900/40 text-[#007e3a] dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  {notif.category === "custom_date_reminder" ? (
                    <Calendar className="h-4 w-4" />
                  ) : (
                    <Bell className="h-4 w-4" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      {!notif.is_read && (
                        <span className="h-2 w-2 rounded-full bg-[#007e3a] shrink-0" />
                      )}
                      <p
                        className={`text-sm truncate ${
                          notif.is_read
                            ? "font-medium text-slate-700 dark:text-slate-300"
                            : "font-semibold text-slate-900 dark:text-white"
                        }`}
                      >
                        {notif.title}
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatTimestamp(notif.created_at)}
                    </span>
                  </div>

                  {notif.message && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {notif.message}
                    </p>
                  )}

                  <div className="flex items-center gap-3 mt-2">
                    {(notif.deal_id || notif.conversation_id) && (
                      <button
                        type="button"
                        onClick={(e) => handleOpenTarget(e, notif)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#007e3a] dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/70 dark:border-emerald-800/60 rounded-md transition-colors cursor-pointer"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>{notif.deal_id ? "View deal" : "Open chat"}</span>
                      </button>
                    )}
                    {notif.metadata?.field_label && (
                      <span className="text-[11px] text-slate-400">
                        Field: {notif.metadata.field_label}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!notif.is_read && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMarkRead(notif);
                      }}
                      className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-[#007e3a] hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => handleDelete(e, notif.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors cursor-pointer"
                    title="Delete notification"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalCount > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing {items.length} of {totalCount}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 font-medium text-slate-700 dark:text-slate-300">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default NotificationsPage;

