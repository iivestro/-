import {
  isSuccessEnvelope,
  type ApiResult,
  type BookingRequest,
  type BookingDecision,
  type SessionClient,
} from './contracts';

export async function bookingGateway(
  client: SessionClient,
  configured: string | undefined,
  request:
    | { path: '/v1/bookings'; payload: BookingRequest }
    | { path: '/v1/bookings/decision'; payload: BookingDecision },
): Promise<ApiResult<{ success: true }> | null> {
  if (!configured) return null;
  try {
    const base = new URL(configured);
    if (
      base.protocol !== 'https:' ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      base.pathname !== '/'
    )
      throw new Error('invalid_gateway');
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    if (error || !session?.access_token) throw new Error('unauthorized');
    const response = await fetch(new URL(request.path, base), {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request.payload),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('booking_failed');
    const result: unknown = await response.json();
    if (!isSuccessEnvelope(result)) throw new Error('invalid_response');
    return { data: result, error: null };
  } catch {
    return {
      data: null,
      error: { message: 'تعذر تأكيد العملية. حدّث حجوزاتك قبل إعادة المحاولة.' },
    };
  }
}
