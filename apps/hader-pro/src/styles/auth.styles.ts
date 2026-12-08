import { StyleSheet } from 'react-native';
import { colors } from '@hader/mobile-shared/design';

export const styles = StyleSheet.create({
  content: { padding: 18, gap: 15, width: '100%', maxWidth: 640, alignSelf: 'center' },
  hero: { padding: 22, gap: 9, borderRadius: 26 },
  title: { fontSize: 25, fontWeight: '900', textAlign: 'right', color: 'white' },
  heroText: { fontSize: 13, lineHeight: 23, textAlign: 'right', color: '#dff7f2' },
  input: {
    minHeight: 54,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    backgroundColor: '#f6fafb',
    textAlign: 'right',
    color: colors.ink,
  },
});
