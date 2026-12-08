import test from 'node:test';
import assert from 'node:assert/strict';
import { isPortalNavigation, portalUrl } from '../expo-preview/navigation.ts';

test('allows portal pages, queries and fragments', () => {
  for (const path of ['', 'patients.html?tab=bookings#today']) {
    assert.equal(isPortalNavigation(portalUrl + path), true);
  }
});
test('keeps unrelated origins, sibling sites and local files outside the portal', () => {
  for (const url of [
    'https://example.org/',
    portalUrl + '../other/',
    'file:///tmp/page',
    'invalid',
  ]) {
    assert.equal(isPortalNavigation(url), false);
  }
});
