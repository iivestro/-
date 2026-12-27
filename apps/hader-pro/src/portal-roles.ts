import type {Role} from '@hader/mobile-shared/session';

export const roleMap = {
  doctor: ['doctor', 'center_doctor', 'talk_doctor'],
  center: ['medical_center'],
  hospital: ['hospital'],
  representative: ['representative'],
  'home-provider': ['home_service_provider'],
} as const satisfies Record<string, readonly Role[]>;

export type ProPortal = keyof typeof roleMap;
export const proRoles: readonly Role[] = Object.values(roleMap).flat();

export function proPortalForRole(role: string): ProPortal | undefined {
  return (Object.keys(roleMap) as ProPortal[]).find(portal =>
    roleMap[portal].some(allowed => role === allowed),
  );
}
