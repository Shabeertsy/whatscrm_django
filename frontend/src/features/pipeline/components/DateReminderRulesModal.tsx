import React, { useEffect, useState } from "react";
import {
  X,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  DateNotificationRule,
  DiscoveredDateField,
  notificationsApi,
  OffsetUnit,
  RecipientMode,
  TriggerMode,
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

type RuleDirection = "before" | "on_date" | "after" | "within";

const QUICK_DURATIONS: { label: string; amount: number; unit: OffsetUnit }[] = [
  { label: "1 Day", amount: 1, unit: "days" },
  { label: "3 Days", amount: 3, unit: "days" },
  { label: "1 Week", amount: 1, unit: "weeks" },
  { label: "2 Weeks", amount: 2, unit: "weeks" },
  { label: "1 Month", amount: 1, unit: "months" },
  { label: "3 Months", amount: 3, unit: "months" },
];

const RECIPIENT_OPTIONS: { value: RecipientMode; label: string }[] = [
  { value: "assigned_and_owner", label: "Assigned Agent & Owner" },
  { value: "assigned_agent", label: "Assigned Agent" },
  { value: "owner", label: "Account Owner" },
  { value: "location_users", label: "Location Team" },
];

function formatRuleTimingBadge(rule: DateNotificationRule): string {
  const value = rule.offset_value ?? rule.offset_days ?? 0;
  const unit = rule.offset_unit || "days";
  const abs = Math.abs(value);
  const singular = unit === "weeks" ? "week" : unit === "months" ? "month" : "day";
  const word = abs === 1 ? singular : `${singular}s`;

  if (rule.trigger_mode === "within") {
    return abs === 0 ? "On the date" : `Within ${abs} ${word}`;
  }
  if (value === 0) return "On the date";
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

  const [direction, setDirection] = useState<RuleDirection>("before");
  const [amount, setAmount] = useState<number>(2);
  const [unit, setUnit] = useState<OffsetUnit>("weeks");

  const [useExactTime, setUseExactTime] = useState<boolean>(false);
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
  const effectiveFieldLabel =
    selectedFieldMeta?.label ||
    (effectiveKey
      ? effectiveKey.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
      : "selected date");

  const safeAmount = Math.max(1, Math.floor(Number(amount) || 1));
  const singularUnit = unit === "weeks" ? "week" : unit === "months" ? "month" : "day";
  const unitLabel = safeAmount === 1 ? singularUnit : `${singularUnit}s`;

  const buildRulePreview = (): string => {
    const timeText = useExactTime ? `at ${notifyTime}` : "anytime (no fixed clock time)";
    if (direction === "on_date") {
      return `Triggers on "${effectiveFieldLabel}" ${timeText}.`;
    }
    if (direction === "within") {
      return `Triggers ${timeText} whenever "${effectiveFieldLabel}" is within ${safeAmount} ${unitLabel} from today (including dates already < ${safeAmount} ${unitLabel} away).`;
    }
    return `Triggers ${safeAmount} ${unitLabel} ${direction} "${effectiveFieldLabel}" ${timeText}.`;
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveKey) {
      toast.error("Select or enter a custom date field");
      return;
    }

    let trigger_mode: TriggerMode = "exact_offset";
    let offset_value = 0;
    let offset_unit: OffsetUnit = unit;

    if (direction === "on_date") {
      offset_value = 0;
      offset_unit = "days";
    } else if (direction === "within") {
      trigger_mode = "within";
      offset_value = safeAmount;
    } else if (direction === "before") {
      offset_value = -safeAmount;
    } else {
      offset_value = safeAmount;
    }

    setSaving(true);
    try {
      const created = await notificationsApi.createRule({
        pipeline: pipeline.id,
        stage: stageId || null,
        field_key: effectiveKey,
        field_label: effectiveFieldLabel,
        trigger_mode,
        offset_value,
        offset_unit,
        use_exact_time: useExactTime,
        notify_time: notifyTime || "09:00",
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[88vh] border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-base text-slate-900 dark:text-white">
              Date Reminders
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Notify team based on date fields in{" "}
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {pipeline.name}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isSuperuser && (
              <button
                type="button"
                onClick={handleDispatchNow}
                disabled={dispatching}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                title="Check and dispatch due reminders now"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${dispatching ? "animate-spin" : ""}`} />
                <span>{dispatching ? "Checking..." : "Dispatch Now"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="py-12 flex items-center justify-center text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#007e3a]" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left Column: Rule Builder Form */}
              <form
                onSubmit={handleCreateRule}
                className="lg:col-span-7 border border-slate-200/80 dark:border-slate-800 rounded-lg p-4 space-y-3.5 bg-slate-50/40 dark:bg-slate-800/20"
              >
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Add Rule
                </span>

                {/* Target Date Field & Stage */}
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
                </div>

                {/* Rule Mode Segmented Toggle */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    When
                  </label>
                  <div className="grid grid-cols-4 gap-1 p-1 bg-slate-200/60 dark:bg-slate-800 rounded-lg">
                    {(
                      [
                        { id: "before", label: "Before" },
                        { id: "on_date", label: "On Date" },
                        { id: "after", label: "After" },
                        { id: "within", label: "Within" },
                      ] as { id: RuleDirection; label: string }[]
                    ).map((opt) => {
                      const active = direction === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDirection(opt.id)}
                          className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Duration Picker (for Before / After / Within) */}
                {direction !== "on_date" && (
                  <div className="space-y-2.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 rounded-lg p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DURATIONS.map((chip) => {
                        const isSelected = amount === chip.amount && unit === chip.unit;
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => {
                              setAmount(chip.amount);
                              setUnit(chip.unit);
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-[#007e3a] text-white border-[#007e3a]"
                                : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Amount
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={amount}
                          onChange={(e) => setAmount(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#007e3a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Unit
                        </label>
                        <select
                          value={unit}
                          onChange={(e) => setUnit(e.target.value as OffsetUnit)}
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#007e3a]"
                        >
                          <option value="days">Days</option>
                          <option value="weeks">Weeks</option>
                          <option value="months">Months</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {/* Timing Mode (Anytime vs Specific Time) + Recipients */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Time
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-200/60 dark:bg-slate-800 rounded-lg flex-1">
                        <button
                          type="button"
                          onClick={() => setUseExactTime(false)}
                          className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                            !useExactTime
                              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                              : "text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          Anytime
                        </button>
                        <button
                          type="button"
                          onClick={() => setUseExactTime(true)}
                          className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                            useExactTime
                              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                              : "text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          Exact Time
                        </button>
                      </div>
                      {useExactTime && (
                        <input
                          type="time"
                          value={notifyTime}
                          onChange={(e) => setNotifyTime(e.target.value)}
                          className="w-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#007e3a]"
                        />
                      )}
                    </div>
                  </div>

                  <div>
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

                {/* Live Rule Summary */}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 px-3 py-2 rounded-md bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60">
                  {buildRulePreview()}
                </p>

                {/* Optional Message Customization */}
                <div className="flex items-center justify-between pt-1">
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

                {showMessageOpts && (
                  <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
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
              </form>

              {/* Right Column: Scrollable Configured Rules List */}
              <div className="lg:col-span-5 flex flex-col min-h-0">
                <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2 shrink-0">
                  Configured Rules ({rules.length})
                </span>

                <div className="relative flex-1 min-h-[220px]">
                  {rules.length === 0 ? (
                    <div className="text-xs text-slate-400 dark:text-slate-500 py-3.5 px-4 border border-slate-200/80 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-800/20">
                      No reminder rules configured yet.
                    </div>
                  ) : (
                    <div className="lg:absolute lg:inset-0 max-h-72 lg:max-h-none border border-slate-200/80 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 overflow-y-scroll custom-scrollbar">
                      {rules.map((rule) => {
                        const timingLabel = formatRuleTimingBadge(rule);
                        const exactTimeText = rule.use_exact_time
                          ? `at ${String(rule.notify_time).slice(0, 5)}`
                          : "Anytime";
                        const recipientLabel =
                          RECIPIENT_OPTIONS.find((o) => o.value === rule.recipient_mode)?.label ||
                          rule.recipient_mode;

                        return (
                          <div
                            key={rule.id}
                            className={`px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                              rule.is_active ? "" : "opacity-60"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-xs font-semibold truncate ${
                                    rule.is_active
                                      ? "text-slate-900 dark:text-white"
                                      : "text-slate-400 line-through"
                                  }`}
                                >
                                  {rule.field_label || rule.field_key}
                                </span>
                                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                                  {timingLabel} · {exactTimeText}
                                </span>
                                {typeof rule.pending_count === "number" && rule.pending_count > 0 && (
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {rule.pending_count} scheduled
                                  </span>
                                )}
                              </div>

                              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                                {recipientLabel}
                                {rule.stage_title ? ` · ${rule.stage_title}` : " · All stages"}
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
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default DateReminderRulesModal;
