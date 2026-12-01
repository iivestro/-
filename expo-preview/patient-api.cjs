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
        id:kind+":"+row.id,kind,status:row.status,
        date:row.requested_date||row.arrival_date||null,
        appointmentAt:row.appointment_at||row.scheduled_at||null,arrivalTime:row.arrival_time||null
      }))),
      hasMore:results.some(({data})=>data.length===PAGE_SIZE)
    };
  }
  async function logout(session) {
    if (session?.token) await request("/auth/v1/logout?scope=local", session.token, "POST");
  }
  return { environment, login, bookings, logout };
}
module.exports = { createPatientApi, PAGE_SIZE };
