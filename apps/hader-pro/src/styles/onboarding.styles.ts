import { StyleSheet } from 'react-native';
import { colors } from '@hader/mobile-shared/design';

export const styles = StyleSheet.create({
  form: { gap: 10 },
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
