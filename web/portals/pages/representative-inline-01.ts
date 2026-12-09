"use strict";

const independent = document.documentElement.dataset.haderEngine === "django";
const legacyConfig = independent ? undefined : HADER_SUPABASE_CONFIG;
const nativeRep = independent || legacyConfig?.nativeRepresentative === true
  ? new HaderNativeTransport(location.origin) : undefined;
const db = legacyConfig && !nativeRep
  ? window.supabase.createClient(legacyConfig.url, legacyConfig.publishableKey) : undefined;
let currentUser: User | null = null;
let currentRep = null;
let doctorMap: Record<
  string,
  { name: string; specialty: string; qualification: string }
> = {};
let loadingBookings = false;
let refreshTimer: number | null = null;
let repRealtimeChannel: ReturnType<Client["channel"]> | null = null;

const el = <K extends keyof PageElements>(id: K) => document.getElementById(id);

function showRepresentativeNotification(item: {
  title?: string;
  message?: string;
}) {
  const box = el("repAppointmentNotice");
  if (!box || !item) return;
  box.textContent =
    (item.title || "موعد زيارة المندوب") +
    " — " +
    (item.message || "تم تحديد وقت دخول زيارتك.");
  box.hidden = false;
  box.classList.add("visible");
}

async function loadLatestRepresentativeNotification() {
  if (!db) return;
  if (!currentUser) return;
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("notifications")
    .select("id,title,message,created_at")
    .eq("user_id", currentUser.id)
    .eq("title", "موعد زيارة المندوب")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) {
    console.warn("تعذر تحميل إشعار موعد المندوب:", error.message);
    return;
  }
  if (data && data[0]) showRepresentativeNotification(data[0]);
}

function subscribeToRepresentativeUpdates() {
  if (!db) return;
  if (!currentUser) return;
  repRealtimeChannel = db
    .channel("rep-appointment-updates-" + currentUser.id)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "rep_appointments",
        filter: "rep_profile_id=eq." + currentUser.id,
      },
      () => {
        loadBookings().catch((error) =>
          console.warn("تعذر تحديث حجوزات المندوب:", error.message),
        );
      },
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "notifications",
        filter: "user_id=eq." + currentUser.id,
      },
      (payload) => {
        if (payload.new && payload.new.title === "موعد زيارة المندوب") {
          showRepresentativeNotification(payload.new);
          message("وصل إشعار بموعد دخول جديد من الطبيب.");
          loadBookings().catch((error) =>
            console.warn("تعذر تحديث حجوزات المندوب:", error.message),
          );
        }
      },
    )
    .subscribe();
}

function escapeHTML(value: unknown) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c] ?? c,
  );
}

function message(text: string) {
  el("mainMessage").textContent = text || "";
}

function showBlocked(text: string) {
  el("loading").classList.add("hidden");
  el("app").classList.add("hidden");
  el("blocked").classList.remove("hidden");
  el("blockedMessage").textContent = text;
}

function showSection(name: "bookings" | "doctors", button?: HTMLElement) {
  document
    .querySelectorAll(".section")
    .forEach((x) => x.classList.remove("active"));
  document
    .querySelectorAll(".tab")
    .forEach((x) => x.classList.remove("active"));
  document.getElementById(name + "Section")?.classList.add("active");
  if (button) button.classList.add("active");
}

function statusText(status: string) {
  return (
    (
      {
        pending: "قيد مراجعة الطبيب",
        approved: "تم قبول الزيارة",
        rejected: "مرفوض",
        cancelled: "ملغي",
        completed: "زيارة مكتملة",
      } as Record<string, string>
    )[status] ||
    status ||
    "غير محدد"
  );
}

function statusClass(status: string) {
  return (
    (
      {
        pending: "status-pending",
        approved: "status-approved",
        rejected: "status-rejected",
        completed: "status-completed",
        cancelled: "status-cancelled",
      } as Record<string, string>
    )[status] || ""
  );
}

function formatDate(date: string) {
  if (!date) return "غير محدد";
  const d = new Date(date + "T12:00:00");
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString("ar-IQ", { dateStyle: "full" });
}

function formatTime(time: string | null) {
  return time ? String(time).slice(0, 5) : "";
}

type RepNativeSession = {
  role: string | null;
  account: {id:string; full_name:string; governorate:string;
    representative: {status:string; employer_type:string; employer_name:string} | null} | null
};
type RepNativeSlot = {id:number; doctor_name:string; specialty:string | null; qualification:string | null;
  starts:string; ends:string};
type RepNativeVisit = {id:number; doctor_name:string; day:string; status:string; notes:string;
  starts:string; ends:string; entry_time:string | null};
type RepNativeNotice = {title:string; body:string; created_at:string};
let nativeOwner = "";
let nativeRefreshBusy = false;
async function nativeRepIdentity() {
  if (!nativeRep) throw Error("Native session unavailable");
  const session = await nativeRep.request("/v2/session") as RepNativeSession;
  if (session.role !== "representative" || session.account?.representative?.status !== "approved" ||
      (nativeOwner && session.account.id !== nativeOwner))
    throw Error("يرجى تسجيل الدخول بحساب مندوب معتمد.");
  return session.account;
}
async function nativeRepList<T>(path:string) {
  if (!nativeRep) throw Error("Native session unavailable");
  const result:T[] = [];
  let next:string | null = path;
  const seen = new Set<string>();
  while (next) {
    if (seen.has(next) || seen.size >= 20) throw Error("Pagination limit");
    seen.add(next);
    const page = await nativeRep.request(next) as {results:T[]; next:string | null};
    result.push(...page.results);
    next = page.next;
  }
  return result;
}
async function nativeRepRefresh() {
  if (nativeRefreshBusy || !nativeOwner || !nativeRep) return;
  nativeRefreshBusy = true;
  try {
    await nativeRepIdentity();
    const [slots, visits, notices] = await Promise.all([
      nativeRepList<RepNativeSlot>("/v2/representatives/slots"),
      nativeRepList<RepNativeVisit>("/v2/representatives/visits"),
      nativeRepList<RepNativeNotice>("/v2/notifications")
    ]);
    await nativeRepIdentity();
    const list = el("doctorsList");
    list.replaceChildren();
    el("availableCount").textContent = String(slots.length);
    for (const slot of slots) {
      const card = document.createElement("article");
      card.className = "doctor-card";
      card.replaceChildren(
        haderNode("h3", {}, slot.doctor_name),
        haderNode("p", {}, slot.specialty || "اختصاص غير محدد"),
        haderNode("p", {}, slot.qualification || ""),
        haderNode("div", { class: "badge" }, "مواعيد استقبال المندوبين"),
        haderNode("div", { class: "slot" }, representativeSlotContent(formatTime(slot.starts), formatTime(slot.ends))),
      );
      const button = card.querySelector("button")!;
      button.onclick = async () => {
        if (button.disabled || !confirm("هل تريد إرسال طلب حجز هذا الموعد؟")) return;
        button.disabled = true;
        try {
          await nativeRepIdentity();
          await nativeRep!.request("/v2/representatives/visits", "POST", {slot:slot.id, notes:card.querySelector("textarea")!.value.trim()});
          await nativeRepRefresh();
          showSection("bookings");
          message("تم إرسال طلب الزيارة بنجاح.");
        } catch {
          message("تعذر الحجز. تحقق من الموعد وحجوزات اليوم قبل إعادة المحاولة.");
        } finally {
          button.disabled = false;
        }
      };
      list.append(card);
    }
    if (!slots.length) list.textContent = "لا توجد مواعيد متاحة حالياً.";
    const bookings = el("bookingsList");
    bookings.replaceChildren();
    el("bookingCount").textContent = String(visits.length);
    el("completedCount").textContent = String(visits.filter(v => v.status === "completed").length);
    for (const visit of visits) {
      const row = document.createElement("div");
      row.className = "slot";
      row.replaceChildren(...representativeVisitContent(
        visit.doctor_name, visit.status, formatDate(visit.day),
        visit.entry_time ? formatTime(visit.entry_time) : "بانتظار تحديد الطبيب (" + formatTime(visit.starts) + " - " + formatTime(visit.ends) + ")",
        visit.notes || "لا توجد ملاحظات",
      ));
      bookings.append(row);
    }
    if (!visits.length) bookings.textContent = "لا توجد حجوزات حتى الآن.";
    const notice = notices.find(n => n.title === "موعد زيارة المندوب" && Date.parse(n.created_at) >= Date.now()-7*86400000);
    if (notice) showRepresentativeNotification({title:notice.title,message:notice.body});
    else el("repAppointmentNotice").hidden = true;
    message("تم تحديث البيانات.");
  } catch (error) {
    el("doctorsList").replaceChildren();
    el("bookingsList").replaceChildren();
    el("repAppointmentNotice").hidden = true;
    message("تعذر تحديث البيانات أو انتهت صلاحية الحساب.");
  } finally {
    nativeRefreshBusy = false;
  }
}
async function initializeNativeRepresentative() {
  try {
    const account = await nativeRepIdentity();
    nativeOwner = account.id;
    el("welcomeName").textContent = account.full_name || "مندوبنا";
    el("repName").textContent = account.full_name || "—";
    el("repEmployer").textContent = account.representative?.employer_name || "—";
    el("repType").textContent = account.representative?.employer_type === "scientific_office" ? "مكتب علمي" : "شركة";
    el("repGovernorate").textContent = account.governorate || "—";
    el("repStatus").textContent = "حساب معتمد";
    el("loading").classList.add("hidden");
    el("blocked").classList.add("hidden");
    el("app").classList.remove("hidden");
    await nativeRepRefresh();
    refreshTimer = setInterval(() => { if (!document.hidden) void nativeRepRefresh(); }, 30000);
  } catch (error) {
    showBlocked("يرجى تسجيل الدخول بحساب مندوب معتمد.");
  }
}
async function initialize() {
  if (nativeRep) return initializeNativeRepresentative();
  if (!db) return;
  try {
    // The protected profile query below validates this cached session through RLS.
    const {
      data: { session },
      error,
    } = await db.auth.getSession();
    const user = session?.user;
    if (error || !user) {
      showBlocked("يرجى تسجيل الدخول أولاً من بوابة المندوبين.");
      return;
    }
    currentUser = user;

    // These independent lookups can complete in one network round trip.
    const [profileResult, repResult] = await Promise.all([
      db
        .from("profiles")
        .select("id,full_name,role,approval_status,governorate")
        .eq("id", user.id)
        .maybeSingle(),
      db
        .from("rep_accounts")
        .select("profile_id,status,employer_type,employer_name")
        .eq("profile_id", user.id)
        .maybeSingle(),
    ]);
    const { data: profile, error: profileError } = profileResult;
    const { data: rep, error: repError } = repResult;

    if (profileError) throw profileError;
    if (!profile || profile.role !== "representative") {
      await db.auth.signOut();
      showBlocked("هذا الحساب ليس حساب مندوب.");
      return;
    }

    if (repError) throw repError;
    if (!rep) {
      showBlocked("لم يتم العثور على بيانات المندوب. يرجى مراجعة الإدارة.");
      return;
    }

    if (profile.approval_status === "rejected" || rep.status === "rejected") {
      showBlocked("تم رفض طلب الحساب. يرجى التواصل مع الإدارة.");
      return;
    }

    if (profile.approval_status !== "approved" || rep.status !== "approved") {
      showBlocked("حسابك لا يزال بانتظار اعتماد الإدارة.");
      return;
    }

    if (rep.status === "suspended") {
      showBlocked("حسابك موقوف حالياً من الإدارة.");
      return;
    }

    currentRep = rep;
    el("welcomeName").textContent = profile.full_name || "مندوبنا";
    el("repName").textContent = profile.full_name || "—";
    el("repEmployer").textContent = rep.employer_name || "—";
    el("repType").textContent =
      rep.employer_type === "scientific_office" ? "مكتب علمي" : "شركة";
    el("repGovernorate").textContent = profile.governorate || "—";
    el("repStatus").textContent = "حساب معتمد";

    el("loading").classList.add("hidden");
    el("blocked").classList.add("hidden");
    el("app").classList.remove("hidden");

    await refreshAll();
    subscribeToRepresentativeUpdates();
    refreshTimer = setInterval(refreshAll, 60000);
  } catch (error) {
    console.error(error);
    showBlocked(
      "حدث خطأ أثناء تحميل الحساب: " +
        (portalErrorMessage(error) || "خطأ غير معروف"),
    );
  }
}

async function loadDoctorsAndSlots() {
  if (!db) return;
  const list = el("doctorsList");
  list.replaceChildren(haderNode("div", { class: "empty" }, "جارٍ تحميل المواعيد..."));

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Baghdad",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const { data: slots, error: slotError } = await db
    .from("rep_visit_slots")
    .select("id,doctor_id,visit_date,start_time,end_time,capacity,is_open")
    .eq("is_open", true)
    .eq("visit_date", today)
    .order("visit_date", { ascending: true })
    .order("start_time", { ascending: true });

  if (slotError) throw slotError;

  if (!slots || slots.length === 0) {
    list.replaceChildren(haderNode("div", { class: "empty" }, "لا توجد مواعيد استقبال مفتوحة حالياً. يرجى العودة لاحقاً."));
    el("availableCount").textContent = "0";
    return;
  }

  const doctorIds = [...new Set(slots.map((s) => s.doctor_id))];

  const { data: doctors, error: doctorError } = await db
    .from("doctors")
    .select(
      "id,profile_id,specialty_id,qualification,experience_years,photo_url,clinic_id,is_active",
    )
    .in("id", doctorIds)
    .eq("is_active", true);

  if (doctorError) throw doctorError;

  const validDoctors = doctors || [];
  const profileIds = validDoctors.map((d) => d.profile_id);

  let profiles: { id: string; full_name: string }[] = [];
  if (profileIds.length) {
    const { data, error } = await db
      .from("profiles")
      .select("id,full_name")
      .in("id", profileIds);
    if (error) throw error;
    profiles = data || [];
  }

  let specialties: { id: string; name_ar: string }[] = [];
  const specialtyIds = [
    ...new Set(validDoctors.map((d) => d.specialty_id).filter(Boolean)),
  ];
  if (specialtyIds.length) {
    const { data, error } = await db
      .from("specialties")
      .select("id,name_ar")
      .in("id", specialtyIds);
    if (error) throw error;
    specialties = data || [];
  }

  const profileMap = Object.fromEntries(profiles.map((p) => [p.id, p]));
  const specialtyMap = Object.fromEntries(
    specialties.map((s) => [s.id, s.name_ar]),
  );
  doctorMap = {};

  validDoctors.forEach((d) => {
    doctorMap[d.id] = {
      ...d,
      name: profileMap[d.profile_id]?.full_name || "طبيب",
      specialty: specialtyMap[d.specialty_id] || "اختصاص غير محدد",
    };
  });

  const validSlots = slots.filter((s) => doctorMap[s.doctor_id]);
  el("availableCount").textContent = validSlots.length.toLocaleString("en-US");

  if (validSlots.length === 0) {
    list.replaceChildren(haderNode("div", { class: "empty" }, "لا توجد مواعيد متاحة حالياً."));
    return;
  }

  const grouped: Record<string, typeof validSlots> = {};
  validSlots.forEach((slot) => {
    (grouped[slot.doctor_id] ||= []).push(slot);
  });

  list.replaceChildren();
  Object.entries(grouped).forEach(([doctorId, doctorSlots]) => {
    const doctor = doctorMap[doctorId];
    if (!doctor) return;
    const card = document.createElement("article");
    card.className = "doctor-card";
    card.replaceChildren(
      haderNode("h3", {}, doctor.name),
      haderNode("p", {}, doctor.specialty),
      haderNode("p", {}, doctor.qualification || ""),
      haderNode("div", { class: "badge" }, "مواعيد استقبال المندوبين"),
      haderNode("div", { class: "slots" }),
    );

    const slotsBox = card.querySelector(".slots");
    doctorSlots.forEach((slot) => {
      const slotBox = document.createElement("div");
      slotBox.className = "slot";
      slotBox.replaceChildren(representativeSlotContent(formatTime(slot.start_time), formatTime(slot.end_time), "note-" + slot.id));
      slotBox.querySelector("button")?.addEventListener("click", () => {
        void bookSlot(slot.id, slotBox.querySelector("textarea")?.value ?? "");
      });
      slotsBox?.appendChild(slotBox);
    });

    list.appendChild(card);
  });
}

async function bookSlot(slotId: string, notes: string) {
  if (!db) return;
  if (!confirm("هل تريد إرسال طلب حجز هذا الموعد؟")) return;

  message("جارٍ إرسال طلب الحجز...");
  const buttons = document.querySelectorAll<HTMLButtonElement>(".book-button");
  buttons.forEach((b) => (b.disabled = true));

  try {
    const { data, error } = await haderServiceRpc(db, "book_rep_visit", {
      p_slot_id: slotId,
      p_notes: notes.trim() || null,
    });

    if (error) throw error;
    message("تم إرسال طلب الزيارة بنجاح. ستظهر حالته في قسم حجوزاتي.");
    await refreshAll();
    showSection("bookings");
  } catch (error) {
    console.error(error);
    message("تعذر الحجز: " + (portalErrorMessage(error) || "حاول مرة أخرى."));
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

async function loadBookings() {
  if (!db) return;
  if (loadingBookings || !currentUser) return;
  loadingBookings = true;

  try {
    const { data, error } = await db
      .from("rep_appointments")
      .select(
        "id,doctor_id,slot_id,status,notes,created_at,visit_at,rep_visit_slots(visit_date,start_time,end_time)",
      )
      .eq("rep_profile_id", currentUser.id)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const bookings = data || [];
    const list = el("bookingsList");
    list.replaceChildren();

    el("bookingCount").textContent = bookings.length.toLocaleString("en-US");
    el("completedCount").textContent = bookings
      .filter((x) => x.status === "completed")
      .length.toLocaleString("en-US");

    if (bookings.length === 0) {
      list.replaceChildren(haderNode("div", { class: "empty" }, "لا توجد حجوزات حتى الآن. يمكنك اختيار موعد من قسم الأطباء."));
      return;
    }

    bookings.forEach((item) => {
      const doctor = doctorMap[item.doctor_id];
      const slot = Array.isArray(item.rep_visit_slots)
        ? item.rep_visit_slots[0]
        : item.rep_visit_slots;
      const card = document.createElement("div");
      card.className = "slot";
      const entryTime = item.visit_at
        ? new Date(item.visit_at).toLocaleTimeString("ar-IQ", { timeZone: "Asia/Baghdad", hour: "2-digit", minute: "2-digit" })
        : slot?.start_time
          ? "بانتظار تحديد الطبيب (" + formatTime(slot.start_time) + " - " + formatTime(slot.end_time) + ")"
          : "بانتظار تحديد الطبيب";
      card.replaceChildren(...representativeVisitContent(
        doctor?.name || "زيارة طبيب", item.status,
        slot?.visit_date ? formatDate(slot.visit_date) : "غير متوفر",
        entryTime, item.notes || "لا توجد ملاحظات",
      ));
      list.appendChild(card);
    });
  } finally {
    loadingBookings = false;
  }
}

async function refreshAll() {
  if (nativeRep) return nativeRepRefresh();
  if (!currentUser) return;
  try {
    message("جارٍ تحديث البيانات...");
    await Promise.all([
      loadDoctorsAndSlots(),
      loadBookings(),
      loadLatestRepresentativeNotification(),
    ]);
    message("تم تحديث البيانات.");
  } catch (error) {
    console.error(error);
    message(
      "تعذر تحديث البيانات: " + (portalErrorMessage(error) || "خطأ غير معروف"),
    );
  }
}

async function logout() {
  if (refreshTimer) clearInterval(refreshTimer);
  if (nativeRep) {
    nativeOwner = "";
    el("doctorsList").replaceChildren();
    el("bookingsList").replaceChildren();
    await nativeRep.request("/v2/session");
    await nativeRep.request("/v2/session", "DELETE");
  } else if (db) {
    if (repRealtimeChannel) await db.removeChannel(repRealtimeChannel);
    await db.auth.signOut();
  }
  window.location.href = "representatives.html";
}

initialize().catch(() => showBlocked("تعذر التحقق من جلسة الدخول."));

function representativeSlotContent(start: string, end: string, noteId?: string) {
  const fragment = document.createDocumentFragment();
  fragment.append(
    haderNode("div", { class: "slot-top" },
      haderNode("strong", {}, "استقبال اليوم"), haderNode("span", { class: "badge" }, "متاح")),
    haderNode("p", {}, "من " + start + " إلى " + end),
    haderNode("label", noteId ? { for: noteId } : {}, "ملاحظة للطبيب (اختياري)"),
    haderNode("textarea", { maxlength: "500", placeholder: "اكتب سبب الزيارة أو الملاحظة...", ...(noteId ? { id: noteId } : {}) }),
    haderNode("button", { type: "button", class: "book-button" }, "حجز موعد الزيارة"),
  );
  return fragment;
}

function representativeVisitContent(name: string, status: string, date: string, time: string, notes: string) {
  return [
    haderNode("div", { class: "slot-top" },
      haderNode("strong", {}, name),
      haderNode("span", { class: "badge " + statusClass(status) }, statusText(status))),
    haderNode("p", {}, "التاريخ: " + date),
    haderNode("p", {}, "وقت الدخول: " + time),
    haderNode("p", {}, "ملاحظتك: " + notes),
  ];
}
