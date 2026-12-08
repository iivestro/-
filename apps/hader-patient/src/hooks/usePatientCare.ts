import { pickAndUpload } from '@hader/mobile-shared/files';
import { useEffect, useRef, useState } from 'react';
import { record, txt, type Row } from '@hader/mobile-shared/care';
import { demoForm } from '../demo';
import type { CareMode, CareProps } from '../features/care-config';

export function usePatientCare({ api, clinical, demo = false, section }: CareProps) {
  const lock = useRef(false);
  async function attach(
    kind: 'document' | 'image',
    field: 'file' | 'image',
    extra: Record<string, string>,
    upload: (data: FormData) => Promise<unknown>,
  ) {
    if (!demo) return pickAndUpload(kind, field, extra, upload);
    await upload(demoForm(extra));
    return true;
  }
  const [mode, setMode] = useState<CareMode>(section),
    [rows, setRows] = useState<Row[]>([]),
    [other, setOther] = useState<Row[]>([]),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    [provider, setProvider] = useState(''),
    [title, setTitle] = useState(''),
    [cancelReasons, setCancelReasons] = useState<Record<string, string>>({}),
    [files, setFiles] = useState<{ visit: number; rows: Row[] } | null>(null);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch {
      setRows([]);
      setOther([]);
      setFiles(null);
      setMessage('تعذر إكمال الطلب أو التحقق من الجلسة. حدّث القائمة قبل تكرار الطلب.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function load(next: CareMode) {
    setMode(next);
    setRows([]);
    setOther([]);
    setMore(false);
    setA('');
    setB('');
    setProvider('');
    setFiles(null);
    setTitle('');
    setCancelReasons({});
    const loadProviders = async (kinds: string[]) => {
      const p = await api.providers(),
        r = await api.requests();
      setRows(p.items.filter((x) => kinds.some((kind) => kind === x.kind)));
      setOther(r.items.filter((x) => kinds.some((kind) => kind === x.provider_kind)));
      setMore(p.more || r.more);
    };
    const loadTickets = async () => {
      const p = await api.tickets();
      setRows(p.items);
      setMore(p.more);
    };
    const handlers: Partial<Record<CareMode, () => Promise<void>>> = {
      history: async () => {
        const h = await api.history();
        if (h) {
          const x = record(h);
          setA(txt(x.chronic_conditions));
          setB(txt(x.current_complaints));
        }
        const r = await api.records();
        setRows(r.items);
        setMore(r.more);
      },
      nursing: () => loadProviders(['nurse_male', 'nurse_female']),
      lab: () => loadProviders(['lab']),
      offers: async () => {
        const d = await api.offers('doctor'),
          c = await api.offers('center');
        setRows(d.items);
        setOther(c.items);
        setMore(d.more || c.more);
      },
    };
    return (handlers[next] ?? loadTickets)();
  }
  const select = (m: CareMode) => void run(() => load(m));
  useEffect(() => {
    select(section);
  }, [section]);
  return {
    api,
    clinical,
    demo,
    mode,
    rows,
    setRows,
    other,
    more,
    busy,
    message,
    setMessage,
    a,
    setA,
    b,
    setB,
    provider,
    setProvider,
    title,
    setTitle,
    cancelReasons,
    setCancelReasons,
    files,
    setFiles,
    run,
    load,
    select,
    attach,
  };
}
