import {useEffect, useRef, useState} from 'react';
import {Alert, AppState, Image, Platform} from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {PatientAction, PatientLine} from './design';
import type {PrivateDocument} from './api/private-document';

type Props = {
  mime: string;
  load: () => Promise<PrivateDocument>;
  assertSession: () => Promise<void>;
  disabled?: boolean;
};

let sequence = 0;
const activeFolders = new Set<string>();

// Remove only our own abandoned cache directories. A live share is excluded;
// normal completion removes it in finally. Retry on the next startup/open.
export async function cleanupMedicalCache() {
  if (Platform.OS === 'web' || !FS.cacheDirectory) return;
  const root = FS.cacheDirectory;
  for (const name of await FS.readDirectoryAsync(root)) {
    if (!/^hader-medical-\d+-\d+$/.test(name)) continue;
    const folder = root + name;
    if (!activeFolders.has(folder)) await FS.deleteAsync(folder, {idempotent: true});
  }
}

export function MedicalViewer({mime, load, assertSession, disabled}: Props) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const locked = useRef(false);

  useEffect(() => {
    active.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') setImage('');
    });
    return () => {
      active.current = false;
      listener.remove();
    };
  }, []);

  function stillVisible() {
    return active.current && AppState.currentState === 'active';
  }

  async function run(work: () => Promise<void>) {
    if (locked.current || !stillVisible()) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch {
      if (active.current) setError('تعذر فتح المرفق أو انتهت صلاحية الجلسة.');
    } finally {
      locked.current = false;
      if (active.current) setBusy(false);
    }
  }

  async function openPdf(document: PrivateDocument) {
    if (Platform.OS === 'web' || !FS.cacheDirectory || !await Sharing.isAvailableAsync()) {
      throw new Error('Device file viewer unavailable');
    }
    await cleanupMedicalCache();
    const folder = FS.cacheDirectory + 'hader-medical-' + Date.now() + '-' + sequence++;
    activeFolders.add(folder);
    try {
      await FS.makeDirectoryAsync(folder);
      const uri = folder + '/medical-report.pdf';
      await FS.writeAsStringAsync(uri, document.base64, {encoding: FS.EncodingType.Base64});
      await assertSession();
      if (stillVisible()) {
        await Sharing.shareAsync(uri, {mimeType: 'application/pdf', UTI: 'com.adobe.pdf',
          dialogTitle: 'فتح التقرير الطبي'});
      }
    } finally {
      try { await FS.deleteAsync(folder, {idempotent: true}); }
      finally { activeFolders.delete(folder); }
    }
  }

  function open() {
    if (mime === 'application/pdf') {
      Alert.alert('فتح التقرير عبر الجهاز', 'سيستلم التطبيق الذي تختاره نسخة من التقرير الطبي.', [
        {text: 'إلغاء', style: 'cancel'},
        {text: 'متابعة', onPress: () => void run(async () => {
          const document = await load();
          if (document.mime === 'application/pdf' && stillVisible()) await openPdf(document);
        })},
      ]);
      return;
    }
    void run(async () => {
      const document = await load();
      if (document.mime !== 'application/pdf' && stillVisible()) {
        setImage('data:' + document.mime + ';base64,' + document.base64);
      }
    });
  }

  return <>
    <PatientAction label="فتح المرفق" secondary disabled={disabled || busy} onPress={open}/>
    {!!error && <PatientLine>{error}</PatientLine>}
    {!!image && <>
      <Image source={{uri: image}} style={{width: '100%', height: 240}} resizeMode="contain"
        accessibilityLabel="صورة المرفق الطبي"/>
      <PatientAction label="إغلاق الصورة" secondary onPress={() => setImage('')}/>
    </>}
  </>;
}
