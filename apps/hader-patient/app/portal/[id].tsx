import { router, useLocalSearchParams } from 'expo-router';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { portals } from '../../src/portals';
import { PatientAuthPreview } from '../../src/auth-preview';
import { colors, MedicalIcon } from '../../src/design';
export default function Portal() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const initialMode = mode === 'login' ? 'login' : 'signup';
  const portal = portals.find((p) => p.id === id);
  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <Text style={s.title}>{portal?.title ?? 'بوابة غير موجودة'}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="الرجوع إلى الرئيسية"
          onPress={() => router.replace('/')}
        >
          <View style={s.back}>
            <MedicalIcon name="arrow" color="#ffffff" size={20} />
          </View>
        </Pressable>
      </View>
      {id === 'patient' ? (
        <PatientAuthPreview key={initialMode} initialMode={initialMode} />
      ) : (
        <View style={s.card}>
          <Text style={s.body}>هذه البوابة غير متاحة.</Text>
        </View>
      )}
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    backgroundColor: colors.navy,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: 'white', fontSize: 19, fontWeight: 'bold', flexShrink: 1 },
  back: {
    backgroundColor: '#ffffff1f',
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { margin: 16, padding: 20, borderRadius: 20, backgroundColor: 'white' },
  body: { textAlign: 'right', color: '#103c50', lineHeight: 26 },
});
