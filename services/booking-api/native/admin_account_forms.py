"""Validated forms for the administration account and directory workflows."""

from django import forms
from django.core.validators import URLValidator


from .models import Clinic

class AccountProfileForm(forms.Form):
    full_name = forms.CharField(label="الاسم الكامل", max_length=150)
    age = forms.IntegerField(label="العمر", min_value=1, max_value=120, required=False)
    governorate = forms.CharField(label="المحافظة", max_length=80, required=False)

    def __init__(self, *args, patient=False, **kwargs):
        super().__init__(*args, **kwargs)
        if not patient:
            self.fields.pop("age")
            self.fields.pop("governorate")


class CenterProfileForm(forms.Form):
    latitude = forms.FloatField(min_value=-90, max_value=90, required=False, widget=forms.HiddenInput)
    longitude = forms.FloatField(min_value=-180, max_value=180, required=False, widget=forms.HiddenInput)
    name = forms.CharField(label="اسم المركز في الدليل", max_length=180)
    city = forms.CharField(label="المدينة", max_length=120, required=False)
    address = forms.CharField(label="العنوان", max_length=500, required=False, widget=forms.Textarea(attrs={"rows": 3}))
    maps_url = forms.URLField(
        label="رابط الموقع على الخريطة", max_length=2048, required=False, assume_scheme="https",
        validators=[URLValidator(schemes=["https"])], widget=forms.HiddenInput,
    )

    def clean(self):
        values = super().clean()
        if (values.get("latitude") is None) != (values.get("longitude") is None):
            self.add_error("longitude", "حدد موقعاً صالحاً على الخريطة.")
        elif values.get("latitude") is None and values.get("longitude") is None:
            for key in ("latitude", "longitude"):
                values[key] = self.initial.get(key)
        if not values.get("maps_url"):
            values["maps_url"] = self.initial.get("maps_url", "")
        return values


class ClinicProfileForm(forms.ModelForm):
    experience_years = forms.IntegerField(label="سنوات الخبرة", min_value=0, max_value=70, required=False)
    consultation_fee = forms.DecimalField(label="أجور الاستشارة", min_value=0, max_digits=14,
                                          decimal_places=2, required=False)
    specialty_name = forms.CharField(label="التخصص", max_length=180)
    class Meta:
        model = Clinic
        fields = ("specialty_name", "qualification", "bio", "experience_years", "consultation_fee")
        labels = {"specialty_name": "التخصص", "qualification": "المؤهل",
                  "bio": "النبذة", "experience_years": "سنوات الخبرة", "consultation_fee": "أجور الاستشارة"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if self.instance.specialty_id:
            self.initial["specialty_name"] = self.instance.specialty.name_ar


class PracticeForm(CenterProfileForm):
    name = forms.CharField(label="اسم العيادة", max_length=180, required=False)
    phone = forms.RegexField(r"^\+?[0-9][0-9 ()-]{5,29}[0-9]$", label="رقم العيادة العام", required=False)

    def clean(self):
        values = super().clean()
        if any(values.get(field) for field in ("address", "city", "maps_url", "phone", "latitude", "longitude")) and not values.get("name"):
            self.add_error("name", "أدخل اسم العيادة لحفظ بياناتها.")
        return values
