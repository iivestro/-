import {useEffect, useMemo, useState} from 'react';
import {useSessionVisible} from './session-guard';
import {ActivityIndicator, Alert, Modal, Platform, ScrollView, StyleSheet, TextInput, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {doctorTalkApi, talkTitle, type Message, type Room, type Terms} from './api/doctor-talk';
import {colors, PatientAction, PatientLine, PatientPanel, SectionHeading, ServiceCard} from './design';
import {DoctorTalkConsent} from './doctor-talk-consent';
import {pickAndUpload} from './files';
import {MedicalViewer} from './medical-viewer';
import {useDoctorTalk} from './use-doctor-talk';

type Props = {origin: string; accountId: string; doctor?: boolean; disabled?: boolean};

export function DoctorTalk({origin, accountId, doctor = false, disabled}: Props) {
  const [open, setOpen] = useState(false);
  const visible = useSessionVisible();
  // A native dialog owns a separate window; never retain it across a session concealment.
  useEffect(()=>{if(!visible)setOpen(false)},[visible]);
  return <>
    <ServiceCard title={talkTitle} description={doctor ? 'التوفر وطلبات المحادثة' : 'تواصل مع طبيب مرخّص'}
      icon="support" disabled={disabled} onPress={() => setOpen(true)}/>
    {open && visible && <TalkModal origin={origin} accountId={accountId} doctor={doctor} onClose={() => setOpen(false)}/>}
  </>;
}

function TalkModal({origin, accountId, doctor, onClose}: {
  origin: string; accountId: string; doctor: boolean; onClose: () => void;
}) {
  const api = useMemo(() => doctorTalkApi(origin, accountId, doctor), [origin, accountId, doctor]);
  const talk = useDoctorTalk(api);
  const [terms, setTerms] = useState<Terms | null>(null);
  const {busy, status, error, run, conceal} = talk;
  const refresh = () => void run(async () => undefined);

  function accept(agreement: Terms) {
    setTerms(null);
    void run(() => doctor ? api.availability(true, agreement) : api.start(agreement));
  }

  return <Modal visible animationType="slide" onRequestClose={() => terms ? setTerms(null) : onClose()}>
    <SafeAreaView style={styles.sheet}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}>
        {!!error && <View accessibilityLiveRegion="polite"><PatientLine>{error}</PatientLine></View>}
        {terms && status?.enabled && !status.room ?
          <DoctorTalkConsent terms={terms} busy={busy} doctor={doctor} onAccept={accept} onReject={() => setTerms(null)}/>
          : <>
            <SectionHeading title={talkTitle}/>
            <PatientPanel><PatientLine>هذه الخدمة ليست مخصصة للحالات الطارئة. راجع أقرب مؤسسة صحية أو اتصل بالإسعاف دون انتظار الرد.</PatientLine></PatientPanel>
            {!status && !error && <ActivityIndicator accessibilityLabel="جارٍ التحقق من توفر الخدمة" color={colors.teal}/>}
            {status && !status.enabled && <PatientLine>الخدمة غير متاحة حالياً.</PatientLine>}
            {status?.enabled && doctor && <>
              <PatientLine>{status.available ? 'أنت متاح لاستقبال الطلبات' : 'أنت غير متاح لاستقبال الطلبات'}</PatientLine>
              <PatientAction label={status.available ? 'تغيير الحالة إلى غير متاح' : 'إعلان التوفر لمدة ٣٠ دقيقة'}
                secondary disabled={busy} onPress={() => {
                  if (status.terms && !status.available) setTerms(status.terms);
                  else void run(() => api.availability(!status.available));
                }}/>
            </>}
            {status?.enabled && !doctor && !status.room && <>
              <PatientLine>{status.available ? 'طبيب متاح' : 'لا يوجد طبيب متاح حالياً.'}</PatientLine>
              <PatientAction label="بدء محادثة" disabled={busy || !status.available || !status.terms}
                onPress={() => setTerms(status.terms)}/>
            </>}
            {status?.room && <Conversation key={talk.roomEpoch} room={status.room} doctor={doctor}
              talk={talk} api={api}/>}
            {!!error && <PatientAction label="تحديث الحالة" secondary disabled={busy} onPress={refresh}/>}
            <PatientAction label="العودة" secondary onPress={onClose}/>
          </>
        }
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

function Conversation({room, doctor, talk, api}: {
  room: Room; doctor: boolean; talk: ReturnType<typeof useDoctorTalk>; api: ReturnType<typeof doctorTalkApi>;
}) {
  const [text, setText] = useState('');
  const [image, setImage] = useState<string>();
  const {busy, page, cursor, run, conceal, changePage} = talk;
  const close = () => Alert.alert('إنهاء المحادثة', 'ستُزال المحادثة ومرفقاتها من التطبيق فور إنهائها.', [
    {text: 'إلغاء', style: 'cancel'},
    {text: 'إنهاء المحادثة', style: 'destructive', onPress: () => void run(() => api.action(room.id, 'close'), conceal)},
  ]);
  return <>
    {room.started ? <>
      {page?.items.map(message => <ChatMessage key={message.id} api={api} room={room} message={message} busy={busy} open={image === message.id}
        toggle={() => setImage(image === message.id ? undefined : message.id)}/>)}
      {page?.before && <PatientAction label="عرض رسائل أقدم" secondary disabled={busy}
        onPress={() => changePage(page.before ?? undefined)}/>}
      {cursor && <PatientAction label="عرض آخر الرسائل" secondary disabled={busy} onPress={() => changePage()}/>}
      <TextInput accessibilityLabel="نص الرسالة" placeholder="اكتب رسالة" placeholderTextColor={colors.muted}
        style={styles.input} multiline editable={!busy} maxLength={2000} value={text} onChangeText={setText}/>
      <PatientAction label="إرسال الرسالة" disabled={busy || !text.trim()}
        onPress={() => void run(() => api.send(room.id, text.trim()), () => setText(''))}/>
      <PatientAction label="إرسال صورة طبية" secondary disabled={busy}
        onPress={() => void run(() => pickAndUpload('image', 'image', {}, data => api.upload(room.id, data)))}/>
      {doctor && <PatientAction label="توجيه المراجع إلى المستشفى" secondary disabled={busy}
        onPress={() => void run(() => api.action(room.id, 'refer'))}/>}
    </> : <>
      <PatientLine>{doctor ? 'طلب محادثة جديد' : 'طلبك بانتظار قبول الطبيب.'}</PatientLine>
      {doctor && <PatientAction label="قبول طلب المحادثة" disabled={busy}
        onPress={() => void run(() => api.action(room.id, 'accept'))}/>}
    </>}
    <PatientAction label="إنهاء المحادثة" secondary disabled={busy} onPress={close}/>
  </>;
}

function ChatMessage({api, room, message, busy, open, toggle}: {
  api: ReturnType<typeof doctorTalkApi>; room: Room; message: Message; busy: boolean; open: boolean; toggle: () => void;
}) {
  return <PatientPanel>
    <PatientLine>{message.sender === 'doctor' ? 'الطبيب' : 'المراجع'}</PatientLine>
    {!!message.mime && !open && <PatientAction label="عرض الصورة الطبية" secondary disabled={busy} onPress={toggle}/>}
    {!!message.mime && open && <><PatientAction label="إخفاء الصورة" secondary onPress={toggle}/><MedicalViewer mime={message.mime} disabled={busy} load={() => api.image(room.id, message)}
      assertSession={async () => {
        const current = await api.status();
        if (current.room?.id !== room.id || !current.room.started) throw new Error('Room unavailable');
      }}/></>}
    {!message.mime && <PatientLine>{message.text}</PatientLine>}
  </PatientPanel>;
}

const styles = StyleSheet.create({
  sheet: {flex: 1, backgroundColor: 'white'},
  content: {padding: 20, gap: 12},
  input: {minHeight: 72, borderWidth: 1, borderColor: colors.teal, borderRadius: 12,
    padding: 12, color: colors.ink, textAlign: 'right', writingDirection: 'rtl'},
});
