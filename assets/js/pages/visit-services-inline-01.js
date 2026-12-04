"use strict";
const independentVisit = document.documentElement.dataset.haderEngine === "django";
const native = independentVisit || HADER_SUPABASE_CONFIG.nativeVisitServices === true
    ? new HaderNativeTransport(location.origin) : undefined;
const db = native ? undefined : window.supabase.createClient(HADER_SUPABASE_CONFIG.url, HADER_SUPABASE_CONFIG.publishableKey);
const $ = (id) => document.getElementById(id), node = (tag, t) => {
    const e = document.createElement(tag);
    if (t !== undefined)
        e.textContent = t;
    return e;
};
const say = (t) => {
    $("notice").textContent = t;
};
const titles = {
    support_list: "الدعم الفني وطلباتي",
    support_create: "إرسال طلب دعم فني",
    queue_my: "دوري الإلكتروني",
    queue_bookings: "تسجيل حضور المراجعين",
    queue_provider: "إدارة الدور اليوم",
    nearby: "الأطباء والمراكز بالقرب مني",
    visit_reminders: "تذكير المواعيد",
    visit_notifications: "الإشعارات",
    geo_providers: "تحديد مواقع العيادات والمراكز",
};
const states = {
    waiting: "بانتظار الدور",
    called: "حان الدور",
    completed: "مكتمل",
    cancelled: "ملغى",
    open: "بانتظار الرد",
    answered: "تم الرد",
    closed: "مغلق",
    doctor: "طبيب",
    center: "مركز طبي",
    approved: "مؤكد",
    confirmed: "مؤكد",
};
const names = {
    title: "الإشعار",
    message: "التفاصيل",
    current_number: "الدور الحالي",
    subject: "عنوان الطلب",
    body: "التفاصيل",
    status: "الحالة",
    reply: "رد الإدارة",
    patient_name: "اسم المراجع",
    provider_name: "مقدم الخدمة",
    kind: "نوع الخدمة",
    state: "الحالة",
    ahead: "عدد المراجعين قبلك",
    queue_number: "رقم الدور",
    appointment_at: "موعد الحضور",
    service_date: "تاريخ الزيارة",
    distance_km: "المسافة الجوية (كم)",
    created_at: "تاريخ الطلب",
};
let role = "", selected = "", busy = false, userId = "";
function button(t, fn, primary = false) {
    const b = node("button", t);
    b.type = "button";
    if (primary)
        b.className = "primary";
    b.addEventListener("click", fn);
    return b;
}
function field(form, key, label, options = {}) {
    const l = node("label", label);
    l.htmlFor = "f-" + key + "-" + Math.random().toString(36).slice(2);
    const i = node(options.area ? "textarea" : "input");
    i.id = l.htmlFor;
    i.name = key;
    i.required = true;
    i.value = String(options.value ?? "");
    if (i instanceof HTMLTextAreaElement) {
        i.rows = 4;
        i.maxLength = 2000;
    }
    else {
        i.type = options.type ?? "text";
        if (options.type === "number")
            i.step = "any";
        else
            i.maxLength = options.max ?? 120;
    }
    form.append(l, i);
    return i;
}
function submit(form, t, fn) {
    const b = node("button", t);
    b.className = "primary";
    b.type = "submit";
    form.append(b);
    form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!busy)
            fn(new FormData(form));
    });
}
function format(k, v) {
    if (v === null || v === undefined)
        return "—";
    if (["appointment_at", "created_at"].includes(k)) {
        const dt = new Date(String(v));
        if (Number.isFinite(dt.valueOf()))
            return new Intl.DateTimeFormat("ar-IQ", {
                timeZone: "Asia/Baghdad",
                dateStyle: "medium",
                timeStyle: "short",
            }).format(dt);
    }
    return states[String(v)] ?? String(v);
}
async function nativeSessionIdentity() {
    if (!native)
        throw Error("Native session unavailable");
    const session = await native.request("/v2/session");
    return session;
}
function visitNumericId(value) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
        throw Error("Invalid native ID");
    return String(value);
}
function visitUuid(value) {
    if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
        throw Error("Invalid native UUID");
    return value;
}
async function nativeVisitAction(action, data) {
    if (!native || !userId || (await nativeSessionIdentity()).account?.id !== userId)
        throw Error("Session changed");
    const api = native;
    async function list(route) {
        const rows = [];
        let next = route;
        const seen = new Set();
        while (next) {
            if (seen.has(next) || seen.size >= 20)
                throw Error("Pagination limit");
            seen.add(next);
            const page = await api.request(next);
            rows.push(...page.results);
            next = page.next;
        }
        return rows;
    }
    switch (action) {
        case "support_list":
            return (await list("/v2/support")).map(r => ({ ...r, status: r.reply ? "answered" : "open" }));
        case "support_create":
            await api.request("/v2/support", "POST", { subject: data.subject, body: data.body });
            return null;
        case "support_reply":
            await api.request("/v2/support/" + visitNumericId(data.id), "PATCH", { body: data.reply });
            return null;
        case "visit_notifications":
            return (await list("/v2/notifications")).map(r => ({ ...r, message: r.body ?? null, body: null }));
        case "queue_my":
        case "queue_provider":
            return (await list("/v2/queue")).map(r => ({ ...r, queue_number: r.number ?? null, state: r.status ?? null, status: null, service_date: r.day ?? null }));
        case "queue_bookings": {
            const [bookings, queue] = await Promise.all([list("/v2/bookings"), list("/v2/queue")]);
            const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baghdad", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
            return bookings.filter(r => r.status === "confirmed" && r.requested_date === today &&
                !queue.some(q => q.appointment_id === r.id)).map(r => ({ ...r, service_date: r.requested_date ?? null }));
        }
        case "queue_checkin":
            await api.request("/v2/queue/checkin/" + visitUuid(data.booking_id), "POST");
            return null;
        case "queue_update":
            await api.request("/v2/queue/" + visitNumericId(data.id), "PATCH", { status: data.state });
            return null;
        case "nearby":
            return (await api.request("/v2/providers/nearby", "POST", { latitude: data.latitude, longitude: data.longitude }))
                .map(r => ({ ...r, provider_name: r.account__full_name ?? null, kind: r.account__role === "medical_center" ? "center" : "doctor" }));
        case "visit_reminders":
            return (await api.request("/v2/bookings/reminders"))
                .map(r => ({ ...r, provider_name: r.clinic__doctor__full_name ?? null }));
        case "geo_providers":
            return (await api.request("/v2/admin/locations"))
                .map(r => ({ ...r, provider_id: r.id ?? null, provider_name: r.full_name ?? null, kind: r.role === "medical_center" ? "center" : "doctor",
                latitude: r.providerlocation__latitude ?? null, longitude: r.providerlocation__longitude ?? null }));
        case "geo_set":
            await api.request("/v2/admin/locations/" + visitUuid(data.provider_id), "PUT", { latitude: data.latitude, longitude: data.longitude });
            return null;
        default:
            throw Error("Unsupported native visit action");
    }
}
async function callVisit(action, data) {
    if (native) {
        const rows = await nativeVisitAction(action, data);
        if ((await nativeSessionIdentity()).account?.id !== userId) {
            $("results").replaceChildren();
            location.reload();
            throw Error("Session changed");
        }
        return { data: rows, error: null };
    }
    if (!db)
        throw Error("Legacy session unavailable");
    return haderServiceRpc(db, "patient_visit_action", { p_action: action, p_data: data });
}
async function run(action, data = {}, next = action) {
    if (busy)
        return;
    busy = true;
    document.querySelectorAll("button").forEach((b) => (b.disabled = true));
    say("جارٍ التنفيذ…");
    try {
        const r = await callVisit(action, data);
        if (r.error)
            throw r.error;
        let rows = r.data;
        if (next !== action) {
            const rr = await callVisit(next, {});
            if (rr.error) {
                say("تم تنفيذ الطلب. حدّث القائمة لعرض النتائج.");
                return;
            }
            rows = rr.data;
            selected = next;
            setup(next);
        }
        render(rows);
        say("تم التحديث.");
    }
    catch (e) {
        say(typeof e === "object" && e !== null && "code" in e && e.code === "42501"
            ? "الخدمة غير متاحة لهذا الحساب أو انتهت جلسة الدخول."
            : typeof e === "object" &&
                e !== null &&
                "code" in e &&
                e.code === "22023"
                ? "تعذر التنفيذ. تحقق من البيانات وانتظر قبل المحاولة مرة أخرى."
                : "تعذر الاتصال بالخدمة. حاول مجدداً.");
    }
    finally {
        busy = false;
        document.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
}
function setup(a) {
    selected = a;
    $("panel").hidden = false;
    $("heading").textContent = titles[a] ?? a;
    $("form").replaceChildren();
    $("results").replaceChildren();
    say("");
    const f = $("form");
    $("description").textContent =
        a === "nearby"
            ? "نستخدم موقعك فقط لهذا البحث. المسافة جوية تقريبية، وتظهر فقط العيادات التي سجلت الإدارة مواقعها."
            : a === "visit_reminders"
                ? "المواعيد المؤكدة خلال 24 ساعة. التذكير داخل المنصة، وليس رسالة واتساب أو إشعار هاتف خارجي."
                : a === "support_create"
                    ? "لا تكتب معلومات طبية أو كلمات مرور في تذكرة الدعم."
                    : a === "queue_my"
                        ? "يُصدر رقم الدور عند تسجيل حضورك من الطبيب أو المركز."
                        : a === "geo_providers"
                            ? "أدخل إحداثيات موقع العيادة الحقيقي بعد التحقق منه."
                            : "";
    if (a === "support_create") {
        field(f, "subject", "عنوان المشكلة");
        field(f, "body", "تفاصيل المشكلة", { area: true });
        submit(f, "إرسال طلب الدعم", (d) => run("support_create", { subject: d.get("subject"), body: d.get("body") }, "support_list"));
    }
    else if (a === "nearby") {
        f.append(button("استخدام موقعي والبحث", () => {
            if (!navigator.geolocation) {
                say("تحديد الموقع غير متاح.");
                return;
            }
            say("يرجى السماح باستخدام الموقع.");
            navigator.geolocation.getCurrentPosition((p) => run("nearby", {
                latitude: p.coords.latitude,
                longitude: p.coords.longitude,
            }), () => say("تعذر تحديد الموقع. تحقق من الأذونات."), { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
        }, true));
    }
    else
        f.append(button("تحديث القائمة", () => run(a)));
}
function choose(a) {
    if (busy)
        return;
    setup(a);
    if (!["support_create", "nearby"].includes(a))
        run(a);
}
function render(rows) {
    const box = $("results");
    box.replaceChildren();
    if (!Array.isArray(rows)) {
        box.append(node("p", "تم تنفيذ الطلب."));
        return;
    }
    if (!rows.length) {
        box.append(node("p", selected === "nearby"
            ? "لا توجد مواقع عيادات مسجلة بالقرب منك حالياً."
            : "لا توجد نتائج حالياً."));
        return;
    }
    for (const r of rows) {
        const card = node("div");
        card.className = "item";
        if (r.queue_number) {
            const n = node("p", "رقم الدور: " + r.queue_number);
            n.className = "num";
            card.append(n);
        }
        for (const [k, v] of Object.entries(r)) {
            if (!names[k] || k === "queue_number")
                continue;
            card.append(node("p", names[k] + ": " + format(k, v)));
        }
        if (selected === "support_list" &&
            role === "admin" &&
            r.status === "open") {
            const form = node("form");
            field(form, "reply", "رد الإدارة", { area: true });
            submit(form, "إرسال الرد", (d) => run("support_reply", { id: r.id, reply: d.get("reply") }, "support_list"));
            card.append(form);
        }
        if (selected === "queue_bookings")
            card.append(button("تسجيل الحضور وإصدار الدور", () => run("queue_checkin", {
                booking_id: r.id,
                kind: role === "doctor" ? "doctor" : "center",
            }, "queue_provider"), true));
        if (selected === "queue_provider" &&
            ["waiting", "called"].includes(String(r.state))) {
            card.append(button(r.state === "waiting" ? "نداء المراجع" : "إنهاء الدور", () => run("queue_update", {
                id: r.id,
                state: r.state === "waiting" ? "called" : "completed",
            }, "queue_provider"), true), button("إلغاء الدور", () => {
                if (confirm("إلغاء هذا الدور؟"))
                    run("queue_update", { id: r.id, state: "cancelled" }, "queue_provider");
            }));
        }
        if (selected === "geo_providers") {
            const form = node("form");
            field(form, "latitude", "خط العرض", {
                type: "number",
                value: r.latitude,
            });
            field(form, "longitude", "خط الطول", {
                type: "number",
                value: r.longitude,
            });
            submit(form, "حفظ موقع العيادة", (d) => run("geo_set", {
                kind: r.kind,
                provider_id: r.provider_id,
                latitude: Number(d.get("latitude")),
                longitude: Number(d.get("longitude")),
            }, "geo_providers"));
            card.append(form);
        }
        box.append(card);
    }
}
async function start() {
    try {
        if (native) {
            const session = await nativeSessionIdentity();
            if (!session.account || !session.role)
                throw Error();
            userId = session.account.id;
            role = session.role === "center_doctor" ? "doctor" : session.role === "home_service_provider" ? "home_provider" : session.role;
        }
        else {
            if (!db)
                throw Error();
            const { data, error } = await db.auth.getUser();
            if (error || !data.user)
                throw Error();
            userId = data.user.id;
            const r = await db
                .from("profiles")
                .select("role,approval_status")
                .eq("id", userId)
                .maybeSingle();
            if (r.error || r.data?.approval_status !== "approved")
                throw Error();
            role = r.data.role;
        }
        const links = {
            patient: "patients.html",
            doctor: "doctor.html",
            medical_center: "medical-center.html",
            admin: "admin.html",
            representative: "representatives.html",
            home_provider: "home-provider.html",
        };
        $("back").href = independentVisit ? "/" : links[role] ?? "index.html";
        $("account").textContent = "اختر الخدمة المطلوبة.";
        const actions = ["support_list", "support_create", "visit_notifications"];
        if (role === "patient")
            actions.push("queue_my", "nearby", "visit_reminders");
        if (["doctor", "medical_center"].includes(role))
            actions.push("queue_bookings", "queue_provider");
        if (role === "admin")
            actions.push("geo_providers");
        for (const a of actions)
            $("menu").append(button(titles[a] ?? a, () => choose(a)));
    }
    catch {
        $("account").textContent = "يرجى تسجيل الدخول إلى بوابتك بحساب فعال أولاً.";
    }
}
db?.auth.onAuthStateChange((event, session) => {
    if (userId && (!session || session.user.id !== userId)) {
        location.reload();
    }
});
start();
