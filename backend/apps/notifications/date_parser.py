import calendar
import datetime
import re
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


ISO_DATE_PREFIX_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)")
DMY_SLASH_RE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")
DMY_DASH_RE = re.compile(r"^(\d{2})-(\d{2})-(\d{4})$")


def parse_custom_date(raw_value) -> Optional[datetime.date]:
    """
    Safely parse a custom field value into a datetime.date.
    Supports date/datetime objects, ISO YYYY-MM-DD (including ISO datetimes),
    and common DD/MM/YYYY or DD-MM-YYYY fallback strings.
    """
    if raw_value is None or isinstance(raw_value, bool):
        return None
    if isinstance(raw_value, datetime.datetime):
        return raw_value.date()
    if isinstance(raw_value, datetime.date):
        return raw_value

    text = str(raw_value).strip()
    if not text:
        return None

    match = ISO_DATE_PREFIX_RE.match(text)
    if match:
        try:
            return datetime.date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        except ValueError:
            return None

    for pattern in (DMY_SLASH_RE, DMY_DASH_RE):
        m = pattern.match(text)
        if m:
            try:
                return datetime.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
            except ValueError:
                return None

    return None


def add_months(base_date: datetime.date, months: int) -> datetime.date:
    """Add (or subtract) calendar months, clamping to the target month's last day."""
    total_months = (base_date.year * 12 + (base_date.month - 1)) + int(months)
    year, month_zero = divmod(total_months, 12)
    month = month_zero + 1
    day = min(base_date.day, calendar.monthrange(year, month)[1])
    return datetime.date(year, month, day)


def _resolve_tz(timezone_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(timezone_name or "UTC")
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo("UTC")


def apply_date_offset(
    raw_date: datetime.date,
    offset_value: int = 0,
    offset_unit: str = "days",
) -> datetime.date:
    val = int(offset_value or 0)
    if offset_unit == "months":
        return add_months(raw_date, val)
    if offset_unit == "weeks":
        return raw_date + datetime.timedelta(weeks=val)
    return raw_date + datetime.timedelta(days=val)


def compute_fire_at_utc(
    raw_date: datetime.date,
    offset_days: int = 0,
    notify_time: Optional[datetime.time] = datetime.time(9, 0),
    timezone_name: str = "Asia/Kolkata",
    offset_unit: str = "days",
    use_exact_time: bool = True,
) -> datetime.datetime:
    """
    Compute the UTC timestamp when a reminder should fire given the deal date,
    relative offset (days/weeks/months), optional local wall-clock time, and timezone name.
    When use_exact_time is False, triggers from the start of the target day (00:00 local).
    """
    tz = _resolve_tz(timezone_name)
    target_date = apply_date_offset(raw_date, offset_days, offset_unit)
    effective_time = (
        (notify_time or datetime.time(9, 0))
        if use_exact_time
        else datetime.time(0, 0)
    )
    local_dt = datetime.datetime.combine(target_date, effective_time, tzinfo=tz)
    return local_dt.astimezone(datetime.timezone.utc)


def compute_within_fire_at_utc(
    raw_date: datetime.date,
    offset_value: int = 0,
    offset_unit: str = "days",
    timezone_name: str = "Asia/Kolkata",
    now: Optional[datetime.datetime] = None,
    use_exact_time: bool = False,
    notify_time: Optional[datetime.time] = datetime.time(9, 0),
) -> tuple[datetime.datetime, bool]:
    """
    Compute the UTC fire timestamp for a 'within' window rule (e.g. within 2 weeks).
    Returns (fire_at_utc, is_expired).
    If raw_date is still today or in the future in the rule's timezone, it is active
    (not expired) and fires as soon as the window starts (even if already inside it).
    """
    tz = _resolve_tz(timezone_name)
    now_utc = now or datetime.datetime.now(datetime.timezone.utc)
    today_local = now_utc.astimezone(tz).date()

    window_start_date = apply_date_offset(raw_date, -abs(int(offset_value or 0)), offset_unit)
    effective_time = (
        (notify_time or datetime.time(9, 0))
        if use_exact_time
        else datetime.time(0, 0)
    )
    start_local = datetime.datetime.combine(window_start_date, effective_time, tzinfo=tz)
    fire_at_utc = start_local.astimezone(datetime.timezone.utc)
    is_expired = raw_date < today_local
    return fire_at_utc, is_expired


def format_offset_label(
    offset_value: int,
    offset_unit: str = "days",
    trigger_mode: str = "exact_offset",
    raw_date: Optional[datetime.date] = None,
    now: Optional[datetime.datetime] = None,
    timezone_name: str = "Asia/Kolkata",
) -> str:
    """
    Human-readable label describing the timing of a reminder.
    When raw_date is provided, computes the actual day difference from today in the
    rule's timezone ('yesterday', 'today', 'tomorrow', 'in X days', 'X days ago').
    """
    if raw_date is not None:
        tz = _resolve_tz(timezone_name)
        now_utc = now or datetime.datetime.now(datetime.timezone.utc)
        today_local = now_utc.astimezone(tz).date()
        diff_days = (raw_date - today_local).days

        if diff_days == 0:
            return "today"
        if diff_days == 1:
            return "tomorrow"
        if diff_days == -1:
            return "yesterday"
        if diff_days > 1:
            if offset_unit == "weeks" and diff_days % 7 == 0:
                weeks = diff_days // 7
                return f"in {weeks} {'week' if weeks == 1 else 'weeks'}"
            return f"in {diff_days} days"
        abs_days = abs(diff_days)
        return f"{abs_days} {'day' if abs_days == 1 else 'days'} ago"

    val = int(offset_value or 0)
    abs_val = abs(val)
    singular = {"days": "day", "weeks": "week", "months": "month"}.get(offset_unit, "day")
    unit_word = singular if abs_val == 1 else f"{singular}s"

    if trigger_mode == "within":
        if abs_val == 0:
            return "on the date"
        return f"within {abs_val} {unit_word}"

    if val == 0:
        return "on the date"

    if val < 0:
        return f"{abs_val} {unit_word} before"
    return f"{abs_val} {unit_word} after"


def discover_pipeline_date_fields(pipeline, include_data_scan: bool = True) -> list[dict]:
    """
    Discover candidate date custom fields for a pipeline:
    1. Schema fields in Pipeline.extra_fields with type == 'date'
    2. Schema fields in any PipelineStage.extra_fields with type == 'date'
    3. Optional scan of recent deal extra_data keys whose values match ISO YYYY-MM-DD
       (excluding internal '_'-prefixed keys like '_assigned_user').
    """
    found: dict[str, dict] = {}

    for field in (pipeline.extra_fields or []):
        if isinstance(field, dict) and field.get("key") and field.get("type") == "date":
            key = str(field["key"])
            found[key] = {
                "key": key,
                "label": str(field.get("label") or key),
                "source": "pipeline",
                "stage_id": None,
                "stage_title": None,
            }

    for stage in pipeline.stages.all().order_by("order"):
        for field in (stage.extra_fields or []):
            if isinstance(field, dict) and field.get("key") and field.get("type") == "date":
                key = str(field["key"])
                if key not in found:
                    found[key] = {
                        "key": key,
                        "label": str(field.get("label") or key),
                        "source": "stage",
                        "stage_id": str(stage.id),
                        "stage_title": stage.title,
                    }

    if include_data_scan:
        # Inspect recent deals to surface ad-hoc ISO date keys added via API/Flows
        recent_extras = (
            pipeline.deals.order_by("-created_at")
            .values_list("extra_data", flat=True)[:100]
        )
        for extra in recent_extras:
            if not isinstance(extra, dict):
                continue
            for key, val in extra.items():
                if not isinstance(key, str) or key.startswith("_") or key in found:
                    continue
                if isinstance(val, str) and ISO_DATE_PREFIX_RE.match(val.strip()):
                    pretty = key.replace("_", " ").strip().title()
                    found[key] = {
                        "key": key,
                        "label": pretty or key,
                        "source": "detected",
                        "stage_id": None,
                        "stage_title": None,
                    }

    return list(found.values())

