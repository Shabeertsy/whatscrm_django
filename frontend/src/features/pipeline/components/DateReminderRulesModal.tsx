import React, { useEffect, useState } from "react";
import { X, Plus, Trash2, ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import {
  DateNotificationRule,
  DiscoveredDateField,
  notificationsApi,
  OffsetUnit,
  RecipientMode,
} from "../../../api/notifications";
import type { Pipeline, PipelineStage } from "../api";
import { useAuthStore } from "../../../store/authStore";
import { notificationStore } from "../../../store/notificationStore";
import toast from "react-hot-toast";

interface DateReminderRulesModalProps {
  pipeline: Pipeline;
  stages: PipelineStage[];
  onClose: () => void;
}

const TIMING_PRESETS = [
  { key: "days:0", label: "On the date", value: 0, unit: "days" as OffsetUnit },
  { key: "days:-1", label: "1 day before", value: -1, unit: "days" as OffsetUnit },
  { key: "days:-2", label: "2 days before", value: -2, unit: "days" as OffsetUnit },
  { key: "days:-3", label: "3 days before", value: -3, unit: "days" as OffsetUnit },
  { key: "weeks:-1", label: "1 week before", value: -1, unit: "weeks" as OffsetUnit },
  { key: "weeks:-2", label: "2 weeks before", value: -2, unit: "weeks" as OffsetUnit },
  { key: "months:-1", label: "1 month before", value: -1, unit: "months" as OffsetUnit },
  { key: "months:-2", label: "2 months before", value: -2, unit: "months" as OffsetUnit },
  { key: "months:-3", label: "3 months before", value: -3, unit: "months" as OffsetUnit },
  { key: "months:-6", label: "6 months before", value: -6, unit: "months" as OffsetUnit },
  { key: "days:1", label: "1 day after", value: 1, unit: "days" as OffsetUnit },
  { key: "weeks:1", label: "1 week after", value: 1, unit: "weeks" as OffsetUnit },
  { key: "months:1", label: "1 month after", value: 1, unit: "months" as OffsetUnit },
];

const RECIPIENT_OPTIONS: { value: RecipientMode; label: string }[] = [
  { value: "assigned_and_owner", label: "Assigned Agent & Owner" },
  { value: "assigned_agent", label: "Assigned Agent" },
  { value: "owner", label: "Account Owner" },
  { value: "location_users", label: "Location Team" },
];

function formatOffsetText(value: number, unit: OffsetUnit = "days"): string {
  if (!value) return "On date";
  const abs = Math.abs(value);
  const singular = unit === "weeks" ? "week" : unit === "months" ? "month" : "day";
  const word = abs === 1 ? singular : `${singular}s`;
  return `${abs} ${word} ${value < 0 ? "before" : "after"}`;
}

export function DateReminderRulesModal({
  pipeline,
  stages,
  onClose,
}: DateReminderRulesModalProps) {
  const [authState] = useAuthStore();
  const isSuperuser = Boolean(authState?.user?.is_superuser);
  const browserTz =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dateFields, setDateFields] = useState<DiscoveredDateField[]>([]);
  const [rules, setRules] = useState<DateNotificationRule[]>([]);

  const [selectedFieldKey, setSelectedFieldKey] = useState("");
  const [customFieldKey, setCustomFieldKey] = useState("");
  const [stageId, setStageId] = useState<string>("");

  // Timing state: preset key or "custom"
  const [timingPreset, setTimingPreset] = useState("days:-1");
  const [customAmount, setCustomAmount] = useState(1);
  const [customUnit, setCustomUnit] = useState<OffsetUnit>("days");
  const [customDirection, setCustomDirection] = useState<"before" | "after">("before");

  const [notifyTime, setNotifyTime] = useState("09:00");
  const [recipientMode, setRecipientMode] =
    useState<RecipientMode>("assigned_and_owner");

  const [showMessageOpts, setShowMessageOpts] = useState(false);
  const [titleTemplate, setTitleTemplate] = useState(
    "{{field_label}} reminder: {{deal_name}}"
  );
  const [bodyTemplate, setBodyTemplate] = useState(
    "{{contact_name}} has {{field_label}} on {{date}} ({{offset_label}})."
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    notificationsApi
      .discoverPipelineDateFields(pipeline.id)
      .then((data) => {
        if (cancelled) return;
        setDateFields(data.date_fields || []);
        setRules(data.rules || []);
        if (data.date_fields?.length > 0) {
          setSelectedFieldKey((prev) => prev || data.date_fields[0].key);
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) toast.error("Failed to load date reminder rules");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pipeline.id]);

  const effectiveKey =
    selectedFieldKey === "__custom__"
      ? customFieldKey.trim()
      : selectedFieldKey;

  const selectedFieldMeta = dateFields.find((f) => f.key === effectiveKey);

  const resolveOffset = (): { offset_value: number; offset_unit: OffsetUnit } => {
    if (timingPreset === "custom") {
      const amt = Math.max(0, Math.floor(Number(customAmount) || 0));
      const signed = amt === 0 ? 0 : customDirection === "before" ? -amt : amt;
      return { offset_value: signed, offset_unit: customUnit };
    }
    const found = TIMING_PRESETS.find((p) => p.key === timingPreset);
    return found
      ? { offset_value: found.value, offset_unit: found.unit }
      : { offset_value: -1, offset_unit: "days" };
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveKey) {
      toast.error("Select or enter a custom date field");
      return;
    }

    const { offset_value, offset_unit } = resolveOffset();

    setSaving(true);
    try {
      const created = await notificationsApi.createRule({
        pipeline: pipeline.id,
        stage: stageId || null,
        field_key: effectiveKey,
        field_label:
          selectedFieldMeta?.label ||
          effectiveKey
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase()),
        offset_value,
        offset_unit,
        notify_time: notifyTime,
        timezone_name: browserTz,
        recipient_mode: recipientMode,
        title_template:
          titleTemplate.trim() || "{{field_label}} reminder: {{deal_name}}",
        body_template: bodyTemplate.trim(),
        is_active: true,
      });
      setRules((prev) => [created, ...prev]);
      if (selectedFieldKey === "__custom__") {
        setCustomFieldKey("");
      }
      toast.success("Reminder rule added");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to save rule");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: DateNotificationRule) => {
    try {
      const updated = await notificationsApi.updateRule(rule.id, {
        is_active: !rule.is_active,
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    } catch {
      toast.error("Failed to update rule");
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await notificationsApi.deleteRule(id);
      setRules((prev) => prev.filter((r) => r.id !== id));
      toast.success("Rule removed");
    } catch {
      toast.error("Failed to delete rule");
    }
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
      await notificationStore.fetchNotifications(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to dispatch reminders");
    } finally {
      setDispatching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[88vh] border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-base text-slate-900 dark:text-white">
              Date Reminders
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Notify team based on date fields in {pipeline.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#007e3a]" />
            </div>
          ) : (
            <>
              {/* Active Rules */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Active Rules ({rules.length})
                  </span>
                </div>

                {rules.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-slate-500 py-3 px-3.5 border border-slate-100 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-800/30">
                    No reminder rules configured yet.
                  </p>
                ) : (
                  <div className="border border-slate-200/80 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                    {rules.map((rule) => (
                      <div
                        key={rule.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-semibold truncate ${
                                rule.is_active
                                  ? "text-slate-900 dark:text-white"
                                  : "text-slate-400 line-through"
                              }`}
                            >
                              {rule.field_label || rule.field_key}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                              {formatOffsetText(
                                rule.offset_value ?? rule.offset_days,
                                rule.offset_unit || "days"
                              )}{" "}
                              · {String(rule.notify_time).slice(0, 5)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                            {RECIPIENT_OPTIONS.find(
                              (o) => o.value === rule.recipient_mode
                            )?.label || rule.recipient_mode}
                            {rule.stage_title ? ` · Stage: ${rule.stage_title}` : ""}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleRule(rule)}
                            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors cursor-pointer ${
                              rule.is_active
                                ? "bg-[#007e3a]"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                            title={rule.is_active ? "Disable rule" : "Enable rule"}
                          >
                            <span
                              className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                                rule.is_active ? "translate-x-3.5" : "translate-x-0.5"
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule.id)}
                            className="p-1 text-slate-400 hover:text-rose-500 rounded transition-colors cursor-pointer"
                            title="Delete rule"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add Rule Form */}
              <form
                onSubmit={handleCreateRule}
                className="border border-slate-200/80 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-slate-50/40 dark:bg-slate-800/20"
              >
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Add Rule
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Date Field
                    </label>
                    <select
                      value={selectedFieldKey}
                      onChange={(e) => setSelectedFieldKey(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                    >
                      <option value="">Select field...</option>
                      {dateFields.map((df) => (
                        <option key={df.key} value={df.key}>
                          {df.label}
                          {df.source === "stage" && df.stage_title
                            ? ` (${df.stage_title})`
                            : ""}
                        </option>
                      ))}
                      <option value="__custom__">Custom key...</option>
                    </select>
                  </div>

                  {selectedFieldKey === "__custom__" ? (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Field Key
                      </label>
                      <input
                        type="text"
                        value={customFieldKey}
                        onChange={(e) => setCustomFieldKey(e.target.value)}
                        placeholder="e.g. check_in"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Stage
                      </label>
                      <select
                        value={stageId}
                        onChange={(e) => setStageId(e.target.value)}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                      >
                        <option value="">Any stage</option>
                        {stages.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      When
                    </label>
                    <select
                      value={timingPreset}
                      onChange={(e) => setTimingPreset(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                    >
                      {TIMING_PRESETS.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label}
                        </option>
                      ))}
                      <option value="custom">Custom...</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Time
                    </label>
                    <input
                      type="time"
                      value={notifyTime}
                      onChange={(e) => setNotifyTime(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                    />
                  </div>

                  {timingPreset === "custom" && (
                    <div className="sm:col-span-2 grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={0}
                        max={365}
                        value={customAmount}
                        onChange={(e) => setCustomAmount(Math.max(0, Number(e.target.value)))}
                        placeholder="Amount"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                      />
                      <select
                        value={customUnit}
                        onChange={(e) => setCustomUnit(e.target.value as OffsetUnit)}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                      >
                        <option value="days">Days</option>
                        <option value="weeks">Weeks</option>
                        <option value="months">Months</option>
                      </select>
                      <select
                        value={customDirection}
                        onChange={(e) =>
                          setCustomDirection(e.target.value as "before" | "after")
                        }
                        disabled={customAmount === 0}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a] disabled:opacity-50"
                      >
                        <option value="before">Before</option>
                        <option value="after">After</option>
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Notify
                    </label>
                    <select
                      value={recipientMode}
                      onChange={(e) =>
                        setRecipientMode(e.target.value as RecipientMode)
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                    >
                      {RECIPIENT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Optional Message Customization */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowMessageOpts((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                  >
                    {showMessageOpts ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                    <span>Customize message</span>
                  </button>

                  {showMessageOpts && (
                    <div className="mt-2 space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                      <input
                        type="text"
                        value={titleTemplate}
                        onChange={(e) => setTitleTemplate(e.target.value)}
                        placeholder="Notification title"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                      />
                      <input
                        type="text"
                        value={bodyTemplate}
                        onChange={(e) => setBodyTemplate(e.target.value)}
                        placeholder="Notification message"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                      />
                      <p className="text-[10px] text-slate-400 font-mono">
                        {"{{deal_name}} {{contact_name}} {{field_label}} {{date}} {{offset_label}}"}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  {isSuperuser ? (
                    <button
                      type="button"
                      onClick={handleDispatchNow}
                      disabled={dispatching}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      title="Run due reminder check now"
                    >
                      <RefreshCw className={`h-3 w-3 ${dispatching ? "animate-spin" : ""}`} />
                      <span>{dispatching ? "Dispatching..." : "Dispatch Now"}</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={saving || !effectiveKey}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#007e3a] hover:bg-[#00662f] disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>Add Rule</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default DateReminderRulesModal;
