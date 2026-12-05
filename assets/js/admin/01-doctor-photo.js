"use strict";
const adminPhotoState = {
    selectedDoctorPhoto: null,
    doctorPhotoPreviewUrl: null,
};
document.getElementById("doctorPhoto").addEventListener("change", (event) => {
    if (!(event.target instanceof HTMLInputElement))
        return;
    const file = event.target.files?.[0] || null;
    const preview = document.getElementById("doctorPhotoPreview");
    const info = document.getElementById("doctorPhotoInfo");
    adminPhotoState.selectedDoctorPhoto = null;
    if (adminPhotoState.doctorPhotoPreviewUrl) {
        URL.revokeObjectURL(adminPhotoState.doctorPhotoPreviewUrl);
        adminPhotoState.doctorPhotoPreviewUrl = null;
    }
    if (!file) {
        info.textContent = "ستظهر معاينة الصورة المختارة هنا.";
        return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        event.target.value = "";
        info.textContent = "صيغة الملف غير مدعومة. اختر JPG أو PNG أو WebP.";
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        event.target.value = "";
        info.textContent = "حجم الصورة أكبر من 5 ميغابايت.";
        return;
    }
    adminPhotoState.selectedDoctorPhoto = file;
    adminPhotoState.doctorPhotoPreviewUrl = URL.createObjectURL(file);
    preview.src = adminPhotoState.doctorPhotoPreviewUrl;
    info.textContent =
        file.name + " — " + (file.size / 1024 / 1024).toFixed(2) + " MB";
});
async function uploadNewDoctorPhoto(profileId, file) {
    if (!profileId)
        throw new Error("لم يتم العثور على معرّف الطبيب لربط الصورة.");
    const { data: doctor, error: doctorError } = await db
        .from("doctors")
        .select("id")
        .eq("profile_id", profileId)
        .single();
    if (doctorError || !doctor?.id)
        throw new Error("تعذر العثور على سجل الطبيب لرفع الصورة.");
    const ext = file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
            ? "webp"
            : "jpg";
    const path = doctor.id + "/" + Date.now() + "." + ext;
    const { error: uploadError } = await db.storage
        .from("doctor-photos")
        .upload(path, file, {
        upsert: false,
        contentType: file.type,
        cacheControl: "3600",
    });
    if (uploadError)
        throw new Error(uploadError.message);
    const { data: publicData } = db.storage
        .from("doctor-photos")
        .getPublicUrl(path);
    const photoUrl = publicData?.publicUrl;
    if (!photoUrl) {
        await db.storage.from("doctor-photos").remove([path]);
        throw new Error("تعذر استخراج رابط الصورة.");
    }
    const { error: updateError } = await db
        .from("doctors")
        .update({ photo_url: photoUrl })
        .eq("id", doctor.id);
    if (updateError) {
        await db.storage.from("doctor-photos").remove([path]);
        throw new Error(updateError.message);
    }
}
