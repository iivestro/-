import { View, Text, Pressable, TextInput, StyleSheet } from 'react-native';
import type { ReactNode } from 'react';
export function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.button, disabled && { opacity: 0.5 }]}
    >
      <Text style={s.white}>{label}</Text>
    </Pressable>
  );
}
export function Card({ children }: { children: ReactNode }) {
  return <View style={s.card}>{children}</View>;
}
export function Line({ children }: { children: ReactNode }) {
  return <Text style={s.line}>{children}</Text>;
}
export function Field({
  label,
  value,
  onChange,
  multiline = false,
  maxLength = 500,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  maxLength?: number;
  disabled?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Line>{label}</Line>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        maxLength={maxLength}
        editable={!disabled}
        style={[s.input, multiline && { minHeight: 84, textAlignVertical: 'top' }]}
      />
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    backgroundColor: 'white',
    borderColor: '#c1e5ec',
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  line: { color: '#103c50', textAlign: 'right', lineHeight: 24 },
  button: {
    backgroundColor: '#075f7b',
    borderRadius: 12,
    padding: 14,
    minHeight: 48,
    justifyContent: 'center',
  },
  white: { color: 'white', fontWeight: '700', textAlign: 'center' },
  input: {
    backgroundColor: 'white',
    color: '#103c50',
    borderColor: '#a9d3de',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 48,
    textAlign: 'right',
  },
});
