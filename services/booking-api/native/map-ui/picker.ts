async function setupPicker(container: HTMLElement) {
  const form = container.closest('form');
  const latitude = form?.querySelector<HTMLInputElement>('input[name="latitude"]');
  const longitude = form?.querySelector<HTMLInputElement>('input[name="longitude"]');
  const status = container.parentElement?.querySelector<HTMLElement>('[data-map-status]');
  if (!latitude || !longitude || !status) return;
  status.textContent = 'جارٍ تحميل الخريطة…';
  try {
    const maplibre: typeof import('maplibre-gl') = await import('./maplibre-gl.mjs' as string);
    const initialLat = Number(latitude.value), initialLon = Number(longitude.value);
    const hasLocation = latitude.value !== '' && longitude.value !== '' &&
      Number.isFinite(initialLat) && Number.isFinite(initialLon) &&
      Math.abs(initialLat) <= 90 && Math.abs(initialLon) <= 180;
    const map = new maplibre.Map({
      container, style: 'https://tiles.openfreemap.org/styles/positron',
      center: hasLocation ? [initialLon, initialLat] : [44.335, 32],
      zoom: hasLocation ? 15 : 12, attributionControl: {compact: true},
    });
    map.addControl(new maplibre.NavigationControl({showCompass: false}), 'top-left');
    let marker: import('maplibre-gl').Marker | undefined;
    let ready = false;
    let failed = false;
    const failureMessage = 'تعذر تحميل الخريطة. تحقق من الاتصال وأعد تحميل الصفحة؛ لم يتم تغيير الموقع تلقائياً.';
    const showPoint = (lat: number, lon: number) => {
      if (!marker) {
        marker = new maplibre.Marker({color: '#087b97', draggable: true}).setLngLat([lon, lat]).addTo(map);
        marker.on('dragend', () => {
          if (!marker) return;
          const point = marker.getLngLat();
          setPoint(point.lat, point.lng);
        });
      } else {
        marker.setLngLat([lon, lat]);
      }
    };
    const setPoint = (lat: number, lon: number) => {
      if (!ready || failed || !Number.isFinite(lat) || !Number.isFinite(lon) ||
          Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      latitude.value = lat.toFixed(6);
      longitude.value = lon.toFixed(6);
      showPoint(lat, lon);
      status.textContent = 'تم تحديد الموقع. احفظ البيانات لتثبيته.';
    };
    const timeout = window.setTimeout(() => {
      if (!ready) status.textContent = failureMessage;
    }, 15000);
    map.on('idle', () => {
      if (ready || failed || !map.isStyleLoaded() || !map.areTilesLoaded()) return;
      ready = true;
      window.clearTimeout(timeout);
      if (hasLocation) showPoint(initialLat, initialLon);
      status.textContent = hasLocation
        ? 'الخريطة جاهزة. الموقع المسجل؛ اضغط لتغييره.'
        : 'الخريطة جاهزة. اختر موقع العيادة أو المركز.';
    });
    map.on('click', e => setPoint(e.lngLat.lat, e.lngLat.lng));
    map.on('error', () => {
      failed = true;
      ready = false;
      window.clearTimeout(timeout);
      marker?.setDraggable(false);
      status.textContent = failureMessage;
    });
  } catch {
    status.textContent = 'تعذر تشغيل الخريطة. يمكنك حفظ باقي البيانات دون تغيير الموقع.';
  }
}
document.querySelectorAll<HTMLElement>('[data-location-map]').forEach(el => void setupPicker(el));
