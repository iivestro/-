"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
const db = supabase.createClient(HADER_SUPABASE_CONFIG.url, HADER_SUPABASE_CONFIG.publishableKey);
const el = (id) => document.getElementById(id);
const say = (t) => (el("notice").textContent = t);
async function load() {
    const { data: providers, error } = await db
        .from("home_service_providers")
        .select("id,kind,display_name,governorate,phone,approved,subscription_started_at,subscription_expires_at")
        .order("display_name");
    if (error) {
        say(error.message);
        return;
    }
    el("providers").replaceChildren();
    for (const p of providers || []) {
        const f = document.createElement("form");
        const h = document.createElement("h3");
        h.textContent =
            p.display_name + " — " + p.governorate + (p.phone ? " — " + p.phone : "");
        const a = document.createElement("label");
        const c = document.createElement("input");
        c.type = "checkbox";
        c.checked = p.approved;
        c.style.width = "auto";
        a.append(c, document.createTextNode(" معتمد بعد التحقق من الترخيص"));
        const b = document.createElement("button");
        b.type = "submit";
        b.textContent = "حفظ حالة الاعتماد";
        f.append(h, a, b);
        f.onsubmit = async (e) => {
            e.preventDefault();
            b.disabled = true;
            const { error } = await db
                .from("home_service_providers")
                .update({ approved: c.checked })
                .eq("id", p.id);
            say(error ? error.message : "تم حفظ حالة الاعتماد");
            b.disabled = false;
        };
        const renewal = document.createElement("div");
        const info = document.createElement("p");
        const started = p.subscription_started_at
            ? new Date(p.subscription_started_at)
            : null;
        const expiry = p.subscription_expires_at
            ? new Date(p.subscription_expires_at)
            : null;
        const dateOptions = {
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "Asia/Baghdad",
        };
        const dateText = (value) => value && !Number.isNaN(value.getTime())
            ? value.toLocaleDateString("ar-IQ", dateOptions)
            : "غير محدد";
        info.textContent =
            "تاريخ الاشتراك: " +
                dateText(started) +
                " — تاريخ انتهاء الاشتراك: " +
                dateText(expiry);
        const renew = document.createElement("button");
        renew.type = "button";
        renew.textContent = "تجديد الاشتراك";
        renew.onclick = async () => {
            if (!confirm("تأكيد تجديد اشتراك " + p.display_name + " لمدة 30 يوماً؟"))
                return;
            renew.disabled = true;
            try {
                const { error } = await haderServiceRpc(db, "home_service_renew", {
                    p_provider: p.id,
                    p_special_fee: null,
                    p_trial: false,
                });
                if (error)
                    throw error;
                say("تم تجديد الاشتراك لمدة 30 يوماً.");
                await load();
            }
            catch (error) {
                say(portalErrorMessage(error) || "تعذر تحديث الاشتراك.");
                renew.disabled = false;
            }
        };
        renewal.append(info, renew);
        f.append(renewal);
        el("providers").append(f);
    }
}
el("add").onsubmit = async (e) => {
    e.preventDefault();
    const form = el("add");
    const button = form.querySelector('button[type="submit"]');
    if (!button)
        return;
    button.disabled = true;
    button.textContent = "جارٍ إنشاء الحساب...";
    try {
        const { data, error } = await db.functions.invoke("admin-add-home-service-provider", {
            body: {
                display_name: el("name").value.trim(),
                phone: el("phone").value.trim(),
                email: el("providerEmail").value.trim(),
                password: el("providerPassword").value,
                governorate: el("governorate").value.trim(),
                kind: el("kind").value,
            },
        });
        if (error) {
            let detail = "";
            try {
                detail = (await error.context?.json())?.error || "";
            }
            catch { }
            throw new Error(detail || "تعذر إنشاء الحساب.");
        }
        say(data?.message || "تم إنشاء الحساب وإرساله للمراجعة.");
        form.reset();
        await load();
    }
    catch (error) {
        say(portalErrorMessage(error) || "تعذر إنشاء الحساب.");
    }
    finally {
        button.disabled = false;
        button.textContent = "إنشاء حساب مقدم الخدمة";
    }
};
(async () => {
    const { data, error } = await db.rpc("is_admin");
    if (error || data !== true) {
        say("سجل الدخول من لوحة المدير أولاً");
        return;
    }
    el("panel").hidden = false;
    await load();
})();
