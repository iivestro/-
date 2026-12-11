"""Version-bound registration consent and verified deletion initiation."""
import hashlib
import json

from django.conf import settings
from django.db import transaction
from django.http import Http404
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .limits import SharedUserRateThrottle
from .legal_public import read_document
from .models import Account, RegistrationConsent, RegistrationPolicySnapshot
from .erasure_status import ELIGIBLE, register_locked


class LegalUnavailable(APIException):
    status_code = 503
    default_detail = "Approved registration policies unavailable."


def registration_documents():
    try:
        documents = {kind: read_document(kind)[1] for kind in ("privacy", "terms")}
    except Http404 as exc:
        raise LegalUnavailable() from exc
    age = settings.HADER_MIN_SIGNUP_AGE
    if age or settings.HADER_REQUIRE_POLICIES:
        if not 1 <= age <= 125:
            raise LegalUnavailable()
        documents["minimumAge"] = age
    version = hashlib.sha256(json.dumps(documents, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    return {**documents, "version": version}


def registration_version(data, *, patient_age=None):
    if not (settings.HADER_REQUIRE_POLICIES or settings.HADER_LEGAL_DOCUMENT_DIR or settings.HADER_MIN_SIGNUP_AGE):
        return None
    documents = registration_documents()
    if patient_age is not None and patient_age < documents.get("minimumAge", 0):
        raise ValidationError("Self-registration is unavailable for this age.")
    version = documents["version"]
    if data.get("accept_policies") is not True or data.get("policy_version") != version:
        raise ValidationError("Read and accept the current registration policies.")
    return documents


def record_registration(account, documents):
    if documents is None:
        return
    version = documents["version"]
    snapshot, _ = RegistrationPolicySnapshot.objects.get_or_create(
        version=version, defaults={"documents": documents},
    )
    if snapshot.documents != documents:
        raise LegalUnavailable()
    RegistrationConsent.objects.create(account=account, document_version=version)


class RegistrationPolicies(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(registration_documents())


class PublicLegalDocument(APIView):
    permission_classes = [AllowAny]

    def get(self, request, kind):
        title, body = read_document(kind)
        return Response({"title": title, "body": body})


class ReauthenticationLimit(SharedUserRateThrottle):
    scope = "deletion"
    rate = "5/min"


class DeletionRequest(APIView):
    throttle_classes = [*APIView.throttle_classes, ReauthenticationLimit]
    permission_classes = [IsAuthenticated]


    def post(self, request):
        if request.user.role not in ELIGIBLE:
            raise PermissionDenied()
        password = request.data.get("password")
        if (request.data.get("confirm") is not True or not isinstance(password, str)
                or not 0 < len(password) <= 128):
            raise ValidationError("Password and explicit confirmation required.")
        with transaction.atomic():
            account = Account.objects.select_for_update().get(pk=request.user.pk)
            if not account.is_active or not account.check_password(password):
                raise PermissionDenied()
            if account.role not in ELIGIBLE or account.is_staff or account.is_superuser:
                raise PermissionDenied()
            return Response(register_locked(account), status=202)
