import { removeStagePush } from '@hader/mobile-shared/notifications';
import { careApi, type Row } from '@hader/mobile-shared/care';
import { pickAndUpload } from '@hader/mobile-shared/files';
import { useMemo, useRef, useState } from 'react';
import type { Mode, Props } from '../features/dashboard-config';

export function useProDashboard({ origin, account, roles, portal, onLogout, demo }: Props) {
  const clinical = useMemo(
    () => (origin ? careApi(origin, account.id, roles) : null),
    [origin, account.id, roles],
  );
  const api = demo ?? clinical!;
  const lock = useRef(false);
  async function attach(
    kind: 'document' | 'image',
    field: 'file' | 'image',
    extra: Record<string, string>,
    upload: (data: FormData) => Promise<unknown>,
  ) {
    if (demo) {
      await upload(new FormData());
      return true;
    }
    return pickAndUpload(kind, field, extra, upload);
  }
  const [menu, setMenu] = useState(false);
  const [showHours, setShowHours] = useState(false);
  const [attachments, setAttachments] = useState<{
    key: string;
    rows: Row[];
    load: (row: Row) => ReturnType<ReturnType<typeof careApi>['recordFile']>;
  } | null>(null);
  const [mode, setMode] = useState<Mode | null>(null),
    [rows, setRows] = useState<Row[]>([]),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    [quote, setQuote] = useState('');
  const tabs: Mode[] =
    portal === 'doctor'
      ? account.role === 'center_doctor'
        ? ['bookings', 'queue', 'notices', 'support']
        : ['bookings', 'queue', 'slots', 'visits', 'notices', 'support']
      : portal === 'center'
        ? ['bookings', 'queue', 'notices', 'support']
        : portal === 'representative'
          ? ['slots', 'visits', 'notices', 'support']
          : portal === 'home-provider'
            ? ['home', 'notices', 'support']
            : ['notices', 'support'];
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch {
      setRows([]);
      setAttachments(null);
      setMessage('تعذر إكمال العملية. تحقق من الصلاحية وحدّث البيانات قبل تكرار الطلب.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function load(m: Mode) {
    setMode(m);
    setAttachments(null);
    setRows([]);
    setA('');
    setB('');
    setQuote('');
    const p = await (m === 'home' ? api.requests() : m === 'support' ? api.tickets() : api[m]());
    setRows(p.items);
    setMore(p.more);
  }
  function go(m: Mode) {
    setShowHours(false);
    setMenu(false);
    void run(() => load(m));
  }
  function home() {
    if (lock.current) return;
    setShowHours(false);
    setMode(null);
    setAttachments(null);
    setMenu(false);
    setRows([]);
    setA('');
    setB('');
    setQuote('');
    setMessage('');
  }
  function logout() {
    void run(async () => {
      try {
        if (!demo && origin) await removeStagePush(careApi(origin, account.id, roles));
      } finally {
        await onLogout();
      }
    });
  }
  function action(fn: () => Promise<unknown>, m: Mode) {
    void run(async () => {
      await fn();
      await load(m);
      setMessage('تم تنفيذ الطلب');
    });
  }
  const kind: 'center' | 'doctor' =
    portal === 'center' || account.role === 'center_doctor' ? 'center' : 'doctor';
  const quotePrice = /^\d{1,10}$/.test(quote.trim()) ? Number(quote.trim()) : null;
  const validQuote = quotePrice !== null && quotePrice <= 2147483647 && a.trim() !== '';
  const primary = tabs.filter((t) => t !== 'notices' && t !== 'support').slice(0, 2);
  return {
    clinical,
    api,
    attach,
    menu,
    setMenu,
    showHours,
    setShowHours,
    attachments,
    setAttachments,
    mode,
    setMode,
    rows,
    setRows,
    more,
    busy,
    message,
    setMessage,
    a,
    setA,
    b,
    setB,
    quote,
    setQuote,
    tabs,
    run,
    load,
    go,
    home,
    logout,
    action,
    kind,
    quotePrice,
    validQuote,
    primary,
  };
}
