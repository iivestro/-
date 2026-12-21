async function setupPicker(container:HTMLElement){
 const form=container.closest('form');
 const latitude=form?.querySelector<HTMLInputElement>('input[name="latitude"]');
 const longitude=form?.querySelector<HTMLInputElement>('input[name="longitude"]');
 const status=container.parentElement?.querySelector<HTMLElement>('[data-map-status]');
 if(!latitude||!longitude||!status)return;
 try{
  const maplibre:typeof import('maplibre-gl')=await import('./maplibre-gl.mjs' as string);
  const initialLat=Number(latitude.value),initialLon=Number(longitude.value);
  const hasLocation=latitude.value!==''&&longitude.value!==''&&Number.isFinite(initialLat)&&Number.isFinite(initialLon)&&Math.abs(initialLat)<=90&&Math.abs(initialLon)<=180;
  const map=new maplibre.Map({container,style:'https://tiles.openfreemap.org/styles/positron',center:hasLocation?[initialLon,initialLat]:[44.4,33.2],zoom:hasLocation?15:6,attributionControl:{compact:true}});
  map.addControl(new maplibre.NavigationControl({showCompass:false}),'top-left');
  let marker:import('maplibre-gl').Marker|undefined;
  const setPoint=(lat:number,lon:number)=>{
   if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;
   latitude.value=lat.toFixed(6);longitude.value=lon.toFixed(6);
   if(!marker){marker=new maplibre.Marker({color:'#087b97',draggable:true}).setLngLat([lon,lat]).addTo(map);
    marker.on('dragend',()=>{const point=marker!.getLngLat();setPoint(point.lat,point.lng)})}
   else marker.setLngLat([lon,lat]);
   status.textContent='تم تحديد الموقع. احفظ البيانات لتثبيته.';
  };
  if(hasLocation){setPoint(initialLat,initialLon);status.textContent='الموقع المسجل. اضغط على الخريطة لتغييره.';}
  map.on('click',e=>setPoint(e.lngLat.lat,e.lngLat.lng));
  map.on('error',()=>{if(!marker)status.textContent='تعذر تحميل جزء من الخريطة. تحقق من الاتصال وأعد المحاولة.';});
 }catch{status.textContent='تعذر تشغيل الخريطة. يمكنك حفظ باقي البيانات دون تغيير الموقع.';}
}
document.querySelectorAll<HTMLElement>('[data-location-map]').forEach(el=>void setupPicker(el));
