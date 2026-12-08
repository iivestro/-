(() => {
  type Doctor = { doctor_id: string; center_id: string | null; doctor__full_name: string };
  type Booking = {
    id: string;
    clinic_id: string;
    status: string;
    requested_date: string;
    appointment_at: string | null;
  };
  type Queue = {
    id: number;
    appointment_id: string;
    number: number;
    status: string;
    ahead: number;
  };
  type Notice = { body: string; title: string };
  type Session = { role: string | null };
  type Page<T> = { results: T[]; next: string | null };

  const $ = <K extends keyof PageElements>(id: K) => document.getElementById(id);
  const role = document.body.dataset.role;
  const transport = new HaderNativeTransport(location.origin);
  let catalog = new Map<string, Doctor>();
  const tz = 'Asia/Baghdad';
  const states: Record<string, string> = {
    pending: 'قيد المراجعة',
    confirmed: 'مؤكد',
    rejected: 'مرفوض',
    completed: 'مكتمل',
    cancelled: 'ملغى',
    waiting: 'بالانتظار',
    called: 'حان دورك',
  };
  const dateTime = new Intl.DateTimeFormat('ar-IQ', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: tz,
  });
  const local = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: tz,
  });
  const today = () => {
    const p = Object.fromEntries(
      local.formatToParts(new Date()).map(({ type, value }) => [type, value]),
    );
    return [p.year, p.month, p.day].join('-');
  };
  const say = (text: string) => {
    $('message').textContent = text;
  };
  const text = <K extends keyof HTMLElementTagNameMap>(tag: K, value: string) =>
    Object.assign(document.createElement(tag), { textContent: value });
  const formValues = (form: HTMLFormElement) =>
    Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value)]));
  function formInput(form: HTMLFormElement, name: string) {
    const input = form.elements.namedItem(name);
    if (!(input instanceof HTMLInputElement)) throw new Error('Missing portal field');
    return input;
  }
  const ResponseError = HaderNativeHttpError;
  const api = (path: string, method?: NativeMethod, data?: unknown) =>
    transport.request(path, method, data);
  async function list<T>(path: string | null) {
    const rows: T[] = [];
    const seen = new Set();
    while (path && !seen.has(path) && seen.size < 20) {
      seen.add(path);
      const page = (await api(path)) as Page<T>;
      rows.push(...page.results);
      path = page.next;
    }
    return rows;
  }
  function failure(error: unknown) {
    if (error instanceof ResponseError) {
      const messages: Record<number, string> = {
        400: 'البيانات غير صالحة. راجع الحقول والوقت وحاول مرة أخرى.',
        403: 'الطلب غير متاح لهذا الحساب. تأكد من بيانات الدخول والصلاحية.',
        404: 'العنصر غير موجود أو لا يتبع حسابك.',
        409: 'العملية غير متاحة في الحالة الحالية أو الموعد ممتلئ.',
        429: 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.',
      };
      say(messages[error.status] ?? 'تعذّر إكمال العملية.');
      return;
    }
    say('تعذّر الاتصال ببيئة التجربة.');
  }
  function bind<E extends HTMLElement>(
    element: E | null,
    event: 'submit' | 'click',
    run: (element: E) => Promise<void>,
  ) {
    if (!element) return;
    element.addEventListener(event, async (e) => {
      e.preventDefault();
      const control = e instanceof SubmitEvent ? e.submitter : element;
      const button = control instanceof HTMLButtonElement ? control : null;
      if (button?.disabled) return;
      if (button) button.disabled = true;
      say('');
      try {
        await run(element);
      } catch (error) {
        failure(error);
      } finally {
        if (button) button.disabled = false;
      }
    });
  }
  function render<T>(
    id: keyof PageElements,
    rows: T[],
    card: (row: T) => HTMLElement,
    empty: string,
  ) {
    $(id).replaceChildren(...(rows.length ? rows.map(card) : [text('p', empty)]));
  }
  function action(label: string, run: () => Promise<void>) {
    const button = text('button', label);
    button.type = 'button';
    bind(button, 'click', run);
    return button;
  }
  async function refresh() {
    const [bookings, queue, inbox, doctors] = await Promise.all([
      list<Booking>('/v2/bookings'),
      list<Queue>('/v2/queue'),
      role === 'patient' ? list<Notice>('/v2/notifications') : [],
      role === 'patient' ? list<Doctor>('/v2/catalog/doctors') : [],
    ]);
    if (role === 'patient') {
      catalog = new Map(doctors.filter((d) => !d.center_id).map((d) => [d.doctor_id, d]));
      const select = $('doctors'),
        selected = select.value;
      select.replaceChildren(
        ...[...catalog].map(([id, d]) =>
          Object.assign(text('option', d.doctor__full_name || 'طبيب التجربة'), { value: id }),
        ),
      );
      if (catalog.has(selected)) select.value = selected;
      select.required = true;
      const submit = $('booking').querySelector('button');
      if (submit) submit.disabled = !catalog.size;
      render('inbox', inbox, (n) => text('p', n.body || n.title), 'لا توجد إشعارات.');
    }
    render(
      'bookings',
      bookings,
      (b) => {
        const card = document.createElement('article');
        card.dataset.booking = b.id;
        const name = catalog.get(b.clinic_id)?.doctor__full_name;
        card.append(
          text('h3', name || (role === 'doctor' ? 'طلب مراجع' : 'موعد طبي')),
          text(
            'p',
            (states[b.status] || b.status) +
              ' • ' +
              (b.appointment_at ? dateTime.format(new Date(b.appointment_at)) : b.requested_date),
          ),
        );
        if (role === 'doctor' && b.status === 'pending') {
          const form = document.createElement('form'),
            label = text('label', 'وقت الموعد بتوقيت بغداد'),
            input = document.createElement('input');
          input.type = 'datetime-local';
          input.name = 'appointment_at';
          input.required = true;
          label.append(input);
          form.append(label, text('button', 'قبول وتحديد الموعد'));
          bind(form, 'submit', async () => {
            const stamp = input.value + ':00+03:00';
            await api('/v2/bookings/decision', 'POST', {
              kind: 'doctor',
              action: 'confirm',
              appointment_id: b.id,
              appointment_at: stamp,
            });
            await refresh();
            say('تم تأكيد الحجز.');
          });
          card.append(form);
        }
        if (
          role === 'doctor' &&
          b.status === 'confirmed' &&
          b.requested_date === today() &&
          !queue.some((q) => q.appointment_id === b.id)
        ) {
          card.append(
            action('تسجيل الحضور', async () => {
              await api('/v2/queue/checkin/' + b.id, 'POST');
              await refresh();
              say('تم تسجيل الحضور.');
            }),
          );
        }
        return card;
      },
      'لا توجد حجوزات.',
    );
    render(
      'queue',
      [...queue].sort((a, b) => a.number - b.number),
      (q) => {
        const card = document.createElement('article');
        card.dataset.queue = String(q.id);
        card.append(text('h3', 'رقم الدور: ' + q.number), text('p', states[q.status] || q.status));
        const actions = new Map<string, Map<string, () => void>>([
          ['patient', new Map([
            ['waiting', () => card.append(text('p', 'أمامك: ' + q.ahead))],
          ])],
          ['doctor', new Map([
            ['waiting', () => card.append(
              action('نادِ المراجع', async () => {
                await api('/v2/queue/' + q.id, 'PATCH', { status: 'called' });
                await refresh();
                say('تم نداء المراجع.');
              }),
            )],
            ['called', () => card.append(
              action('إنهاء الدور', async () => {
                await api('/v2/queue/' + q.id, 'PATCH', { status: 'completed' });
                await refresh();
                say('تم إنهاء الدور.');
              }),
            )],
          ])],
        ]);
        actions.get(role ?? '')?.get(q.status)?.();
        return card;
      },
      'لا يوجد دور مسجّل اليوم.',
    );
  }
  async function view(session: Session) {
    const ok = session.role === role;
    $('auth').hidden = ok;
    $('workspace').hidden = !ok;
    if (!ok && session.role) {
      say('أنت داخل بدور مختلف. سجّل الخروج للمتابعة.');
      const prior = document.getElementById('otherLogout');
      if (!prior) {
        const switchRole = action('الخروج من الحساب الآخر', logout);
        switchRole.id = 'otherLogout';
        $('auth').prepend(switchRole);
      }
    } else document.getElementById('otherLogout')?.remove();
    if (ok) await refresh();
  }
  async function logout() {
    await api('/v2/session', 'DELETE');
    for (const id of ['bookings', 'queue', 'inbox', 'doctors'] as const) $(id)?.replaceChildren();
    await view((await api('/v2/session')) as Session);
    say('تم تسجيل الخروج.');
  }
  bind($('login'), 'submit', async (form) => {
    const session = await api('/v2/session', 'POST', formValues(form));
    form.reset();
    await view(session as Session);
  });
  bind($('register'), 'submit', async (form) => {
    const values = formValues(form);
    await api('/v2/patients', 'POST', { ...values, age: Number(values.age) });
    formInput($('login'), 'identifier').value = values.phone ?? '';
    form.reset();
    const details = form.closest('details');
    if (details) details.open = false;
    say('تم إنشاء الحساب. سجّل الدخول بالهاتف.');
  });
  bind($('booking'), 'submit', async (form) => {
    const { doctor, date } = formValues(form);
    if (!doctor || !date || !catalog.has(doctor)) return;
    await api('/v2/bookings', 'POST', { kind: 'doctor', doctor_id: doctor, requested_date: date });
    await refresh();
    say('تم إرسال طلب الحجز.');
  });
  bind($('reload'), 'click', refresh);
  bind($('logout'), 'click', logout);
  if ($('booking')) formInput($('booking'), 'date').value = today();
  api('/v2/session')
    .then((session) => view(session as Session))
    .catch(failure);
})();
