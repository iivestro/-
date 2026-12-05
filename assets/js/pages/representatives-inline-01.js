"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
const independent = document.documentElement.dataset.haderEngine === "django";
const legacyConfig = independent ? undefined : HADER_SUPABASE_CONFIG;
const nativeRep = independent || legacyConfig?.nativeRepresentative === true
    ? new HaderNativeTransport(location.origin) : undefined;
const db = legacyConfig && !nativeRep
    ? window.supabase.createClient(legacyConfig.url, legacyConfig.publishableKey) : undefined;
let verification = null;
const el = (id) => document.getElementById(id);
function setMessage(text) {
    el("message").textContent = text;
}
function showTab(tab) {
    const isSignup = tab === "signup";
    el("signupPanel").classList.toggle("hidden", !isSignup);
    el("loginPanel").classList.toggle("hidden", isSignup);
    el("signupTab").classList.toggle("secondary", !isSignup);
    el("loginTab").classList.toggle("secondary", isSignup);
    setMessage("");
}
function setBusy(buttonId, busy, text = "") {
    const button = el(buttonId);
    button.disabled = busy;
    if (busy) {
        button.dataset.oldText = button.textContent;
        button.textContent = text;
    }
    else {
        button.textContent = button.dataset.oldText || button.textContent;
    }
}
function validIraqiPhone(phone) {
    return /^07[0-9]{9}$/.test(phone);
}
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[char] ?? char);
}
async function signup() {
    const full_name = el("fullName").value.trim().replace(/\s+/g, " ");
    const phone = el("phone").value.trim();
    const governorate = el("governorate").value;
    const employer_type = el("employerType").value;
    const employer_name = el("employerName").value.trim();
    const email = el("signupEmail").value.trim();
    const password = el("signupPassword").value;
    const words = full_name.split(" ").filter(Boolean);
    if (words.length < 3) {
        setMessage("يرجى إدخال الاسم الثلاثي كاملاً.");
        return;
    }
    if (!validIraqiPhone(phone)) {
        setMessage("رقم الهاتف يجب أن يتكون من 11 رقماً ويبدأ بـ 07.");
        return;
    }
    if (!governorate || !employer_type || employer_name.length < 2) {
        setMessage("أكمل المحافظة ونوع جهة العمل واسمها.");
        return;
    }
    if (!email || !el("signupEmail").checkValidity()) {
        setMessage("أدخل بريداً إلكترونياً صحيحاً.");
        return;
    }
    if (password.length < 8) {
        setMessage("كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.");
        return;
    }
    setBusy("signupButton", true, "جارٍ إرسال طلب التسجيل...");
    setMessage("يتم إنشاء الحساب...");
    try {
        if (nativeRep) {
            await nativeRep.request("/v2/session");
            await nativeRep.request("/v2/representatives/register", "POST", { full_name, phone, governorate, employer_type, employer_name, email, password });
            el("signupPassword").value = "";
            setMessage("إذا أمكن تسجيل الحساب، ستصلك رسالة تأكيد البريد. بعدها انتظر موافقة الإدارة.");
            return;
        }
        if (!db)
            throw Error();
        const { data, error } = await db.auth.signUp({
            email,
            password,
            options: {
                emailRedirectTo: "https://iivestro.github.io/-/",
                data: {
                    account_type: "representative",
                    full_name,
                    phone,
                    governorate,
                    employer_type,
                    employer_name,
                },
            },
        });
        if (error)
            throw error;
        if (data?.session) {
            await checkAccount();
        }
        else {
            setMessage("تم إرسال طلب إنشاء الحساب. إذا طُلب منك تأكيد البريد الإلكتروني، افتح رسالة التأكيد، ثم سجل الدخول. سيبقى الحساب بانتظار موافقة الإدارة.");
        }
    }
    catch (error) {
        if (nativeRep) {
            setMessage("تعذر إنشاء الحساب. تحقق من البيانات وحاول مجدداً.");
            return;
        }
        console.error("Representative signup error:", error);
        setMessage("تعذر إنشاء الحساب: " +
            (portalErrorMessage(error) || "حدث خطأ غير متوقع."));
    }
    finally {
        setBusy("signupButton", false);
    }
}
async function login() {
    const email = el("loginEmail").value.trim();
    const password = el("loginPassword").value;
    if (!email || !password) {
        setMessage("أدخل البريد الإلكتروني وكلمة المرور.");
        return;
    }
    setBusy("loginButton", true, "جارٍ تسجيل الدخول...");
    try {
        if (nativeRep) {
            await nativeRep.request("/v2/session");
            if (verification) {
                await nativeRep.request("/v2/representatives/verify", "POST", { ...verification, email, password });
                verification = null;
                el("loginPassword").value = "";
                setMessage("تم تأكيد البريد الإلكتروني. انتظر موافقة الإدارة قبل تسجيل الدخول.");
                return;
            }
            const session = await nativeRep.request("/v2/session", "POST", {
                identifier: email.toLowerCase(), password,
            });
            if (session.role !== "representative") {
                await nativeRep.request("/v2/session", "DELETE");
                setMessage("هذا الحساب غير معتمد كمندوب.");
                return;
            }
            el("loginPassword").value = "";
            await checkAccount();
            return;
        }
        if (!db)
            throw Error();
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error)
            throw error;
        await checkAccount();
    }
    catch (error) {
        if (nativeRep) {
            setMessage("تعذر تسجيل الدخول أو التأكيد. تحقق من بياناتك وحالة الموافقة.");
            return;
        }
        console.error("Representative login error:", error);
        setMessage("تعذر تسجيل الدخول: " +
            (portalErrorMessage(error) || "تحقق من بيانات الدخول."));
    }
    finally {
        setBusy("loginButton", false);
    }
}
async function checkAccount() {
    if (nativeRep) {
        const session = await nativeRep.request("/v2/session");
        if (!session.account)
            return;
        if (session.role !== "representative" || session.account.representative?.status !== "approved") {
            setMessage("هذا الحساب غير معتمد كمندوب.");
            return;
        }
        window.location.href = "representative.html";
        return;
    }
    if (!db)
        return;
    const { data: { user }, error: authError, } = await db.auth.getUser();
    if (authError || !user) {
        setMessage("تعذر التحقق من جلسة الدخول. حاول مجدداً.");
        return;
    }
    const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("id,full_name,role,approval_status")
        .eq("id", user.id)
        .maybeSingle();
    if (profileError) {
        setMessage("تعذر قراءة بيانات الحساب: " + profileError.message);
        return;
    }
    if (!profile) {
        setMessage("لم يتم العثور على ملف الحساب. يرجى مراجعة الإدارة.");
        return;
    }
    if (profile.role !== "representative") {
        await db.auth.signOut();
        setMessage("هذا الحساب ليس حساب مندوب. استخدم بوابة الحساب المناسبة.");
        return;
    }
    const { data: rep, error: repError } = await db
        .from("rep_accounts")
        .select("status,employer_type,employer_name")
        .eq("profile_id", user.id)
        .maybeSingle();
    if (repError) {
        setMessage("تعذر التحقق من بيانات المندوب: " + repError.message);
        return;
    }
    if (!rep) {
        showStatus("تعذر العثور على بيانات جهة العمل المرتبطة بحسابك. يرجى التواصل مع الإدارة.", "rejected");
        return;
    }
    if (profile.approval_status === "rejected" || rep.status === "rejected") {
        showStatus("تم رفض طلب إنشاء الحساب. يرجى التواصل مع إدارة حاضر لمعرفة التفاصيل.", "rejected");
        return;
    }
    if (profile.approval_status !== "approved" || rep.status !== "approved") {
        showStatus("مرحباً " +
            (profile.full_name || "بك") +
            "، طلبك قيد مراجعة الإدارة. ستتمكن من استخدام خدمات المندوبين بعد اعتماد الحساب.", "pending");
        return;
    }
    if (rep.status === "suspended") {
        showStatus("حسابك موقوف حالياً من الإدارة. يرجى التواصل مع الإدارة.", "rejected");
        return;
    }
    showStatus("تم اعتماد حسابك بنجاح. سيتم فتح لوحة المندوب عند اكتمال تجهيزها.", "approved");
    setTimeout(() => {
        window.location.href = "representative.html";
    }, 1800);
}
function showStatus(message, status) {
    el("authCard").classList.add("hidden");
    el("accountStatus").classList.remove("hidden");
    const box = document.createElement("div");
    box.className = "status-box";
    if (["pending", "approved", "rejected", "suspended"].includes(status))
        box.classList.add(status);
    box.textContent = String(message ?? "");
    el("statusContent").replaceChildren(box);
}
async function logout() {
    if (nativeRep) {
        await nativeRep.request("/v2/session");
        await nativeRep.request("/v2/session", "DELETE");
    }
    else
        await db?.auth.signOut();
    window.location.reload();
}
async function initialize() {
    if (nativeRep) {
        const params = new URLSearchParams(location.hash.slice(1));
        const account_id = params.get("verify_account"), token = params.get("verify_token");
        if (account_id && token) {
            history.replaceState(null, "", location.pathname + location.search);
            verification = { account_id, token };
            showTab("login");
            setMessage("أدخل بريد التسجيل وكلمة المرور ثم اضغط تسجيل الدخول لتأكيد البريد.");
            return;
        }
        try {
            await checkAccount();
        }
        catch {
            setMessage("تعذر التحقق من جلسة الدخول.");
        }
        return;
    }
    if (!db)
        return;
    const { data: { session }, error, } = await db.auth.getSession();
    if (error) {
        setMessage("تعذر التحقق من جلسة الدخول.");
        return;
    }
    if (session) {
        await checkAccount();
    }
}
initialize().catch(() => setMessage("تعذر التحقق من جلسة الدخول."));
