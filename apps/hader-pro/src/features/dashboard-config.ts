import type {careApi} from '@hader/mobile-shared/care';
export type ProApi=Pick<ReturnType<typeof careApi>,'bookings'|'decision'|'queue'|'checkin'|'queueStatus'|'slots'|'createSlot'|'visits'|'visit'|'visitDecision'|'requests'|'progress'|'uploadHome'|'notices'|'markRead'|'tickets'|'ticket'>;
import type {Glyph} from '@hader/mobile-shared/design';

export type Mode='bookings'|'queue'|'slots'|'visits'|'home'|'notices'|'support';
export const names:Record<Mode,string>={bookings:'الحجوزات',queue:'الدور الإلكتروني',slots:'أوقات استقبال المندوبين',visits:'زيارات المندوبين',home:'طلبات الرعاية المنزلية',notices:'الإشعارات',support:'الدعم'};
export type Props={account:{id:string;full_name:string;role?:string};roles:readonly string[];portal:string;onLogout:()=>Promise<void>}&({origin:string;demo?:never}|{origin?:never;demo:ProApi});
export const icons:Record<Mode,Glyph>={bookings:'bookings',queue:'queue',slots:'clock',visits:'doctors',home:'home',notices:'notices',support:'support'};
export const descriptions:Record<Mode,string>={bookings:'إدارة طلبات المراجعين ومواعيدهم',queue:'تنظيم دخول المراجعين',slots:'فترات استقبال المندوبين',visits:'متابعة طلبات الزيارات',home:'طلبات المختبر والتمريض والنتائج',notices:'مستجدات العمل',support:'التواصل مع الدعم'};
