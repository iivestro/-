export function createOffersDialog(db, canPublish) {
  const doctorPortal = location.pathname.endsWith('/doctor.html');
  let audience = canPublish ? '' : doctorPortal ? 'doctor' : 'medical_center';
  const dialog = document.createElement('dialog');
  dialog.className = 'hader-role-menu';
  dialog.setAttribute('aria-labelledby', 'offersHeading');
  dialog.innerHTML = '<h2 id="offersHeading">العروض</h2>';
  if (!canPublish) dialog.querySelector('h2').textContent = doctorPortal ? 'عروض الأطباء' : 'عروض المراكز الطبية';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const list = document.createElement('div');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'إغلاق';
  close.onclick = () => dialog.close();

  if (canPublish) {
    const form = document.createElement('form');
    form.innerHTML = '<label for="offerAudience">قائمة العروض</label><select id="offerAudience" required><option value="">اختر القائمة</option><option value="doctor">عروض الأطباء</option><option value="medical_center">عروض المراكز الطبية</option></select><label for="offerBody">نص العرض</label><textarea id="offerBody" required maxlength="4000" rows="4"></textarea><button type="submit">نشر العرض</button>';
    const picker = form.querySelector('select');
    picker.onchange = () => {
      audience = picker.value;
      load();
    };
    const input = form.querySelector('textarea');
    const button = form.querySelector('button');
    form.onsubmit = async event => {
      event.preventDefault();
      const body = input.value.trim();
      if (!body || !audience || button.disabled) return;
      button.disabled = picker.disabled = true;
      try {
        const {error} = await db.from('portal_offers').insert({body, audience});
        if (error) throw error;
        input.value = '';
        await load('تم نشر العرض.');
      } catch {
        status.textContent = 'تعذّر تأكيد النشر. راجع القائمة قبل إعادة المحاولة.';
      } finally {
        button.disabled = picker.disabled = false;
      }
    };
    dialog.append(form);
  }
  let request = 0;
  async function load(message = '') {
    const current = ++request;
    list.replaceChildren();
    if (!audience) {
      status.textContent = '';
      return;
    }
    status.textContent = 'جاري تحميل العروض…';
    try {
      const {data, error} = await db.from('portal_offers').select('body,published_at').eq('audience', audience)
        .order('published_at', {ascending:false}).order('id', {ascending:false});
      if (current !== request) return;
      if (error) throw error;
      for (const offer of data) {
        const article = document.createElement('article');
        const date = document.createElement('small');
        date.textContent = new Date(offer.published_at).toLocaleDateString('ar-IQ');
        const body = document.createElement('p');
        body.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
        body.textContent = offer.body;
        article.append(date, body);
        list.append(article);
      }
      status.textContent = message || (data.length ? '' : 'لا توجد عروض منشورة حالياً.');
    } catch {
      if (current === request) status.textContent = message + ' تعذّر تحميل العروض.';
    }
  }
  dialog.append(status, list, close);
  document.body.append(dialog);
  return () => {
    if (!dialog.open) dialog.showModal();
    load();
  };
}
