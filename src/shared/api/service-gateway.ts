import { type ApiResult, type SessionClient } from './contracts';
import {
  serviceRoutes,
  servicePayload,
  isServiceName,
  type ServiceConfig,
  type ServiceFlag,
  type ServicePath,
} from './service-routes';
const endpoints: Record<ServiceFlag, readonly ServicePath[]> = {
  servicesApiUrl: [
    '/v1/visit-services',
    '/v1/home-services/directory',
    '/v1/representatives',
    '/v1/medical/history',
    '/v1/emergency/doctor',
  ],
  homeApiUrl: ['/v1/home-services/patient', '/v1/home-services/provider'],
  adminApiUrl: ['/v1/admin/actions'],
};
export async function serviceRequest(
  client: SessionClient,
  config: ServiceConfig,
  flag: ServiceFlag,
  path: ServicePath,
  payload: Record<string, unknown>,
): Promise<ApiResult<unknown> | null> {
  if (!Object.hasOwn(endpoints, flag) || !endpoints[flag].includes(path))
    return { data: null, error: { message: 'مسار الخدمة غير صالح.' } };
  const configured = config[flag];
  if (!configured) return null;
  try {
    const base = new URL(configured);
    if (
      base.protocol !== 'https:' ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      base.pathname !== '/'
    )
      throw Error('invalid_gateway');
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    if (error || !session?.access_token) throw Error('unauthorized');
    const response = await fetch(new URL(path, base), {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error('service_failed');
    const result: unknown = await response.json();
    if (
      typeof result !== 'object' ||
      result === null ||
      !('success' in result) ||
      result.success !== true ||
      !('data' in result) ||
      !Object.hasOwn(result, 'data')
    )
      throw Error('invalid_response');
    return { data: result.data, error: null };
  } catch {
    return {
      data: null,
      error: { message: 'تعذر تأكيد العملية. حدّث البيانات قبل إعادة المحاولة.' },
    };
  }
}
export interface RpcClient extends SessionClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<ApiResult<unknown>>;
}
export async function serviceRpc(
  client: RpcClient,
  config: ServiceConfig,
  name: string,
  args?: Record<string, unknown>,
): Promise<ApiResult<unknown>> {
  if (!isServiceName(name)) return { data: null, error: { message: 'الخدمة غير مدعومة.' } };
  const [flag, path] = serviceRoutes[name];
  if (!config[flag]) return args === undefined ? client.rpc(name) : client.rpc(name, args);
  const result = await serviceRequest(client, config, flag, path, servicePayload(name, args));
  return result ?? { data: null, error: { message: 'إعداد الخدمة غير متاح.' } };
}
