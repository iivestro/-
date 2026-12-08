// Explicit Django v2 service bindings for migrating original portal controllers.
// Authorization remains on Django; no caller-supplied account identity or legacy fallback.
type NativeProfessionalRole =
  | 'doctor'
  | 'center_doctor'
  | 'medical_center'
  | 'representative'
  | 'home_service_provider'
  | 'emergency_doctor';
type NativeProviderKind = 'lab' | 'nurse_male' | 'nurse_female';
type NativeOfferAudience = 'doctor' | 'center';
type NativeBookingKind = 'doctor' | 'center';
type NativeHomeProgress =
  | 'accepted'
  | 'rejected'
  | 'quoted'
  | 'en_route'
  | 'arrived'
  | 'completed'
  | 'results_ready';

function nativeUuid(value: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new Error('Invalid native UUID');
  return value;
}
function nativeNumberId(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid native numeric ID');
  return String(value);
}
class HaderNativeServices {
  constructor(private readonly transport: Pick<HaderNativeTransport, 'request'>) {}
  session() {
    return this.transport.request('/v2/session');
  }
  login(identifier: string, password: string) {
    return this.transport.request('/v2/session', 'POST', { identifier, password });
  }
  logout() {
    return this.transport.request('/v2/session', 'DELETE');
  }
  register(data: {
    phone: string;
    password: string;
    full_name: string;
    governorate: string;
    age: number;
  }) {
    return this.transport.request('/v2/patients', 'POST', data);
  }
  catalog(kind: 'specialties' | 'doctors' | 'centers', query = '', center?: string) {
    const params = new URLSearchParams({ q: query });
    if (center) params.set('center', nativeUuid(center));
    return this.transport.request('/v2/catalog/' + kind + '?' + params.toString());
  }
  bookings() {
    return this.transport.request('/v2/bookings');
  }
  createBooking(data: {
    kind: NativeBookingKind;
    doctor_id: string;
    center_id?: string;
    requested_date: string;
    notes?: string;
  }) {
    nativeUuid(data.doctor_id);
    if (data.center_id) nativeUuid(data.center_id);
    return this.transport.request('/v2/bookings', 'POST', data);
  }
  decideBooking(data: {
    kind: NativeBookingKind;
    appointment_id: string;
    action: 'confirm' | 'reject' | 'reschedule' | 'complete' | 'cancel';
    appointment_at?: string;
    rejection_reason?: string;
  }) {
    nativeUuid(data.appointment_id);
    return this.transport.request('/v2/bookings/decision', 'POST', data);
  }
  schedules(clinic: string) {
    return this.transport.request('/v2/clinics/' + nativeUuid(clinic) + '/schedule');
  }
  saveSchedules(
    clinic: string,
    daily_limit: number,
    shifts: {
      weekday: number;
      starts: string;
      ends: string;
      daily_limit?: number | null;
      is_available?: boolean;
    }[],
  ) {
    return this.transport.request('/v2/clinics/' + nativeUuid(clinic) + '/schedule', 'PUT', {
      daily_limit,
      shifts,
    });
  }
  queue() {
    return this.transport.request('/v2/queue');
  }
  checkIn(booking: string) {
    return this.transport.request('/v2/queue/checkin/' + nativeUuid(booking), 'POST');
  }
  updateQueue(id: number, status: 'called' | 'completed' | 'cancelled') {
    return this.transport.request('/v2/queue/' + nativeNumberId(id), 'PATCH', { status });
  }
  medicalHistory() {
    return this.transport.request('/v2/medical/history');
  }
  saveMedicalHistory(chronic_conditions: string, current_complaints: string) {
    return this.transport.request('/v2/medical/history', 'PUT', {
      chronic_conditions,
      current_complaints,
    });
  }
  medicalRecords() {
    return this.transport.request('/v2/medical/records');
  }
  clinicalRecords(patient: string) {
    return this.transport.request('/v2/clinical/patients/' + nativeUuid(patient) + '/records');
  }
  representativeSlots() {
    return this.transport.request('/v2/representatives/slots');
  }
  createRepresentativeSlot(starts: string, ends: string, capacity: number) {
    return this.transport.request('/v2/representatives/slots', 'POST', { starts, ends, capacity });
  }
  representativeVisits() {
    return this.transport.request('/v2/representatives/visits');
  }
  bookRepresentativeVisit(slot: number) {
    nativeNumberId(slot);
    return this.transport.request('/v2/representatives/visits', 'POST', { slot });
  }
  decideRepresentativeVisit(
    id: number,
    data: { status: 'approved'; entry_time: string } | { status: 'rejected' },
  ) {
    return this.transport.request(
      '/v2/representatives/visits/' + nativeNumberId(id),
      'PATCH',
      data,
    );
  }
  homeProviders() {
    return this.transport.request('/v2/home/providers');
  }
  homeRequests() {
    return this.transport.request('/v2/home/requests');
  }
  createHomeRequest(data: {
    provider: string;
    description: string;
    contact_phone?: string;
    address?: string;
    latitude?: number;
    longitude?: number;
  }) {
    nativeUuid(data.provider);
    return this.transport.request('/v2/home/requests', 'POST', data);
  }
  updateHomeRequest(
    id: number,
    data: { status: NativeHomeProgress; arrival?: string; quoted_price?: number; result?: string },
  ) {
    return this.transport.request('/v2/home/requests/' + nativeNumberId(id), 'PATCH', data);
  }
  decideHomeRequest(id: number, status: 'confirmed' | 'cancelled') {
    return this.transport.request('/v2/home/requests/' + nativeNumberId(id) + '/decision', 'POST', {
      status,
    });
  }
  homeDocuments(id: number) {
    return this.transport.request('/v2/home/requests/' + nativeNumberId(id) + '/files');
  }
  chats() {
    return this.transport.request('/v2/emergency/chats');
  }
  createChat() {
    return this.transport.request('/v2/emergency/chats', 'POST');
  }
  chatMessages(id: number) {
    return this.transport.request('/v2/emergency/chats/' + nativeNumberId(id) + '/messages');
  }
  claimChat(id: number) {
    return this.transport.request('/v2/emergency/chats/' + nativeNumberId(id) + '/messages', 'PUT');
  }
  sendChat(id: number, body: string) {
    return this.transport.request(
      '/v2/emergency/chats/' + nativeNumberId(id) + '/messages',
      'POST',
      { body },
    );
  }
  closeChat(id: number) {
    return this.transport.request(
      '/v2/emergency/chats/' + nativeNumberId(id) + '/messages',
      'DELETE',
    );
  }
  offers(audience?: NativeOfferAudience) {
    return this.transport.request('/v2/offers' + (audience ? '?audience=' + audience : ''));
  }
  publishOffer(audience: NativeOfferAudience, body: string) {
    return this.transport.request('/v2/offers', 'POST', { audience, body });
  }
  notices() {
    return this.transport.request('/v2/notifications');
  }
  markNoticeRead(id: number) {
    return this.transport.request('/v2/notifications/' + nativeNumberId(id) + '/read', 'PUT');
  }
  support() {
    return this.transport.request('/v2/support');
  }
  createTicket(subject: string, body: string) {
    return this.transport.request('/v2/support', 'POST', { subject, body });
  }
  replyTicket(id: number, body: string) {
    return this.transport.request('/v2/support/' + nativeNumberId(id), 'PATCH', { body });
  }
  invite(data: {
    role: NativeProfessionalRole;
    email: string;
    full_name: string;
    governorate: string;
    center?: string;
    daily_limit?: number;
    provider_kind?: NativeProviderKind;
  }) {
    if (data.center) nativeUuid(data.center);
    return this.transport.request('/v2/admin/invitations', 'POST', data);
  }
  activate(account_id: string, token: string, password: string) {
    return this.transport.request('/v2/activate', 'POST', {
      account_id: nativeUuid(account_id),
      token,
      password,
    });
  }
  renew(account: string, starts: string, ends: string) {
    return this.transport.request('/v2/admin/subscriptions/' + nativeUuid(account), 'PUT', {
      starts,
      ends,
    });
  }
  ownPhone() {
    return this.transport.request('/v2/profile/phone');
  }
  updatePhone(account: string, phone: string) {
    return this.transport.request('/v2/admin/profiles/' + nativeUuid(account) + '/phone', 'PUT', {
      phone,
    });
  }
  nextPage(next: string) {
    return this.transport.request(next);
  }
}
