/** Validate patient API records before they reach the interface. */
export type Row = Record<string, unknown>;

export function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid response');
  }
  return value as Row;
}
export function string(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid field');
  return value;
}
export function uuid(value: unknown): string {
  const id = string(value);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid ID');
  }
  return id;
}
function optional(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
export function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Invalid number');
  }
  return value;
}

type PublicLocation={latitude?:number;longitude?:number};
export type Doctor = { id: string; name: string; specialty: string; centerId: string | null;
  qualification?:string; bio?:string; experience?:string; fee?:string; practice?:string; address?:string; centerName?:string;
} & PublicLocation;
function displayValue(value:unknown):string {
  return typeof value==='number'&&Number.isFinite(value)?String(value):optional(value);
}
function doctorDetails(data:Row) {
  return Object.fromEntries(Object.entries({qualification:optional(data.qualification),bio:optional(data.bio),experience:displayValue(data.experience_years),
    fee:displayValue(data.consultation_fee),practice:optional(data.practice__name),address:optional(data.center_address)||optional(data.practice__address),
    centerName:optional(data.center_name)}).filter(([,value])=>value!==''));
}
export type Center = { id: string; name: string; address: string } & PublicLocation;
export type Booking = {
  id: string;
  day: string;
  status: string;
  time: string;
  kind: 'doctor' | 'center';
  provider: string;
  patientsAhead?: number;
  cancellationReason?: string;
};
export type NearbyDoctor = Doctor & { distanceKm: number };
export type NearbyCenter = Center & { distanceKm: number };
export type Notice = { id: number; title: string; body: string; read: boolean };
export type Queue = { id: number; provider: string; number: number; ahead: number; status: string };

export function canCancel(booking: Booking) {
  return booking.status === 'pending' || booking.status === 'confirmed';
}

export function decodePage<T>(value: unknown, decode: (item: Row) => T) {
  const page = row(value);
  if (!Array.isArray(page.results)) throw new Error('Invalid page');
  return {
    items: page.results.map((item) => decode(row(item))),
    more: typeof page.next === 'string' && page.next.length > 0,
  };
}

function publicLocation(data:Row):PublicLocation {
 if(typeof data.latitude!=='number'||typeof data.longitude!=='number')return {};
 validateLocation(data.latitude,data.longitude);
 return {latitude:data.latitude,longitude:data.longitude};
}

export function decodeDoctor(data: Row): Doctor {
  return {
    id: uuid(data.doctor_id),
    name: string(data.doctor__full_name),
    specialty: optional(data.specialty__name_ar) || optional(data.specialty_name),
    centerId: data.center_id === null ? null : uuid(data.center_id),
    ...publicLocation(data),
    ...doctorDetails(data),
  };
}

export function decodeCenter(data: Row): Center {
  return { id: uuid(data.account_id), name: string(data.name), address: optional(data.address), ...publicLocation(data) };
}

export function decodeBooking(data: Row): Booking {
  const kind = data.kind;
  if (kind !== 'doctor' && kind !== 'center') throw new Error('Unknown booking kind');
  return {
    id: uuid(data.id),
    day: string(data.requested_date),
    status: string(data.status),
    time: optional(data.appointment_at),
    kind,
    provider: optional(data.provider_name),
    cancellationReason: optional(data.cancellation_reason),
    ...(data.patients_ahead == null ? {} : { patientsAhead: integer(data.patients_ahead) }),
  };
}

export function decodeNotice(data: Row): Notice {
  return { id: integer(data.id), title: optional(data.title), body: string(data.body), read: data.is_read === true };
}

export function decodeQueue(data: Row): Queue {
  return {
    id: integer(data.id),
    provider: optional(data.provider_name),
    number: integer(data.number),
    ahead: integer(data.ahead),
    status: string(data.status),
  };
}

export function validateLocation(latitude: number, longitude: number): void {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error('Invalid location');
  }
}

function distance(data:Row):number {
  if(typeof data.distance_km!=='number'||!Number.isFinite(data.distance_km)||data.distance_km<0)throw new Error('Invalid distance');
  return data.distance_km;
}

export function decodeNearbyCenters(value:unknown):NearbyCenter[]{
  if(!Array.isArray(value))throw new Error('Invalid nearby result');
  return value.map(row).map(item=>({...decodeCenter(item),distanceKm:distance(item)}))
    .sort((a,b)=>a.distanceKm-b.distanceKm);
}

export function decodeNearby(value: unknown): NearbyDoctor[] {
  if (!Array.isArray(value)) throw new Error('Invalid nearby result');
  return value.map(row).filter((item) => item.account__role === 'doctor' || item.account__role === 'center_doctor').map((item) => {
    const distanceKm=distance(item);
    const coordinates=publicLocation(item);
    return {
      id: uuid(item.account_id), name: string(item.account__full_name),
      specialty: optional(item.specialty), centerId: item.account__role==='center_doctor'?uuid(item.center_id):null, distanceKm,...coordinates,...doctorDetails(item),
    };
  }).sort((a, b) => a.distanceKm - b.distanceKm);
}

export function confirmCancellation(value: unknown, booking: Booking): null {
  const data = row(value);
  if (uuid(data.id) !== booking.id || data.status !== 'cancelled') {
    throw new Error('Cancellation not confirmed');
  }
  return null;
}
