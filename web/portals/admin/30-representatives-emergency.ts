/* إدارة المندوبين */
function representativeStatusLabel(status: string) {
  const labels: Record<string, string> = {
    pending: "بانتظار الموافقة",
    approved: "مقبول",
    rejected: "مرفوض",
    suspended: "موقوف",
  };
  return labels[status] || status || "غير محدد";
}
function representativeEmployerLabel(type: string) {
  return type === "scientific_office"
    ? "مكتب علمي"
    : type === "company"
      ? "شركة"
      : type || "غير محدد";
}
async function loadRepresentatives() {
  const tbody = document.getElementById("representativesTable");
  if (!tbody) return;
  setText("representativesError", "");
  setText("representativesMessage", "");
  tbody.replaceChildren(haderNode("div", {"class":"admin-empty"},
    "جارٍ تحميل المندوبين..."
  ));
  const { data, error } = await db
    .from("rep_accounts")
    .select(
      "profile_id,employer_type,employer_name,status,created_at,subscription_started_at,subscription_expires_at,profiles!rep_accounts_profile_id_fkey(full_name,governorate,approval_status,created_at)",
    )
    .order("created_at", { ascending: false })
    .overrideTypes<
      (Omit<AdminRepresentative, "profile"> & {
        profiles: AdminRepresentative["profile"] | null;
      })[],
      { merge: false }
    >();
  if (error) {
    adminState.managedRepresentatives = [];
    tbody.replaceChildren(haderNode("div", {"class":"admin-empty"},
    "تعذر تحميل المندوبين."
  ));
    setText("representativesError", "تعذر تحميل المندوبين: " + error.message);
    return;
  }
  adminState.managedRepresentatives = (data || []).map((row) => ({
    ...row,
    profile: row.profiles || {},
  }));
  const ids = adminState.managedRepresentatives
    .map((row) => row.profile_id)
    .filter(Boolean);
  if (ids.length) {
    const phoneResult = await haderServiceRpc(db, "admin_get_profile_phones", {
      p_profile_ids: ids,
    });
    if (phoneResult.error)
      setText(
        "representativesError",
        "تم تحميل المندوبين، لكن تعذر تحميل أرقام الهواتف: " +
          phoneResult.error.message,
      );
    else {
      const phoneMap = new Map(
        (phoneResult.data || []).map((item) => [item.profile_id, item.phone]),
      );
      adminState.managedRepresentatives = adminState.managedRepresentatives.map((row) => ({
        ...row,
        phone: phoneMap.get(row.profile_id) || "",
      }));
    }
  }
  renderRepresentatives();
}
function representativeDate(value: string | null | undefined) {
  if (!value) return "غير محدد";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "غير محدد"
    : date.toLocaleDateString("ar-IQ", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "Asia/Baghdad",
      });
}
function representativeCard(row: AdminRepresentative) {
  const status = row.status || "pending",
    name = row.profile?.full_name || "غير محدد";
  const registered = representativeDate(
    row.created_at || row.profile?.created_at,
  );
  const started = representativeDate(row.subscription_started_at);
  const expires = representativeDate(row.subscription_expires_at);
  let actions = "";
  if (status === "pending")
    actions = `<button class="approve-btn" onclick="changeRepresentativeStatus('${row.profile_id}','approved')">موافقة وتفعيل الحساب</button><button class="reject-btn" onclick="changeRepresentativeStatus('${row.profile_id}','rejected')">رفض الطلب</button>`;
  else if (status === "approved")
    actions = `<button class="reject-btn" onclick="changeRepresentativeStatus('${row.profile_id}','suspended')">إيقاف الحساب</button><button type="button" onclick="rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63('${row.profile_id}')">تجديد الاشتراك</button>`;
  else if (status === "suspended")
    actions = `<button class="approve-btn" onclick="changeRepresentativeStatus('${row.profile_id}','approved')">إعادة التفعيل</button><button class="reject-btn" onclick="changeRepresentativeStatus('${row.profile_id}','rejected')">رفض الحساب</button>`;
  else if (status === "rejected")
    actions = `<button class="approve-btn" onclick="changeRepresentativeStatus('${row.profile_id}','approved')">قبول الحساب</button>`;
  return `<article class="admin-record-card representative-record">
  <div class="admin-record-head"><div class="admin-avatar"><span>${escapeHTML(name.trim().slice(0, 1) || "م")}</span></div><div class="admin-record-title"><strong>${escapeHTML(name)}</strong><span>${escapeHTML(representativeEmployerLabel(row.employer_type))}</span></div><span class="rep-status ${escapeHTML(status)}">${escapeHTML(representativeStatusLabel(status))}</span></div>
  <div class="representative-info-block"><h4>المعلومات الشخصية</h4><div class="admin-record-details">
   <div class="admin-detail"><small>رقم الهاتف</small><strong dir="ltr">${escapeHTML(row.phone || "غير مسجل")}</strong></div>
   <div class="admin-detail"><small>المحافظة</small><strong>${escapeHTML(row.profile?.governorate || "غير محددة")}</strong></div>
   <div class="admin-detail"><small>نوع جهة العمل</small><strong>${escapeHTML(representativeEmployerLabel(row.employer_type))}</strong></div>
   <div class="admin-detail"><small>اسم المكتب / الشركة</small><strong>${escapeHTML(row.employer_name || "غير محدد")}</strong></div>
   <div class="admin-detail"><small>تاريخ تقديم الطلب</small><strong>${escapeHTML(registered)}</strong></div>
  </div></div>
  <div class="representative-info-block"><h4>الاشتراك</h4><div class="admin-record-details">
   <div class="admin-detail"><small>تاريخ الاشتراك</small><strong>${escapeHTML(started)}</strong></div>
   <div class="admin-detail"><small>تاريخ انتهاء الاشتراك</small><strong>${escapeHTML(expires)}</strong></div>
  </div></div>
  <div class="admin-record-foot"><div class="admin-card-actions">${actions || "—"}</div></div>
 </article>`;
}
function renderRepresentatives() {
  const pendingBox = document.getElementById("representativePendingTable");
  const otherBox = document.getElementById("representativesTable");
  if (!pendingBox || !otherBox) return;
  const term = (document.getElementById("representativeSearch")?.value || "")
    .trim()
    .toLowerCase();
  const matches = adminState.managedRepresentatives.filter((row) => {
    const profile = row.profile || {};
    return [
      profile.full_name,
      row.phone,
      profile.governorate,
      row.employer_type,
      row.employer_name,
      representativeStatusLabel(row.status),
      row.subscription_expires_at &&
        (Date.parse(row.subscription_expires_at) > Date.now()
          ? "اشتراك فعال"
          : "اشتراك منتهٍ"),
      representativeDate(row.subscription_started_at),
      representativeDate(row.subscription_expires_at),
    ]
      .join(" ")
      .toLowerCase()
      .includes(term);
  });
  const pending = matches.filter(
    (row) => (row.status || "pending") === "pending",
  );
  const others = matches.filter(
    (row) => (row.status || "pending") !== "pending",
  );
  const stats = document.getElementById("representativesStats");
  if (stats) {
    const count = (value: string) =>
      adminState.managedRepresentatives.filter(
        (row) => (row.status || "pending") === value,
      ).length;
    stats.innerHTML = `<div class="admin-mini-stat"><span>إجمالي الحسابات</span><strong>${adminState.managedRepresentatives.length}</strong></div><div class="admin-mini-stat"><span>طلبات تنتظر موافقتك</span><strong>${count("pending")}</strong></div><div class="admin-mini-stat"><span>حسابات مفعّلة</span><strong>${count("approved")}</strong></div><div class="admin-mini-stat"><span>موقوفة أو مرفوضة</span><strong>${count("suspended") + count("rejected")}</strong></div>`;
  }
  const pendingCount = document.getElementById("representativePendingCount");
  if (pendingCount)
    pendingCount.textContent = pending.length.toLocaleString("ar-IQ") + " طلب";
  pendingBox.innerHTML = pending.length
    ? pending.map(representativeCard).join("")
    : '<div class="admin-empty">لا توجد طلبات جديدة بانتظار الموافقة حالياً.</div>';
  otherBox.innerHTML = others.length
    ? others.map(representativeCard).join("")
    : '<div class="admin-empty">لا توجد حسابات أخرى مطابقة للبحث.</div>';
}
async function changeRepresentativeStatus(profileId: string, status: string) {
  const labels: Record<string, string> = {
    approved: "قبول المندوب",
    rejected: "رفض المندوب",
    suspended: "إيقاف المندوب",
  };
  const action = labels[status] || "تغيير حالة المندوب";
  if (!confirm("هل تريد " + action + "؟")) return;
  setText("representativesError", "");
  setText("representativesMessage", "جارٍ تحديث حالة المندوب...");
  const { data, error } = await haderServiceRpc(
    db,
    "admin_set_representative_status",
    { p_profile_id: profileId, p_status: status },
  );
  if (error || data !== true) {
    setText("representativesMessage", "");
    setText(
      "representativesError",
      "تعذر تحديث حالة المندوب: " +
        (error?.message || "لم تؤكد قاعدة البيانات نجاح العملية."),
    );
    return;
  }
  setText("representativesMessage", "تم تحديث حالة المندوب بنجاح.");
  await loadRepresentatives();
}

async function logout() {
  if (adminState.bookingsRefreshTimer) clearInterval(adminState.bookingsRefreshTimer);
  await db.auth.signOut();
  location.reload();
}

window.addEventListener("resize", () => {
  if (!document.getElementById("homeSection").classList.contains("hidden"))
    renderCharts();
});

db.auth.getSession().then(async ({ data }) => {
  const user = data.session?.user;
  if (!user) return;
  if (await verifyAdmin(user)) await showDashboard(user);
  else await db.auth.signOut();
});

(function () {
  const originalLoadRepresentatives = window.loadRepresentatives;
  if (typeof originalLoadRepresentatives !== "function") {
    console.error("loadRepresentatives غير موجودة");
    return;
  }
  const section = document.getElementById("representativesSection");
  const renderRepresentativeCards = window.renderRepresentatives;
  if (typeof renderRepresentativeCards !== "function") {
    console.error("representative card renderer unavailable");
    return;
  }
  if (!section) return;

  const style = document.createElement("style");
  style.textContent =
    ".rep-subscription{display:inline-block;padding:6px 10px;border-radius:20px;font-size:12px;white-space:nowrap}.rep-subscription.active{background:#e0f7ee;color:#087a53}.rep-subscription.expired{background:#ffe8eb;color:#b42335}.rep-subscription.pending{background:#fff4d6;color:#8a6415}";
  document.head.appendChild(style);

  const heading = section.querySelector("thead tr");
  if (heading)
    heading.replaceChildren(haderNode("th", {},
    "اسم المندوب"
  ),
  haderNode("th", {},
    "الهاتف"
  ),
  haderNode("th", {},
    "المحافظة"
  ),
  haderNode("th", {},
    "نوع جهة العمل"
  ),
  haderNode("th", {},
    "اسم الجهة"
  ),
  haderNode("th", {},
    "تاريخ التسجيل"
  ),
  haderNode("th", {},
    "الحالة الإدارية"
  ),
  haderNode("th", {},
    "تاريخ الاشتراك"
  ),
  haderNode("th", {},
    "تاريخ انتهاء الاشتراك"
  ),
  haderNode("th", {},
    "الإجراءات"
  ));

  const description = section.querySelector(".section-title p");
  if (description)
    description.textContent =
      "إدارة حسابات المندوبين مع عرض تاريخ الاشتراك وتاريخ انتهائه.";

  window.renderRepresentatives = function () {
    renderRepresentativeCards();
  };

  window.loadRepresentatives = async function () {
    await originalLoadRepresentatives();

    const { data, error } = await db
      .from("rep_accounts")
      .select("profile_id,subscription_started_at,subscription_expires_at");

    if (error) {
      setText(
        "representativesError",
        "تم تحميل بيانات المندوبين، لكن تعذر تحميل الاشتراكات: " +
          error.message,
      );
      return;
    }

    const subscriptionMap = new Map(
      (data || []).map(function (item) {
        return [item.profile_id, item];
      }),
    );

    adminState.managedRepresentatives = (adminState.managedRepresentatives || []).map(function (row) {
      return Object.assign({}, row, subscriptionMap.get(row.profile_id) || {});
    });

    window.renderRepresentatives();
  };

  async function renewRepresentativeSubscription(profileId: string) {
    const row = (adminState.managedRepresentatives || []).find(function (item) {
      return item.profile_id === profileId;
    });
    if (!row) return;
    const name = row.profile?.full_name || "المندوب";
    if (!confirm("تأكيد تجديد اشتراك " + name + " لمدة 30 يوماً؟")) return;
    setText("representativesError", "");
    setText("representativesMessage", "جارٍ تجديد الاشتراك...");
    const { data, error } = await haderServiceRpc(
      db,
      "admin_renew_representative_subscription",
      { p_profile_id: profileId },
    );
    if (error || !data) {
      setText("representativesMessage", "");
      setText(
        "representativesError",
        "تعذر تجديد الاشتراك: " +
          (error?.message || "لم تُرجع قاعدة البيانات تاريخ انتهاء الاشتراك."),
      );
      return;
    }
    await window.loadRepresentatives();
    setText(
      "representativesMessage",
      "تم تجديد اشتراك " + name + " لمدة 30 يوماً.",
    );
  }
  window.rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63 = function (profileId) {
    renewRepresentativeSubscription(profileId).catch(() => {
      setText("representativesMessage", "");
      setText("representativesError", "تعذر تجديد الاشتراك. تحقق من حالة الاشتراك قبل إعادة المحاولة.");
    });
  };
})();
