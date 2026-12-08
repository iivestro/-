from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.conf import settings
from django.db import IntegrityError, transaction
from django.urls import reverse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from urllib.parse import urlencode
from .models import Account, Contact, RepresentativeProfile
from .views import identifier, Registration


class RepresentativeForm(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    phone = Registration().fields["phone"]
    governorate = serializers.CharField(max_length=80)
    employer_type = serializers.ChoiceField(choices=["scientific_office", "company"])
    employer_name = serializers.CharField(min_length=2, max_length=180)
    email = serializers.EmailField(max_length=150)
    password = serializers.CharField(trim_whitespace=False, max_length=128)

    def validate_full_name(self, value):
        value = " ".join(value.split())
        if len(value.split()) < 3:
            raise serializers.ValidationError("Full three-part name required.")
        return value


class RepresentativeRegistration(APIView):
    permission_classes = [AllowAny]

    @method_decorator(csrf_protect)
    @transaction.atomic
    def post(self, request):
        form = RepresentativeForm(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        email = data["email"].lower()
        direct = settings.HADER_MOBILE_ADMIN_ONLY
        account = Account(
            username=email,
            email=email,
            role="representative",
            full_name=data["full_name"],
            governorate=data["governorate"],
            is_active=False,
        )
        try:
            validate_password(data["password"], account)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages})
        account.set_password(data["password"])
        try:
            with transaction.atomic():
                account.save(force_insert=True)
                RepresentativeProfile.objects.create(
                    account=account,
                    status="pending" if direct else "pending_email",
                    employer_type=data["employer_type"],
                    employer_name=data["employer_name"],
                )
                Contact.objects.create(account=account, phone=identifier(data["phone"]))
        except IntegrityError:
            # A legitimate retry may resend verification, but never replace an existing profile.
            account = Account.objects.filter(
                username=email,
                role="representative",
                is_active=False,
                representativeprofile__status="pending_email",
            ).first()
            if not account or not account.check_password(data["password"]):
                return Response(status=202)
            if direct:
                RepresentativeProfile.objects.filter(
                    account=account, status="pending_email"
                ).update(status="pending")
        if direct:
            return Response(status=202)
        token = default_token_generator.make_token(account)
        link = request.build_absolute_uri(
            reverse("portal-original-representative-login")
            + "#"
            + urlencode({"verify_account": str(account.pk), "verify_token": token})
        )
        form_link = request.build_absolute_uri(
            reverse("portal-representative-verify", query={"account": account.pk})
        )
        message = (
            f"لتأكيد بريدك في بوابة حاضر، افتح نموذج التحقق:\n{form_link}\n"
            f"معرّف الحساب: {account.pk}\nرمز التحقق: {token}\n"
            f"رابط التحقق للواجهة الحالية:\n{link}"
        )
        if settings.HADER_MOBILE_ADMIN_ONLY and settings.HADER_NATIVE_ONBOARDING_ONLY:
            message = (
                f"افتح تطبيق حاضر برو ثم اختر بوابة المندوب وتأكيد البريد الإلكتروني.\n"
                f"معرّف الحساب: {account.pk}\nرمز التحقق: {token}\n"
                "بعد موافقة الإدارة استخدم حسابك لتسجيل الدخول."
            )
        elif settings.HADER_MOBILE_ADMIN_ONLY:
            message = (
                f"لتأكيد بريدك في حاضر، افتح نموذج التحقق:\n{form_link}\n"
                f"معرّف الحساب: {account.pk}\nرمز التحقق: {token}\n"
                "بعد موافقة الإدارة استخدم تطبيق حاضر برو."
            )
        transaction.on_commit(
            lambda: send_mail(
                "تأكيد البريد الإلكتروني - حاضر", message, settings.DEFAULT_FROM_EMAIL, [email]
            )
        )
        return Response(status=202)


class VerifyRepresentative(APIView):
    permission_classes = [AllowAny]

    @method_decorator(csrf_protect)
    @transaction.atomic
    def post(self, request):
        account_id = serializers.UUIDField().run_validation(request.data.get("account_id"))
        token = serializers.CharField(max_length=128).run_validation(request.data.get("token"))
        profile = (
            RepresentativeProfile.objects.select_for_update()
            .filter(
                account_id=account_id,
                account__role="representative",
                account__is_active=False,
                status="pending_email",
            )
            .first()
        )
        password = serializers.CharField(trim_whitespace=False, max_length=128).run_validation(
            request.data.get("password")
        )
        email = (
            serializers.EmailField(max_length=150).run_validation(request.data.get("email")).lower()
        )
        if (
            not profile
            or profile.account.email != email
            or not default_token_generator.check_token(profile.account, token)
            or not profile.account.check_password(password)
        ):
            raise serializers.ValidationError("Invalid verification.")
        profile.status = "pending"
        profile.save(update_fields=["status"])
        return Response(status=204)
