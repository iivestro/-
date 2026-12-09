import type {careApi} from '../../mobile-shared/src/api/care';
export type ProApi=Pick<ReturnType<typeof careApi>,'bookings'|'decision'|'queue'|'checkin'|'queueStatus'|'slots'|'createSlot'|'visits'|'visit'|'visitDecision'|'requests'|'progress'|'uploadHome'|'notices'|'markRead'|'tickets'|'ticket'>;
