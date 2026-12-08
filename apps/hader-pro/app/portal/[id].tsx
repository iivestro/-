import { router, useLocalSearchParams } from 'expo-router';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProAuth } from '../../src/auth';
import { portals } from '../../src/portals';
import { MedicalIcon, colors } from '@hader/mobile-shared/design';
export default function Portal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const portal = portals.find((p) => p.id === id);
  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <Text style={s.title}>{portal?.title ?? 'بوابة غير موجودة'}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="الرجوع إلى البوابات"
          onPress={() => router.replace('/')}
        >
          <View style={s.back}>
            <MedicalIcon name="arrow" color="white" size={20} />
          </View>
        </Pressable>
      </View>
      {portal ? (
        <ProAuth key={portal.id} portal={portal.id} />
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
    backgroundColor: '#04374e',
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: 'white', fontSize: 19, fontWeight: 'bold', flexShrink: 1 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: '#ffffff22',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { margin: 16, padding: 20, borderRadius: 20, backgroundColor: 'white' },
  body: { textAlign: 'right', color: '#103c50', lineHeight: 26 },
});
