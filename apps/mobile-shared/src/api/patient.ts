import { createTransport } from './transport';
import {
  canCancel, confirmCancellation, decodeBooking, decodeCenter, decodeDoctor, decodeNearby, decodeNearbyCenters,
  decodeNotice, decodePage, decodeQueue, integer, row, string, uuid, validateLocation,
  type Booking, type Doctor, type Row,
} from './patient-model';

export { canCancel } from './patient-model';
export type { Booking, Center, Doctor, NearbyDoctor, NearbyCenter, Notice, Queue } from './patient-model';

export type BookingDay = {day:string;status:'available'|'closed'|'full'|'existing'};

type Method = 'GET' | 'POST' | 'PUT';

/** Patient requests are bound to the same session before and after each operation. */
export function patientApi(origin: string, accountId: string) {
  const request = createTransport(origin);
  uuid(accountId);

  async function session() {
    const data = await request('/v2/session', row);
    if (data.role !== 'patient' || row(data.account).id !== accountId) {
      throw new Error('Session changed');
    }
    return string(data.csrfToken);
  }

  async function scoped<T>(path: string, decode: (value: unknown) => T, method: Method = 'GET', body?: unknown) {
    const csrf = await session();
    const result = await request(path, decode, { method, csrf, body });
    await session();
    return result;
  }

  function page<T>(path: string, decode: (data: Row) => T) {
    return scoped(path, (value) => decodePage(value, decode));
  }

  return {
    doctors: (query = '', centerId?: string) => page(
      '/v2/catalog/doctors?q=' + encodeURIComponent(query) +
        (centerId ? '&center=' + encodeURIComponent(uuid(centerId)) : ''),
      decodeDoctor,
    ),
    centers: (query = '') => page('/v2/catalog/centers?q=' + encodeURIComponent(query), decodeCenter),
    bookings: () => page('/v2/bookings', decodeBooking),
    notices: () => page('/v2/notifications', decodeNotice),
    queue: () => page('/v2/queue', decodeQueue),
    bookingDays: (doctor: Doctor) => scoped('/v2/clinics/'+uuid(doctor.id)+'/schedule', (value):BookingDay[] => {
      const data=row(value);
      if(!Array.isArray(data.booking_days)||![2,3].includes(data.booking_days.length))throw new Error('Invalid booking availability');
      const days=data.booking_days.map<BookingDay>(item=>{const d=row(item),day=string(d.day),status=d.status;
        if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||(status!=='available'&&status!=='closed'&&status!=='full'&&status!=='existing'))throw new Error('Invalid booking day');
        return {day,status};});
      if(new Set(days.map(d=>d.day)).size!==days.length)throw new Error('Duplicate booking days');
      return days;
    }),
    book: (doctor: Doctor, day: string) => scoped('/v2/bookings', (value) => uuid(row(value).id), 'POST', {
      kind: doctor.centerId ? 'center' : 'doctor',
      doctor_id: uuid(doctor.id),
      ...(doctor.centerId ? { center_id: uuid(doctor.centerId) } : {}),
      requested_date: day,
    }),
    nearby: (latitude: number, longitude: number) => {
      validateLocation(latitude, longitude);
      return scoped('/v2/providers/nearby?kind=doctors', decodeNearby, 'POST', { latitude, longitude });
    },
    nearbyCenters: (latitude:number,longitude:number) => {
      validateLocation(latitude,longitude);
      return scoped('/v2/providers/nearby?kind=centers',decodeNearbyCenters,'POST',{latitude,longitude});
    },
    cancel: (booking: Booking, reason?: string) => {
      if (!canCancel(booking)) throw new Error('Booking cannot be cancelled');
      return scoped('/v2/bookings/decision', (value) => confirmCancellation(value, booking), 'POST', {
        kind: booking.kind,
        appointment_id: uuid(booking.id),
        action: 'cancel',
        ...(reason !== undefined ? { cancellation_reason: reason.trim() } : {}),
      });
    },
    markRead: (id: number) => scoped('/v2/notifications/' + integer(id) + '/read', () => null, 'PUT'),
  };
}
