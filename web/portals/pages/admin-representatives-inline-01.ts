interface RepresentativeAccount {
  profile_id: string;
  employer_type: string;
  employer_name: string;
  status: string;
  created_at: string;
  phone?: string;
  subscription_started_at?: string | null;
  subscription_expires_at?: string | null;
  profiles: { full_name: string; governorate: string } | null;
}

const independent = document.documentElement.dataset.haderEngine === 'django';
const legacyConfig = independent ? undefined : HADER_SUPABASE_CONFIG;
const nativeRep =
  independent || legacyConfig?.nativeRepresentative === true
    ? new HaderNativeTransport(location.origin)
    : undefined;
const db =
  legacyConfig && !nativeRep
    ? window.supabase.createClient(legacyConfig.url, legacyConfig.publishableKey)
    : undefined;
let nativeAdminId = '';
let reps: RepresentativeAccount[] = [];

const $ = <K extends keyof PageElements>(id: K) => document.getElementById(id);
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, style?: string) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (style) element.className = style;
  return element;
}

function label(s: string) {
  return (
    (
      {
        pending: 'بانتظار الموافقة',
        pending_email: 'بانتظار تأكيد البريد',
        approved: 'معتمد',
        rejected: 'مرفوض',
        suspended: 'موقوف',
      } as Record<string, string>
    )[s] || s
  );
}
async function isAdmin(user: User) {
  if (!db) return false;
  const { data, error } = await db
    .from('profiles')
    .select('role,approval_status')
    .eq('id', user.id)
    .single();
  return !error && data?.role === 'admin' && data?.approval_status === 'approved';
}
async function login() {
  if (independent) return;
  $('loginError').textContent = '';
  $('loginBtn').disabled = true;
  try {
    if (nativeRep) {
      await nativeRep.request('/v2/session');
      await nativeRep.request('/v2/session', 'POST', {
        identifier: $('email').value.trim().toLowerCase(),
        password: $('password').value,
      });
      $('password').value = '';
      await nativeAdmin();
      await openPanel();
      return;
    }
    if (!db) throw Error();
    const { data, error } = await db.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value,
    });
    if (error) throw error;
    if (!(await isAdmin(data.user))) {
      await db.auth.signOut();
      throw new Error('هذا الحساب لا يملك صلاحية المدير.');
    }
    await openPanel();
  } catch (e) {
    $('loginError').textContent = nativeRep ? 'تعذر تسجيل الدخول.' : portalErrorMessage(e);
  } finally {
    $('loginBtn').disabled = false;
  }
}
async function openPanel() {
  $('loginBox').classList.add('hidden');
  $('panel').classList.remove('hidden');
  await loadRepresentatives();
}
async function nativeAdmin() {
  if (!nativeRep) throw Error('Native session unavailable');
  const session = (await nativeRep.request('/v2/session')) as {
    role: string | null;
    account: { id: string } | null;
  };
  if (
    session.role !== 'admin' ||
    !session.account?.id ||
    (nativeAdminId && session.account.id !== nativeAdminId)
  )
    throw Error('صلاحية المدير مطلوبة.');
  nativeAdminId = session.account.id;
}
async function loadRepresentatives() {
  if (nativeRep) {
    try {
      await nativeAdmin();
      const rows: RepresentativeAccount[] = [];
      const seen = new Set<string>();
      let next: string | null = '/v2/admin/representatives';
      while (next) {
        if (seen.has(next) || seen.size >= 20) throw Error('Pagination limit');
        seen.add(next);
        const result = (await nativeRep.request(next)) as {
          results: (Omit<RepresentativeAccount, 'profiles'> & {
            full_name: string;
            governorate: string;
          })[];
          next: string | null;
        };
        rows.push(
          ...result.results.map((r) => ({
            ...r,
            profiles: { full_name: r.full_name, governorate: r.governorate },
          })),
        );
        next = result.next;
      }
      await nativeAdmin();
      reps = rows;
      $('error').textContent = '';
      render();
    } catch (error) {
      reps = [];
      $('list').replaceChildren();
      $('error').textContent = 'تعذر تحميل القائمة أو انتهت جلسة الإدارة.';
    }
    return;
  }
  if (!db) return;
  $('error').textContent = '';
  $('list').replaceChildren(node('p', 'جارٍ تحميل المندوبين...'));
  const { data, error } = await db
    .from('rep_accounts')
    .select(
      'profile_id,employer_type,employer_name,status,created_at,profiles!rep_accounts_profile_id_fkey(full_name,governorate,approval_status)',
    )
    .order('created_at', { ascending: false })
    .overrideTypes<RepresentativeAccount[], { merge: false }>();
  if (error) {
    $('list').replaceChildren();
    $('error').textContent = 'تعذر تحميل القائمة: ' + error.message;
    return;
  }
  reps = data || [];
  const ids = reps.map((r) => r.profile_id);
  if (ids.length) {
    const result = await haderServiceRpc(db, 'admin_get_profile_phones', {
      p_profile_ids: ids,
    });
    if (result.error) {
      $('error').textContent =
        'تم تحميل المندوبين، لكن تعذر تحميل أرقام الهواتف: ' + result.error.message;
    } else {
      const map = new Map((result.data || []).map((x) => [x.profile_id, x.phone]));
      reps = reps.map((r) => ({
        ...r,
        phone: map.get(r.profile_id) || 'غير مسجل',
      }));
    }
  }
  render();
}
function render() {
  const term = $('search').value.trim().toLowerCase();
  const rows = reps.filter((r) => {
    const p = r.profiles;
    return [p?.full_name, r.employer_name, p?.governorate, r.phone].some((x) =>
      String(x || '')
        .toLowerCase()
        .includes(term),
    );
  });
  if (!rows.length) {
    $('list').replaceChildren(node('div', 'لا توجد حسابات مطابقة.', 'rep'));
    return;
  }
  const cards = rows.map((r) => {
    const p = r.profiles;
    const status = r.status || 'pending';
    const kind = r.employer_type === 'company' ? 'شركة' : 'مكتب علمي';
    const date = r.created_at ? new Date(r.created_at).toLocaleDateString('ar-IQ') : '—';
    const card = node('article', '', 'rep');
    const meta = node('div', '', 'meta');
    const state = node('div', 'الحالة: ');
    state.append(node('span', label(status), 'status ' + status));
    meta.append(
      node('div', 'الهاتف: ' + (r.phone || 'غير مسجل')),
      node('div', 'المحافظة: ' + (p?.governorate || 'غير محددة')),
      node('div', 'جهة العمل: ' + kind + ' — ' + r.employer_name),
      node('div', 'تاريخ التسجيل: ' + date),
      state,
    );
    const actions = node('div', '', 'actions');
    const action = (
      text: string,
      target: 'approved' | 'suspended' | 'rejected',
      style?: string,
    ) => {
      const button = node('button', text, style);
      button.type = 'button';
      button.addEventListener('click', () => {
        void changeStatus(r.profile_id, target, button);
      });
      actions.append(button);
    };
    if (status === 'approved') {
      action('تعليق الحساب', 'suspended', 'suspend');
      if (nativeRep) {
        if (r.subscription_started_at && r.subscription_expires_at) {
          meta.append(
            node('div', 'بداية الاشتراك: ' + r.subscription_started_at),
            node('div', 'نهاية الاشتراك: ' + r.subscription_expires_at),
          );
        }
        const renew = node('button', 'تجديد الاشتراك 30 يوماً');
        renew.type = 'button';
        renew.addEventListener('click', () => {
          void renewMembership(r, renew);
        });
        actions.append(renew);
      }
    } else if (status !== 'pending_email') {
      action(status === 'pending' ? 'قبول المندوب' : 'إعادة تفعيل الحساب', 'approved');
      action('رفض الحساب', 'rejected', 'reject');
    }
    card.append(node('h3', p?.full_name || 'مندوب بدون اسم'), meta, actions);
    return card;
  });
  $('list').replaceChildren(...cards);
}
async function renewMembership(row: RepresentativeAccount, button: HTMLButtonElement) {
  if (
    !nativeRep ||
    !/^[0-9a-f-]{36}$/i.test(row.profile_id) ||
    !confirm('هل تريد تجديد الاشتراك لمدة 30 يوماً؟')
  )
    return;
  button.disabled = true;
  $('message').textContent = '';
  $('error').textContent = '';
  try {
    await nativeAdmin();
    await nativeRep.request('/v2/admin/representatives/' + row.profile_id + '/renew', 'POST', {
      expected_ends: row.subscription_expires_at ?? null,
    });
    await loadRepresentatives();
    $('message').textContent = 'تم تجديد اشتراك المندوب.';
  } catch {
    await loadRepresentatives();
    $('error').textContent =
      'تعذر تجديد الاشتراك. تحقق من الحالة والتواريخ الحالية قبل المحاولة مجدداً.';
    button.disabled = false;
  }
}
async function changeStatus(
  id: string,
  status: 'approved' | 'rejected' | 'suspended',
  button: HTMLButtonElement,
) {
  const prompts = {
    approved: 'هل تريد اعتماد هذا المندوب والسماح له باستخدام بوابة المندوبين؟',
    rejected: 'هل تريد رفض حساب هذا المندوب؟',
    suspended: 'هل تريد تعليق حساب هذا المندوب؟',
  };
  if (!confirm(prompts[status])) return;
  button.disabled = true;
  $('message').textContent = 'جارٍ تحديث حالة المندوب...';
  $('error').textContent = '';
  try {
    if (nativeRep) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw Error('Invalid account');
      await nativeAdmin();
      await nativeRep.request('/v2/admin/representatives/' + id + '/status', 'PUT', { status });
      $('message').textContent = 'تم تحديث حالة المندوب بنجاح.';
      await loadRepresentatives();
      return;
    }
    if (!db) throw Error();
    const { data, error } = await haderServiceRpc(db, 'admin_set_representative_status', {
      p_profile_id: id,
      p_status: status,
    });
    if (error) throw error;
    if (data !== true) throw new Error('لم يتم تأكيد تحديث الحالة.');
    $('message').textContent = 'تم تحديث حالة المندوب بنجاح.';
    await loadRepresentatives();
  } catch (e) {
    $('message').textContent = '';
    $('error').textContent = nativeRep
      ? 'تعذر تحديث الحالة.'
      : 'تعذر تحديث الحالة: ' + portalErrorMessage(e);
    button.disabled = false;
  }
}
if (nativeRep)
  nativeAdmin()
    .then(openPanel)
    .catch(() => void 0);
else
  db?.auth.getSession().then(async ({ data }) => {
    const user = data.session?.user;
    if (user && (await isAdmin(user))) await openPanel();
  });
