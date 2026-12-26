interface PhotoProfile {
  id: string;
  full_name: string | null;
  role: string;
}
interface PhotoDoctor {
  id: string;
  profile_id: string;
  photo_url: string | null;
  profile?: PhotoProfile;
}

const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const BUCKET = "doctor-photos";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = <K extends keyof PageElements>(id: K) => document.getElementById(id);
let doctors: PhotoDoctor[] = [],
  selected: PhotoDoctor | null = null,
  previewUrl: string | null = null;

const fallback =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="100%" height="100%" rx="18" fill="#e2f5f1"/><circle cx="60" cy="43" r="21" fill="#9bcfc4"/><path d="M20 112c3-27 18-39 40-39s37 12 40 39" fill="#9bcfc4"/></svg>',
  );

function setMsg(id: "panelMsg" | "loginMsg", t: string, err = false) {
  $(id).textContent = t;
  $(id).classList.toggle("err", err);
}

async function isAdmin() {
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return false;

  const { data, error } = await db
    .from("profiles")
    .select("role,approval_status")
    .eq("id", user.id)
    .single();

  return !error && data.role === "admin" && data.approval_status === "approved";
}

async function login() {
  const btn = $("loginBtn");
  btn.disabled = true;
  setMsg("loginMsg", "جارٍ التحقق...");

  const { error } = await db.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value,
  });

  btn.disabled = false;

  if (error) {
    setMsg("loginMsg", error.message, true);
    return;
  }

  if (!(await isAdmin())) {
    await db.auth.signOut();
    setMsg("loginMsg", "هذا الحساب لا يملك صلاحية المدير المعتمد.", true);
    return;
  }

  await showPanel();
}

async function showPanel() {
  $("login").classList.add("hidden");
  $("panel").classList.remove("hidden");
  await loadDoctors();
}

async function loadDoctors() {
  const sel = $("doctorSelect");
  sel.replaceChildren(new Option("اختر الطبيب", ""));

  const { data: ds, error } = await db
    .from("doctors")
    .select("id,profile_id,photo_url")
    .order("created_at", { ascending: false });

  if (error) {
    setMsg("panelMsg", "تعذر تحميل الأطباء: " + error.message, true);
    return;
  }

  doctors = ds || [];
  const ids = doctors.map((d) => d.profile_id).filter(Boolean);
  let profiles: PhotoProfile[] = [];

  if (ids.length) {
    const r = await db
      .from("profiles")
      .select("id,full_name,role")
      .in("id", ids);

    if (r.error) {
      setMsg("panelMsg", "تعذر تحميل أسماء الأطباء: " + r.error.message, true);
      return;
    }

    profiles = r.data || [];
  }

  doctors = doctors
    .map((d) => ({
      ...d,
      profile: profiles.find((p) => p.id === d.profile_id),
    }))
    .filter((d) => d.profile?.role === "doctor");

  doctors.forEach((d) => {
    const o = document.createElement("option");
    o.value = d.id;
    o.textContent = d.profile?.full_name || "طبيب";
    sel.appendChild(o);
  });

  sel.onchange = () => selectDoctor(sel.value);

  if (doctors.length) {
    setMsg("panelMsg", "تم تحميل " + doctors.length + " طبيباً.");
  } else {
    setMsg("panelMsg", "لم يتم العثور على أطباء.");
  }
}

function selectDoctor(id: string) {
  selected = doctors.find((d) => d.id === id) || null;
  $("doctorName").textContent = selected?.profile?.full_name || "اختر طبيباً";
  $("preview").src = selected?.photo_url || fallback;
  $("currentInfo").textContent = selected?.photo_url
    ? "توجد صورة محفوظة حالياً."
    : "لا توجد صورة محفوظة لهذا الطبيب.";
  setMsg("panelMsg", "");
}


  async function safeRasterPreview(file: File): Promise<string> {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)
        || file.size > 5242880) {
      throw new Error("الصورة غير صالحة.");
    }
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("تعذرت معاينة الصورة.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    } finally {
      bitmap.close();
    }
  }


$("photoFile").addEventListener("change", async () => {
  const f = $("photoFile").files?.[0];

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;

  if (!f) {
    $("preview").src = selected?.photo_url || fallback;
    return;
  }

  if (
    !["image/jpeg", "image/png", "image/webp"].includes(f.type) ||
    f.size > 5242880
  ) {
    setMsg(
      "panelMsg",
      "اختر JPG أو PNG أو WebP بحجم لا يتجاوز 5 ميغابايت.",
      true,
    );
    $("photoFile").value = "";
    return;
  }

  try {
    const preview = await safeRasterPreview(f);
    if ($("photoFile").files?.[0] !== f) return;
    $("preview").src = preview;
  } catch {
    $("photoFile").value = "";
    setMsg("panelMsg", "الصورة غير صالحة.", true);
  }
});

function oldObjectPath(url: string | null) {
  if (!url) return null;
  const marker = "/storage/v1/object/public/" + BUCKET + "/";
  const i = url.indexOf(marker);
  return i < 0 ? null : decodeURIComponent(url.slice(i + marker.length));
}

async function savePhoto() {
  if (!selected) {
    setMsg("panelMsg", "اختر الطبيب أولاً.", true);
    return;
  }

  const file = $("photoFile").files?.[0];

  if (!file) {
    setMsg("panelMsg", "اختر صورة قبل الحفظ.", true);
    return;
  }

  if (!(await isAdmin())) {
    setMsg("panelMsg", "انتهت الجلسة أو لا تملك صلاحية المدير.", true);
    return;
  }

  const btn = $("saveBtn");
  btn.disabled = true;
  setMsg("panelMsg", "جارٍ رفع الصورة...");

  try {
    const ext =
      file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";

    const path = selected.id + "/" + Date.now() + "." + ext;

    const { error: upErr } = await db.storage.from(BUCKET).upload(path, file, {
      upsert: false,
      contentType: file.type,
      cacheControl: "3600",
    });

    if (upErr) throw upErr;

    const { data: urlData } = db.storage.from(BUCKET).getPublicUrl(path);

    const { error: dbErr } = await db
      .from("doctors")
      .update({ photo_url: urlData.publicUrl })
      .eq("id", selected.id);

    if (dbErr) {
      await db.storage.from(BUCKET).remove([path]);
      throw dbErr;
    }

    const old = oldObjectPath(selected.photo_url);

    if (old && old !== path) {
      await db.storage.from(BUCKET).remove([old]);
    }

    selected.photo_url = urlData.publicUrl;
    $("preview").src = urlData.publicUrl;
    $("currentInfo").textContent = "تم حفظ الصورة بنجاح.";
    $("photoFile").value = "";

    setMsg(
      "panelMsg",
      "تم رفع صورة الطبيب وحفظها بنجاح. ستظهر في بوابة المراجعين بعد تحديث الصفحة.",
    );
  } catch (e) {
    setMsg(
      "panelMsg",
      "تعذر حفظ الصورة: " + (portalErrorMessage(e) || e),
      true,
    );
  } finally {
    btn.disabled = false;
  }
}

async function deletePhoto() {
  if (!selected) {
    setMsg("panelMsg", "اختر الطبيب أولاً.", true);
    return;
  }

  if (!selected.photo_url) {
    setMsg("panelMsg", "لا توجد صورة لحذفها.");
    return;
  }

  if (!confirm("هل تريد حذف صورة هذا الطبيب؟")) return;

  if (!(await isAdmin())) {
    setMsg("panelMsg", "لا تملك صلاحية المدير.", true);
    return;
  }

  $("deleteBtn").disabled = true;

  try {
    const path = oldObjectPath(selected.photo_url);

    if (path) {
      const { error } = await db.storage.from(BUCKET).remove([path]);
      if (error) throw error;
    }

    const { error } = await db
      .from("doctors")
      .update({ photo_url: null })
      .eq("id", selected.id);

    if (error) throw error;

    selected.photo_url = null;
    $("preview").src = fallback;
    $("currentInfo").textContent = "تم حذف الصورة.";
    setMsg("panelMsg", "تم حذف صورة الطبيب.");
  } catch (e) {
    setMsg(
      "panelMsg",
      "تعذر حذف الصورة: " + (portalErrorMessage(e) || e),
      true,
    );
  } finally {
    $("deleteBtn").disabled = false;
  }
}

async function logout() {
  await db.auth.signOut();
  location.reload();
}

db.auth.getSession().then(async ({ data }) => {
  if (data.session) {
    if (await isAdmin()) {
      await showPanel();
    } else {
      await db.auth.signOut();
    }
  }
});
