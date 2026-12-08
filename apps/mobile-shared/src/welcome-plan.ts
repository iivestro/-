export const welcomeTiming = {
  reveal: 420,
  pulse: 240,
  settle: 240,
  hold: 400,
  exit: 260,
  staticHold: 250,
  deadline: 1900,
} as const;

export type WelcomeMode = 'animate' | 'static' | 'skip';
export function welcomeMode(reducedMotion: boolean, screenReader: boolean): WelcomeMode {
  if (screenReader) return 'skip';
  return reducedMotion ? 'static' : 'animate';
}
export function welcomeCopy(professional: boolean) {
  return professional
    ? {
        title: 'حاضر برو',
        welcome: 'مرحباً بك في حاضر برو',
        subtitle: 'بوابتك لإدارة الرعاية الصحية',
      }
    : { title: 'حاضر', welcome: 'مرحباً بك في حاضر', subtitle: 'بوابتك للرعاية الصحية الرقمية' };
}
