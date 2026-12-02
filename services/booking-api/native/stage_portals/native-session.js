"use strict";
// Django v2 transport: same HTTPS origin, cookie session, no Supabase fallback.
// This is deliberately independent of the legacy v1 JWT gateway.
class HaderNativeHttpError extends Error {
    status;
    constructor(status) {
        super("HTTP " + status);
        this.status = status;
    }
}
class HaderNativeTransport {
    csrf = "";
    origin;
    constructor(origin) {
        const base = new URL(origin);
        if (base.protocol !== "https:" || base.origin !== origin)
            throw new Error("A same-origin HTTPS deployment is required");
        this.origin = origin;
    }
    async request(path, method = "GET", data) {
        const url = new URL(path, this.origin);
        if (url.origin !== this.origin || !url.pathname.startsWith("/v2/") ||
            url.username || url.password || url.hash)
            throw new Error("Invalid native API route");
        const headers = { Accept: "application/json" };
        if (method !== "GET") {
            if (!this.csrf)
                throw new Error("Initialize the Django session first");
            headers["X-CSRFToken"] = this.csrf;
        }
        if (data !== undefined)
            headers["Content-Type"] = "application/json";
        const response = await fetch(url, {
            method, headers, credentials: "same-origin", cache: "no-store",
            redirect: "error", signal: AbortSignal.timeout(30000),
            body: data === undefined ? undefined : JSON.stringify(data),
        });
        if (!response.ok)
            throw new HaderNativeHttpError(response.status);
        if (url.pathname === "/v2/session" && method === "DELETE") {
            this.csrf = "";
            return null;
        }
        const body = await response.text();
        const result = body ? JSON.parse(body) : null;
        if (url.pathname === "/v2/session" && (method === "GET" || method === "POST")) {
            this.csrf = "";
            if (typeof result !== "object" || result === null ||
                !("csrfToken" in result) || typeof result.csrfToken !== "string" || !result.csrfToken)
                throw new Error("Invalid Django session response");
            this.csrf = result.csrfToken;
        }
        return result;
    }
}
