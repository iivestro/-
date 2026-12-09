export function createOffersDialog(
  db: Client,
  canPublish: boolean,
  fixedAudience = "",
) {
  const native = Reflect.get(HADER_SUPABASE_CONFIG, "nativeOffers") === true
    ? new HaderNativeTransport(location.origin) : undefined;
  let nativeOwner = "";
  async function verifyNativeOwner() {
    if (!native) throw Error("Native session unavailable");
    const session = await native.request("/v2/session") as { role: string | null; account: { id: string } | null };
    if (!session.account?.id || !session.role ||
        (canPublish && session.role !== "admin") ||
        (nativeOwner && session.account.id !== nativeOwner))
      throw Error("Session changed");
    nativeOwner = session.account.id;
  }
  function nativeAudience(value: string) {
    if (value === "doctor") return "doctor";
    if (value === "medical_center") return "center";
    throw Error("Invalid offer audience");
  }
  const doctorPortal = location.pathname.endsWith("/doctor.html");
  let audience =
    fixedAudience ||
    (canPublish ? "" : doctorPortal ? "doctor" : "medical_center");
  if (fixedAudience && !["doctor", "medical_center"].includes(fixedAudience))
    throw new Error("Invalid offer audience");
  const dialog = document.createElement("dialog");
  dialog.className = "hader-role-menu";
  dialog.setAttribute("aria-labelledby", "offersHeading");
  const heading = document.createElement("h2");
  heading.textContent = "العروض";
  dialog.append(heading);
  heading.id = "offersHeading-" + (audience || "all");
  dialog.setAttribute("aria-labelledby", heading.id);
  if (audience)
    heading.textContent =
      audience === "doctor" ? "عروض الأطباء" : "عروض المراكز الطبية";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const list = document.createElement("div");
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.onclick = () => dialog.close();

  if (canPublish) {
    const form = document.createElement("form");
    const audienceLabel = document.createElement("label");
    audienceLabel.htmlFor = "offerAudience";
    audienceLabel.textContent = "قائمة العروض";
    const picker = document.createElement("select");
    picker.id = "offerAudience";
    picker.required = true;
    picker.append(
      new Option("اختر القائمة", ""),
      new Option("عروض الأطباء", "doctor"),
      new Option("عروض المراكز الطبية", "medical_center"),
    );
    const bodyLabel = document.createElement("label");
    bodyLabel.htmlFor = "offerBody";
    bodyLabel.textContent = "نص العرض";
    const input = document.createElement("textarea");
    input.id = "offerBody";
    input.required = true;
    input.maxLength = 4000;
    input.rows = 4;
    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = "نشر العرض";
    form.append(audienceLabel, picker, bodyLabel, input, button);
    if (fixedAudience) {
      picker.value = fixedAudience;
      picker.disabled = true;
      audienceLabel.hidden = true;
      picker.hidden = true;
    }
    picker.id += "-" + (audience || "all");
    audienceLabel.htmlFor = picker.id;
    picker.onchange = () => {
      audience = picker.value;
      void load();
    };
    input.id += "-" + (audience || "all");
    bodyLabel.htmlFor = input.id;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const body = input.value.trim();
      if (!body || !audience || button.disabled) return;
      button.disabled = picker.disabled = true;
      try {
        if (native) {
          await verifyNativeOwner();
          await native.request("/v2/offers", "POST", {body, audience: nativeAudience(audience)});
        } else {
          const { error } = await db
            .from("portal_offers")
            .insert({ body, audience });
          if (error) throw error;
        }
        input.value = "";
        await load("تم نشر العرض.");
      } catch {
        status.textContent =
          "تعذّر تأكيد النشر. راجع القائمة قبل إعادة المحاولة.";
      } finally {
        button.disabled = false;
        picker.disabled = Boolean(fixedAudience);
      }
    };
    dialog.append(form);
  }
  let request = 0;
  async function load(message = "") {
    const current = ++request;
    list.replaceChildren();
    if (!audience) {
      status.textContent = "";
      return;
    }
    status.textContent = "جاري تحميل العروض…";
    try {
      let data: {body: string; published_at: string}[];
      if (native) {
        await verifyNativeOwner();
        let next: string | null = "/v2/offers?audience=" + nativeAudience(audience);
        const seen = new Set<string>();
        data = [];
        while (next) {
          if (seen.has(next) || seen.size >= 20) throw Error("Pagination limit");
          seen.add(next);
          const page = await native.request(next) as {
            results: {body: string; created_at: string}[]; next: string | null
          };
          data.push(...page.results.map(row => ({body:row.body,published_at:row.created_at})));
          next = page.next;
        }
        await verifyNativeOwner();
      } else {
        const result = await db
          .from("portal_offers")
          .select("body,published_at")
          .eq("audience", audience)
          .order("published_at", { ascending: false })
          .order("id", { ascending: false });
        if (result.error) throw result.error;
        data = result.data;
      }
      if (current !== request) return;
      for (const offer of data) {
        const article = document.createElement("article");
        const date = document.createElement("small");
        date.textContent = new Date(offer.published_at).toLocaleDateString(
          "ar-IQ",
        );
        const body = document.createElement("p");
        body.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere";
        body.textContent = offer.body;
        article.append(date, body);
        list.append(article);
      }
      status.textContent =
        message || (data.length ? "" : "لا توجد عروض منشورة حالياً.");
    } catch {
      if (current === request)
        status.textContent = message + " تعذّر تحميل العروض.";
    }
  }
  dialog.append(status, list, close);
  document.body.append(dialog);
  return () => {
    if (!dialog.open) dialog.showModal();
    void load();
  };
}

// The public package loads this module with SRI; other environments can import it.
window.HaderCreateOffersDialog = createOffersDialog;
