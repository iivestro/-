import {useCallback, useEffect, useRef, useState} from 'react';
import {AppState} from 'react-native';
import {type doctorTalkApi, type Page, type TalkStatus} from './api/doctor-talk';

export function useDoctorTalk(api: ReturnType<typeof doctorTalkApi>) {
  const [status, setStatus] = useState<TalkStatus | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [roomEpoch, setRoomEpoch] = useState(0);
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const room = useRef('');
  const mounted = useRef(false);
  const generation = useRef(0);
  const locked = useRef(false);
  const cursorRef = useRef<string | undefined>(undefined);

  const conceal = useCallback(() => {
    room.current = '';
    cursorRef.current = undefined;
    setCursor(undefined);
    setPage(null);
    setStatus(null);
    setRoomEpoch(value => value + 1);
  }, []);

  const refresh = useCallback(async (current: number) => {
    const currentContext = () => generation.current === current && mounted.current &&
      AppState.currentState === 'active';
    try {
      const next = await api.status();
      if (!currentContext()) return;
      const nextRoom = next.room?.id ?? '';
      if (room.current !== nextRoom) {
        conceal();
        room.current = nextRoom;
      }
      setStatus(next);
      setError('');
      if (next.room?.started) {
        const result = await api.messages(next.room.id, cursorRef.current);
        if (currentContext()) setPage(result);
      }
    } catch {
      if (currentContext()) {
        conceal();
        setError('تعذر تحميل المحادثة أو لم تعد متاحة.');
      }
    }
  }, [api, conceal]);

  useEffect(() => {
    mounted.current = true;
    let polling = false;
    const poll = async () => {
      if (locked.current || polling || AppState.currentState !== 'active') return;
      polling = true;
      try {
        await refresh(generation.current);
      } finally {
        polling = false;
      }
    };
    const subscription = AppState.addEventListener('change', state => {
      generation.current++;
      if (state === 'active') void poll();
      else conceal();
    });
    const timer = setInterval(() => void poll(), 4000);
    void poll();
    return () => {
      mounted.current = false;
      generation.current++;
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh, conceal]);

  async function run(action: () => Promise<unknown>, after?: () => void) {
    if (locked.current || AppState.currentState !== 'active') return;
    locked.current = true;
    setBusy(true);
    setError('');
    const current = ++generation.current;
    try {
      await action();
      if (mounted.current && generation.current === current && AppState.currentState === 'active') {
        after?.();
        await refresh(current);
      }
    } catch {
      if (mounted.current && generation.current === current) {
        await refresh(current);
        if (mounted.current && generation.current === current) {
          setError('تعذر إكمال الإجراء. حدّث الحالة وحاول مرة أخرى.');
        }
      }
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function changePage(before?: string) {
    void run(async () => {
      cursorRef.current = before;
      setCursor(before);
      setPage(null);
    });
  }

  return {status, page, cursor, roomEpoch, busy, error, run, conceal, changePage};
}
