import {expect,test} from '@jest/globals';
import {proRoles,proPortalForRole,roleMap} from '../../apps/hader-pro/src/portal-roles';

test.each([
 ['doctor','doctor'],['center_doctor','doctor'],['talk_doctor','doctor'],
 ['medical_center','center'],['representative','representative'],
 ['home_service_provider','home-provider'],['hospital','hospital'],
])('restores professional role %s to its own portal',(role,portal)=>{
 expect(proPortalForRole(role)).toBe(portal);
 expect(proRoles).toContain(role);
 expect(Object.values(roleMap).flat()).toContain(role);
});
test('startup never routes patient, admin or unknown roles into Pro',()=>{
 for(const role of ['patient','admin','emergency_doctor','unknown','']){
  expect(proPortalForRole(role)).toBeUndefined();
  expect(proRoles).not.toContain(role);
 }
});
