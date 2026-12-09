import type {careApi} from '@hader/mobile-shared/care';
export type PatientCareApi=Pick<ReturnType<typeof careApi>,'history'|'saveHistory'|'records'|'uploadRecord'|'homeFiles'|'uploadHome'|'providers'|'requests'|'requestHome'|'homeDecision'|'offers'|'tickets'|'ticket'>;
export type CareMode='history'|'nursing'|'lab'|'offers'|'support';
export const modeLabels:Record<CareMode,string>={history:'السجل الطبي',nursing:'التمريض المنزلي',lab:'المختبرات الطبية',offers:'العروض',support:'الدعم والخصوصية'};
export type CareProps={api:PatientCareApi;clinical:ReturnType<typeof careApi>|null;demo?:boolean;section:CareMode};
