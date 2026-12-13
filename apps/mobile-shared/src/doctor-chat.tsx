import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { ApiError, type Role } from './api/session';
import { createDoctorChat, type ChatMessage, type ChatPolicy } from './api/doctor-chat';
import {
  PatientAction,
  PatientLine,
  PatientPanel,
  SectionHeading,
  ServiceCard,
  colors,
} from './design';
import { pickAndUpload } from './files';
import { MedicalViewer } from './medical-viewer';

type Props = { origin: string; accountId: string; role: Role; professional?: boolean };
type Client = ReturnType<typeof createDoctorChat>;
type Status = Awaited<ReturnType<Client['status']>>;
type Page = Awaited<ReturnType<Client['messages']>>;

const title = 'تحدث مع طبيب';
const notice =
  'هذه الخدمة غير مخصصة للحالات الطارئة. في حالة طارئة، راجع أقرب مؤسسة صحية أو اتصل بالإسعاف فوراً.';
const retryMessage = 'تعذر إكمال الطلب. تحقق من الاتصال أو حالة توفر الطبيب.';

export function DoctorChatEntry({ origin, accountId, role, professional = false }: Props) {
  const api = useMemo(() => createDoctorChat(origin, accountId, [role]), [origin, accountId, role]);
  const [visible, setVisible] = useState(false);
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    let mounted = true;
    void api
      .status()
      .then(() => {
        if (mounted) setVisible(true);
      })
      .catch(() => {
        if (mounted) setVisible(false);
      });
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setOpened(false);
      else
        void api
          .status()
          .then(() => {
            if (mounted) setVisible(true);
          })
          .catch(() => {
            if (mounted) setVisible(false);
          });
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, [api]);

  if (!visible) return null;
  return (
    <>
      <ServiceCard
        title={title}
        description={professional ? 'التوفر وطلبات المحادثة' : 'راسل طبيباً عند توفره'}
        icon="support"
        onPress={() => setOpened(true)}
      />
      {opened && (
        <DoctorChat api={api} professional={professional} onClose={() => setOpened(false)} />
      )}
    </>
  );
}

function DoctorChat({
  api,
  professional,
  onClose,
}: {
  api: Client;
  professional: boolean;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [consent, setConsent] = useState<ChatPolicy | null>(null);
  const [draft, setDraft] = useState('');
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [earlier, setEarlier] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const threadId = useRef<string | undefined>(undefined);

  const clear = useCallback(() => {
    setPage(null);
    setDraft('');
    setOlder([]);
    setEarlier(undefined);
  }, []);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const next = await api.status();
      if (!mounted.current || current !== generation.current) return;
      if (next.thread?.id !== threadId.current || !next.thread?.started) clear();
      threadId.current = next.thread?.id;
      setStatus(next);
      if (next.thread?.started) {
        const messages = await api.messages(next.thread.id);
        if (mounted.current && current === generation.current) setPage(messages);
      }
    } catch (problem) {
      if (!mounted.current || current !== generation.current) return;
      setStatus(null);
      clear();
      setConsent(null);
      setError(
        problem instanceof ApiError && problem.status === 404
          ? 'الخدمة غير متاحة حالياً.'
          : retryMessage,
      );
    }
  }, [api, clear]);

  useEffect(() => {
    mounted.current = true;
    let fetching = false;
    async function poll() {
      if (fetching || busyRef.current || AppState.currentState !== 'active') return;
      fetching = true;
      await refresh();
      fetching = false;
    }
    void poll();
    const interval = setInterval(() => void poll(), 2500);
    return () => {
      mounted.current = false;
      generation.current++;
      clearInterval(interval);
    };
  }, [refresh]);

  async function run(work: () => Promise<void>, reload = true) {
    if (busyRef.current) return;
    busyRef.current = true;
    generation.current++;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch {
      if (mounted.current) setError(retryMessage);
    } finally {
      if (mounted.current) {
        if (reload) await refresh();
        setBusy(false);
      }
      busyRef.current = false;
    }
  }

  async function loadOlder(id: string, cursor: string) {
    const result = await api.messages(id, cursor);
    if (!mounted.current || threadId.current !== id) return;
    setOlder((prior) => [...result.messages, ...prior]);
    setEarlier(result.previous);
  }

  const thread = status?.thread;
  const cursor = earlier === undefined ? page?.previous : earlier;
  const currentConsent = consent?.digest === status?.policy.digest ? consent : null;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <SectionHeading title={title} />
        <PatientAction label="العودة" secondary onPress={onClose} />
        <PatientLine>{notice}</PatientLine>
        {!!error && (
          <View accessibilityLiveRegion="polite">
            <PatientLine>{error}</PatientLine>
          </View>
        )}
        {!status && (
          <PatientAction
            label="تحديث حالة الخدمة"
            secondary
            disabled={busy}
            onPress={() => void refresh()}
          />
        )}
        {status && !currentConsent && (
          <PatientPanel>
            <PatientLine>{status.available ? 'متاح' : 'غير متاح حالياً'}</PatientLine>
            {professional &&
              (status.accepted ? (
                <PatientAction
                  label={status.available ? 'أصبح غير متاح' : 'أصبح متاحاً لمدة ٥ دقائق'}
                  disabled={busy}
                  onPress={() => void run(() => api.availability(!status.available))}
                />
              ) : (
                <PatientAction
                  label="مراجعة الإقرار المهني"
                  disabled={busy}
                  onPress={() => setConsent(status.policy)}
                />
              ))}
            {!professional && !thread && (
              <PatientAction
                label="مراجعة الإقرار وبدء المحادثة"
                disabled={busy || !status.available}
                onPress={() => setConsent(status.policy)}
              />
            )}
          </PatientPanel>
        )}
        {currentConsent && (
          <ConsentForm
            key={currentConsent.digest}
            policy={currentConsent}
            professional={professional}
            disabled={busy || (!professional && !status?.available)}
            onDecline={() => setConsent(null)}
            onAccept={() =>
              void run(async () => {
                await api.consent(currentConsent, professional);
                if (mounted.current) setConsent(null);
              })
            }
          />
        )}
        {thread && (
          <>
            {!thread.started && <PatientLine>الطلب بانتظار قبول الطبيب.</PatientLine>}
            {professional && !thread.started && (
              <PatientAction
                label="قبول طلب المحادثة"
                disabled={busy}
                onPress={() => void run(() => api.accept(thread.id))}
              />
            )}
            <PatientAction
              label="إنهاء المحادثة"
              secondary
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await api.end(thread.id);
                  if (!mounted.current) return;
                  clear();
                  setStatus(null);
                })
              }
            />
            {thread.started && page && (
              <>
                {!!cursor && (
                  <PatientAction
                    label="عرض الرسائل السابقة"
                    secondary
                    disabled={busy}
                    onPress={() => void run(() => loadOlder(thread.id, cursor), false)}
                  />
                )}
                {combinedMessages(older, page.messages).map((message) => (
                  <PatientPanel key={message.id}>
                    <PatientLine>
                      {message.mine ? 'أنت' : professional ? 'المراجع' : 'الطبيب'}
                    </PatientLine>
                    {!!message.body && <PatientLine>{message.body}</PatientLine>}
                    {!!message.mime && (
                      <MedicalViewer
                        mime={message.mime}
                        load={() => api.image(thread.id, message)}
                        assertSession={api.assertSession}
                        disabled={busy}
                      />
                    )}
                  </PatientPanel>
                ))}
                <TextInput
                  style={styles.input}
                  accessibilityLabel="رسالتك"
                  placeholder="اكتب رسالتك"
                  value={draft}
                  onChangeText={setDraft}
                  maxLength={2000}
                  multiline
                  editable={!busy}
                />
                <PatientAction
                  label="إرسال الرسالة"
                  disabled={busy || !draft.trim()}
                  onPress={() =>
                    void run(async () => {
                      await api.send(thread.id, draft.trim());
                      if (mounted.current) setDraft('');
                    })
                  }
                />
                <PatientAction
                  label="إرسال صورة طبية"
                  secondary
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      await pickAndUpload('image', 'image', {}, (form) =>
                        api.upload(thread.id, form),
                      );
                    })
                  }
                />
                {professional && (
                  <PatientAction
                    label="توجيه المراجع إلى قسم الطوارئ"
                    secondary
                    disabled={busy}
                    onPress={() => void run(() => api.refer(thread.id))}
                  />
                )}
              </>
            )}
          </>
        )}
      </ScrollView>
    </Modal>
  );
}

function combinedMessages(older: ChatMessage[], latest: ChatMessage[]) {
  const messages = new Map([...older, ...latest].map((message) => [message.id, message]));
  return Array.from(messages.values()).sort(
    (a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id),
  );
}

function ConsentForm({
  policy,
  professional,
  disabled,
  onDecline,
  onAccept,
}: {
  policy: ChatPolicy;
  professional: boolean;
  disabled: boolean;
  onDecline: () => void;
  onAccept: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const label = 'قرأت الشروط وفهمتها وأوافق عليها';
  return (
    <PatientPanel>
      {policy.body.split('\n\n').map((paragraph, index) => (
        <PatientLine key={index}>{paragraph}</PatientLine>
      ))}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked }}
        onPress={() => setChecked((value) => !value)}
        style={styles.checkbox}
      >
        <View style={[styles.box, checked && styles.checked]} />
        <PatientLine>{label}</PatientLine>
      </Pressable>
      <PatientAction
        label={professional ? 'أوافق على الإقرار المهني' : 'أوافق وأبدأ المحادثة'}
        disabled={!checked || disabled}
        onPress={onAccept}
      />
      <PatientAction label="عدم الموافقة والعودة" secondary onPress={onDecline} />
    </PatientPanel>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.pale },
  content: { padding: 20, gap: 12, paddingTop: 56 },
  input: {
    backgroundColor: 'white',
    color: colors.ink,
    borderColor: colors.teal,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    textAlign: 'right',
  },
  checkbox: { flexDirection: 'row-reverse', alignItems: 'center', padding: 10, gap: 10 },
  box: { height: 24, width: 24, borderRadius: 5, borderWidth: 2, borderColor: colors.teal },
  checked: { backgroundColor: colors.teal },
});
