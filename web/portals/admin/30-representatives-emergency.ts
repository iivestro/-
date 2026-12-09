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
  const actions: Node[] = [];
  const statusButton = (label: string, className: string, nextStatus: string) =>
    haderButton(label, className, () => changeRepresentativeStatus(row.profile_id, nextStatus));
  if (status === "pending") {
    actions.push(statusButton("موافقة وتفعيل الحساب", "approve-btn", "approved"),
      statusButton("رفض الطلب", "reject-btn", "rejected"));
  } else if (status === "approved") {
    actions.push(statusButton("إيقاف الحساب", "reject-btn", "suspended"),
      haderButton("تجديد الاشتراك", "", () => window.rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63(row.profile_id)));
  } else if (status === "suspended") {
    actions.push(statusButton("إعادة التفعيل", "approve-btn", "approved"),
      statusButton("رفض الحساب", "reject-btn", "rejected"));
  } else if (status === "rejected") {
    actions.push(statusButton("قبول الحساب", "approve-btn", "approved"));
  }
  return haderNode("article", { class: "admin-record-card representative-record" },
    haderNode("div", { class: "admin-record-head" },
      haderNode("div", { class: "admin-avatar" }, haderNode("span", {}, name.trim().slice(0, 1) || "م")),
      haderNode("div", { class: "admin-record-title" }, haderNode("strong", {}, name),
        haderNode("span", {}, representativeEmployerLabel(row.employer_type))),
      haderNode("span", { class: "rep-status " + status }, representativeStatusLabel(status))),
    haderNode("div", { class: "representative-info-block" }, haderNode("h4", {}, "المعلومات الشخصية"),
      haderNode("div", { class: "admin-record-details" },
        haderDetail("رقم الهاتف", row.phone || "غير مسجل", "ltr"),
        haderDetail("المحافظة", row.profile?.governorate || "غير محددة"),
        haderDetail("نوع جهة العمل", representativeEmployerLabel(row.employer_type)),
        haderDetail("اسم المكتب / الشركة", row.employer_name || "غير محدد"),
        haderDetail("تاريخ تقديم الطلب", registered))),
    haderNode("div", { class: "representative-info-block" }, haderNode("h4", {}, "الاشتراك"),
      haderNode("div", { class: "admin-record-details" },
        haderDetail("تاريخ الاشتراك", started), haderDetail("تاريخ انتهاء الاشتراك", expires))),
    haderNode("div", { class: "admin-record-foot" },
      haderNode("div", { class: "admin-card-actions" }, ...(actions.length ? actions : ["—"]))),
  );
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
    stats.replaceChildren(
      haderStat("إجمالي الحسابات", adminState.managedRepresentatives.length),
      haderStat("طلبات تنتظر موافقتك", count("pending")),
      haderStat("حسابات مفعّلة", count("approved")),
      haderStat("موقوفة أو مرفوضة", count("suspended") + count("rejected")),
    );
  }
  const pendingCount = document.getElementById("representativePendingCount");
  if (pendingCount)
    pendingCount.textContent = pending.length.toLocaleString("ar-IQ") + " طلب";
  pendingBox.replaceChildren(...(pending.length ? pending.map(representativeCard) :
    [haderNode("div", { class: "admin-empty" }, "لا توجد طلبات جديدة بانتظار الموافقة حالياً.")]));
  otherBox.replaceChildren(...(others.length ? others.map(representativeCard) :
    [haderNode("div", { class: "admin-empty" }, "لا توجد حسابات أخرى مطابقة للبحث.")]));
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
