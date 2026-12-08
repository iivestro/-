import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { serviceRoutes, servicePayload, isServiceName } from '../src/shared/api/service-routes.ts';

test('shared service routes match the live browser adapter', () => {
  const source = fs.readFileSync(
    new URL('../assets/js/api/service-gateway.js', import.meta.url),
    'utf8',
  );
  const context = vm.createContext({});
  vm.runInContext(source, context);
  const browserRoutes = JSON.parse(
    vm.runInContext('JSON.stringify(HADER_SERVICE_ROUTES)', context),
  );
  assert.equal(Object.keys(serviceRoutes).length, 19);
  assert.deepEqual(JSON.parse(JSON.stringify(serviceRoutes)), browserRoutes);
  for (const name of Object.keys(serviceRoutes)) {
    assert.ok(isServiceName(name));
    const args = { p_action: 'fixture', p_data: { marker: true } };
    const shape = browserRoutes[name][2];
    const expected =
      shape === 'visit'
        ? { action: args.p_action, data: args.p_data }
        : shape === 'empty'
          ? {}
          : { action: name, data: args };
    assert.deepEqual(servicePayload(name, args), expected);
  }
  assert.equal(isServiceName('toString'), false);
});
