"""Retired services cannot be enabled in a deployed HADER profile."""
from django.conf import settings


def archive_emergency_enabled():
    # Only the explicitly isolated, legacy native unit-regression process uses this.
    return (settings.HADER_STAGE_PORTALS and not settings.HADER_MOBILE_ADMIN_ONLY
            and settings.HADER_ARCHIVED_EMERGENCY_TESTS)
