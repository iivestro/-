"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
const independentHomeAdmin = document.documentElement.dataset.haderEngine === "django";
const nativeAdmin = independentHomeAdmin || HADER_SUPABASE_CONFIG.nativeHomeAdmin ? new HaderNativeTransport(location.origin) : undefined;
const db = nativeAdmin ? undefined : supabase.createClient(HADER_SUPABASE_CONFIG.url, HADER_SUPABASE_CONFIG.publishableKey);
const el = (id) => document.getElementById(id);
const say = (t) => (el("notice").textContent = t);
const providerRoute = "/v2/admin/home/providers";
async function providers() {
    if (nativeAdmin) {
        const result = [];
        let next = providerRoute;
        while (next) {
            const page = await nativeAdmin.request(next);
            result.push(...page.results.map(row => ({ ...row, id: row.account_id })));
            next = page.next;
        }
        return result.sort((a, b) => a.display_name.localeCompare(b.display_name, "ar"));
    }
    if (!db)
        throw Error("انتهت الجلسة.");
    const { data: providers, error } = await db
        .from("home_service_providers")
        .select("id,kind,display_name,governorate,phone,approved,subscription_started_at,subscription_expires_at")
        .order("display_name");
    if (error)
        throw error;
    return providers ?? [];
}
async function load() {
    const rows = await providers();
    el("providers").replaceChildren();
    for (const p of rows) {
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
            try {
                if (nativeAdmin)
                    await nativeAdmin.request(providerRoute + "/" + p.id, "PATCH", { approved: c.checked });
                else if (db) {
                    const { error } = await db
                        .from("home_service_providers")
                        .update({ approved: c.checked })
                        .eq("id", p.id);
                    if (error)
                        throw error;
                }
                p.approved = c.checked;
                say("تم حفظ حالة الاعتماد");
            }
            catch (error) {
                c.checked = p.approved;
                say(portalErrorMessage(error));
            }
            finally {
                b.disabled = false;
            }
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
                if (nativeAdmin)
                    await nativeAdmin.request(providerRoute + "/" + p.id + "/renew", "POST");
                else if (db) {
                    const { error } = await haderServiceRpc(db, "home_service_renew", {
                        p_provider: p.id,
                        p_special_fee: null,
                        p_trial: false,
                    });
                    if (error)
                        throw error;
                }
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
        const body = {
            display_name: el("name").value.trim(), phone: el("phone").value.trim(),
            email: el("providerEmail").value.trim(), password: el("providerPassword").value,
            governorate: el("governorate").value.trim(), kind: el("kind").value,
        };
        if (nativeAdmin) {
            await nativeAdmin.request(providerRoute, "POST", body);
            say("تم إنشاء الحساب وإرساله للمراجعة.");
        }
        else if (db) {
            const { data, error } = await db.functions.invoke("admin-add-home-service-provider", { body });
            if (error) {
                let detail = "";
                try {
                    detail = (await error.context?.json())?.error || "";
                }
                catch { }
                throw Error(detail || "تعذر إنشاء الحساب.");
            }
            say(data?.message || "تم إنشاء الحساب وإرساله للمراجعة.");
        }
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
    const authorized = nativeAdmin
        ? (await nativeAdmin.request("/v2/session")).role === "admin"
        : db && (await db.rpc("is_admin")).data === true;
    if (!authorized) {
        say("سجل الدخول من لوحة المدير أولاً");
        return;
    }
    el("panel").hidden = false;
    await load();
})().catch(error => say(portalErrorMessage(error)));
