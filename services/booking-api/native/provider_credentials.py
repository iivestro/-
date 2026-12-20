"""Eligibility based on the latest provider review."""
from django.conf import settings
from django.db.models import OuterRef, Subquery
from django.utils import timezone

from .models import Account, CredentialReview


PROVIDERS = ("talk_doctor", "doctor", "center_doctor", "medical_center", "home_service_provider", "representative")


def reviewed_accounts():
    latest = CredentialReview.objects.filter(provider_id=OuterRef("pk"))
    return Account.objects.filter(role__in=PROVIDERS).alias(
        credential_expires=Subquery(latest.values("expires")[:1]),
        credential_verified=Subquery(latest.values("verified")[:1]),
    )


def can_activate(account):
    if account.archived_at is not None:
        return False
    if not settings.HADER_REQUIRE_PROVIDER_CREDENTIALS or account.role not in PROVIDERS:
        return True
    review = CredentialReview.objects.filter(provider=account).first()
    return bool(review and review.verified and review.expires >= timezone.localdate())
