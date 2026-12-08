export interface Provider {
  id: string;
  kind: string;
  display_name: string;
  governorate: string;
  phone: string | null;
  approved: boolean;
  subscription_started_at: string | null;
  subscription_expires_at: string | null;
}
interface Failure {
  message: string;
  context?: { json(): Promise<{ error?: string }> };
}
interface Result<T> {
  data: T | null;
  error: Failure | null;
}
export interface HomeAdminClient {
  from(table: string): {
    select(columns: string): { order(column: string): PromiseLike<Result<Provider[]>> };
    update(values: { approved: boolean }): {
      eq(column: string, id: string): PromiseLike<Result<unknown>>;
    };
  };
  rpc(name: string): PromiseLike<Result<unknown>>;
  functions: {
    invoke(
      name: string,
      options: { body: Record<string, string> },
    ): PromiseLike<Result<{ message?: string }>>;
  };
}
export function mountHomeAdmin(
  db: HomeAdminClient,
  haderServiceRpc: (
    client: HomeAdminClient,
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<Result<unknown>>,
): void {
  const el = (id: string): HTMLElement => {
    const node = document.getElementById(id);
    if (!node) throw new Error('Missing element ' + id);
    return node;
  };
  const field = (id: string): string => {
    const node = el(id);
    if (
      !(
        node instanceof HTMLInputElement ||
        node instanceof HTMLSelectElement ||
        node instanceof HTMLTextAreaElement
      )
    )
      throw new Error('Invalid field ' + id);
    return node.value;
  };
  const say = (t: string) => (el('notice').textContent = t);
  async function load() {
    const { data: providers, error } = await db
      .from('home_service_providers')
      .select(
        'id,kind,display_name,governorate,phone,approved,subscription_started_at,subscription_expires_at',
      )
      .order('display_name');
    if (error) {
      say(error.message);
      return;
    }
    el('providers').replaceChildren();
    for (const p of providers || []) {
      const f = document.createElement('form');
      const h = document.createElement('h3');
      h.textContent = p.display_name + ' — ' + p.governorate + (p.phone ? ' — ' + p.phone : '');
      const a = document.createElement('label');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = p.approved;
      c.style.width = 'auto';
      a.append(c, document.createTextNode(' معتمد بعد التحقق من الترخيص'));
      const b = document.createElement('button');
      b.type = 'submit';
      b.textContent = 'حفظ حالة الاعتماد';
      f.append(h, a, b);
      f.onsubmit = async (e) => {
        e.preventDefault();
        b.disabled = true;
        const { error } = await db
          .from('home_service_providers')
          .update({ approved: c.checked })
          .eq('id', p.id);
        say(error ? error.message : 'تم حفظ حالة الاعتماد');
        b.disabled = false;
      };
      const renewal = document.createElement('div');
      const info = document.createElement('p');
      const started = p.subscription_started_at ? new Date(p.subscription_started_at) : null;
      const expiry = p.subscription_expires_at ? new Date(p.subscription_expires_at) : null;
      const dateOptions: Intl.DateTimeFormatOptions = {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'Asia/Baghdad',
      };
      const dateText = (value: Date | null) =>
        value && !Number.isNaN(value.getTime())
          ? value.toLocaleDateString('ar-IQ', dateOptions)
          : 'غير محدد';
      info.textContent =
        'تاريخ الاشتراك: ' + dateText(started) + ' — تاريخ انتهاء الاشتراك: ' + dateText(expiry);
      const renew = document.createElement('button');
      renew.type = 'button';
      renew.textContent = 'تجديد الاشتراك';
      renew.onclick = async () => {
        if (!confirm('تأكيد تجديد اشتراك ' + p.display_name + ' لمدة 30 يوماً؟')) return;
        renew.disabled = true;
        try {
          const { error } = await haderServiceRpc(db, 'home_service_renew', {
            p_provider: p.id,
            p_special_fee: null,
            p_trial: false,
          });
          if (error) throw error;
          say('تم تجديد الاشتراك لمدة 30 يوماً.');
          await load();
        } catch (error) {
          say(
            (error instanceof Error
              ? error.message
              : typeof error === 'object' && error !== null && 'message' in error
                ? String(error.message)
                : '') || 'تعذر تحديث الاشتراك.',
          );
          renew.disabled = false;
        }
      };
      renewal.append(info, renew);
      f.append(renewal);
      el('providers').append(f);
    }
  }
  el('add').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!(form instanceof HTMLFormElement)) return;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!button) return;
    button.disabled = true;
    button.textContent = 'جارٍ إنشاء الحساب...';
    try {
      const { data, error } = await db.functions.invoke('admin-add-home-service-provider', {
        body: {
          display_name: field('name').trim(),
          phone: field('phone').trim(),
          email: field('providerEmail').trim(),
          password: field('providerPassword'),
          governorate: field('governorate').trim(),
          kind: field('kind'),
        },
      });
      if (error) {
        let detail = '';
        try {
          detail = (await error.context?.json())?.error || '';
        } catch { void 0; }
        throw new Error(detail || 'تعذر إنشاء الحساب.');
      }
      say(data?.message || 'تم إنشاء الحساب وإرساله للمراجعة.');
      form.reset();
      await load();
    } catch (error) {
      say(
        (error instanceof Error
          ? error.message
          : typeof error === 'object' && error !== null && 'message' in error
            ? String(error.message)
            : '') || 'تعذر إنشاء الحساب.',
      );
    } finally {
      button.disabled = false;
      button.textContent = 'إنشاء حساب مقدم الخدمة';
    }
  };
  (async () => {
    const { data, error } = await db.rpc('is_admin');
    if (error || data !== true) {
      say('سجل الدخول من لوحة المدير أولاً');
      return;
    }
    el('panel').hidden = false;
    await load();
  })().catch(() => say('تعذر تحميل بيانات الإدارة. حاول مجدداً.'));
}
