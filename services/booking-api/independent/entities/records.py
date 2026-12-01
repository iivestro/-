from uuid import uuid4
from django.db import models
from .accounts import Account


class Report(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="private_reports")
    title = models.CharField(max_length=180)
    mime_type = models.CharField(max_length=32)
    size = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["patient", "-created_at", "id"], name="ind_report_owner_date")]
        constraints = [
            models.CheckConstraint(condition=models.Q(size__gt=0, size__lte=10485760), name="ind_report_size"),
            models.CheckConstraint(condition=models.Q(mime_type__in=["application/pdf", "image/jpeg", "image/png", "image/webp"]), name="ind_report_mime"),
        ]
