"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const KEY = HADER_SUPABASE_CONFIG.publishableKey;
const nativeRep = HADER_SUPABASE_CONFIG.nativeRepresentative === true
    ? new HaderNativeTransport(location.origin) : undefined;
const db = nativeRep ? undefined : window.supabase.createClient(SUPABASE_URL, KEY);
let nativeAdminId = "";
let reps = [];
const $ = (id) => document.getElementById(id);
function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[c] ?? c);
}
function label(s) {
    return ({
        pending: "بانتظار الموافقة",
        pending_email: "بانتظار تأكيد البريد",
        approved: "معتمد",
        rejected: "مرفوض",
        suspended: "موقوف",
    }[s] || s);
}
async function isAdmin(user) {
    if (!db)
        return false;
    const { data, error } = await db
        .from("profiles")
        .select("role,approval_status")
        .eq("id", user.id)
        .single();
    return (!error && data?.role === "admin" && data?.approval_status === "approved");
}
async function login() {
    $("loginError").textContent = "";
    $("loginBtn").disabled = true;
    try {
        if (nativeRep) {
            await nativeRep.request("/v2/session");
            await nativeRep.request("/v2/session", "POST", { identifier: $("email").value.trim().toLowerCase(), password: $("password").value });
            $("password").value = "";
            await nativeAdmin();
            await openPanel();
            return;
        }
        if (!db)
            throw Error();
        const { data, error } = await db.auth.signInWithPassword({
            email: $("email").value.trim(),
            password: $("password").value,
        });
        if (error)
            throw error;
        if (!(await isAdmin(data.user))) {
            await db.auth.signOut();
            throw new Error("هذا الحساب لا يملك صلاحية المدير.");
        }
        await openPanel();
    }
    catch (e) {
        $("loginError").textContent = portalErrorMessage(e);
    }
    finally {
        $("loginBtn").disabled = false;
    }
}
async function openPanel() {
    $("loginBox").classList.add("hidden");
    $("panel").classList.remove("hidden");
    await loadRepresentatives();
}
async function nativeAdmin() {
    if (!nativeRep)
        throw Error("Native session unavailable");
    const session = await nativeRep.request("/v2/session");
    if (session.role !== "admin" || !session.account?.id ||
        (nativeAdminId && session.account.id !== nativeAdminId))
        throw Error("صلاحية المدير مطلوبة.");
    nativeAdminId = session.account.id;
}
async function loadRepresentatives() {
    if (nativeRep) {
        try {
            await nativeAdmin();
            const rows = [];
            const seen = new Set();
            let next = "/v2/admin/representatives";
            while (next) {
                if (seen.has(next) || seen.size >= 20)
                    throw Error("Pagination limit");
                seen.add(next);
                const result = await nativeRep.request(next);
                rows.push(...result.results.map(r => ({ ...r, profiles: { full_name: r.full_name, governorate: r.governorate } })));
                next = result.next;
            }
            await nativeAdmin();
            reps = rows;
            $("error").textContent = "";
            render();
        }
        catch (error) {
            reps = [];
            $("list").replaceChildren();
            $("error").textContent = portalErrorMessage(error) || "تعذر تحميل القائمة.";
        }
        return;
    }
    if (!db)
        return;
    $("error").textContent = "";
    $("list").innerHTML = "<p>جارٍ تحميل المندوبين...</p>";
    const { data, error } = await db
        .from("rep_accounts")
        .select("profile_id,employer_type,employer_name,status,created_at,profiles!rep_accounts_profile_id_fkey(full_name,governorate,approval_status)")
        .order("created_at", { ascending: false })
        .overrideTypes();
    if (error) {
        $("list").innerHTML = "";
        $("error").textContent = "تعذر تحميل القائمة: " + error.message;
        return;
    }
    reps = data || [];
    const ids = reps.map((r) => r.profile_id);
    if (ids.length) {
        const result = await haderServiceRpc(db, "admin_get_profile_phones", {
            p_profile_ids: ids,
        });
        if (result.error) {
            $("error").textContent =
                "تم تحميل المندوبين، لكن تعذر تحميل أرقام الهواتف: " +
                    result.error.message;
        }
        else {
            const map = new Map((result.data || []).map((x) => [x.profile_id, x.phone]));
            reps = reps.map((r) => ({
                ...r,
                phone: map.get(r.profile_id) || "غير مسجل",
            }));
        }
    }
    render();
}
function render() {
    const term = $("search").value.trim().toLowerCase();
    const rows = reps.filter((r) => {
        const p = r.profiles;
        return [p?.full_name, r.employer_name, p?.governorate, r.phone].some((x) => String(x || "")
            .toLowerCase()
            .includes(term));
    });
    if (!rows.length) {
        $("list").innerHTML = "<div class='rep'>لا توجد حسابات مطابقة.</div>";
        return;
    }
    $("list").innerHTML = rows
        .map((r) => {
        const p = r.profiles;
        const status = r.status || "pending";
        const kind = r.employer_type === "company" ? "شركة" : "مكتب علمي";
        let actions = "";
        if (status === "pending_email") {
            actions = "";
        }
        else if (status === "pending") {
            actions = `<button onclick="changeStatus('${r.profile_id}','approved',this)">قبول المندوب</button>
   <button class="reject" onclick="changeStatus('${r.profile_id}','rejected',this)">رفض الحساب</button>`;
        }
        else if (status === "approved") {
            actions = `<button class="suspend" onclick="changeStatus('${r.profile_id}','suspended',this)">تعليق الحساب</button>`;
        }
        else {
            actions = `<button onclick="changeStatus('${r.profile_id}','approved',this)">إعادة تفعيل الحساب</button>
   <button class="reject" onclick="changeStatus('${r.profile_id}','rejected',this)">رفض الحساب</button>`;
        }
        const date = r.created_at
            ? new Date(r.created_at).toLocaleDateString("ar-IQ")
            : "—";
        return `<article class="rep">
   <h3>${esc(p?.full_name || "مندوب بدون اسم")}</h3>
   <div class="meta">
    <div>الهاتف: ${esc(r.phone || "غير مسجل")}</div>
    <div>المحافظة: ${esc(p?.governorate || "غير محددة")}</div>
    <div>جهة العمل: ${esc(kind)} — ${esc(r.employer_name)}</div>
    <div>تاريخ التسجيل: ${esc(date)}</div>
    <div>الحالة: <span class="status ${esc(status)}">${esc(label(status))}</span></div>
   </div>
   <div class="actions">${actions}</div>
  </article>`;
    })
        .join("");
}
async function changeStatus(id, status, button) {
    const prompts = {
        approved: "هل تريد اعتماد هذا المندوب والسماح له باستخدام بوابة المندوبين؟",
        rejected: "هل تريد رفض حساب هذا المندوب؟",
        suspended: "هل تريد تعليق حساب هذا المندوب؟",
    };
    if (!confirm(prompts[status]))
        return;
    button.disabled = true;
    $("message").textContent = "جارٍ تحديث حالة المندوب...";
    $("error").textContent = "";
    try {
        if (nativeRep) {
            if (!/^[0-9a-f-]{36}$/i.test(id))
                throw Error("Invalid account");
            await nativeAdmin();
            await nativeRep.request("/v2/admin/representatives/" + id + "/status", "PUT", { status });
            $("message").textContent = "تم تحديث حالة المندوب بنجاح.";
            await loadRepresentatives();
            return;
        }
        if (!db)
            throw Error();
        const { data, error } = await haderServiceRpc(db, "admin_set_representative_status", {
            p_profile_id: id,
            p_status: status,
        });
        if (error)
            throw error;
        if (data !== true)
            throw new Error("لم يتم تأكيد تحديث الحالة.");
        $("message").textContent = "تم تحديث حالة المندوب بنجاح.";
        await loadRepresentatives();
    }
    catch (e) {
        $("message").textContent = "";
        $("error").textContent = "تعذر تحديث الحالة: " + portalErrorMessage(e);
        button.disabled = false;
    }
}
if (nativeRep)
    nativeAdmin().then(openPanel).catch(() => { });
else
    db?.auth.getSession().then(async ({ data }) => {
        const user = data.session?.user;
        if (user && (await isAdmin(user)))
            await openPanel();
    });
