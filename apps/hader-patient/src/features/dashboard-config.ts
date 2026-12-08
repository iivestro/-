import { modeLabels, type CareMode } from './care-config';
import type { PatientDemo } from '../demo';
import type {
  NearbyDoctor,
  Doctor,
  Center,
  Booking,
  Notice,
  Queue,
} from '@hader/mobile-shared/patient';
import type { Glyph } from '@hader/mobile-shared/design';

export type DirectoryTab = 'nearby' | 'doctors' | 'centers' | 'bookings' | 'notices' | 'queue';
export type Tab = 'home' | 'more' | DirectoryTab | CareMode;
export type Data =
  | { kind: 'nearby'; items: NearbyDoctor[] }
  | { kind: 'doctors'; items: Doctor[] }
  | { kind: 'centers'; items: Center[] }
  | { kind: 'bookings'; items: Booking[] }
  | { kind: 'notices'; items: Notice[] }
  | { kind: 'queue'; items: Queue[] };
export const labels: Record<Tab, string> = {
  home: 'الرئيسية',
  more: 'المزيد',
  nearby: 'أقرب طبيب إليّ',
  doctors: 'الأطباء',
  centers: 'المراكز الطبية',
  bookings: 'حجوزاتي',
  notices: 'الإشعارات',
  queue: 'الدور الإلكتروني',
  ...modeLabels,
};
export const services: { id: Tab; description: string; icon: Glyph; urgent?: boolean }[] = [
  { id: 'doctors', description: 'ابحث عن طبيب واحجز موعدك', icon: 'doctors' },
  { id: 'centers', description: 'استعرض المراكز والأطباء', icon: 'centers' },
  { id: 'lab', description: 'اطلب الفحوصات وتابع النتائج', icon: 'lab' },
  { id: 'nursing', description: 'رعاية تمريضية في منزلك', icon: 'home' },
  { id: 'history', description: 'معلوماتك الصحية وتقاريرك الطبية', icon: 'history' },
  { id: 'offers', description: 'عروض الأطباء والمراكز الطبية', icon: 'offers' },
];
export const nav: { id: Tab; label: string; icon: Glyph }[] = [
  { id: 'home', label: 'الرئيسية', icon: 'main' },
  { id: 'bookings', label: 'حجوزاتي', icon: 'bookings' },
  { id: 'queue', label: 'الدور', icon: 'queue' },
  { id: 'notices', label: 'التنبيهات', icon: 'notices' },
  { id: 'more', label: 'المزيد', icon: 'more' },
];
export function isCare(t: Tab): t is CareMode {
  return Object.hasOwn(modeLabels, t);
}
export function baghdadDay(offset: number) {
  return new Date(Date.now() + 3 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
}
export type DashboardProps = {
  account: { id: string; full_name: string };
  onLogout: () => Promise<void>;
} & ({ origin: string; demo?: never } | { origin?: never; demo: PatientDemo });
