export type BookingKind = 'doctor' | 'center';
export type BookingRequest =
  | { kind: 'doctor'; doctor_id: string; requested_date: string; notes: string | null }
  | {
      kind: 'center';
      doctor_id: string;
      center_id: string;
      requested_date: string;
      notes: string | null;
    };
export interface BookingDecision {
  kind: BookingKind;
  appointment_id: string;
  action: string;
  appointment_at?: string | null;
  rejection_reason?: string | null;
}
export interface ApiFailure {
  data: null;
  error: { message: string };
}
export interface ApiSuccess<T> {
  data: T;
  error: null;
}
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;
export interface SessionClient {
  auth: {
    getSession(): Promise<{ data: { session: { access_token: string } | null }; error: unknown }>;
  };
}
export function isSuccessEnvelope(value: unknown): value is { success: true } {
  return (
    typeof value === 'object' && value !== null && 'success' in value && value.success === true
  );
}
