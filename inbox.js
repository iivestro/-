"use strict";
(() => {
    if (document.documentElement.dataset.haderEngine === "django" ||
        HADER_SUPABASE_CONFIG.nativeNotifications === true) {
        const el = (id) => document.getElementById(id);
        const transport = new HaderNativeTransport(location.origin);
        let owner = "";
        let epoch = 0;
        let next = null;
        const marker = "hader-native-push-owner";
        const devicePath = "/v2/notifications/devices";
        const phone = el("phone");
        let changingDevice = false;
        function pushSupported() {
            return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
        }
        function updatePhone(account) {
            phone.disabled = !account || !pushSupported() || changingDevice;
            phone.textContent = account && localStorage.getItem(marker) === account
                ? "إيقاف إشعارات هذا الهاتف" : "تفعيل إشعارات الهاتف";
        }
        phone.onclick = async () => {
            const account = owner;
            if (!account || changingDevice)
                return;
            changingDevice = true;
            updatePhone(account);
            const wasEnabled = localStorage.getItem(marker) === account;
            let newSubscription = null;
            let saved = false;
            try {
                if (await identity() !== account)
                    throw new Error("Session changed");
                if (!wasEnabled && await Notification.requestPermission() !== "granted") {
                    el("device").textContent = "اسمح بإشعارات حاضر من إعدادات الجهاز لتفعيلها.";
                    return;
                }
                const registration = await navigator.serviceWorker.register("./push-worker.js");
                const active = registration.active ? registration : await navigator.serviceWorker.ready;
                const existing = await active.pushManager.getSubscription();
                if (wasEnabled && existing) {
                    if (await identity() !== account || owner !== account)
                        throw new Error("Session changed");
                    await transport.request(devicePath, "DELETE", { ...existing.toJSON(), account_id: account });
                    if (!await existing.unsubscribe())
                        throw new Error("Unable to unsubscribe");
                }
                if (wasEnabled) {
                    localStorage.removeItem(marker);
                    el("device").textContent = "توقفت إشعارات هذا الهاتف.";
                    return;
                }
                const { publicKey } = await transport.request(devicePath);
                if (typeof publicKey !== "string" || !/^[a-zA-Z0-9_-]{87}$/.test(publicKey))
                    throw new Error("Invalid public key");
                if (existing && !await existing.unsubscribe())
                    throw new Error("Unable to reset previous subscription");
                const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
                newSubscription = await active.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
                if (await identity() !== account || owner !== account)
                    throw new Error("Session changed");
                await transport.request(devicePath, "PUT", { ...newSubscription.toJSON(), account_id: account });
                saved = true;
                localStorage.setItem(marker, account);
                el("device").textContent = "تم تفعيل إشعارات حاضر على هذا الهاتف.";
            }
            catch {
                if (newSubscription && !saved)
                    await newSubscription.unsubscribe().catch(() => false);
                el("device").textContent = "تعذر تغيير إعداد الإشعارات. حاول مجدداً.";
            }
            finally {
                changingDevice = false;
                updatePhone(owner);
            }
        };
        async function identity() {
            const session = await transport.request("/v2/session");
            return session.account?.id || "";
        }
        async function load(append = false) {
            const current = ++epoch;
            const id = await identity();
            if (current !== epoch)
                return;
            if (id !== owner) {
                owner = id;
                next = null;
                el("list").replaceChildren();
                append = false;
            }
            el("account").hidden = !owner;
            el("more").hidden = true;
            if (!owner) {
                el("list").replaceChildren();
                el("status").textContent = "سجّل الدخول من بوابتك لعرض تنبيهاتك.";
                return;
            }
            updatePhone(owner);
            if (!pushSupported()) {
                el("device").textContent = "لتفعيل الإشعارات على الآيفون، افتح حاضر من أيقونته على الشاشة الرئيسية.";
            }
            if (append && !next)
                return;
            const page = await transport.request(append && next ? next : "/v2/notifications");
            if (current !== epoch)
                return;
            const confirmed = await identity();
            if (current !== epoch)
                return;
            if (confirmed !== id) {
                el("list").replaceChildren();
                owner = "";
                next = null;
                return;
            }
            next = page.next;
            if (!append)
                el("list").replaceChildren();
            for (const item of page.results) {
                const row = document.createElement("article");
                for (const [tag, value] of [["strong", item.title], ["p", item.body],
                    ["time", new Date(item.created_at).toLocaleString("ar-IQ")]]) {
                    const node = document.createElement(tag);
                    node.textContent = value;
                    row.append(node);
                }
                if (!item.is_read) {
                    const button = document.createElement("button");
                    button.textContent = "تحديد كمقروء";
                    button.onclick = async () => {
                        button.disabled = true;
                        try {
                            if (await identity() !== id || owner !== id)
                                throw new Error("Session changed");
                            if (!Number.isSafeInteger(item.id) || item.id < 1)
                                throw new Error("Invalid notice");
                            await transport.request("/v2/notifications/" + item.id + "/read", "PUT");
                            await load();
                        }
                        catch {
                            button.disabled = false;
                            el("status").textContent = "تعذر تحديث التنبيه.";
                        }
                    };
                    row.append(document.createElement("br"), button);
                }
                el("list").append(row);
            }
            el("status").textContent = el("list").childElementCount ? "" : "ليس لديك تنبيهات حتى الآن.";
            el("more").hidden = !next;
        }
        const refresh = (append = false) => load(append).catch(() => {
            ++epoch;
            owner = "";
            next = null;
            el("list").replaceChildren();
            el("account").hidden = true;
            el("more").hidden = true;
            el("status").textContent = "تعذر تحميل التنبيهات. حاول تحديث الصفحة.";
        });
        el("more").onclick = () => { void refresh(true); };
        window.addEventListener("pageshow", (event) => { if (event.persisted)
            void refresh(); });
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden)
                void refresh();
        });
        setInterval(() => { if (!document.hidden)
            void refresh(); }, 30000);
        void refresh();
        return;
    }
    const db = window.supabase.createClient(HADER_SUPABASE_CONFIG.url, HADER_SUPABASE_CONFIG.publishableKey);
    const el = (id) => document.getElementById(id);
    const phone = el("phone");
    let uid, registration, subscription = null, enabled = false, limit = 25, version = 0;
    const marker = "balsam-push-owner-v1";
    const text = (tag, value) => {
        const node = document.createElement(tag);
        node.textContent = value;
        return node;
    };
    async function inbox() {
        const token = ++version;
        const { data: { session }, } = await db.auth.getSession();
        if (token !== version)
            return;
        if (uid !== session?.user.id) {
            el("list").replaceChildren();
            limit = 25;
        }
        uid = session?.user.id;
        el("account").hidden = !uid;
        if (!uid) {
            el("status").textContent = "سجّل الدخول من بوابتك لعرض تنبيهاتك.";
            el("more").hidden = true;
            return;
        }
        const { data, error } = await db
            .from("notifications")
            .select("id,title,message,is_read,created_at")
            .eq("user_id", uid)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(limit + 1);
        if (token !== version)
            return;
        if (error) {
            el("status").textContent = "تعذر تحميل التنبيهات. حاول تحديث الصفحة.";
            return;
        }
        el("status").textContent = data.length ? "" : "ليس لديك تنبيهات حتى الآن.";
        el("more").hidden = data.length <= limit;
        const rows = data.slice(0, limit).map((item) => {
            const row = document.createElement("article");
            row.append(text("strong", item.title), text("p", item.message), text("time", new Date(item.created_at).toLocaleString("ar-IQ")));
            if (!item.is_read) {
                const button = text("button", "تحديد كمقروء");
                row.append(document.createElement("br"), button);
                button.onclick = async () => {
                    button.disabled = true;
                    const { error } = await db.rpc("balsam_notice_read", {
                        notice: item.id,
                    });
                    if (error) {
                        button.disabled = false;
                        el("status").textContent = "تعذر تحديث التنبيه.";
                        return;
                    }
                    await inbox();
                };
            }
            return row;
        });
        el("list").replaceChildren(...rows);
    }
    function phoneLabel() {
        enabled = Boolean(subscription && localStorage.getItem(marker) === uid);
        phone.textContent = enabled
            ? "إيقاف إشعارات هذا الهاتف"
            : "تفعيل إشعارات الهاتف";
    }
    async function setup() {
        if (!("serviceWorker" in navigator) ||
            !("PushManager" in window) ||
            !("Notification" in window)) {
            el("device").textContent =
                "على الآيفون، أضف حاضر إلى الشاشة الرئيسية وافتحه من أيقونته لتفعيل الإشعارات.";
            return;
        }
        await navigator.serviceWorker.register("./push-worker.js");
        registration = await navigator.serviceWorker.ready;
        subscription = await registration.pushManager.getSubscription();
        phoneLabel();
        phone.disabled = false;
    }
    phone.onclick = async () => {
        if (!registration)
            return;
        phone.disabled = true;
        try {
            if (enabled && subscription) {
                const { error } = await db.rpc("balsam_push_device", {
                    p_subscription: subscription.toJSON(),
                    p_enable: false,
                });
                if (error)
                    throw error;
                await subscription.unsubscribe();
                subscription = null;
                localStorage.removeItem(marker);
                el("device").textContent = "توقفت إشعارات هذا الهاتف.";
            }
            else {
                if ((await Notification.requestPermission()) !== "granted") {
                    el("device").textContent =
                        "اسمح بإشعارات حاضر من إعدادات الجهاز لتفعيلها.";
                    return;
                }
                const { data, error } = await db.functions.invoke("balsam-push", {
                    body: { action: "key" },
                });
                if (error || !data?.publicKey)
                    throw new Error();
                const key = Uint8Array.from(atob(data.publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
                // An account change must not claim a previous account's endpoint.
                const owner = uid;
                const { data: { session: before }, } = await db.auth.getSession();
                if (!owner || before?.user.id !== owner)
                    throw new Error("Session changed");
                subscription = await registration.pushManager.getSubscription();
                if (subscription && localStorage.getItem(marker) !== owner) {
                    if (!(await subscription.unsubscribe()))
                        throw new Error("Unable to reset previous device subscription");
                    subscription = null;
                }
                subscription = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: key,
                });
                const { data: { session: after }, } = await db.auth.getSession();
                if (after?.user.id !== owner || uid !== owner)
                    throw new Error("Session changed");
                const saved = await db.rpc("balsam_push_device", {
                    p_subscription: subscription.toJSON(),
                    p_enable: true,
                });
                if (saved.error)
                    throw saved.error;
                localStorage.setItem(marker, owner);
                el("device").textContent = "تم تفعيل إشعارات حاضر على هذا الهاتف.";
            }
        }
        catch {
            el("device").textContent = "تعذر تغيير إعداد الإشعارات. حاول مجدداً.";
        }
        finally {
            phoneLabel();
            phone.disabled = false;
        }
    };
    function reportInboxFailure() {
        el("status").textContent = "تعذر تحميل التنبيهات. حاول تحديث الصفحة.";
    }
    el("more").onclick = () => {
        limit += 25;
        inbox().catch(reportInboxFailure);
    };
    db.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT")
            localStorage.removeItem(marker);
        setTimeout(() => {
            inbox().then(phoneLabel).catch(reportInboxFailure);
        }, 0);
    });
    inbox()
        .then(setup)
        .catch(() => {
        el("device").textContent = "تعذر تهيئة إشعارات الهاتف.";
    });
    setInterval(() => {
        if (!document.hidden)
            inbox().catch(reportInboxFailure);
    }, 30000);
})();
