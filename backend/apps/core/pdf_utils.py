import io
import re
import zlib
from datetime import timedelta
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlparse

from django.conf import settings
from django.utils import timezone


ALLOWED_TAGS = {
    "div", "table", "thead", "tbody", "tfoot", "tr", "td", "th",
    "p", "br", "span", "strong", "b", "em", "i", "u", "s",
    "h1", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "hr",
    "img", "a",
}

VOID_TAGS = {"br", "hr", "img"}
BLOCKED_TAGS = {"script", "style", "iframe", "object", "embed", "form", "input", "button"}
ALLOWED_ATTRS = {"style", "colspan", "rowspan", "alt", "width", "height"}


def _resolve_media_file_uri(src: str) -> str | None:
    """
    If `src` points to Django's MEDIA_URL (relative or absolute URL), resolve it to a
    safe `file://` URI inside MEDIA_ROOT so PDF generation reads local assets without HTTP loopback.
    """
    if not src:
        return None
    src = src.strip()
    if src.startswith("data:image/"):
        return src

    media_url = (getattr(settings, "MEDIA_URL", "/media/") or "/media/").rstrip("/") + "/"
    parsed = urlparse(src)
    path = parsed.path or ""

    if media_url in path:
        rel_part = path.split(media_url, 1)[1]
    elif src.startswith(media_url.lstrip("/")):
        rel_part = src[len(media_url.lstrip("/")):]
    else:
        return None

    rel_part = unquote(rel_part).lstrip("/")
    media_root = Path(settings.MEDIA_ROOT).resolve()
    target = (media_root / rel_part).resolve()
    if target.is_relative_to(media_root) and target.is_file():
        return target.as_uri()
    return None


class _SafePdfHtmlParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.out: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag, attrs):
        tag_l = tag.lower()
        if tag_l in BLOCKED_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0 or tag_l not in ALLOWED_TAGS:
            return

        cleaned_attrs: list[str] = []
        for name, val in attrs:
            if not name:
                continue
            name_l = name.lower()
            if name_l.startswith("on"):
                continue
            val_str = val or ""
            if tag_l == "img" and name_l == "src":
                resolved = _resolve_media_file_uri(val_str)
                if resolved:
                    cleaned_attrs.append(f'src="{escape(resolved, quote=True)}"')
                continue
            if tag_l == "a" and name_l == "href":
                if re.match(r"^(https?://|mailto:|#)", val_str.strip(), re.IGNORECASE):
                    cleaned_attrs.append(f'href="{escape(val_str, quote=True)}"')
                continue
            if name_l in ALLOWED_ATTRS:
                if name_l == "style":
                    if re.search(
                        r"url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding|position\s*:\s*(fixed|absolute)",
                        val_str,
                        re.IGNORECASE,
                    ):
                        continue
                cleaned_attrs.append(f'{name_l}="{escape(val_str, quote=True)}"')

        attr_str = (" " + " ".join(cleaned_attrs)) if cleaned_attrs else ""
        if tag_l in VOID_TAGS:
            self.out.append(f"<{tag_l}{attr_str} />")
        else:
            self.out.append(f"<{tag_l}{attr_str}>")

    def handle_endtag(self, tag):
        tag_l = tag.lower()
        if tag_l in BLOCKED_TAGS:
            if self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0 or tag_l not in ALLOWED_TAGS or tag_l in VOID_TAGS:
            return
        self.out.append(f"</{tag_l}>")

    def handle_data(self, data):
        if self._skip_depth == 0:
            self.out.append(escape(data, quote=False))

    def handle_entityref(self, name):
        if self._skip_depth == 0:
            self.out.append(f"&{name};")

    def handle_charref(self, name):
        if self._skip_depth == 0:
            self.out.append(f"&#{name};")


def sanitize_pdf_html(raw_html: str) -> str:
    parser = _SafePdfHtmlParser()
    parser.feed(raw_html or "")
    parser.close()
    return "".join(parser.out)


_CURRENCY_SYMBOLS = {
    "INR": "₹",
    "USD": "$",
    "EUR": "€",
    "GBP": "£",
    "AED": "AED ",
    "SAR": "SAR ",
    "SGD": "S$",
    "AUD": "A$",
}

_DEFAULT_STANDARD_KEYS = ["contact_name", "contact_phone", "deal_name", "booking_value"]

_STANDARD_FIELD_LABELS = {
    "contact_name": "Name of Party",
    "contact_phone": "Phone Number",
    "deal_name": "Booking / Deal",
    "booking_value": "Total Amount",
    "pipeline_name": "Pipeline",
    "stage_title": "Stage",
    "confirmed_date": "Confirmed Date",
    "booking_note": "Notes",
}

_FALLBACK_TERMS_HTML = """
<p><strong>Payment Terms</strong></p>
<p>All invoices are due within <strong>15 days</strong> of the billing date unless otherwise stated in the agreement. Late payments may incur an additional charge on the outstanding amount.</p>
<p><strong>Mode of Payment</strong></p>
<p>Payments can be made via <strong>bank transfer, UPI, or cheque</strong>. Please include the order/invoice reference number for faster processing.</p>
<p><strong>Taxes</strong></p>
<p>All applicable taxes, including <strong>GST</strong>, will be charged as per government regulations.</p>
<p><strong>Refunds &amp; Adjustments</strong></p>
<p>Refunds (if applicable) will be processed within 10 business days after verification and approval.</p>
"""


def normalize_terms_html(content: str) -> str:
    """Convert plain-text terms to <p> blocks or sanitize rich HTML terms."""
    trimmed = (content or "").strip()
    if not trimmed:
        return ""
    if re.search(r"<[a-z][\s\S]*>", trimmed, re.IGNORECASE):
        return sanitize_pdf_html(trimmed)
    paragraphs = re.split(r"\n{2,}", trimmed)
    parts: list[str] = []
    for p in paragraphs:
        escaped = escape(p, quote=False).replace("\n", "<br />")
        parts.append(f"<p>{escaped}</p>")
    return "".join(parts)


def _format_currency(value, currency_code: str = "INR") -> str:
    try:
        num = float(value or 0)
    except (TypeError, ValueError):
        num = 0.0
    symbol = _CURRENCY_SYMBOLS.get(currency_code or "INR", f"{currency_code} ")
    return f"{symbol}{num:,.2f}"


def _format_extra_value(raw_val) -> str:
    if raw_val is None:
        return ""
    if isinstance(raw_val, dict):
        return str(
            raw_val.get("name")
            or raw_val.get("label")
            or raw_val.get("username")
            or raw_val.get("title")
            or raw_val
        )
    return str(raw_val)


def _format_company_address(company) -> str:
    if not company:
        return "Company Address"
    parts = [
        (getattr(company, "address_line_1", "") or "").strip(),
        (getattr(company, "address_line_2", "") or "").strip(),
        (getattr(company, "city", "") or "").strip(),
        (getattr(company, "state", "") or "").strip(),
        (getattr(company, "country", "") or "").strip(),
    ]
    non_empty = [p for p in parts if p]
    return ", ".join(non_empty) if non_empty else "Company Address"


def _collect_booking_extra_fields(pipeline, booking) -> list[dict]:
    fields_map: dict[str, dict] = {}
    if pipeline is not None:
        for f in (pipeline.extra_fields or []):
            if isinstance(f, dict) and f.get("key") and f["key"] not in fields_map:
                fields_map[f["key"]] = f
        for stage in pipeline.stages.all():
            for f in (stage.extra_fields or []):
                if isinstance(f, dict) and f.get("key") and f["key"] not in fields_map:
                    fields_map[f["key"]] = f
    if booking is not None and isinstance(booking.extra_data, dict):
        for k in booking.extra_data.keys():
            if not str(k).startswith("_") and k not in fields_map:
                pretty = str(k).replace("_", " ").title()
                fields_map[k] = {"key": k, "label": pretty, "type": "text"}
    return list(fields_map.values())


def resolve_booking_pdf_context(booking, template=None, terms_policy=None, company=None):
    """
    Assemble authoritative tenant CompanyDetails, PDFTemplate, and TermsAndConditions
    for a ConfirmedBooking. Reusable from API views, background tasks, and emails.
    """
    from apps.core.models import CompanyDetails, PDFTemplate, TermsAndConditions

    owner = booking.owner
    pipeline = booking.pipeline

    if company is None:
        company = CompanyDetails.get_for_user(owner)

    if template is None:
        if pipeline is not None and pipeline.pdf_template and pipeline.pdf_template.is_active:
            template = pipeline.pdf_template
        else:
            PDFTemplate.ensure_default_for_owner(owner)
            qs = PDFTemplate.objects.filter(is_active=True)
            qs = qs.filter(owner=owner) if owner is not None else qs.filter(owner__isnull=True)
            template = qs.filter(is_default=True).first() or qs.first()

    if terms_policy is None:
        if pipeline is not None and pipeline.terms_policy and pipeline.terms_policy.is_active:
            terms_policy = pipeline.terms_policy
        elif template is not None and template.terms_policy and template.terms_policy.is_active:
            terms_policy = template.terms_policy
        else:
            t_qs = TermsAndConditions.objects.filter(is_active=True)
            t_qs = t_qs.filter(owner=owner) if owner is not None else t_qs.filter(owner__isnull=True)
            terms_policy = t_qs.filter(is_default=True).first() or t_qs.first()

    return company, template, terms_policy


def render_booking_pdf_html(booking, template=None, terms_policy=None, company=None) -> tuple[str, object, object]:
    """
    Authoritatively assemble booking, pipeline, company, and terms data into sanitized HTML.
    """
    from apps.core.models import DEFAULT_ORDER_FORM_HTML

    company, template, terms_policy = resolve_booking_pdf_context(
        booking, template=template, terms_policy=terms_policy, company=company
    )
    pipeline = booking.pipeline

    raw_accent = (getattr(template, "accent_color", "") or "#8B1E1E").strip()
    accent_color = raw_accent if re.match(r"^#[0-9a-fA-F]{3,8}$", raw_accent) else "#8B1E1E"

    company_name = (getattr(company, "company_name", "") or "").strip() or "Company Name"
    company_address = _format_company_address(company)
    company_phone = (
        (getattr(company, "phone", "") or "").strip()
        or (getattr(company, "whatsapp_number", "") or "").strip()
        or "+91 00000 00000"
    )
    currency = (getattr(company, "currency", "") or "INR").strip() or "INR"

    footer_motto = (
        (getattr(template, "footer_motto", "") or "").strip()
        or (getattr(company, "tagline", "") or "").strip()
    )

    show_logo = getattr(template, "show_logo", True)
    logo_block = ""
    if show_logo:
        logo_url = None
        if company and getattr(company, "logo", None):
            try:
                logo_url = company.logo.url
            except Exception:
                logo_url = None
        resolved_logo = _resolve_media_file_uri(logo_url) if logo_url else None
        if resolved_logo:
            logo_block = (
                f'<img src="{escape(resolved_logo, quote=True)}" '
                f'alt="{escape(company_name, quote=True)}" '
                f'style="max-height: 64px; max-width: 130px; object-fit: contain; display: block;" />'
            )
        else:
            logo_block = (
                '<div style="width: 110px; height: 56px; border: 1px dashed #9ca3af; '
                'display: flex; align-items: center; justify-content: center; '
                'font-size: 10px; color: #6b7280;">LOGO</div>'
            )

    show_signatures = getattr(template, "show_signatures", True)
    signatures_block = ""
    if show_signatures:
        signatures_block = (
            '<table style="width: 100%; border-collapse: collapse; margin-top: 24px; margin-bottom: 10px; font-size: 11.5px;">'
            "<tr>"
            '<td style="width: 50%; text-align: center; vertical-align: bottom; padding-right: 24px;">'
            '<div style="border-bottom: 1px solid #1f2937; width: 82%; margin: 28px auto 6px auto;"></div>'
            "<div>Booked By (Name &amp; Signature)</div>"
            "</td>"
            '<td style="width: 50%; text-align: center; vertical-align: bottom; padding-left: 24px;">'
            f'<div style="font-weight: 700; margin-bottom: 24px;">For {escape(company_name)}</div>'
            '<div style="border-bottom: 1px solid #1f2937; width: 82%; margin: 0 auto 6px auto;"></div>'
            "<div>Authorized Signature</div>"
            "</td>"
            "</tr>"
            "</table>"
        )

    terms_html = (
        normalize_terms_html(terms_policy.content)
        if terms_policy and (terms_policy.content or "").strip()
        else _FALLBACK_TERMS_HTML
    )

    confirmed_dt = timezone.localtime(booking.confirmed_at) if booking.confirmed_at else timezone.localtime()
    order_date = confirmed_dt.strftime("%d/%m/%Y")
    order_number = str(booking.id)[:8].upper()

    manual_contact = booking.deal.manual_contact if booking.deal_id and booking.deal else ""
    contact_name = (
        (booking.contact_name or "").strip()
        or (manual_contact or "").strip()
        or (booking.deal_name or "").strip()
        or "—"
    )
    contact_phone = (booking.contact_phone or "").strip() or "—"
    deal_name = (booking.deal_name or "").strip() or "—"
    booking_value = _format_currency(booking.value, currency)
    pipeline_name = (
        (booking.pipeline_name or "").strip()
        or (pipeline.name if pipeline else "")
        or "Default Pipeline"
    )
    stage_title = (booking.stage_title or "").strip() or "Confirmed"
    booking_note = (booking.note or "").strip() or "—"

    standard_values = {
        "contact_name": contact_name,
        "contact_phone": contact_phone,
        "deal_name": deal_name,
        "booking_value": booking_value,
        "pipeline_name": pipeline_name,
        "stage_title": stage_title,
        "confirmed_date": order_date,
        "booking_note": booking_note,
    }

    extra_fields = _collect_booking_extra_fields(pipeline, booking)
    extra_labels = {f["key"]: (f.get("label") or f["key"]) for f in extra_fields}
    extra_values: dict[str, str] = {}
    extra_data = booking.extra_data if isinstance(booking.extra_data, dict) else {}
    for f in extra_fields:
        val = _format_extra_value(extra_data.get(f["key"]))
        extra_values[f["key"]] = val.strip() if val.strip() else "—"

    available_keys = set(_STANDARD_FIELD_LABELS.keys()) | {f"extra.{k}" for k in extra_labels.keys()}

    pipeline_id_str = str(pipeline.id) if pipeline else (str(booking.pipeline_id) if booking.pipeline_id else None)
    per_pipeline_cfg = None
    if template and isinstance(getattr(template, "pipeline_field_configs", None), dict) and pipeline_id_str:
        cfg = template.pipeline_field_configs.get(pipeline_id_str)
        if isinstance(cfg, list) and len(cfg) > 0:
            per_pipeline_cfg = cfg

    visible_cfg = per_pipeline_cfg or (
        template.visible_fields if template and isinstance(template.visible_fields, list) and len(template.visible_fields) > 0 else None
    )

    if visible_cfg:
        keys_to_render = [k for k in visible_cfg if k in available_keys]
    else:
        keys_to_render = list(_DEFAULT_STANDARD_KEYS) + [f"extra.{f['key']}" for f in extra_fields]
        if (booking.note or "").strip():
            keys_to_render.append("booking_note")

    rows_html_parts: list[str] = []
    for key in keys_to_render:
        if key.startswith("extra."):
            ekey = key[6:]
            label = extra_labels.get(ekey, ekey)
            val = extra_values.get(ekey, "—")
        else:
            label = _STANDARD_FIELD_LABELS.get(key, key)
            val = standard_values.get(key, "—")
        rows_html_parts.append(
            "<tr>"
            f'<td style="width: 44%; border: 1px solid #1f2937; padding: 6px 8px; font-weight: 700;">{escape(label)}</td>'
            f'<td style="width: 56%; border: 1px solid #1f2937; padding: 6px 8px;">{escape(val)}</td>'
            "</tr>"
        )

    booking_details_table = (
        '<table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 14px;">'
        + "\n".join(rows_html_parts)
        + "</table>"
    )

    document_title = (getattr(template, "document_title", "") or "").strip() or "INVOICE"

    replacements = {
        "{{booking_details_table}}": booking_details_table,
        "{{company_logo_block}}": logo_block,
        "{{company_name}}": escape(company_name),
        "{{company_address}}": escape(company_address),
        "{{company_phone}}": escape(company_phone),
        "{{accent_color}}": accent_color,
        "{{document_title}}": escape(document_title),
        "{{order_number}}": escape(order_number),
        "{{order_date}}": escape(order_date),
        "{{party_name}}": escape(contact_name),
        "{{party_phone}}": escape(contact_phone),
        "{{contact_name}}": escape(contact_name),
        "{{contact_phone}}": escape(contact_phone),
        "{{deal_name}}": escape(deal_name),
        "{{booking_value}}": escape(booking_value),
        "{{pipeline_name}}": escape(pipeline_name),
        "{{stage_title}}": escape(stage_title),
        "{{confirmed_date}}": escape(order_date),
        "{{booking_note}}": escape(booking_note),
        "{{terms_and_conditions}}": terms_html,
        "{{signatures_block}}": signatures_block,
        "{{footer_motto}}": escape(footer_motto),
    }
    for ekey, eval_str in extra_values.items():
        replacements[f"{{{{extra.{ekey}}}}}"] = escape(eval_str)

    output = (getattr(template, "html_template", "") or "").strip() or DEFAULT_ORDER_FORM_HTML
    if "{{booking_details_table}}" not in output and "{{vehicle_capacity}}" in output:
        output = re.sub(
            r"<!--\s*Order Details Table\s*-->[\s\S]*?</table>",
            "{{booking_details_table}}",
            output,
            flags=re.IGNORECASE,
        )
        if "{{booking_details_table}}" not in output:
            output = re.sub(
                r"<table[^>]*>[\s\S]*?\{\{vehicle_capacity\}\}[\s\S]*?</table>",
                "{{booking_details_table}}",
                output,
                flags=re.IGNORECASE,
            )

    for token, value in replacements.items():
        output = output.replace(token, value)
    output = re.sub(r"\{\{extra\.[^}]+\}\}", "—", output)

    return sanitize_pdf_html(output), template, company


def build_booking_pdf_filename(booking, template=None, tz_offset_minutes: int | None = None) -> str:
    doc_type = (getattr(template, "document_title", "") or "Invoice").strip()
    manual_contact = booking.deal.manual_contact if booking.deal_id and booking.deal else ""
    contact_label = (
        (booking.contact_name or "").strip()
        or (manual_contact or "").strip()
        or (booking.contact_phone or "").strip()
        or (booking.deal_name or "").strip()
        or "Booking"
    )
    now_dt = timezone.now()
    if tz_offset_minutes is not None:
        clamped = max(-840, min(840, int(tz_offset_minutes)))
        now_dt = now_dt + timedelta(minutes=clamped)
    else:
        now_dt = timezone.localtime(now_dt)

    readable_dt = now_dt.strftime("%d-%b-%Y_%I-%M_%p")
    raw_name = f"{doc_type}_{contact_label}_{readable_dt}"
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", raw_name)
    safe_name = re.sub(r"_+", "_", safe_name).strip("._-") or "document"
    return f"{safe_name}.pdf"


def generate_booking_pdf(
    booking,
    template=None,
    terms_policy=None,
    company=None,
    page_size: str | None = None,
    tz_offset_minutes: int | None = None,
) -> tuple[bytes, str]:
    """
    Generate PDF bytes and sanitized filename for a ConfirmedBooking from trusted DB state.
    """
    rendered_html, resolved_template, _ = render_booking_pdf_html(
        booking, template=template, terms_policy=terms_policy, company=company
    )
    doc_title = (getattr(resolved_template, "document_title", "") or "Invoice").strip()
    effective_page_size = page_size or getattr(resolved_template, "page_size", "A4") or "A4"
    filename = build_booking_pdf_filename(booking, resolved_template, tz_offset_minutes=tz_offset_minutes)
    pdf_bytes = render_html_to_pdf_bytes(
        raw_html=rendered_html,
        title=f"{doc_title} - {booking.deal_name or booking.contact_name or filename}",
        page_size=effective_page_size,
    )
    return pdf_bytes, filename


# ---------------------------------------------------------------------------
# Zero-dependency fallback PDF writer (stdlib + Pillow) when weasyprint is absent
# ---------------------------------------------------------------------------

def _hex_to_rgb(hex_color: str, default=(0.07, 0.09, 0.15)) -> tuple[float, float, float]:
    m = re.search(r"#([0-9a-fA-F]{6})", hex_color or "")
    if not m:
        return default
    h = m.group(1)
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def _pdf_escape(text: str) -> str:
    # Encode using latin-1 / WinAnsi-safe replacements for built-in PDF Helvetica
    normalized = (
        text.replace("\u20b9", "Rs. ")
        .replace("\u2014", "-")
        .replace("\u2013", "-")
        .replace("\u2022", "*")
        .replace("\u00a0", " ")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
    )
    safe = normalized.encode("latin-1", errors="replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap_text(text: str, max_width: float, font_size: float) -> list[str]:
    text = re.sub(r"\s+", " ", text or "").strip()
    if not text:
        return []
    avg_char = font_size * 0.50
    max_chars = max(8, int(max_width / avg_char))
    words = text.split(" ")
    lines: list[str] = []
    cur = ""
    for w in words:
        cand = f"{cur} {w}".strip() if cur else w
        if len(cand) <= max_chars:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            while len(w) > max_chars:
                lines.append(w[:max_chars])
                w = w[max_chars:]
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _load_image_rgb(src: str):
    from PIL import Image

    if src.startswith("data:image/"):
        import base64
        _, b64 = src.split(",", 1)
        img = Image.open(io.BytesIO(base64.b64decode(b64)))
    elif src.startswith("file://"):
        file_path = Path(unquote(urlparse(src).path)).resolve()
        media_root = Path(settings.MEDIA_ROOT).resolve()
        if not (file_path.is_relative_to(media_root) and file_path.is_file()):
            return None
        img = Image.open(file_path)
    else:
        return None

    if img.mode in ("RGBA", "LA", "P"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode == "P":
            img = img.convert("RGBA")
        bg.paste(img, mask=img.split()[-1] if "A" in img.mode else None)
        img = bg
    elif img.mode != "RGB":
        img = img.convert("RGB")
    return img


class _FallbackDomExtractor(HTMLParser):
    """Extract tables and sequential content blocks from sanitized PDF HTML."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[dict] = []
        self._in_table = 0
        self._table_rows: list[list[dict]] = []
        self._cur_row: list[dict] | None = None
        self._cur_cell: dict | None = None
        self._cur_block: dict | None = None
        self._bold_depth = 0
        self._list_stack: list[tuple[str, int]] = []

    def _flush_block(self):
        if self._cur_block:
            txt = unescape(self._cur_block.get("text", "")).strip()
            if txt:
                self._cur_block["text"] = txt
                self.blocks.append(self._cur_block)
            self._cur_block = None

    def handle_starttag(self, tag, attrs):
        tag_l = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs if k}
        style = attr_map.get("style", "")

        if tag_l in ("strong", "b"):
            self._bold_depth += 1

        if tag_l == "table":
            self._flush_block()
            self._in_table += 1
            if self._in_table == 1:
                self._table_rows = []
            return

        if self._in_table == 1:
            if tag_l == "tr":
                self._cur_row = []
            elif tag_l in ("td", "th") and self._cur_row is not None:
                self._cur_cell = {
                    "text": "",
                    "lines": [],
                    "bold": "font-weight: 700" in style or "font-weight:700" in style or tag_l == "th",
                    "align": "right" if "text-align: right" in style or "text-align:right" in style else (
                        "center" if "text-align: center" in style or "text-align:center" in style else "left"
                    ),
                    "border": "border: 1px" in style or "border:1px" in style,
                    "border_tb": "border-top:" in style or "border-bottom:" in style,
                    "color": _hex_to_rgb(style) if "#" in style else None,
                    "images": [],
                    "colspan": int(attr_map.get("colspan", "1") or "1"),
                }
            elif tag_l == "img" and self._cur_cell is not None and attr_map.get("src"):
                self._cur_cell["images"].append(attr_map["src"])
            elif tag_l in ("div", "p", "br") and self._cur_cell is not None:
                if self._cur_cell["text"].strip():
                    self._cur_cell["lines"].append({
                        "text": self._cur_cell["text"].strip(),
                        "color": self._cur_cell["color"],
                        "bold": self._cur_cell["bold"],
                    })
                    self._cur_cell["text"] = ""
            return

        if tag_l == "img" and attr_map.get("src"):
            self._flush_block()
            self.blocks.append({"type": "image", "src": attr_map["src"]})
            return

        if tag_l == "hr":
            self._flush_block()
            self.blocks.append({"type": "hr"})
            return

        if tag_l in ("ul", "ol"):
            self._flush_block()
            self._list_stack.append((tag_l, 0))
            return

        if tag_l == "li":
            self._flush_block()
            prefix = "* "
            if self._list_stack:
                ltype, cnt = self._list_stack[-1]
                cnt += 1
                self._list_stack[-1] = (ltype, cnt)
                prefix = f"{cnt}. " if ltype == "ol" else "* "
            self._cur_block = {"type": "text", "text": prefix, "bold": False, "size": 9.5, "align": "left", "color": (0.12, 0.16, 0.22)}
            return

        if tag_l in ("h1", "h2", "h3", "h4"):
            self._flush_block()
            sizes = {"h1": 13.0, "h2": 11.5, "h3": 10.5, "h4": 10.0}
            self._cur_block = {"type": "text", "text": "", "bold": True, "size": sizes[tag_l], "align": "left", "color": (0.07, 0.09, 0.15)}
            return

        if tag_l in ("p", "div", "blockquote"):
            self._flush_block()
            if "border-top:" in style:
                self.blocks.append({"type": "hr"})
            align = "center" if "text-align: center" in style or "text-align:center" in style else (
                "right" if "text-align: right" in style or "text-align:right" in style else "left"
            )
            color = _hex_to_rgb(style) if "#" in style else (0.12, 0.16, 0.22)
            bold = "font-weight: 700" in style or "font-weight:700" in style
            self._cur_block = {"type": "text", "text": "", "bold": bold, "size": 9.5, "align": align, "color": color}
            return

        if tag_l == "br" and self._cur_block is not None:
            self._flush_block()

    def handle_endtag(self, tag):
        tag_l = tag.lower()
        if tag_l in ("strong", "b") and self._bold_depth > 0:
            self._bold_depth -= 1

        if tag_l == "table":
            if self._in_table == 1 and self._table_rows:
                self.blocks.append({"type": "table", "rows": self._table_rows})
                self._table_rows = []
            if self._in_table > 0:
                self._in_table -= 1
            return

        if self._in_table == 1:
            if tag_l in ("td", "th") and self._cur_cell is not None and self._cur_row is not None:
                if self._cur_cell["text"].strip():
                    self._cur_cell["lines"].append({
                        "text": self._cur_cell["text"].strip(),
                        "color": self._cur_cell["color"],
                        "bold": self._cur_cell["bold"],
                    })
                self._cur_row.append(self._cur_cell)
                self._cur_cell = None
            elif tag_l == "tr" and self._cur_row is not None:
                if self._cur_row:
                    self._table_rows.append(self._cur_row)
                self._cur_row = None
            return

        if tag_l in ("ul", "ol") and self._list_stack:
            self._flush_block()
            self._list_stack.pop()
            return

        if tag_l in ("p", "div", "blockquote", "li", "h1", "h2", "h3", "h4"):
            self._flush_block()

    def handle_data(self, data):
        if self._in_table == 1 and self._cur_cell is not None:
            self._cur_cell["text"] += data
            return
        if self._cur_block is None and data.strip():
            self._cur_block = {"type": "text", "text": "", "bold": self._bold_depth > 0, "size": 9.5, "align": "left", "color": (0.12, 0.16, 0.22)}
        if self._cur_block is not None:
            if self._bold_depth > 0 and not self._cur_block["text"].strip():
                self._cur_block["bold"] = True
            self._cur_block["text"] += data


def _render_fallback_pdf_bytes(sanitized_html: str, page_size: str = "A4") -> bytes:
    page_w, page_h = (612.0, 792.0) if page_size == "Letter" else (595.28, 841.89)
    margin = 34.0
    content_w = page_w - 2 * margin

    parser = _FallbackDomExtractor()
    parser.feed(sanitized_html)
    parser.close()

    pages_cmds: list[list[str]] = [[]]
    images_registry: list[tuple[str, int, int, bytes]] = []
    y = page_h - margin - 14.0

    def draw_page_frame(cmds: list[str]):
        cmds.append(f"0.12 0.16 0.22 RG 1.0 w {margin - 10:.2f} {margin - 10:.2f} {content_w + 20:.2f} {page_h - 2 * (margin - 10):.2f} re S")

    draw_page_frame(pages_cmds[0])

    def ensure_space(needed: float):
        nonlocal y
        if y - needed < margin + 12.0:
            pages_cmds.append([])
            draw_page_frame(pages_cmds[-1])
            y = page_h - margin - 14.0

    def emit_text_line(text: str, x: float, baseline_y: float, size: float, bold: bool, color: tuple[float, float, float], align: str = "left", box_w: float = 0.0):
        font = "/F2" if bold else "/F1"
        est_w = len(text) * size * 0.48
        tx = x
        if align == "right" and box_w > 0:
            tx = x + max(0.0, box_w - est_w)
        elif align == "center" and box_w > 0:
            tx = x + max(0.0, (box_w - est_w) / 2.0)
        r, g, b = color
        pages_cmds[-1].append(
            f"BT {font} {size:.1f} Tf {r:.3f} {g:.3f} {b:.3f} rg 1 0 0 1 {tx:.2f} {baseline_y:.2f} Tm ({_pdf_escape(text)}) Tj ET"
        )

    def register_image(src: str) -> tuple[str, int, int] | None:
        try:
            img = _load_image_rgb(src)
            if not img:
                return None
            name = f"/Im{len(images_registry) + 1}"
            raw = zlib.compress(img.tobytes())
            images_registry.append((name, img.width, img.height, raw))
            return name, img.width, img.height
        except Exception:
            return None

    for block in parser.blocks:
        btype = block["type"]
        if btype == "hr":
            ensure_space(12.0)
            y -= 4.0
            pages_cmds[-1].append(f"0.12 0.16 0.22 RG 0.8 w {margin:.2f} {y:.2f} m {margin + content_w:.2f} {y:.2f} l S")
            y -= 10.0
        elif btype == "image":
            res = register_image(block["src"])
            if res:
                name, iw, ih = res
                scale = min(130.0 / max(1, iw), 56.0 / max(1, ih))
                dw, dh = iw * scale, ih * scale
                ensure_space(dh + 8.0)
                pages_cmds[-1].append(f"q {dw:.2f} 0 0 {dh:.2f} {margin:.2f} {y - dh:.2f} cm {name} Do Q")
                y -= dh + 8.0
        elif btype == "text":
            size = block.get("size", 9.5)
            lines = _wrap_text(block["text"], content_w, size)
            line_h = size * 1.4
            ensure_space(len(lines) * line_h + 4.0)
            for ln in lines:
                emit_text_line(ln, margin, y - size, size, block.get("bold", False), block.get("color", (0.12, 0.16, 0.22)), block.get("align", "left"), content_w)
                y -= line_h
            y -= 3.0
        elif btype == "table":
            for row in block["rows"]:
                ncols = len(row)
                if ncols == 0:
                    continue
                if ncols == 2:
                    col_widths = [content_w * 0.44, content_w * 0.56]
                elif ncols == 3:
                    col_widths = [content_w * 0.28, content_w * 0.44, content_w * 0.28]
                else:
                    col_widths = [content_w / ncols] * ncols

                # Compute row height
                max_h = 20.0
                cell_wrapped: list[list[tuple[str, float, bool, tuple[float, float, float]]]] = []
                cell_imgs: list[tuple[str, float, float] | None] = []
                has_border = any(c["border"] for c in row)
                has_tb = any(c["border_tb"] for c in row)

                for idx, cell in enumerate(row):
                    cw = col_widths[idx] - 12.0
                    entries: list[tuple[str, float, bool, tuple[float, float, float]]] = []
                    h = 8.0
                    if cell["images"]:
                        reg = register_image(cell["images"][0])
                        if reg:
                            name, iw, ih = reg
                            sc = min(120.0 / max(1, iw), 54.0 / max(1, ih))
                            cell_imgs.append((name, iw * sc, ih * sc))
                            h = max(h, ih * sc + 8.0)
                        else:
                            cell_imgs.append(None)
                    else:
                        cell_imgs.append(None)

                    for lidx, line_obj in enumerate(cell["lines"]):
                        fsize = 14.0 if (not has_border and lidx == 0 and cell["color"]) else 9.5
                        for wln in _wrap_text(line_obj["text"], cw, fsize):
                            entries.append((wln, fsize, line_obj["bold"] or fsize > 11.0, line_obj["color"] or (0.07, 0.09, 0.15)))
                            h += fsize * 1.4
                    cell_wrapped.append(entries)
                    max_h = max(max_h, h)

                ensure_space(max_h + 2.0)
                top_y = y
                bot_y = y - max_h

                cur_x = margin
                for idx, cell in enumerate(row):
                    w = col_widths[idx]
                    if has_border:
                        pages_cmds[-1].append(f"0.12 0.16 0.22 RG 0.7 w {cur_x:.2f} {bot_y:.2f} {w:.2f} {max_h:.2f} re S")
                    elif has_tb:
                        pages_cmds[-1].append(f"0.12 0.16 0.22 RG 1.0 w {cur_x:.2f} {top_y:.2f} m {cur_x + w:.2f} {top_y:.2f} l S {cur_x:.2f} {bot_y:.2f} m {cur_x + w:.2f} {bot_y:.2f} l S")

                    img_info = cell_imgs[idx]
                    if img_info:
                        name, dw, dh = img_info
                        pages_cmds[-1].append(f"q {dw:.2f} 0 0 {dh:.2f} {cur_x + 4:.2f} {top_y - dh - 4:.2f} cm {name} Do Q")

                    cy = top_y - 6.0
                    for wln, fsize, is_b, col_rgb in cell_wrapped[idx]:
                        cy -= fsize
                        emit_text_line(wln, cur_x + 6.0, cy, fsize, is_b, col_rgb, cell["align"], w - 12.0)
                        cy -= fsize * 0.4
                    cur_x += w

                y = bot_y
            y -= 8.0

    # Assemble PDF 1.4 bytes
    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    f1_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    f2_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

    xobj_entries: list[str] = []
    for name, iw, ih, raw in images_registry:
        header = f"<< /Type /XObject /Subtype /Image /Width {iw} /Height {ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {len(raw)} >>\nstream\n".encode("ascii")
        img_id = add_obj(header + raw + b"\nendstream")
        xobj_entries.append(f"{name} {img_id} 0 R")

    xobj_dict = f" /XObject << {' '.join(xobj_entries)} >>" if xobj_entries else ""
    resources = f"<< /Font << /F1 {f1_id} 0 R /F2 {f2_id} 0 R >>{xobj_dict} >>".encode("ascii")
    res_id = add_obj(resources)

    page_ids: list[int] = []
    pages_root_placeholder_id = len(objects) + len(pages_cmds) * 2 + 1

    for cmds in pages_cmds:
        stream_data = "\n".join(cmds).encode("latin-1", errors="replace")
        comp = zlib.compress(stream_data)
        c_id = add_obj(f"<< /Length {len(comp)} /Filter /FlateDecode >>\nstream\n".encode("ascii") + comp + b"\nendstream")
        p_id = add_obj(f"<< /Type /Page /Parent {pages_root_placeholder_id} 0 R /MediaBox [0 0 {page_w:.2f} {page_h:.2f}] /Resources {res_id} 0 R /Contents {c_id} 0 R >>".encode("ascii"))
        page_ids.append(p_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    pages_id = add_obj(f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii"))
    catalog_id = add_obj(f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii"))

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for idx, obj_body in enumerate(objects, start=1):
        offsets.append(buf.tell())
        buf.write(f"{idx} 0 obj\n".encode("ascii"))
        buf.write(obj_body)
        buf.write(b"\nendobj\n")

    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.write(f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return buf.getvalue()


def _is_allowed_pdf_url(url: str) -> bool:
    if url.startswith("data:image/"):
        return True
    if url.startswith("file://"):
        parsed = urlparse(url)
        file_path = Path(unquote(parsed.path)).resolve()
        media_root = Path(settings.MEDIA_ROOT).resolve()
        return file_path.is_relative_to(media_root) and file_path.is_file()
    return False


def _build_weasyprint_url_fetcher(weasyprint_mod):
    try:
        from weasyprint.urls import URLFetcher
    except ImportError:
        URLFetcher = getattr(weasyprint_mod, "URLFetcher", None)

    if URLFetcher is not None:
        class _SafeURLFetcher(URLFetcher):
            def __init__(self):
                try:
                    super().__init__(allowed_protocols=("data", "file"))
                except TypeError:
                    super().__init__()

            def fetch(self, url, headers=None):
                if not _is_allowed_pdf_url(url):
                    raise ValueError(f"Disallowed external or local resource URL in PDF: {url}")
                return super().fetch(url, headers)

        return _SafeURLFetcher()

    def _legacy_url_fetcher(url: str, *args, **kwargs):
        if _is_allowed_pdf_url(url):
            return weasyprint_mod.default_url_fetcher(url, *args, **kwargs)
        raise ValueError(f"Disallowed external or local resource URL in PDF: {url}")

    return _legacy_url_fetcher


def render_html_to_pdf_bytes(raw_html: str, title: str = "Document", page_size: str = "A4") -> bytes:
    safe_page_size = "Letter" if str(page_size).lower() == "letter" else "A4"
    sanitized_body = sanitize_pdf_html(raw_html)

    try:
        import weasyprint
    except (ImportError, OSError):
        return _render_fallback_pdf_bytes(sanitized_body, page_size=safe_page_size)

    fetcher = _build_weasyprint_url_fetcher(weasyprint)

    full_html = f"""<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>{escape(title or "Document")}</title>
    <style>
      @page {{
        size: {safe_page_size};
        margin: 10mm;
      }}
      * {{
        box-sizing: border-box;
      }}
      body {{
        margin: 0;
        padding: 0;
        font-family: Arial, Helvetica, sans-serif;
        color: #111827;
        background: #ffffff;
      }}
      p {{ margin: 0 0 6px 0; }}
      ul, ol {{ margin: 4px 0 8px 0; padding-left: 18px; }}
      h1, h2, h3 {{ margin: 6px 0 4px 0; }}
      blockquote {{ border-left: 3px solid #9ca3af; padding-left: 10px; margin: 6px 0; color: #374151; }}
      table {{ page-break-inside: auto; }}
      tr {{ page-break-inside: avoid; page-break-after: auto; }}
    </style>
  </head>
  <body>{sanitized_body}</body>
</html>"""
    return weasyprint.HTML(string=full_html, url_fetcher=fetcher).write_pdf()
