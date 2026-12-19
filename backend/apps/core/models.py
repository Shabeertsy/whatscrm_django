import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone


class BaseModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True
        ordering = ["-created_at"]

    def __repr__(self):
        return f"<{self.__class__.__name__} id={self.id}>"



# Soft Delete Layer
class SoftDeleteQuerySet(models.QuerySet):
    def alive(self):
        return self.filter(is_deleted=False)

    def dead(self):
        return self.filter(is_deleted=True)

    def delete(self):
        """Perform soft delete on the entire queryset."""
        return self.update(is_deleted=True, deleted_at=timezone.now())

    def restore(self):
        """Restore soft-deleted records in the queryset."""
        return self.update(is_deleted=False, deleted_at=None)

    def hard_delete(self, confirm=False):
        """
        GDPR-compliant permanent physical deletion from the database.
        Requires explicit `confirm=True` to prevent accidental developer wipes.
        """
        if not confirm:
            raise ValueError("You must pass confirm=True to permanently delete these records.")
        return super().delete()


class SoftDeleteManager(models.Manager):
    def get_queryset(self):
        # Default manager excludes soft-deleted rows automatically
        return SoftDeleteQuerySet(self.model, using=self._db).alive()


class AllObjectsManager(models.Manager):
    """
    Escape hatch manager returning both active and soft-deleted rows.
    """
    def get_queryset(self):
        return SoftDeleteQuerySet(self.model, using=self._db)


class SoftDeleteModel(models.Model):
    is_deleted = models.BooleanField(default=False, db_index=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        abstract = True

    def delete(self, *args, hard=False, **kwargs):
        if hard:
            return super().delete(*args, **kwargs)
        self.is_deleted = True
        self.deleted_at = timezone.now()
        self.save(update_fields=["is_deleted", "deleted_at"])

    def restore(self):
        self.is_deleted = False
        self.deleted_at = None
        self.save(update_fields=["is_deleted", "deleted_at"])




# Auditing & Combinations
class AuditableModel(models.Model):
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        abstract = True



class ProxyURL(BaseModel, SoftDeleteModel):
    name = models.CharField(max_length=255, default="Default Proxy")
    url = models.URLField()
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='+',
    )

    def __str__(self):
        return f"{self.name} ({self.url})"


class UserActiveProxy(BaseModel, SoftDeleteModel):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='active_proxy')
    proxy = models.ForeignKey(ProxyURL, on_delete=models.CASCADE)

    def __str__(self):
        return f"{self.user} -> {self.proxy}"


class CompanyDetails(BaseModel, SoftDeleteModel):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='company_details',
    )
    company_name = models.CharField(max_length=255, blank=True, default="")
    legal_name = models.CharField(max_length=255, blank=True, default="")
    tagline = models.CharField(max_length=255, blank=True, default="")
    logo = models.ImageField(upload_to='company/logos/', null=True, blank=True)

    # Contact info
    email = models.EmailField(blank=True, default="")
    phone = models.CharField(max_length=50, blank=True, default="")
    alternate_phone = models.CharField(max_length=50, blank=True, default="")
    whatsapp_number = models.CharField(max_length=50, blank=True, default="")
    website = models.URLField(blank=True, default="")

    # Address
    address_line_1 = models.CharField(max_length=255, blank=True, default="")
    address_line_2 = models.CharField(max_length=255, blank=True, default="")
    city = models.CharField(max_length=100, blank=True, default="")
    state = models.CharField(max_length=100, blank=True, default="")
    country = models.CharField(max_length=100, blank=True, default="")
    postal_code = models.CharField(max_length=30, blank=True, default="")

    # Registration & Billing
    tax_id = models.CharField(max_length=100, blank=True, default="")
    registration_number = models.CharField(max_length=100, blank=True, default="")
    currency = models.CharField(max_length=10, blank=True, default="INR")
    invoice_footer = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Company Details"
        verbose_name_plural = "Company Details"

    def __str__(self):
        return self.company_name or f"CompanyDetails ({self.owner or 'Global'})"

    @classmethod
    def get_for_user(cls, user=None):
        """Retrieve tenant-scoped company details or create a singleton for the tenant."""
        from apps.core.scoping import get_tenant_owner

        owner = get_tenant_owner(user) if user and user.is_authenticated else None
        if owner is not None:
            obj = cls.objects.filter(owner=owner).first()
            if not obj:
                obj = cls.objects.create(owner=owner)
            return obj

        obj = cls.objects.filter(owner__isnull=True).first()
        if not obj:
            obj = cls.objects.create(owner=None)
        return obj


class TermsAndConditions(BaseModel, SoftDeleteModel):
    CATEGORY_CHOICES = [
        ("general", "General Terms"),
        ("booking", "Booking Policy"),
        ("hotel_booking", "Hotel Booking"),
        ("vehicle_booking", "Vehicle Booking"),
        ("boat_booking", "Boat Booking"),
        ("cancellation", "Cancellation & Refund"),
        ("privacy", "Privacy Policy"),
        ("payment", "Payment Terms"),
        ("checkin", "Check-In & Stay Rules"),
        ("custom", "Custom Policy"),
    ]

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='terms_and_conditions',
    )
    title = models.CharField(max_length=255)
    category = models.CharField(max_length=30, choices=CATEGORY_CHOICES, default="general")
    version = models.CharField(max_length=50, blank=True, default="1.0")
    effective_date = models.DateField(null=True, blank=True)
    summary = models.CharField(max_length=500, blank=True, default="")
    content = models.TextField()
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "-is_default", "-created_at"]
        verbose_name = "Terms & Conditions"
        verbose_name_plural = "Terms & Conditions"

    def __str__(self):
        return f"{self.title} (v{self.version})"


DEFAULT_ORDER_FORM_HTML = """<div style="font-family: Arial, Helvetica, sans-serif; color: #111827; border: 1.5px solid #1f2937; padding: 14px 16px; background: #ffffff; max-width: 794px; margin: 0 auto;">
  <!-- Header -->
  <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px;">
    <tr>
      <td style="width: 140px; vertical-align: middle; text-align: left;">
        {{company_logo_block}}
      </td>
      <td style="vertical-align: middle; text-align: right;">
        <div style="font-size: 22px; font-weight: 700; color: {{accent_color}}; line-height: 1.2;">{{company_name}}</div>
        <div style="font-size: 11px; color: #374151; margin-top: 2px;">{{company_address}}</div>
        <div style="font-size: 11px; font-weight: 700; color: #111827; margin-top: 2px;">Ph: {{company_phone}}</div>
      </td>
    </tr>
  </table>

  <!-- Title Bar -->
  <table style="width: 100%; border-collapse: collapse; border-top: 1.5px solid #1f2937; border-bottom: 1.5px solid #1f2937; margin-bottom: 10px;">
    <tr>
      <td style="width: 28%; padding: 6px 4px; font-size: 12px; font-weight: 700; text-align: left;">No. {{order_number}}</td>
      <td style="width: 44%; padding: 6px 4px; font-size: 15px; font-weight: 700; letter-spacing: 1.5px; color: {{accent_color}}; text-align: center; text-transform: uppercase;">{{document_title}}</td>
      <td style="width: 28%; padding: 6px 4px; font-size: 12px; font-weight: 700; text-align: right;">Date: {{order_date}}</td>
    </tr>
  </table>

  <!-- Booking Details Table (dynamically rendered from Pipeline & Confirmed Booking fields) -->
  {{booking_details_table}}

  <!-- Terms & Conditions -->
  <div style="font-size: 10.5px; line-height: 1.45; color: #1f2937; margin-bottom: 20px;">
    {{terms_and_conditions}}
  </div>

  <!-- Signatures -->
  {{signatures_block}}

  <!-- Motto Footer -->
  <div style="border-top: 1px solid #1f2937; padding-top: 6px; margin-top: 10px; text-align: center; font-size: 11px; font-weight: 700; color: {{accent_color}};">
    {{footer_motto}}
  </div>
</div>"""


class PDFTemplate(BaseModel, SoftDeleteModel):
    CATEGORY_CHOICES = [
        ("order_form", "Order Form"),
        ("vehicle_booking", "Vehicle Booking"),
        ("hotel_booking", "Hotel Booking"),
        ("boat_booking", "Boat Booking"),
        ("invoice", "Invoice / Receipt"),
        ("custom", "Custom Template"),
    ]

    PAGE_SIZE_CHOICES = [
        ("A4", "A4"),
        ("Letter", "Letter"),
    ]

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='pdf_templates',
    )
    name = models.CharField(max_length=255)
    category = models.CharField(max_length=30, choices=CATEGORY_CHOICES, default="invoice")
    document_title = models.CharField(max_length=255, default="INVOICE")
    accent_color = models.CharField(max_length=20, blank=True, default="#8B1E1E")
    page_size = models.CharField(max_length=20, choices=PAGE_SIZE_CHOICES, default="A4")
    html_template = models.TextField(default=DEFAULT_ORDER_FORM_HTML)
    visible_fields = models.JSONField(
        default=list,
        blank=True,
        help_text="Default ordered list of field keys for {{booking_details_table}}; empty renders all pipeline fields.",
    )
    pipeline_field_configs = models.JSONField(
        default=dict,
        blank=True,
        help_text="Per-pipeline field selection and order: {pipeline_id: [field_key, ...]}",
    )
    terms_policy = models.ForeignKey(
        TermsAndConditions,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='pdf_templates',
    )
    footer_motto = models.CharField(max_length=255, blank=True, default="")
    show_logo = models.BooleanField(default=True)
    show_signatures = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)

    class Meta:
        ordering = ["-is_default", "-created_at"]
        verbose_name = "PDF Template"
        verbose_name_plural = "PDF Templates"

    def __str__(self):
        return f"{self.name} ({self.get_category_display()})"

    @classmethod
    def ensure_default_for_owner(cls, owner):
        """Ensure each tenant has the default Order Form PDF template seeded once."""
        if owner is not None:
            exists = cls.all_objects.filter(owner=owner).exists()
        else:
            exists = cls.all_objects.filter(owner__isnull=True).exists()
        if not exists:
            cls.objects.create(
                owner=owner,
                name="Invoice (Default)",
                category="invoice",
                document_title="INVOICE",
                accent_color="#8B1E1E",
                page_size="A4",
                html_template=DEFAULT_ORDER_FORM_HTML,
                footer_motto="Passengers Satisfaction is our motto",
                show_logo=True,
                show_signatures=True,
                is_active=True,
                is_default=True,
            )




