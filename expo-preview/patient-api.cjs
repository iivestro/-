const origins = Object.freeze({
  staging: "https://sfaatbfiwwbvobpvhwxo.supabase.co",
  production: "https://oejkeqlqkwdfropylxsv.supabase.co"
});
const PAGE_SIZE = 25;
function createPatientApi(environment, key, transport = globalThis.fetch) {
  if (!Object.hasOwn(origins, environment) || typeof key !== "string" || !key.startsWith("sb_publishable_")) return null;
  const root = origins[environment];
  async function request(path, token, method = "GET", body) {
    const result = await transport(root + path, {
      method, redirect: "error", cache: "no-store",
      headers: { apikey: key, Authorization: "Bearer " + (token || key), "Content-Type": "application/json",
        ...(path.startsWith("/functions/") ? { Origin: "https://iivestro.github.io" } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (!result.ok) throw new Error(result.status === 401 ? "unauthorized" : "request_failed");
    if (result.status === 204) return null;
    const raw = await result.text();
    return raw ? JSON.parse(raw) : null;
  }
  async function login(name, password) {
    let session;
    const full_name = name.trim().replace(/\s+/g, " ");
    if (!full_name || !password) throw new Error("invalid_credentials");
    if (environment === "staging") {
      const lookup = await request("/functions/v1/patient-username-auth", null, "POST", { action:"lookup", username:full_name });
      if (!lookup?.login_email) throw new Error("invalid_credentials");
      session = await request("/auth/v1/token?grant_type=password", null, "POST", { email:lookup.login_email, password });
    } else {
      const data = await request("/functions/v1/patient-auth", null, "POST", { mode:"login", full_name, password });
      session = data?.session;
    }
    if (typeof session?.access_token !== "string") throw new Error("invalid_session");
    const token = session.access_token;
    const user = await request("/auth/v1/user", token);
    if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(user?.id || "")) throw new Error("invalid_session");
    const profiles = await request("/rest/v1/profiles?select=role,approval_status&id=eq." + user.id, token);
    if (profiles?.length !== 1 || profiles[0].role !== "patient" || profiles[0].approval_status !== "approved") throw new Error("forbidden");
    return { token, userId:user.id };
  }
  async function bookings(session, page = 0) {
    if (!Number.isInteger(page) || page < 0 || page > 10000) throw new Error("invalid_page");
    if (!session?.token || !/^[0-9a-fA-F-]{36}$/.test(session.userId || "")) throw new Error("invalid_session");
    const suffix = "&patient_id=eq." + session.userId + "&order=created_at.desc,id.asc&limit=" + PAGE_SIZE + "&offset=" + (page*PAGE_SIZE);
    const targets = [
      ["doctor","appointments","id,status,requested_date,appointment_at"],
      ["center","center_appointments","id,status,requested_date,appointment_at"],
      ["home","home_service_requests","id,status,arrival_date,arrival_time,scheduled_at"]
    ];
    const results = await Promise.all(targets.map(async ([kind,table,select])=>{
      const data = await request("/rest/v1/" + table + "?select=" + select + suffix, session.token);
      if (!Array.isArray(data)) throw new Error("invalid_response");
      return { kind, data };
    }));
    return {
      rows: results.flatMap(({kind,data})=>data.map(row=>({
        id:kind+":"+row.id,bookingId:row.id,kind,status:row.status,
        date:row.requested_date||row.arrival_date||null,
        appointmentAt:row.appointment_at||row.scheduled_at||null,arrivalTime:row.arrival_time||null
      }))),
      hasMore:results.some(({data})=>data.length===PAGE_SIZE)
    };
  }
  const uuid = value => typeof value === "string" && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value);
  function checkSession(session) {
    if (!session?.token || !uuid(session.userId)) throw new Error("invalid_session");
  }
  async function directory(session, page = 0) {
    checkSession(session);
    if (!Number.isInteger(page) || page < 0 || page > 10000) throw new Error("invalid_page");
    const suffix = "&order=id.asc&limit=" + PAGE_SIZE + "&offset=" + (page * PAGE_SIZE);
    const [doctors, centers] = await Promise.all([
      request("/rest/v1/doctors?select=id,profiles!doctors_profile_id_fkey(full_name,role,approval_status),specialties(name_ar)&is_active=eq.true"+suffix, session.token),
      request("/rest/v1/center_doctors?select=id,center_id,full_name,specialty,profiles!center_doctors_profile_id_fkey(role,approval_status),medical_centers!inner(name,is_active)&is_active=eq.true&medical_centers.is_active=eq.true"+suffix, session.token)
    ]);
    if (!Array.isArray(doctors) || !Array.isArray(centers)) throw new Error("invalid_response");
    const approved = row => row.profiles?.role === "doctor" && row.profiles?.approval_status === "approved";
    return {rows:[
      ...doctors.filter(approved).map(row=>({key:"doctor:"+row.id,id:row.id,kind:"doctor",name:row.profiles.full_name||"طبيب",specialty:row.specialties?.name_ar||""})),
      ...centers.filter(approved).map(row=>({key:"center:"+row.id,id:row.id,kind:"center",centerId:row.center_id,name:row.full_name||"طبيب",specialty:[row.specialty,row.medical_centers?.name].filter(Boolean).join(" — ")}))
    ],hasMore:doctors.length===PAGE_SIZE||centers.length===PAGE_SIZE};
  }
  function baghdadDay(offset=0) {
    const parts = new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Baghdad",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
    return new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)+offset)).toISOString().slice(0,10);
  }
  async function schedules(session, target) {
    checkSession(session);
    if (!uuid(target?.id) || !["doctor","center"].includes(target.kind)) throw new Error("invalid_target");
    const center=target.kind==="center";
    const rows=await request("/rest/v1/"+(center?"center_doctor_schedules":"doctor_schedules")+"?select=day_of_week,start_time,end_time,is_available&is_available=eq.true&"+(center?"center_doctor_id":"doctor_id")+"=eq."+target.id,session.token);
    if(!Array.isArray(rows))throw new Error("invalid_response");
    return [0,1].map(offset=>({date:baghdadDay(offset),label:offset?"غداً":"اليوم"})).map(day=>({...day,slots:rows.filter(r=>Number(r.day_of_week)===new Date(day.date+"T12:00:00Z").getUTCDay()&&r.is_available===true)})).filter(day=>day.slots.length);
  }
  async function submitBooking(session,target,day,notes="") {
    checkSession(session);
    if (!uuid(target?.id)||!["doctor","center"].includes(target.kind)||![baghdadDay(),baghdadDay(1)].includes(day)||typeof notes!=="string"||notes.length>1000)throw new Error("invalid_booking");
    if(target.kind==="doctor"){
      const result=await request("/rest/v1/rpc/patient_request_doctor_appointment",session.token,"POST",{p_doctor_id:target.id,p_requested_date:day,p_notes:notes.trim()||null});
      if(result?.success!==true)throw new Error("booking_failed");
    }else{
      if(!uuid(target.centerId))throw new Error("invalid_booking");
      await request("/rest/v1/center_appointments",session.token,"POST",{patient_id:session.userId,center_id:target.centerId,center_doctor_id:target.id,requested_date:day,appointment_at:null,status:"pending",notes:notes.trim()||null});
    }
    return true;
  }
  async function cancelBooking(session,row) {
    checkSession(session);
    if(!uuid(row?.bookingId)||!["doctor","center"].includes(row.kind)||!["pending","approved","confirmed"].includes(row.status))throw new Error("invalid_booking");
    const result=await request("/rest/v1/rpc/"+(row.kind==="doctor"?"doctor_decide_appointment":"center_decide_appointment"),session.token,"POST",{p_appointment_id:row.bookingId,p_action:"cancel",p_appointment_at:null,p_rejection_reason:null});
    if(result?.success!==true)throw new Error("booking_failed");
  }
  async function logout(session) {
    if (session?.token) await request("/auth/v1/logout?scope=local", session.token, "POST");
  }
  return { environment, login, bookings, directory, schedules, submitBooking, cancelBooking, logout };
}
module.exports = { createPatientApi, PAGE_SIZE };
