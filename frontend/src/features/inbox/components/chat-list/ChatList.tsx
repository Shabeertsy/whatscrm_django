import React, { memo, useState, useMemo, useEffect } from "react";
import { Search, Plus, User2, Users, MapPin, ListChecks, Check, X, CheckCircle2, Inbox, MessageSquare, Send, Loader2, Trash, Bookmark } from "lucide-react";
import type { Conversation, CustomMessage } from "../../../../api/messaging";
import { messagingApi } from "../../../../api/messaging";
import { messagingStore } from "../../../../store/messagingStore";
import { formatChatListTime } from "../../utils";
import { formatMessagePreview } from "../../utils/formatMessagePreview";
import { showToast } from "../../../../utils/toast";
import { ConfirmDialog } from "../../../../components/shared/ConfirmDialog";
import { useChatFilters } from "../../hooks/useChatFilters";
import { ChatFilters } from "./ChatFilters";
import { ContactAvatar } from "./ContactAvatar";
import { useMessagingStore } from "../../../../store/messagingStore";
import { whatsappApi } from "../../../../api/whatsapp";


interface ChatListProps {
  chats: Conversation[];
  selectedChatId: string | null;
  onSelectChat: (id: string) => void;
  onStartNewChat: () => void;
  isLoading?: boolean;
  onAssignmentFilterChange?: (filter: 'all' | 'mine' | 'unassigned') => void;
  onInstanceFilterChange?: (instanceId: string) => void;
  onStageFilterChange?: (stage: string) => void;
  onStatusFilterChange?: (status: string) => void;
  onSearchChange?: (query: string) => void;
}



export const ChatList = memo(function ChatList({
  chats,
  selectedChatId,
  onSelectChat,
  onStartNewChat,
  isLoading,
  onAssignmentFilterChange,
  onInstanceFilterChange,
  onStageFilterChange,
  onStatusFilterChange,
  onSearchChange,
}: ChatListProps) {
  const {
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    stageFilter,
    setStageFilter,
    availableStages,
    assignmentFilter,
    setAssignmentFilter,
    instanceFilter,
    setInstanceFilter,
    filteredChats
  } = useChatFilters(chats, selectedChatId);

  const [instances, setInstances] = useState<Array<{ id: string; display_name: string }>>([]);

  useEffect(() => {
    whatsappApi.listInstances()
      .then(res => {
        const list = Array.isArray(res.data) ? res.data : (res.data as any).results || [];
        setInstances(list.filter((i: any) => i.is_active));
      })
      .catch(console.error);
  }, []);

  // When assignmentFilter changes, notify parent (Inbox) to re-fetch
  const handleSetAssignmentFilter = (f: 'all' | 'mine' | 'unassigned') => {
    setAssignmentFilter(f);
    onAssignmentFilterChange?.(f);
  };

  const handleSetInstanceFilter = (id: string) => {
    setInstanceFilter(id);
    onInstanceFilterChange?.(id);
  };

  const handleSetStageFilter = (stage: string) => {
    setStageFilter(stage);
    onStageFilterChange?.(stage);
  };

  const handleSetStatusFilter = (status: string) => {
    setStatusFilter(status);
    onStatusFilterChange?.(status);
  };

  const handleSetSearchQuery = (q: string) => {
    setSearchQuery(q);
    onSearchChange?.(q);
  };

  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);

  // Saved Custom Messages Modal States
  const [showCustomMsgModal, setShowCustomMsgModal] = useState(false);
  const [customMessages, setCustomMessages] = useState<CustomMessage[]>([]);
  const [loadingCustomMessages, setLoadingCustomMessages] = useState(false);
  const [selectedCustomMsg, setSelectedCustomMsg] = useState<CustomMessage | null>(null);
  const [isSendingCustomMsg, setIsSendingCustomMsg] = useState(false);

  const [store] = useMessagingStore();
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Delete Confirm Modal State
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false);

  const toggleSelect = (id: string) => {
    const idStr = String(id);
    setSelectedIds((prev) =>
      prev.includes(idStr) ? prev.filter((item) => item !== idStr) : [...prev, idStr]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredChats.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredChats.map((c) => String(c.id)));
    }
  };

  const handleBulkChangeStatus = async (status: 'open' | 'resolved') => {
    if (selectedIds.length === 0 || isBulkUpdating) return;
    setIsBulkUpdating(true);
    try {
      await Promise.all(
        selectedIds.map((id) =>
          messagingApi.updateConversation(id, { status }).then(() => messagingStore.updateStatus(id, status))
        )
      );
      setSelectedIds([]);
    } catch (err) {
      console.error("Failed bulk status update:", err);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0 || isBulkUpdating) return;

    setIsBulkUpdating(true);
    try {
      await Promise.all(
        selectedIds.map(async (id) => {
          await messagingApi.deleteConversation(id);
          messagingStore.removeConversation(id);
        })
      );
      setSelectedIds([]);
      setIsSelectMode(false);
      setShowDeleteConfirmModal(false);
      showToast("Success", "Chats deleted successfully", "success");
    } catch (err) {
      console.error("Failed bulk delete:", err);
      showToast("Error", "Failed to delete chats", "error");
    } finally {
      setIsBulkUpdating(false);
    }
  };


  const fetchCustomMessages = async () => {
    setLoadingCustomMessages(true);
    try {
      const res = await messagingApi.listCustomMessages();
      setCustomMessages(res.data || []);
    } catch (err) {
      console.error("Failed to load custom messages:", err);
      showToast("Error", "Failed to load saved custom messages.", "error");
    } finally {
      setLoadingCustomMessages(false);
    }
  };

  const handleScroll = async (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 50;

    if (isNearBottom && store.hasMoreConversations && !isLoadingMore) {
      setIsLoadingMore(true);
      try {
        const limit = 30;
        const offset = store.conversationOffset;

        const res = await messagingApi.listConversations({
          limit,
          offset,
          ...(assignmentFilter !== 'all' ? { assigned: assignmentFilter } : {}),
          ...(instanceFilter !== 'all' ? { instance: instanceFilter } : {}),
          ...(stageFilter !== 'all' ? { stage: stageFilter } : {}),
          ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
          ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
        });
        const nextHasMore = !!res.data.next;
        messagingStore.appendConversations(res.data.results, nextHasMore, offset + limit);
      } catch (err) {
        console.error("Failed to load more conversations", err);
      } finally {
        setIsLoadingMore(false);
      }
    }
  };

  const handleSendCustomMsgToSelected = async () => {
    if (!selectedCustomMsg || selectedIds.length === 0 || isSendingCustomMsg) return;
    setIsSendingCustomMsg(true);

    try {
      const results = await Promise.allSettled(
        selectedIds.map(async (convId) => {
          const res = await messagingApi.sendMessage(convId, { body: selectedCustomMsg.text });
          messagingStore.pushMessage(convId, res.data);
          messagingStore.updateConversationMeta(convId, {
            last_message: {
              body: res.data.body,
              direction: res.data.direction,
              msg_type: res.data.msg_type,
              media_url: res.data.media_url,
            },
            last_message_at: res.data.timestamp,
          });
          return res.data;
        })
      );

      const successCount = results.filter((r) => r.status === "fulfilled").length;
      showToast("Messages Sent", `Custom message sent to ${successCount} contact(s).`, "success");

      setShowCustomMsgModal(false);
      setSelectedCustomMsg(null);
      setSelectedIds([]);
      setIsSelectMode(false);
    } catch (err) {
      console.error("Failed to send custom messages:", err);
      showToast("Send Failed", "An error occurred while sending custom messages.", "error");
    } finally {
      setIsSendingCustomMsg(false);
    }
  };

  return (
    <div className="w-80 border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/40 dark:bg-slate-900/50 h-full transition duration-200">
      {/* Header */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-normal text-slate-700 dark:text-slate-300 text-[10px] xl:text-[10.5px] flex items-center gap-1.5">
            Conversations
            {filteredChats.length > 0 && (
              <span className="flex items-center justify-center text-[7.5px] font-light bg-slate-100/80 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 px-1 rounded-full h-3.5 min-w-[14px] border border-slate-200/60 dark:border-slate-700/60">
                {filteredChats.length}
              </span>
            )}
          </h3>
          <div className="flex items-center space-x-1.5">
            <button
              onClick={() => {
                setIsSelectMode(!isSelectMode);
                setSelectedIds([]);
              }}
              title={isSelectMode ? "Cancel Selection" : "Select Conversations"}
              className={`p-1.5 rounded-lg transition-colors flex items-center justify-center ${isSelectMode
                ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 shadow-sm"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                }`}
            >
              {isSelectMode ? <X className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />}
            </button>
            <button
              onClick={onStartNewChat}
              title="New Conversation"
              className="p-1.5 rounded-lg transition-colors flex items-center justify-center bg-[#007e3a]/10 hover:bg-[#007e3a]/20 text-[#007e3a]"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        <ChatFilters
          searchQuery={searchQuery}
          setSearchQuery={handleSetSearchQuery}
          statusFilter={statusFilter}
          setStatusFilter={handleSetStatusFilter}
          stageFilter={stageFilter}
          setStageFilter={handleSetStageFilter}
          availableStages={availableStages}
          assignmentFilter={assignmentFilter}
          setAssignmentFilter={handleSetAssignmentFilter}
          instanceFilter={instanceFilter}
          setInstanceFilter={handleSetInstanceFilter}
          instances={instances}
        />

        {/* Select Mode Bar & Bulk Actions */}
        {isSelectMode && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col space-y-2 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-lg border">
            <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
              <button
                onClick={toggleSelectAll}
                className="flex items-center space-x-2 font-normal hover:text-[#007e3a] transition-colors"
              >
                <div
                  className={`w-4 h-4 rounded-md border flex items-center justify-center transition-all duration-200 ${filteredChats.length > 0 && selectedIds.length === filteredChats.length
                    ? "bg-[#007e3a] border-[#007e3a] text-white shadow-sm"
                    : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 group-hover:border-[#007e3a]/50"
                    }`}
                >
                  <Check className={`h-3 w-3 stroke-[3] transition-all duration-200 ${filteredChats.length > 0 && selectedIds.length === filteredChats.length ? "scale-100 opacity-100" : "scale-50 opacity-0"
                    }`} />
                </div>
                <span className="text-xs text-slate-700 dark:text-slate-300 font-normal group-hover:text-slate-900 dark:group-hover:text-slate-100 transition-colors">Select All</span>
              </button>
              <span className="font-normal text-[10.5px] text-[#007e3a]">
                {selectedIds.length} of {filteredChats.length} selected
              </span>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                <button
                  onClick={() => {
                    setShowCustomMsgModal(true);
                    fetchCustomMessages();
                  }}
                  disabled={isBulkUpdating}
                  title="Send Custom Message"
                  className="flex-[1.2] flex items-center justify-center gap-1 px-1.5 py-1.5 bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/50 text-[9.5px] font-normal rounded-lg shadow-xs transition-colors whitespace-nowrap"
                >
                  <MessageSquare className="h-3 w-3 shrink-0" />
                  <span>Message</span>
                </button>
                <button
                  onClick={() => handleBulkChangeStatus("resolved")}
                  disabled={isBulkUpdating}
                  title="Mark as Resolved"
                  className="flex-1 flex items-center justify-center gap-1 px-1.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50 text-[9.5px] font-normal rounded-lg shadow-xs transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  <span>Resolve</span>
                </button>
                <button
                  onClick={() => handleBulkChangeStatus("open")}
                  disabled={isBulkUpdating}
                  title="Mark as Open"
                  className="flex-[0.8] flex items-center justify-center gap-1 px-1.5 py-1.5 bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800/50 text-[9.5px] font-normal rounded-lg shadow-xs transition-colors whitespace-nowrap"
                >
                  <Inbox className="h-3 w-3 shrink-0" />
                  <span>Open</span>
                </button>
                <button
                  onClick={() => setShowDeleteConfirmModal(true)}
                  disabled={isBulkUpdating}
                  title="Delete Selected"
                  className="w-8 shrink-0 flex items-center justify-center gap-1 px-0 py-1.5 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-900/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800/50 text-[9.5px] font-normal rounded-lg shadow-xs transition-colors whitespace-nowrap"
                >
                  <Trash className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Chat / Contact List */}
      <div
        className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800"
        onScroll={handleScroll}
      >
        {isLoading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Loading conversations...
          </div>
        ) : filteredChats.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {searchQuery || statusFilter !== "all"
              ? "No contacts found matching filter."
              : "No active conversations."}
          </div>
        ) : (
          filteredChats.map((c) => {
            const hasUnread = c.unread_count > 0;
            const timeStr = formatChatListTime(c.last_message_at);
            const isSelected = selectedIds.includes(String(c.id));

            return (
              <button
                key={c.id}
                onClick={() => {
                  if (isSelectMode) {
                    toggleSelect(c.id);
                  } else {
                    onSelectChat(c.id);
                  }
                }}
                className={`w-full text-left p-2.5 flex items-center space-x-2.5 transition-colors relative border-l-2 ${String(selectedChatId) === String(c.id) && !isSelectMode
                  ? "bg-[#007e3a]/5 dark:bg-[#007e3a]/15 border-[#007e3a]"
                  : isSelected
                    ? "bg-[#007e3a]/10 dark:bg-[#007e3a]/20 border-transparent"
                    : "border-transparent hover:bg-slate-50/50 dark:hover:bg-slate-800/20"
                  }`}
              >
                {/* Select Checkbox (Standard UI) */}
                {isSelectMode && (
                  <div
                    className={`w-4 h-4 rounded-md border flex items-center justify-center transition-all duration-200 flex-shrink-0 ${isSelected
                      ? "bg-[#007e3a] border-[#007e3a] text-white shadow-sm"
                      : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:border-[#007e3a]/50"
                      }`}
                  >
                    <Check className={`h-3 w-3 stroke-[3] transition-all duration-200 ${isSelected ? "scale-100 opacity-100" : "scale-50 opacity-0"}`} />
                  </div>
                )}

                {/* Profile Like Icon / Avatar */}
                <ContactAvatar
                  name={c.contact.name}
                  phone={c.contact.phone}
                  profilePicUrl={c.contact.profile_pic_url}
                  isSaved={c.contact.is_saved}
                />

                {/* Contact Details */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <h4
                      className={`text-[8.5px] xl:text-[9px] truncate ${String(selectedChatId) === String(c.id) || hasUnread
                        ? "font-normal text-slate-800 dark:text-slate-100"
                        : "font-light text-slate-600 dark:text-slate-400"
                        }`}
                    >
                      {c.contact.name || c.contact.phone}
                    </h4>
                    <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                      <span className="text-[7px] xl:text-[7.5px] text-slate-400 font-light whitespace-nowrap">
                        {timeStr}
                      </span>
                      {c.contact.stage_color && (
                        <span title={c.contact.stage_name || "In Pipeline Stage"} className="flex items-center">
                          <Bookmark
                            className="w-3 h-3 opacity-100 drop-shadow-sm"
                            style={{ color: c.contact.stage_color, fill: c.contact.stage_color }}
                          />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between mt-0.5">
                    <p
                      className={`text-[7.5px] xl:text-[8px] truncate ${hasUnread
                        ? "text-slate-700 dark:text-slate-300 font-normal"
                        : "text-slate-400 dark:text-slate-500 font-light"
                        }`}
                    >
                      {c.last_message ? (
                        (() => {
                          const preview = formatMessagePreview(c.last_message);
                          return (
                            <span className="flex items-center gap-1 truncate font-light">
                              {c.last_message.direction === "outbound" && (
                                <span className="text-slate-400 font-light shrink-0">
                                  You:{" "}
                                </span>
                              )}
                              {preview.mediaUrl && preview.mediaType === "image" && (
                                <img
                                  src={preview.mediaUrl}
                                  alt="preview"
                                  className="h-2.5 w-2.5 rounded-sm object-cover flex-shrink-0"
                                />
                              )}
                              {preview.badge && (
                                <span className="text-[#007e3a] font-light shrink-0">
                                  [{preview.badge}]
                                </span>
                              )}
                              <span className="truncate">
                                {preview.text}
                              </span>
                            </span>
                          );
                        })()
                      ) : (
                        <span className="italic text-slate-400 font-light">
                          No messages yet
                        </span>
                      )}
                    </p>
                    {hasUnread && (
                      <span className="flex items-center justify-center h-3.5 min-w-[14px] px-1 rounded-full bg-[#007e3a] text-white text-[7px] font-normal ml-1 flex-shrink-0">
                        {c.unread_count}
                      </span>
                    )}
                  </div>

                  {/* Assignment, Department, Role & Location Badges */}
                  {(c.agent_name || c.department_name || c.location_name || c.contact?.location_name) && (
                    <div className="flex items-center gap-1 mt-1 overflow-hidden">
                      {(c.agent_name || c.department_name) && (
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[6.5px] xl:text-[7px] font-medium border truncate max-w-[120px] ${c.is_department
                              ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200/60 dark:border-sky-800/40'
                              : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200/60 dark:border-blue-800/40'
                            }`}
                          title={`Assigned: ${c.agent_name || c.department_name}${c.assigned_role ? ` (${c.assigned_role})` : ''}`}
                        >
                          {c.is_department ? (
                            <Users className="w-2 h-2 shrink-0" />
                          ) : (
                            <User2 className="w-2 h-2 shrink-0" />
                          )}
                          <span className="truncate">{c.agent_name || c.department_name}</span>
                        </span>
                      )}

                      {c.assigned_role && !c.is_department && (
                        <span className="inline-flex items-center px-1 py-0.2 rounded text-[6px] xl:text-[6.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0 capitalize">
                          {c.assigned_role}
                        </span>
                      )}

                      {(c.location_name || c.contact?.location_name) && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[6.5px] xl:text-[7px] font-medium bg-amber-50/80 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/40 truncate max-w-[90px]"
                          title={`Location: ${c.location_name || c.contact?.location_name}`}
                        >
                          <MapPin className="w-2 h-2 shrink-0" />
                          <span className="truncate">{c.location_name || c.contact?.location_name}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}

        {isLoadingMore && (
          <div className="p-4 flex justify-center">
            <Loader2 className="h-5 w-5 text-[#007e3a] animate-spin" />
          </div>
        )}
      </div>

      {/* Send Custom Message Modal for Multi-Selected Contacts */}
      {showCustomMsgModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl w-full max-w-md p-5 space-y-4 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h4 className="font-normal text-slate-800 dark:text-slate-100 text-xs xl:text-sm flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#007e3a]" />
                Send Custom Message ({selectedIds.length} Contacts)
              </h4>
              <button
                onClick={() => {
                  setShowCustomMsgModal(false);
                  setSelectedCustomMsg(null);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingCustomMessages ? (
              <div className="py-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[#007e3a]" />
                Loading saved custom messages...
              </div>
            ) : customMessages.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-xs text-slate-500 font-normal">No saved custom messages found.</p>
                <p className="text-[11px] text-slate-400">
                  Create custom messages under Saved Custom Messages first.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                <p className="text-xs text-slate-500 font-normal mb-2">Select a saved custom message to send:</p>
                {customMessages.map((msg) => (
                  <div
                    key={msg.id}
                    onClick={() => setSelectedCustomMsg(msg)}
                    className={`p-3 rounded-lg border cursor-pointer transition-all ${selectedCustomMsg?.id === msg.id
                      ? "border-[#007e3a] bg-[#007e3a]/5 dark:bg-[#007e3a]/10 shadow-xs"
                      : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      }`}
                  >
                    <h5 className="font-normal text-xs text-slate-800 dark:text-slate-200">{msg.title}</h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1 whitespace-pre-wrap">
                      {msg.text}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {selectedCustomMsg && (
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1">
                <span className="text-[9.5px] uppercase font-normal text-slate-400 tracking-wider">Message Preview:</span>
                <p className="text-xs text-slate-700 dark:text-slate-300 font-normal whitespace-pre-wrap">
                  {selectedCustomMsg.text}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => {
                  setShowCustomMsgModal(false);
                  setSelectedCustomMsg(null);
                }}
                className="px-3 py-1.5 text-xs font-normal text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSendCustomMsgToSelected}
                disabled={!selectedCustomMsg || isSendingCustomMsg}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#007e3a] hover:bg-[#00662f] disabled:opacity-50 text-white font-normal text-xs rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                {isSendingCustomMsg ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Send to {selectedIds.length} Contacts
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        isOpen={showDeleteConfirmModal}
        title="Delete Conversations"
        description={
          <div className="space-y-2">
            <p className="text-sm text-slate-700 dark:text-slate-300 font-medium">
              Are you sure you want to delete {selectedIds.length} conversation{selectedIds.length > 1 ? 's' : ''}?
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              This action cannot be undone. All messages and media associated with these conversations will be permanently removed.
            </p>
          </div>
        }
        confirmLabel="Delete"
        onConfirm={handleBulkDelete}
        onCancel={() => setShowDeleteConfirmModal(false)}
        isLoading={isBulkUpdating}
        isDestructive={true}
      />
    </div>
  );
});

export default ChatList;
