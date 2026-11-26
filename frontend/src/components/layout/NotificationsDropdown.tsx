import React, { useEffect, useRef, useState } from "react";
import { Bell, Calendar, CheckCheck, Trash2, ExternalLink, Inbox, ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useNotificationStore } from "../../store/notificationStore";
import type { AppNotification } from "../../api/notifications";

function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function NotificationsDropdown() {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [state, store] = useNotificationStore();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handler);
    }
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      store.fetchNotifications(!state.hasLoaded);
    }
  };

  const handleNotificationClick = async (notif: AppNotification) => {
    if (!notif.is_read) {
      store.markAsRead(notif.id);
    }
    setOpen(false);
    navigate(`/notifications?highlight=${notif.id}`);
  };

  const handleOpenTarget = (e: React.MouseEvent, notif: AppNotification) => {
    e.stopPropagation();
    if (!notif.is_read) {
      store.markAsRead(notif.id);
    }
    setOpen(false);
    if (notif.deal_id) {
      navigate(`/pipeline-table?deal=${notif.deal_id}`);
    } else if (notif.conversation_id) {
      navigate(`/messaging?conversation=${notif.conversation_id}`);
    }
  };

  const visibleItems = (
    filter === "unread"
      ? state.notifications.filter((n) => !n.is_read)
      : state.notifications
  ).slice(0, 20);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={handleToggle}
        className="relative p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition cursor-pointer"
        title="Notifications"
        aria-label="Notifications"
      >
        <Bell className="h-5 w-5" />
        {state.unreadCount > 0 && (
          <span className="absolute top-0.5 right-0 h-4 min-w-[16px] px-1 bg-[#007e3a] text-white text-[10px] font-bold flex items-center justify-center rounded-full ring-2 ring-white dark:ring-slate-900">
            {state.unreadCount > 99 ? "99+" : state.unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 flex flex-col h-[540px] max-h-[82vh] overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-slate-900 dark:text-white text-sm">
                Notifications
              </h3>
              {state.unreadCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#007e3a]/10 text-[#007e3a] dark:text-emerald-400 rounded-full">
                  {state.unreadCount} new
                </span>
              )}
            </div>

            {state.unreadCount > 0 && (
              <button
                type="button"
                onClick={() => store.markAllAsRead()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#007e3a] hover:text-[#00662f] dark:text-emerald-400 cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
            {(["all", "unread"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  filter === tab
                    ? "bg-slate-900 dark:bg-slate-700 text-white"
                    : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Notification List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {state.isLoading ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Loading notifications...
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <Inbox className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {filter === "unread" ? "No unread notifications" : "You're all caught up"}
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                  Custom date field reminders will appear here.
                </p>
              </div>
            ) : (
              visibleItems.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => handleNotificationClick(notif)}
                  className={`group px-3.5 py-3 flex items-start gap-2.5 cursor-pointer transition-colors ${
                    notif.is_read
                      ? "bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      : "bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/35"
                  }`}
                >
                  <div className="h-8 w-8 rounded-full bg-emerald-100/80 dark:bg-emerald-900/40 text-[#007e3a] dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Calendar className="h-4 w-4" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-xs leading-snug truncate ${
                          notif.is_read
                            ? "font-medium text-slate-700 dark:text-slate-300"
                            : "font-semibold text-slate-900 dark:text-white"
                        }`}
                      >
                        {notif.title}
                      </p>
                      <span className="text-[10px] text-slate-400 shrink-0 mt-0.5">
                        {formatRelativeTime(notif.created_at)}
                      </span>
                    </div>

                    {notif.message && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {notif.message}
                      </p>
                    )}

                    <div className="flex items-center justify-between mt-2">
                      {(notif.deal_id || notif.conversation_id) && (
                        <button
                          type="button"
                          onClick={(e) => handleOpenTarget(e, notif)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#007e3a] dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/70 dark:border-emerald-800/60 rounded-md transition-colors cursor-pointer"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          <span>{notif.deal_id ? "View deal" : "Open chat"}</span>
                        </button>
                      )}

                      <div className="flex items-center gap-1.5 ml-auto">
                        {!notif.is_read && (
                          <span className="h-2 w-2 rounded-full bg-[#007e3a]" title="Unread" />
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            store.removeNotification(notif.id);
                          }}
                          className="p-1 text-slate-400 hover:text-rose-500 rounded transition-colors cursor-pointer"
                          title="Delete notification"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Sticky Footer: View All */}
          <div className="px-3.5 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 shrink-0">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate("/notifications");
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-[#007e3a] dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-colors cursor-pointer"
            >
              <span>View all notifications</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default NotificationsDropdown;

