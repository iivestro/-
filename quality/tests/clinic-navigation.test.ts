import {expect,test} from '@jest/globals';
import {clinicNavigationLinks} from '../../apps/hader-patient/src/components/ClinicNavigation';
import {decodeDoctor,decodeCenter,decodeNearby,decodeNearbyCenters} from '../../apps/mobile-shared/src/api/patient-model';

test('routes only to fixed HTTPS map hosts and encodes the public clinic location',()=>{
 const links=clinicNavigationLinks({latitude:32,longitude:44});
 expect(links).toEqual({google:'https://www.google.com/maps/dir/?api=1&destination=32%2C44&dir_action=navigate',waze:'https://waze.com/ul?ll=32%2C44&navigate=yes&utm_source=hader'});
 for(const point of [{},{latitude:NaN,longitude:44},{latitude:91,longitude:44},{latitude:32,longitude:181}]){
  expect(clinicNavigationLinks(point)).toBeNull();
 }
});
test('catalog accepts registered coordinates but does not invent missing locations',()=>{
 const id='abcdef12-3456-4abc-8def-123456789abc';
 expect(decodeDoctor({doctor_id:id,doctor__full_name:'طبيب',center_id:null,latitude:32,longitude:44})).toMatchObject({latitude:32,longitude:44});
 expect(clinicNavigationLinks(decodeCenter({account_id:id,name:'مركز',latitude:null,longitude:null}))).toBeNull();
});

test('nearby results sort by geodesic distance and retain the medical center and specialty',()=>{
 const a='abcdef12-3456-4abc-8def-123456789abc',b='abcdef12-3456-4abc-8def-123456789abd';
 const base={latitude:32,longitude:44,specialty:'باطنية'};
 const result=decodeNearby([
  {...base,account_id:a,account__full_name:'بعيد',account__role:'doctor',distance_km:8},
  {...base,account_id:b,account__full_name:'قريب',account__role:'center_doctor',center_id:a,distance_km:2},
  {...base,account_id:b,account__full_name:'غير طبيب',account__role:'patient',distance_km:0},
 ]);
 expect(result.map(item=>item.id)).toEqual([b,a]);
 expect(result[0]).toMatchObject({centerId:a,specialty:'باطنية',latitude:32,longitude:44,distanceKm:2});
 expect(()=>decodeNearby([{...base,account_id:a,account__role:'doctor',account__full_name:'invalid',distance_km:-1}])).toThrow('Invalid distance');
});

test('medical centers remain distinct from doctors and sorted by distance',()=>{
 const a='abcdef12-3456-4abc-8def-123456789abc',b='abcdef12-3456-4abc-8def-123456789abd';
 expect(decodeNearbyCenters([
  {account_id:a,name:'Far',address:'Najaf',latitude:32,longitude:44,distance_km:6},
  {account_id:b,name:'Near',address:'Najaf',latitude:32.01,longitude:44,distance_km:1},
 ]).map(c=>c.id)).toEqual([b,a]);
});
