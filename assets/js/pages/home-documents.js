"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
// Shared legacy document renderer. Authorization and storage policies remain server-side.
async function renderLegacyHomeDocuments(db, container, id, folder, upload, publish, load, say, publishResults) {
    const bucket = db.storage.from("home-service-documents");
    const prefix = id + "/" + folder;
    const { data, error } = await bucket.list(prefix);
    if (!error)
        for (const file of data || []) {
            if (!file.id)
                continue;
            const b = document.createElement("button");
            b.textContent = folder === "result" ? "عرض نتيجة التحليل" : "عرض الوصفة";
            b.onclick = async () => {
                const { data, error } = await bucket.download(prefix + "/" + file.name);
                if (error) {
                    say(error.message);
                    return;
                }
                const url = URL.createObjectURL(data);
                const a = document.createElement("a");
                a.href = url;
                a.download = file.name;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
            };
            container.append(b);
        }
    if (upload) {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "application/pdf,image/jpeg,image/png";
        input.setAttribute("aria-label", folder === "result" ? "ملف نتيجة التحليل" : "صورة الوصفة");
        const b = document.createElement("button");
        b.textContent = folder === "result" ? "رفع النتيجة" : "رفع الوصفة";
        b.onclick = async () => {
            const f = input.files?.[0];
            if (!f ||
                f.size > 10485760 ||
                !["application/pdf", "image/jpeg", "image/png"].includes(f.type)) {
                say("اختر ملف PDF أو صورة لا تتجاوز 10 ميغابايت");
                return;
            }
            b.disabled = true;
            try {
                const ext = {
                    "application/pdf": "pdf",
                    "image/jpeg": "jpg",
                    "image/png": "png",
                }[f.type];
                const { error } = await bucket.upload(prefix + "/" + crypto.randomUUID() + "." + ext, f, { contentType: f.type });
                if (error)
                    throw error;
                say("تم رفع الملف");
                await load();
            }
            catch (e) {
                say(portalErrorMessage(e));
            }
            finally {
                b.disabled = false;
            }
        };
        container.append(input, b);
    }
    if (publish) {
        const b = document.createElement("button");
        b.textContent = "إتاحة النتائج للمراجع";
        b.onclick = async () => {
            const { error } = await publishResults();
            say(error ? error.message : "تم إتاحة النتائج");
            await load();
        };
        container.append(b);
    }
}
