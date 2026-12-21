import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useRestoreSession, useSessionGuard, SessionBoundary } from '../../apps/mobile-shared/src/session-guard';
import { AppState, Text } from 'react-native';
import {useState} from 'react';
import { accountId, origin, account, anonymous, otherId } from './api-fixtures';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mounted: ReactTestRenderer[] = [];
const roles = ['patient'] as const;
async function renderHook<T>(hook: () => T) {
  let current!: T;
  function Harness() { current = hook(); return null; }
  await act(async () => { mounted.push(create(<Harness />)); });
  return () => current;
}
function response(data: unknown) {
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
}
afterEach(async () => {
  await act(async () => { for (const r of mounted.splice(0)) r.unmount(); });
  AppState.currentState = 'active';
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('session guard hides protected data in background and rejects a changed identity on return', async () => {
  AppState.currentState = 'active';
  let listener: (() => void) | undefined;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, fn) => {
    listener = () => fn(AppState.currentState); return { remove };
  });
  const invalid = jest.fn();
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(account()))
    .mockResolvedValueOnce(response(account('patient', otherId)));
  const state = await renderHook(() => useSessionGuard(origin, accountId, roles, invalid));
  expect(state()).toBe(true);
  await act(async () => { AppState.currentState = 'background'; listener?.(); });
  expect(state()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => { AppState.currentState = 'active'; listener?.(); });
  expect(state()).toBe(false);
  expect(invalid).toHaveBeenCalledTimes(1);
});

test('session guard never contacts backend without a verified account scope', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const invalid = jest.fn();
  const state = await renderHook(() => useSessionGuard(origin, undefined, roles, invalid));
  expect(state()).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  expect(invalid).not.toHaveBeenCalled();
});

test('session restore verifies the backend session and fails closed on network error', async () => {
  const restored = jest.fn();
  const failure = jest.fn();
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(account()))
    .mockRejectedValueOnce(new Error('fixture')).mockResolvedValueOnce(response(anonymous));
  const first = await renderHook(() => useRestoreSession(origin, roles, restored, failure));
  expect(first()).toBe(false);
  expect(restored).toHaveBeenCalledWith(expect.objectContaining({ id: accountId }));
  const second = await renderHook(() => useRestoreSession(origin, roles, restored, failure));
  expect(second()).toBe(false);
  expect(restored).toHaveBeenLastCalledWith(null);
  expect(failure).toHaveBeenCalledTimes(1);
  const third = await renderHook(() => useRestoreSession(origin, roles, restored, failure));
  expect(third()).toBe(false);
  expect(restored).toHaveBeenLastCalledWith(null);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('same verified dashboard keeps navigation state while hidden and cannot mount before initial verification',async()=>{
 let renderer!:ReactTestRenderer;
 let change:((value:string)=>void)|undefined;
 function Screen(){const [page,setPage]=useState('home');change=setPage;return <Text>{page}</Text>}
 const boundary=(verified:boolean)=><SessionBoundary verified={verified}><Screen/></SessionBoundary>;
 await act(async()=>{renderer=create(boundary(false));mounted.push(renderer)});
 expect(renderer.root.findAllByType(Screen)).toHaveLength(0);
 await act(async()=>renderer.update(boundary(true)));
 await act(async()=>change?.('nearby'));
 await act(async()=>renderer.update(boundary(false)));
 expect(renderer.root.findAll(n=>n.type===('View' as unknown)&&n.props.accessibilityElementsHidden===true&&n.props.pointerEvents==='none'&&n.props.style.display==='none')).toHaveLength(1);
 await act(async()=>renderer.update(boundary(true)));
 expect(renderer.root.findAllByType(Text).some(n=>n.props.children==='nearby')).toBe(true);
});
