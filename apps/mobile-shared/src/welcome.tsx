import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ImageSourcePropType } from 'react-native';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { welcomeCopy, welcomeMode, welcomeTiming as t } from './welcome-plan';

function Waves() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 390 844"
      preserveAspectRatio="xMidYMid slice"
      style={StyleSheet.absoluteFill}
    >
      <Defs>
        <SvgGradient id="wave" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor="#B8EAE5" />
          <Stop offset="1" stopColor="#119A9D" />
        </SvgGradient>
      </Defs>
      <Path d="M0 0H264C173 22 155 96 0 155Z" fill="#B7E8E5" opacity={0.52} />
      <Path d="M0 0H172C115 39 86 100 0 116Z" fill="url(#wave)" opacity={0.48} />
      <Path
        d="M0 761C110 698 158 793 281 714C331 682 360 667 390 667V844H0Z"
        fill="#A5E3E0"
        opacity={0.58}
      />
      <Path
        d="M0 823C121 742 183 816 287 754C330 729 359 709 390 707V844H0Z"
        fill="url(#wave)"
        opacity={0.83}
      />
      <Path
        d="M278 86l20-12 20 12v24l-20 12-20-12zM318 110l20-12 20 12v24l-20 12-20-12zM30 675l20-12 20 12v24l-20 12-20-12z"
        fill="none"
        stroke="#49BDBA"
        strokeWidth={1.2}
        opacity={0.26}
      />
      <Path
        d="M298 91v14m-7-7h14M250 790h30l5-7 7 14 9-23 8 16h31"
        stroke="#FFFFFF"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={0.7}
      />
    </Svg>
  );
}

function WelcomeScreen({
  professional,
  onDone,
  brandSource,
}: {
  professional: boolean;
  onDone: () => void;
  brandSource: ImageSourcePropType;
}) {
  const { width, height } = useWindowDimensions();
  const size = Math.min(220, width * 0.49, height * 0.31);
  const logo = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const copy = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let active = true;
    let sequence: Animated.CompositeAnimation | undefined;
    let staticTimer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      if (active) onDone();
    };
    const deadline = setTimeout(done, t.deadline);
    const motion = (value: Animated.Value, toValue: number, duration: number) =>
      Animated.timing(value, {
        toValue,
        duration,
        useNativeDriver: true,
        easing: Easing.inOut(Easing.quad),
        isInteraction: false,
      });
    void Promise.all([
      AccessibilityInfo.isReduceMotionEnabled(),
      AccessibilityInfo.isScreenReaderEnabled(),
    ])
      .then(([reduced, reader]) => {
        if (!active) return;
        const mode = welcomeMode(reduced, reader);
        if (mode === 'skip') {
          done();
          return;
        }
        if (mode === 'static') {
          staticTimer = setTimeout(done, t.staticHold);
          return;
        }
        logo.setValue(0.2);
        scale.setValue(0.9);
        copy.setValue(0);
        sequence = Animated.sequence([
          Animated.parallel([
            motion(logo, 1, t.reveal),
            motion(scale, 1, t.reveal),
            motion(copy, 1, t.reveal),
          ]),
          motion(scale, 1.045, t.pulse),
          motion(scale, 1, t.settle),
          Animated.delay(t.hold),
          motion(fade, 0, t.exit),
        ]);
        sequence.start(({ finished }) => {
          if (finished) done();
        });
      })
      .catch(() => {
        if (active) staticTimer = setTimeout(done, t.staticHold);
      });
    return () => {
      active = false;
      clearTimeout(deadline);
      if (staticTimer !== undefined) clearTimeout(staticTimer);
      sequence?.stop();
    };
  }, [copy, fade, logo, onDone, scale]);
  const words = welcomeCopy(professional);
  return (
    <Animated.View accessibilityViewIsModal style={[s.overlay, { opacity: fade }]}>
      <LinearGradient
        colors={['#DDF5F3', '#FFFFFF', '#E6F7F4']}
        locations={[0, 0.48, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
        <Waves />
      </View>
      <SafeAreaView style={s.safe}>
        <View style={s.center}>
          <Animated.View style={{ opacity: logo, transform: [{ scale }], alignItems: 'center' }}>
            <Image
              source={brandSource}
              resizeMode="contain"
              accessible={false}
              style={{ width: size, height: size }}
            />
            <Text accessibilityRole="header" style={s.brand}>
              {words.title}
            </Text>
          </Animated.View>
          <Animated.View style={[s.copy, { opacity: copy }]}>
            <Text style={s.welcome}>{words.welcome}</Text>
            <Svg width={Math.min(width * 0.58, 220)} height={36} viewBox="0 0 220 36">
              <Path d="M2 18H78M142 18H218" stroke="#A4DAD6" strokeWidth={1.3} />
              <Path
                d="M84 18H96l5-8 6 14 9-21 8 27 6-12h7"
                fill="none"
                stroke="#0A9D98"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
            <Text style={s.subtitle}>{words.subtitle}</Text>
          </Animated.View>
        </View>
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="تخطي شاشة الترحيب"
          hitSlop={10}
          style={s.skip}
        >
          <Text style={s.skipText}>تخطي</Text>
        </Pressable>
      </SafeAreaView>
    </Animated.View>
  );
}

// One overlay per root mount, not per route or return from the background.
// Keep the navigator mounted underneath so the intro does not delay routing or session restoration.
export function WelcomeGate({
  children,
  professional = false,
  brandSource,
}: {
  children: ReactNode;
  professional?: boolean;
  brandSource: ImageSourcePropType;
}) {
  const [visible, setVisible] = useState(true);
  const dismiss = useCallback(() => setVisible(false), []);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    const state = AppState.addEventListener('change', (next) => {
      setForeground(next === 'active');
      if (next !== 'active') setFocused(true);
    });
    const blur = AppState.addEventListener('blur', () => setFocused(false));
    const focus = AppState.addEventListener('focus', () => setFocused(true));
    setForeground(AppState.currentState === 'active');
    return () => {
      state.remove();
      blur.remove();
      focus.remove();
    };
  }, []);
  const shielded = !foreground || !focused;
  const concealed = visible || shielded;
  return (
    <View style={s.root}>
      <View
        style={s.root}
        pointerEvents={concealed ? 'none' : 'auto'}
        accessibilityElementsHidden={concealed}
        importantForAccessibility={concealed ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {visible && (
        <WelcomeScreen professional={professional} onDone={dismiss} brandSource={brandSource} />
      )}
      {shielded && (
        <View accessibilityViewIsModal style={s.privacy}>
          <Image
            source={brandSource}
            resizeMode="contain"
            accessible={false}
            style={{ width: 92, height: 92 }}
          />
          <Text style={s.welcome}>حماية الخصوصية</Text>
          <Text style={s.subtitle}>المحتوى مخفي عند مغادرة التطبيق</Text>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1 },
  privacy: {
    ...StyleSheet.absoluteFill,
    zIndex: 110,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 100,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  safe: { flex: 1, paddingHorizontal: 24, paddingVertical: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28 },
  brand: {
    fontSize: 42,
    fontWeight: '900',
    color: '#075B65',
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  copy: { alignItems: 'center', gap: 5, width: '100%' },
  welcome: {
    fontSize: 24,
    fontWeight: '800',
    color: '#075B65',
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  subtitle: { fontSize: 16, color: '#346A70', textAlign: 'center', writingDirection: 'rtl' },
  skip: {
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#FFFFFFE6',
    borderRadius: 24,
  },
  skipText: { color: '#075B65', fontWeight: '600', fontSize: 14 },
});
