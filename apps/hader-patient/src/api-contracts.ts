import type {patientApi} from '../../mobile-shared/src/api/patient';
import type {careApi} from '../../mobile-shared/src/api/care';
export type PatientCareApi=Pick<ReturnType<typeof careApi>,'history'|'saveHistory'|'records'|'uploadRecord'|'homeFiles'|'uploadHome'|'providers'|'requests'|'requestHome'|'homeDecision'|'offers'|'tickets'|'ticket'|'complaints'|'complaint'>;
export type PatientDemo={patient:ReturnType<typeof patientApi>;care:PatientCareApi};
