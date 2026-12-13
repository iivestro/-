import {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {colors, PatientAction, PatientLine, SectionHeading} from './design';
import {type Terms} from './api/doctor-talk';

export function DoctorTalkConsent({terms, busy, doctor, onAccept, onReject}: {
  terms: Terms; busy: boolean; doctor: boolean; onAccept: (terms: Terms) => void; onReject: () => void;
}) {
  const [agreed, setAgreed] = useState(false);
  return <>
    <SectionHeading title={terms.title}/>
    {terms.text.split(/\n\s*\n/).map((paragraph, index) =>
      <PatientLine key={index}>{paragraph}</PatientLine>
    )}
    <Pressable accessibilityRole="checkbox" accessibilityState={{checked: agreed, disabled: busy}}
      disabled={busy} onPress={() => setAgreed(!agreed)} style={styles.checkbox}>
      <View style={[styles.square, agreed && styles.selected]}><Text style={styles.check}>{agreed ? '✓' : ''}</Text></View>
      <PatientLine>قرأت الشروط وفهمتها وأوافق عليها</PatientLine>
    </Pressable>
    <PatientAction label={doctor ? 'أوافق وأعلن التوفر' : 'أوافق وأبدأ المحادثة'}
      disabled={!agreed || busy} onPress={() => onAccept(terms)}/>
    <PatientAction label="عدم الموافقة والعودة" secondary disabled={busy} onPress={onReject}/>
  </>;
}

const styles = StyleSheet.create({
  checkbox: {flexDirection: 'row-reverse', alignItems: 'center', gap: 10, paddingVertical: 12},
  square: {width: 26, height: 26, borderWidth: 2, borderColor: colors.teal, borderRadius: 5, alignItems: 'center'},
  selected: {backgroundColor: colors.teal},
  check: {color: 'white', fontWeight: '800'},
});
