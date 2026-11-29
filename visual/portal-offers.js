export function createOffersDialog(db, canPublish) {
  const dialog = document.createElement('dialog');
  dialog.className = 'hader-role-menu';
  dialog.setAttribute('aria-labelledby', 'offersHeading');
  dialog.innerHTML = '<h2 id="offersHeading">العروض</h2>';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const list = document.createElement('div');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'إغلاق';
  close.onclick = () => dialog.close();

  if (canPublish) {
    const form = document.createElement('form');
    form.innerHTML = '<label for="offerBody">نص العرض</label><textarea id="offerBody" required maxlength="4000" rows="4"></textarea><button type="submit">نشر العرض</button>';
    const input = form.querySelector('textarea');
    const button = form.querySelector('button');
    form.onsubmit = async event => {
      event.preventDefault();
      const body = input.value.trim();
      if (!body || button.disabled) return;
      button.disabled = true;
      try {
        const {error} = await db.from('portal_offers').insert({body});
        if (error) throw error;
        input.value = '';
        await load('تم نشر العرض.');
      } catch {
        status.textContent = 'تعذّر تأكيد النشر. راجع القائمة قبل إعادة المحاولة.';
      } finally {
        button.disabled = false;
      }
    };
    dialog.append(form);
  }
  let request = 0;
  async function load(message = '') {
    const current = ++request;
    list.replaceChildren();
    status.textContent = 'جاري تحميل العروض…';
    try {
      const {data, error} = await db.from('portal_offers').select('body,published_at')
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
