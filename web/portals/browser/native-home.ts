type NativeHomeRole = 'patient' | 'home_service_provider';
type NativeHomeAccount = { id: string; full_name: string; provider?: { kind: string } | null };
type NativeHomeSession = {
  csrfToken: string;
  role: string | null;
  account: NativeHomeAccount | null;
};
type NativeHomeRow = {
  id: number;
  patient_name: string;
  provider_name: string;
  provider_kind: string;
  description: string;
  status: string;
  latitude: string | null;
  longitude: string | null;
  arrival: string | null;
  quoted_price: number | null;
  contact_phone: string;
  address: string;
  patients_ahead?: number | null;
};
type NativeHomeDirectory = {
  account_id: string;
  kind: string;
  account__full_name: string;
  account__governorate: string;
};
type NativeHomeFile = { id: string; kind: string; name: string };
class HaderNativeHome {
  readonly transport = new HaderNativeTransport(location.origin);
  private owner = '';
  constructor(private readonly role: NativeHomeRole) {}
  async session() {
    return (await this.transport.request('/v2/session')) as NativeHomeSession;
  }
  async bind() {
    const session = await this.session();
    if (session.role !== this.role || !session.account?.id) throw Error('الحساب غير مصرح له.');
    this.owner = session.account.id;
    return session.account;
  }
  async verify() {
    const session = await this.session();
    if (!this.owner || session.role !== this.role || session.account?.id !== this.owner)
      throw Error('انتهت جلسة الدخول. سجل الدخول مجدداً.');
    return session;
  }
  async list<T>(route: string) {
    const rows: T[] = [];
    const seen = new Set<string>();
    let next: string | null = route;
    while (next) {
      if (seen.has(next) || seen.size >= 20) throw Error('Pagination limit');
      seen.add(next);
      const page = (await this.transport.request(next)) as { results: T[]; next: string | null };
      rows.push(...page.results);
      next = page.next;
    }
    return rows;
  }
  path(id: string) {
    if (!/^[1-9][0-9]{0,14}$/.test(id)) throw Error('Invalid request ID');
    return '/v2/home/requests/' + id;
  }
  async upload(id: string, file: File) {
    if (
      !file.size ||
      file.size > 10485760 ||
      !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
    )
      throw Error('اختر ملف PDF أو صورة لا تتجاوز 10 ميغابايت.');
    const session = await this.verify();
    const body = new FormData();
    body.append('file', file);
    const response = await fetch(this.path(id) + '/files', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { 'X-CSRFToken': session.csrfToken },
      body,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new HaderNativeHttpError(response.status);
    await this.verify();
  }
  async docs(
    container: HTMLElement,
    id: string,
    folder: 'result' | 'prescription',
    upload: boolean,
    publish: boolean,
    refresh: () => Promise<void>,
    say: (text: string) => void,
  ) {
    await this.verify();
    const base = this.path(id);
    const files = (await this.transport.request(base + '/files')) as NativeHomeFile[];
    await this.verify();
    for (const file of files.filter((row) => row.kind === folder)) {
      if (!/^[0-9a-f-]{36}$/i.test(file.id)) throw Error('Invalid document ID');
      const button = document.createElement('button');
      button.textContent = folder === 'result' ? 'عرض نتيجة التحليل' : 'عرض الوصفة';
      button.onclick = async () => {
        try {
          await this.verify();
          const response = await fetch(base + '/files/' + file.id, {
            credentials: 'same-origin',
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.timeout(30000),
          });
          if (!response.ok) throw new HaderNativeHttpError(response.status);
          const blob = await response.blob();
          await this.verify();
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = file.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch {
          say('تعذر فتح الملف الخاص.');
        }
      };
      container.append(button);
    }
    if (upload) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf,image/jpeg,image/png';
      input.setAttribute('aria-label', folder === 'result' ? 'ملف نتيجة التحليل' : 'صورة الوصفة');
      const button = document.createElement('button');
      button.textContent = folder === 'result' ? 'رفع النتيجة' : 'رفع الوصفة';
      button.onclick = async () => {
        const file = input.files?.[0];
        if (!file || button.disabled) return;
        button.disabled = true;
        try {
          await this.upload(id, file);
          say('تم رفع الملف');
          await refresh();
        } catch {
          say('تعذر رفع الملف. تحقق من حالة الطلب والملف.');
        } finally {
          button.disabled = false;
        }
      };
      container.append(input, button);
    }
    if (publish) {
      const button = document.createElement('button');
      button.textContent = 'إتاحة النتائج للمراجع';
      button.onclick = async () => {
        button.disabled = true;
        try {
          await this.verify();
          await this.transport.request(base, 'PATCH', { status: 'results_ready' });
          await refresh();
          say('تم إتاحة النتائج');
        } catch {
          say('تعذر نشر النتائج. تأكد من رفع الملف أولاً.');
        } finally {
          button.disabled = false;
        }
      };
      container.append(button);
    }
  }
  async logout() {
    await this.verify();
    await this.transport.request('/v2/session', 'DELETE');
    this.owner = '';
  }
}
