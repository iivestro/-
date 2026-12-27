const independent = document.documentElement.dataset.haderEngine === "django";
const legacyConfig = independent ? undefined : HADER_SUPABASE_CONFIG;
const nativeHome = independent || legacyConfig?.nativeHome === true
  ? new HaderNativeHome("home_service_provider") : undefined;
const db = legacyConfig && !nativeHome
  ? supabase.createClient(legacyConfig.url, legacyConfig.publishableKey) : undefined;
const el = <K extends keyof PageElements>(id: K) => document.getElementById(id);
const say = (t: string) => (el("notice").textContent = t);
let provider: { kind: string } | null = null;
const labels: Record<string, string> = {
  pending: "جديد",
  accepted: "تم قبول الطلب",
  rejected: "مرفوض",
  quoted: "بانتظار قبول المراجع",
  confirmed: "مؤكد",
  en_route: "في الطريق",
  arrived: "وصل",
  completed: "مكتمل",
  results_ready: "النتائج جاهزة",
  cancelled: "ملغي",
};
async function action(
  id: string,
  status: string,
  price: number | null = null,
  time: string | null = null,
  day: string | null = null,
) {
  let scheduledTime = time;
  if (time && day)
    scheduledTime = new Date(day + "T" + time + ":00+03:00").toISOString();
  if (nativeHome) {
    try {
      await nativeHome.verify();
      await nativeHome.transport.request(nativeHome.path(id),"PATCH",{status,
        ...(price !== null ? {quoted_price:price} : {}),
        ...(scheduledTime ? {arrival:scheduledTime} : {})});
      await load();
      say("تم تحديث الطلب");
    } catch { say("تعذر تحديث الطلب."); }
    return;
  }
  if (!db) return;
  const { error } = await haderServiceRpc(db, "home_service_progress", {
    p_request: id,
    p_status: status,
    p_price: price,
    p_time: scheduledTime,
  });
  say(error ? error.message : "تم تحديث الطلب");
  await load();
}
async function documents(
  container: HTMLElement,
  id: string,
  folder: "result" | "prescription",
  upload: boolean,
  publish = false,
) {
  if (nativeHome) return nativeHome.docs(container,id,folder,upload,publish,load,say);
  if (!db) return;
  return renderLegacyHomeDocuments(
    db, container, id, folder, upload, publish, load, say,
    () => haderServiceRpc(db, "home_service_publish_results", { p_request: id }),
  );
}async function load() {
  if (!provider) return;
  let requests: HomeVisit[];
  try {
    if (nativeHome) {
      await nativeHome.verify();
      const rows = await nativeHome.list<NativeHomeRow>("/v2/home/requests");
      requests = rows.map(r => ({
        id:String(r.id), description:r.description, status:r.status, patient_name:r.patient_name,
        patient_phone:r.contact_phone, visit_address:r.address,
        latitude:r.latitude === null ? null : Number(r.latitude),
        longitude:r.longitude === null ? null : Number(r.longitude),
        quoted_price:r.quoted_price,
        arrival_time:r.arrival ? new Date(r.arrival).toLocaleTimeString("en-GB",{timeZone:"Asia/Baghdad",hour:"2-digit",minute:"2-digit"}) : null,
        arrival_date:r.arrival ? new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Baghdad",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(r.arrival)) : null
      }));
      await nativeHome.verify();
    } else {
      if (!db) return;
      const result = await haderServiceRpc(db,"home_service_provider_requests_v2");
      if (result.error) throw result.error;
      requests = result.data || [];
    }
  } catch (error) {
    el("requests").replaceChildren();
    say(nativeHome ? "تعذر تحميل الطلبات." : portalErrorMessage(error) || "تعذر تحميل الطلبات.");
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const r of requests || []) {
    const card = document.createElement("article");
    const summary = document.createElement("p");
    summary.textContent =
      r.description + " — " + (labels[r.status] || r.status);
    card.append(summary);

    const contact = document.createElement("div");
    contact.className = "request-contact";
    const patient = document.createElement("p");
    const patientLabel = document.createElement("strong");
    patientLabel.textContent = "اسم المراجع: ";
    patient.append(
      patientLabel,
      document.createTextNode(r.patient_name || "غير مسجل"),
    );
    contact.append(patient);

    const phone = document.createElement("p");
    const phoneLabel = document.createElement("strong");
    phoneLabel.textContent = "رقم المراجع: ";
    phone.append(phoneLabel);
    const phoneNumber = String(r.patient_phone || "").trim();
    if (phoneNumber) {
      const link = document.createElement("a");
      link.href = "tel:" + phoneNumber.replace(/[^0-9+]/g, "");
      link.textContent = phoneNumber;
      phone.append(link);
    } else {
      phone.append(document.createTextNode("لم يُسجّل رقم تواصل"));
    }
    contact.append(phone);

    const visit = document.createElement("p");
    const visitLabel = document.createElement("strong");
    visitLabel.textContent = "موقع الزيارة: ";
    visit.append(visitLabel);
    if (r.visit_address) {
      visit.append(document.createTextNode(r.visit_address));
    } else if (r.latitude !== null && r.longitude !== null) {
      visit.append(document.createTextNode("الموقع محدد على الخريطة"));
    } else {
      visit.append(document.createTextNode("لم يُسجّل عنوان نصي"));
    }
    contact.append(visit);

    if (r.latitude !== null && r.longitude !== null) {
      const map = document.createElement("a");
      map.textContent = "فتح موقع الزيارة على الخريطة";
      map.href =
        "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(r.latitude + "," + r.longitude);
      map.target = "_blank";
      map.rel = "noopener noreferrer";
      contact.append(map);
    } else if (r.visit_address) {
      const map = document.createElement("a");
      map.textContent = "البحث عن العنوان على الخريطة";
      map.href =
        "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(r.visit_address);
      map.target = "_blank";
      map.rel = "noopener noreferrer";
      contact.append(map);
    }
    card.append(contact);

    if (nativeHome && r.quoted_price === null && r.arrival_time) {
      const appointment = document.createElement("p");
      appointment.textContent =
        "موعد الزيارة: " + (r.arrival_date ?? "") +
        " — " + String(r.arrival_time).slice(0, 5);
      card.append(appointment);
    }

    if (r.quoted_price !== null) {
      const offer = document.createElement("p");
      const time = r.arrival_time ? String(r.arrival_time).slice(0, 5) : "";
      const day =
        r.arrival_date === baghdadDateOffset(0)
          ? "اليوم"
          : r.arrival_date === baghdadDateOffset(1)
            ? "غداً"
            : "";
      offer.textContent =
        Number(r.quoted_price).toLocaleString("ar-IQ") +
        " د.ع" +
        (time ? " — الوصول " + day + " الساعة " + time : "");
      card.append(offer);
    }

    if (nativeHome && r.status === "pending") {
      const form = document.createElement("form");

      const dayLabel = document.createElement("label");
      dayLabel.textContent = "تاريخ الزيارة";

      const day = document.createElement("input");
      day.type = "date";
      day.min = baghdadDateOffset(0);
      day.required = true;
      day.setAttribute("aria-label", "تاريخ الزيارة");

      const timeLabel = document.createElement("label");
      timeLabel.textContent = "وقت الزيارة بتوقيت بغداد";

      const time = document.createElement("input");
      time.type = "time";
      time.required = true;
      time.setAttribute("aria-label", "وقت الزيارة");

      const accept = document.createElement("button");
      accept.type = "submit";
      accept.textContent = "قبول الطلب";

      const reject = document.createElement("button");
      reject.type = "button";
      reject.textContent = "رفض الطلب";

      form.append(dayLabel, day, timeLabel, time, accept, reject);

      form.onsubmit = async event => {
        event.preventDefault();

        const arrival = Date.parse(day.value + "T" + time.value + ":00+03:00");

        if (!Number.isFinite(arrival) || arrival <= Date.now()) {
          say("اختر موعد زيارة في المستقبل.");
          return;
        }

        accept.disabled = true;
        reject.disabled = true;

        try {
          await action(r.id, "accepted", null, time.value, day.value);
        } finally {
          accept.disabled = false;
          reject.disabled = false;
        }
      };

      reject.onclick = async () => {
        if (!confirm("هل تريد رفض هذا الطلب؟")) return;

        accept.disabled = true;
        reject.disabled = true;

        try {
          await action(r.id, "rejected");
        } finally {
          accept.disabled = false;
          reject.disabled = false;
        }
      };

      card.append(form);
    }

    if (!nativeHome && r.status === "pending") {
      const form = document.createElement("form");
      const price = document.createElement("input");
      price.type = "number";
      price.min = "0";
      price.step = "1";
      price.required = true;
      price.setAttribute("aria-label", "السعر بالدينار");
      price.placeholder = "السعر بالدينار";

      const day = document.createElement("select");
      day.setAttribute("aria-label", "يوم الوصول");
      day.append(
        new Option("اليوم", baghdadDateOffset(0)),
        new Option("غداً", baghdadDateOffset(1)),
      );
      const time = document.createElement("input");
      time.type = "time";
      time.required = true;
      time.setAttribute("aria-label", "وقت الوصول");

      const dayLabel = document.createElement("label");
      dayLabel.className = "arrival-time-label";
      dayLabel.textContent = "يوم الوصول";
      const timeLabel = document.createElement("label");
      timeLabel.className = "arrival-time-label";
      timeLabel.textContent = "ساعة الوصول";
      form.append(price, dayLabel, day, timeLabel, time);

      const send = document.createElement("button");
      send.textContent = "إرسال العرض";
      form.append(send);
      form.onsubmit = async (event) => {
        event.preventDefault();
        send.disabled = true;
        try {
          await action(
            r.id,
            "quoted",
            Number(price.value),
            time.value,
            day.value,
          );
        } finally {
          send.disabled = false;
        }
      };
      card.append(form);
    }

    const next = (
      {
        accepted: ["en_route", "الانطلاق"],
        confirmed: ["en_route", "الانطلاق"],
        en_route: ["arrived", "تم الوصول"],
        arrived: ["completed", "إكمال الزيارة"],
      } as Record<string, [string, string]>
    )[r.status];
    if (next) {
      const button = document.createElement("button");
      button.textContent = next[1];
      button.onclick = async () => {
        button.disabled = true;
        try {
          await action(r.id, next[0]);
        } finally {
          button.disabled = false;
        }
      };
      card.append(button);
    }

    await documents(card, r.id, "prescription", false);
    if (
      provider.kind === "laboratory" &&
      ["completed", "results_ready"].includes(r.status)
    )
      await documents(
        card,
        r.id,
        "result",
        r.status === "completed",
        r.status === "completed",
      );

    fragment.append(card);
  }
  try {
    if (nativeHome) await nativeHome.verify();
    el("requests").replaceChildren(fragment);
  } catch {
    el("requests").replaceChildren();
    say("انتهت جلسة الدخول.");
  }
}
async function boot() {
  if (nativeHome) {
    try {
      const account = await nativeHome.bind();
      if (!account.provider) throw Error("Provider unavailable");
      provider = {kind:account.provider.kind === "lab" ? "laboratory" : "nurse"};
      el("login").hidden = true;
      el("dashboard").hidden = false;
      el("name").textContent = account.full_name;
      await load();
    } catch { say("الحساب غير معتمد كمقدم خدمة"); }
    return;
  }
  if (!db) return;
  const {
    data: { session },
  } = await db.auth.getSession();
  if (!session) return;
  const { data, error } = await db
    .from("home_service_providers")
    .select("id,kind,display_name,approved,subscription_expires_at")
    .eq("account_id", session.user.id)
    .maybeSingle();
  if (error || !data?.approved) {
    say("الحساب غير معتمد كمقدم خدمة");
    return;
  }
  provider = data;
  el("login").hidden = true;
  el("dashboard").hidden = false;
  el("name").textContent = data.display_name;
  if (
    !data.subscription_expires_at ||
    new Date(data.subscription_expires_at) <= new Date()
  )
    say("الاشتراك منتهٍ؛ يمكنك متابعة الطلبات السابقة وفق الصلاحيات");
  await load();
}
el("form").onsubmit = async (e) => {
  e.preventDefault();
  if (nativeHome) {
    try {
      await nativeHome.session();
      await nativeHome.transport.request("/v2/session","POST",{identifier:el("email").value.trim().toLowerCase(),password:el("password").value});
      el("password").value = "";
      await boot();
    } catch { say("تعذر تسجيل الدخول"); }
    return;
  }
  if (!db) return;
  const { error } = await db.auth.signInWithPassword({
    email: el("email").value,
    password: el("password").value,
  });
  if (error) say("تعذر تسجيل الدخول");
  else await boot();
};
el("refresh").onclick = load;
el("logout").onclick = async () => {
  el("requests").replaceChildren();
  if (nativeHome) await nativeHome.logout();
  else await db?.auth.signOut();
  location.reload();
};
boot().catch(() => say("تعذر تحميل بيانات الحساب. حاول مجدداً."));
