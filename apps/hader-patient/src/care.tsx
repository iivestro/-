import { View, Text } from 'react-native';
import { PatientAction as Action, PatientLine as Line } from './design';
import type { CareProps } from './features/care-config';
import { usePatientCare } from './hooks/usePatientCare';
import { MedicalHistory } from './features/MedicalHistory';
import { HomeCareRequests } from './features/HomeCareRequests';
import { MedicalOffers } from './features/MedicalOffers';
import { PatientSupport } from './features/PatientSupport';
export { modeLabels, type CareMode } from './features/care-config';

export function PatientCare(props: CareProps) {
  const state = usePatientCare(props);
  const { mode, select, busy, message, more } = state;
  return (
    <View style={{ gap: 12 }}>
      <Action
        label="تحديث القسم"
        secondary
        icon="refresh"
        disabled={busy}
        onPress={() => select(mode)}
      />
      {busy && <Line>جاري تحميل البيانات...</Line>}

      <MedicalHistory
        mode={state.mode}
        api={state.api}
        clinical={state.clinical}
        demo={state.demo}
        rows={state.rows}
        setRows={state.setRows}
        busy={state.busy}
        a={state.a}
        setA={state.setA}
        b={state.b}
        setB={state.setB}
        title={state.title}
        setTitle={state.setTitle}
        run={state.run}
        attach={state.attach}
        setMessage={state.setMessage}
      />

      <HomeCareRequests
        mode={state.mode}
        api={state.api}
        clinical={state.clinical}
        demo={state.demo}
        rows={state.rows}
        other={state.other}
        busy={state.busy}
        a={state.a}
        setA={state.setA}
        b={state.b}
        setB={state.setB}
        provider={state.provider}
        setProvider={state.setProvider}
        run={state.run}
        load={state.load}
        attach={state.attach}
        setMessage={state.setMessage}
        cancelReasons={state.cancelReasons}
        setCancelReasons={state.setCancelReasons}
        files={state.files}
        setFiles={state.setFiles}
      />

      <MedicalOffers mode={state.mode} rows={state.rows} other={state.other} busy={state.busy} />
      <PatientSupport
        mode={state.mode}
        api={state.api}
        demo={state.demo}
        rows={state.rows}
        busy={state.busy}
        a={state.a}
        setA={state.setA}
        b={state.b}
        setB={state.setB}
        run={state.run}
        load={state.load}
        setMessage={state.setMessage}
      />
      {more && <Line>الصفحة الأولى فقط؛ بقية النتائج لم تُحمّل.</Line>}
      <Text accessibilityLiveRegion="polite" style={{ color: '#426575', textAlign: 'right' }}>
        {busy ? 'جاري الاتصال...' : message}
      </Text>
    </View>
  );
}
