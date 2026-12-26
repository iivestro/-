"""Weekly clinic hours and booking limits in the independent clinical portals."""
from django import forms
from django.forms import formset_factory
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from .appointments import Schedules, owned_clinics
from .permissions import CurrentMembership
from .portal_features import CLINICIANS
from .portal_pages import api_call, screen


WEEKDAYS = ("الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت")


class BookingLimitForm(forms.Form):
    daily_limit = forms.IntegerField(label="الحد اليومي الافتراضي للحجوزات", min_value=1, max_value=1000)


class WeeklyShiftForm(forms.Form):
    weekday = forms.TypedChoiceField(label="اليوم", choices=[("", "اختر اليوم"), *enumerate(WEEKDAYS)], coerce=int)
    starts = forms.TimeField(label="وقت البداية", widget=forms.TimeInput(
        format="%H:%M:%S", attrs={"type": "time", "step": 1}))
    ends = forms.TimeField(label="وقت النهاية", widget=forms.TimeInput(
        format="%H:%M:%S", attrs={"type": "time", "step": 1}))
    daily_limit = forms.IntegerField(label="حد حجوزات اليوم (اختياري)", min_value=1, required=False)
    is_available = forms.BooleanField(label="متاح للحجز", initial=True, required=False)


WeeklyShifts = formset_factory(WeeklyShiftForm, extra=1, can_delete=True, max_num=70,
                                absolute_max=70, validate_max=True)


@never_cache
@ensure_csrf_cookie
@csrf_protect
@require_http_methods(["GET", "POST"])
def schedule(request, clinic_id=None):
    account = request.user
    if (not account.is_authenticated or account.role not in CLINICIANS or
            not CurrentMembership().has_permission(request, None)):
        return HttpResponseForbidden()

    clinics = owned_clinics(account).select_related("doctor").order_by("doctor__full_name")
    if clinic_id is None:
        if request.method != "GET":
            return HttpResponseForbidden()
        return screen(request, template="clinic_schedule.html", clinics=clinics)

    clinic = get_object_or_404(clinics, pk=clinic_id)
    state = api_call(request, Schedules, "GET", pk=clinic.pk)
    if state.status_code != 200:
        return screen(request, state.status_code, template="clinic_schedule.html", unavailable=True)

    if account.role == "medical_center":
        if request.method == "POST":
            return HttpResponseForbidden()
        return screen(request, template="clinic_schedule.html", clinic=clinic, read_only=True, schedule_data=state.data)

    data = request.POST if request.method == "POST" else None
    booking = BookingLimitForm(data, initial={"daily_limit": state.data["daily_limit"]})
    shifts = WeeklyShifts(data, initial=state.data["shifts"])
    status = 200
    if data is not None:
        if booking.is_valid() and shifts.is_valid():
            hours = [{**row, "starts": row["starts"].isoformat(), "ends": row["ends"].isoformat()}
                     for form in shifts
                     if (row := form.cleaned_data) and not row.pop("DELETE", False)]
            result = api_call(request, Schedules, "PUT", {**booking.cleaned_data, "shifts": hours}, pk=clinic.pk)
            if result.status_code == 204:
                request.session["clinic_schedule_saved"] = str(clinic.pk)
                return redirect("portal-clinic-schedule", clinic_id=clinic.pk)
            status = result.status_code
        else:
            status = 400
    saved = request.session.pop("clinic_schedule_saved", None) == str(clinic.pk)
    return screen(request, status, template="clinic_schedule.html", clinic=clinic, booking=booking, shifts=shifts,
                  saved=saved, failed=status != 200)
