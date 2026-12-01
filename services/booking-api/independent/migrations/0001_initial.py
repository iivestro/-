"""Initial independent synthetic schema; auth migrations must precede Account."""
import django.contrib.auth.models
import django.contrib.auth.validators
import django.db.models.deletion
import django.utils.timezone
import uuid
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True
    dependencies = [("auth", "0012_alter_user_first_name_max_length")]
    operations = [
        migrations.CreateModel(
            name="Account",
            fields=[
                ("password", models.CharField(max_length=128, verbose_name="password")),
                ("last_login", models.DateTimeField(blank=True, null=True, verbose_name="last login")),
                ("is_superuser", models.BooleanField(default=False, help_text="Designates that this user has all permissions without explicitly assigning them.", verbose_name="superuser status")),
                ("username", models.CharField(error_messages={"unique": "A user with that username already exists."}, help_text="Required. 150 characters or fewer. Letters, digits and @/./+/-/_ only.", max_length=150, unique=True, validators=[django.contrib.auth.validators.UnicodeUsernameValidator()], verbose_name="username")),
                ("first_name", models.CharField(blank=True, max_length=150, verbose_name="first name")),
                ("last_name", models.CharField(blank=True, max_length=150, verbose_name="last name")),
                ("email", models.EmailField(blank=True, max_length=254, verbose_name="email address")),
                ("is_staff", models.BooleanField(default=False, help_text="Designates whether the user can log into this admin site.", verbose_name="staff status")),
                ("is_active", models.BooleanField(default=True, help_text="Designates whether this user should be treated as active. Unselect this instead of deleting accounts.", verbose_name="active")),
                ("date_joined", models.DateTimeField(default=django.utils.timezone.now, verbose_name="date joined")),
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("role", models.CharField(choices=[("patient","Patient"),("doctor","Doctor"),("medical_center","Medical center"),("emergency_doctor","Emergency doctor"),("representative","Representative"),("home_service_provider","Home service provider"),("admin","Administrator")], default="patient",max_length=32)),
                ("approval_status",models.CharField(choices=[("pending","Pending"),("approved","Approved"),("rejected","Rejected"),("suspended","Suspended")],default="pending",max_length=16)),
                ("groups",models.ManyToManyField(blank=True,help_text="The groups this user belongs to. A user will get all permissions granted to each of their groups.",related_name="user_set",related_query_name="user",to="auth.group",verbose_name="groups")),
                ("user_permissions",models.ManyToManyField(blank=True,help_text="Specific permissions for this user.",related_name="user_set",related_query_name="user",to="auth.permission",verbose_name="user permissions")),
            ],
            options={"verbose_name":"user","verbose_name_plural":"users","abstract":False},
            managers=[("objects",django.contrib.auth.models.UserManager())],
        ),
        migrations.CreateModel(name="Report",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),
            ("title",models.CharField(max_length=180)),("mime_type",models.CharField(max_length=32)),
            ("size",models.PositiveIntegerField()),("sha256",models.CharField(max_length=64)),("created_at",models.DateTimeField(auto_now_add=True)),
            ("patient",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="private_reports",to="independent.account")),
        ],options={"indexes":[models.Index(fields=["patient","-created_at","id"],name="ind_report_owner_date")],"constraints":[
            models.CheckConstraint(condition=models.Q(size__gt=0,size__lte=10485760),name="ind_report_size"),
            models.CheckConstraint(condition=models.Q(mime_type__in=["application/pdf","image/jpeg","image/png","image/webp"]),name="ind_report_mime")]}),
        migrations.CreateModel(name="BookingTarget",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),
            ("active",models.BooleanField(default=True)),("subscription_expires_at",models.DateTimeField()),
            ("doctor",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="booking_targets",to="independent.account")),
            ("center",models.ForeignKey(blank=True,null=True,on_delete=django.db.models.deletion.PROTECT,related_name="center_targets",to="independent.account")),
        ]),
        migrations.CreateModel(name="BookingDay",fields=[
            ("id",models.BigAutoField(auto_created=True,primary_key=True,serialize=False,verbose_name="ID")),
            ("day",models.DateField()),("opens_at",models.TimeField()),("closes_at",models.TimeField()),
            ("capacity",models.PositiveIntegerField(blank=True,null=True)),("active",models.BooleanField(default=True)),
            ("target",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="booking_days",to="independent.bookingtarget")),
        ],options={"constraints":[models.UniqueConstraint(fields=["target","day"],name="ind_unique_booking_day"),
            models.CheckConstraint(condition=models.Q(opens_at__lt=models.F("closes_at")),name="ind_booking_hours"),
            models.CheckConstraint(condition=models.Q(capacity__isnull=True)|models.Q(capacity__gte=1),name="ind_booking_capacity")]}),
        migrations.CreateModel(name="Appointment",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),
            ("day",models.DateField()),("arrival_at",models.DateTimeField(blank=True,null=True)),
            ("status",models.CharField(choices=[("pending","Pending"),("confirmed","Confirmed"),("rejected","Rejected"),("cancelled","Cancelled"),("completed","Completed")],default="pending",max_length=16)),
            ("notes",models.CharField(blank=True,max_length=1000)),("rejection_reason",models.CharField(blank=True,max_length=1000)),
            ("created_at",models.DateTimeField(auto_now_add=True)),("updated_at",models.DateTimeField(auto_now=True)),
            ("patient",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="appointments",to="independent.account")),
            ("target",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="appointments",to="independent.bookingtarget")),
        ],options={"constraints":[
            models.CheckConstraint(condition=models.Q(status__in=["pending","confirmed","rejected","cancelled","completed"]),name="ind_appointment_status"),
            models.CheckConstraint(condition=~models.Q(status="pending")|models.Q(arrival_at__isnull=True),name="ind_pending_date_only"),
            models.CheckConstraint(condition=~models.Q(status__in=["confirmed","completed"])|models.Q(arrival_at__isnull=False),name="ind_arrival_required"),
            models.UniqueConstraint(fields=["patient","target","day"],condition=models.Q(status__in=["pending","confirmed"]),name="ind_one_active_booking"),
            models.UniqueConstraint(fields=["target","arrival_at"],condition=models.Q(status__in=["pending","confirmed"])&models.Q(arrival_at__isnull=False),name="ind_one_active_arrival"),
        ],"indexes":[models.Index(fields=["target","day","status"],name="ind_booking_capacity_lookup"),models.Index(fields=["patient","-created_at","id"],name="ind_patient_booking_history")]}),
        migrations.CreateModel(name="RepresentativeSlot",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),
            ("day",models.DateField()),("starts",models.TimeField()),("ends",models.TimeField()),("capacity",models.PositiveSmallIntegerField(default=1)),
            ("doctor",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="representative_slots",to="independent.account")),
        ],options={"constraints":[models.CheckConstraint(condition=models.Q(starts__lt=models.F("ends")),name="ind_rep_slot_hours"),
            models.CheckConstraint(condition=models.Q(capacity__gte=1,capacity__lte=30),name="ind_rep_slot_capacity"),
            models.UniqueConstraint(fields=["doctor","day","starts"],name="ind_rep_slot_unique")]}),
        migrations.CreateModel(name="RepresentativeVisit",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),
            ("day",models.DateField()),("status",models.CharField(default="pending",max_length=16)),("arrival",models.DateTimeField(null=True)),
            ("notes",models.CharField(blank=True,max_length=500)),("created_at",models.DateTimeField(auto_now_add=True)),
            ("slot",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="visits",to="independent.representativeslot")),
            ("doctor",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="representative_visits",to="independent.account")),
            ("representative",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="my_representative_visits",to="independent.account")),
        ],options={"constraints":[models.CheckConstraint(condition=models.Q(status__in=["pending","approved","rejected","completed"]),name="ind_rep_visit_status"),
            models.UniqueConstraint(fields=["doctor","representative","day"],name="ind_one_rep_visit_daily"),
            models.UniqueConstraint(fields=["doctor","arrival"],condition=models.Q(status__in=["approved","completed"],arrival__isnull=False),name="ind_unique_rep_arrival"),
            models.CheckConstraint(condition=~models.Q(status__in=["approved","completed"])|models.Q(arrival__isnull=False),name="ind_rep_arrival_required")]}),
        migrations.CreateModel(name="HomeProvider",fields=[
            ("account",models.OneToOneField(on_delete=django.db.models.deletion.PROTECT,primary_key=True,serialize=False,to="independent.account")),
            ("kind",models.CharField(choices=[("nurse_male","Male nurse"),("nurse_female","Female nurse"),("laboratory","Laboratory")],max_length=16)),
            ("active",models.BooleanField(default=True)),("subscription_expires_at",models.DateTimeField()),
        ]),
        migrations.CreateModel(name="HomeRequest",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),
            ("description",models.CharField(max_length=4000)),("address",models.CharField(blank=True,max_length=500)),("phone",models.CharField(max_length=11)),
            ("latitude",models.FloatField(null=True)),("longitude",models.FloatField(null=True)),
            ("status",models.CharField(default="pending",max_length=16)),("arrival",models.DateTimeField(null=True)),("created_at",models.DateTimeField(auto_now_add=True)),
            ("patient",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="my_home_requests",to="independent.account")),
            ("provider",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="requests",to="independent.homeprovider")),
        ],options={"constraints":[models.CheckConstraint(condition=models.Q(status__in=["pending","quoted","confirmed","en_route","arrived","completed","cancelled"]),name="ind_home_status"),
            models.CheckConstraint(condition=models.Q(latitude__isnull=True,longitude__isnull=True)|models.Q(latitude__isnull=False,longitude__isnull=False,latitude__gte=-90,latitude__lte=90,longitude__gte=-180,longitude__lte=180),name="ind_home_coordinates"),
            models.CheckConstraint(condition=~models.Q(status__in=["quoted","confirmed","en_route","arrived","completed"])|models.Q(arrival__isnull=False),name="ind_home_arrival")],
            "indexes":[models.Index(fields=["provider","status","created_at"],name="ind_home_provider_status")]}),
        migrations.CreateModel(name="EmergencyChat",fields=[
            ("id",models.UUIDField(default=uuid.uuid4,editable=False,primary_key=True,serialize=False)),("created_at",models.DateTimeField(auto_now_add=True)),
            ("patient",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="emergency_chats",to="independent.account")),
            ("doctor",models.ForeignKey(null=True,on_delete=django.db.models.deletion.PROTECT,related_name="assigned_emergencies",to="independent.account")),
        ],options={"constraints":[models.UniqueConstraint(fields=["patient"],name="ind_one_open_chat")]}),
        migrations.CreateModel(name="EmergencyMessage",fields=[
            ("id",models.BigAutoField(auto_created=True,primary_key=True,serialize=False,verbose_name="ID")),
            ("text",models.CharField(max_length=2000)),("created_at",models.DateTimeField(auto_now_add=True)),
            ("chat",models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,related_name="messages",to="independent.emergencychat")),
            ("sender",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,to="independent.account")),
        ]),
        migrations.CreateModel(name="ApprovalAudit",fields=[
            ("id",models.BigAutoField(auto_created=True,primary_key=True,serialize=False,verbose_name="ID")),
            ("before",models.CharField(max_length=16)),("after",models.CharField(max_length=16)),("created_at",models.DateTimeField(auto_now_add=True)),
            ("actor",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="approval_actions",to="independent.account")),
            ("target",models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name="approval_history",to="independent.account")),
        ]),
    ]
