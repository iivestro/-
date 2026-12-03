import { portals } from './portals';
export type Audience = 'patient' | 'pro';
export function portalsFor(audience: Audience) { return portals.filter(p => audience === 'patient' ? p.id === 'patient' || p.id === 'emergency-chat' : p.id !== 'patient' && p.id !== 'emergency-chat'); }
