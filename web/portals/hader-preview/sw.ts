"use strict";
const worker = globalThis as unknown as ServiceWorkerGlobalScope;
const CACHE = "hader-preview-shell-strict-v1";
const SHELL = [
  "./",
  "./index.html",
  "./balsam-theme.css",
  "./manifest.webmanifest",
  "./assets/balsam-192.png",
  "./assets/balsam-512.png",
  "./assets/js/admin/00-core.js",
  "./assets/js/admin/10-patients-appointments.js",
  "./assets/js/admin/20-doctors.js",
  "./assets/js/admin/30-representatives-emergency.js",
  "./assets/js/admin/40-center-management.js",
  "./assets/js/supabase-config.js",
  "./assets/js/patient/00-core-auth.js",
  "./assets/js/patient/10-emergency-chat.js",
  "./assets/js/patient/20-directory-booking.js",
  "./assets/js/patient/booking-form.js",
  "./assets/js/patient/booking-service.js",
  "./assets/js/patient/30-records-navigation.js",
  "./assets/js/doctor/00-session-schedule.js",
  "./assets/js/doctor/10-patient-appointments.js",
  "./assets/js/pages/appointment-dashboard.js",
  "./assets/js/doctor/20-representatives.js",
  "./assets/js/medical-center/00-account-session.js",
  "./assets/js/medical-center/10-dashboard.js",
  "./assets/js/medical-center/20-center-management.js",
  "./assets/js/pages/admin-doctor-photos-inline-01.js",
  "./assets/js/pages/admin-representatives-inline-01.js",
  "./assets/js/pages/emergency-chat-inline-01.js",
  "./assets/js/pages/emergency-inline-01.js",
  "./assets/js/pages/home-admin-inline-01.js",
  "./assets/js/pages/home-provider-inline-01.js",
  "./assets/js/pages/service-gateway.js",
  "./assets/js/pages/home-services-inline-01.js",
  "./assets/js/pages/index-inline-01.js",
  "./assets/js/pages/representative-inline-01.js",
  "./assets/js/pages/representatives-inline-01.js",
  "./assets/js/pages/visit-services-inline-01.js",
];
worker.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {}),
  );
  worker.skipWaiting();
});
worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) => key.startsWith("hader-preview-shell-") && key !== CACHE,
          )
          .map((key) => caches.delete(key)),
      );
      await worker.clients.claim();
    })(),
  );
});
worker.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== worker.location.origin ||
    !url.pathname.startsWith(new URL(worker.registration.scope).pathname)
  )
    return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(
          async () =>
            (await caches.match(request)) ||
            (await caches.match("./index.html")) ||
            Response.error(),
        ),
    );
    return;
  }
  if (/\.(?:css|png|svg|webmanifest|js)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
            return response;
          }),
      ),
    );
  }
});
