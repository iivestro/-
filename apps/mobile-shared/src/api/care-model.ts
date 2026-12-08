/** Response contracts shared by professional and home-care workflows. */
export type Row = Record<string, unknown>;

export function record(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid data');
  }
  return value as Row;
}

export function txt(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

export function num(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error('Invalid id');
  }
  return value;
}

export function uuid(value: unknown): string {
  const id = txt(value);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid id');
  }
  return id;
}

export type ClinicShift = {
  weekday: number;
  starts: string;
  ends: string;
  daily_limit: number | null;
  is_available: boolean;
};

export type ClinicSchedule = { daily_limit: number; shifts: ClinicShift[] };

function decodeShift(value: unknown): ClinicShift {
  const { weekday, starts, ends, is_available, daily_limit } = record(value);
  if (
    typeof weekday !== 'number' ||
    !Number.isInteger(weekday) ||
    weekday < 0 ||
    weekday > 6 ||
    typeof starts !== 'string' ||
    typeof ends !== 'string' ||
    typeof is_available !== 'boolean'
  ) {
    throw new Error('Invalid shift');
  }
  return {
    weekday,
    starts,
    ends,
    is_available,
    daily_limit: daily_limit === null ? null : num(daily_limit),
  };
}

export function decodeClinicSchedule(value: unknown): ClinicSchedule {
  const schedule = record(value);
  const limit = num(schedule.daily_limit);
  if (limit > 1000 || !Array.isArray(schedule.shifts) || schedule.shifts.length > 70) {
    throw new Error('Invalid schedule');
  }
  return { daily_limit: limit, shifts: schedule.shifts.map(decodeShift) };
}

export const managedPath = '/v2/clinics/managed';

export function decodeManagedClinics(value: unknown, base: URL) {
  const page = record(value);
  if (!Array.isArray(page.results)) throw new Error('Invalid clinic list');
  const next = typeof page.next === 'string' ? new URL(page.next, base) : null;
  if (next && (next.origin !== base.origin || next.pathname !== managedPath)) {
    throw new Error('Invalid clinic page');
  }
  return {
    items: page.results.map((item) => {
      const clinic = record(item);
      return { id: uuid(clinic.doctor_id), name: txt(clinic.doctor__full_name) };
    }),
    nextCursor: next?.searchParams.get('cursor') ?? null,
  };
}

export function decodeCarePage(value: unknown) {
  const page = record(value);
  if (!Array.isArray(page.results)) throw new Error('Invalid page');
  return { items: page.results.map(record), more: !!page.next };
}
