const test = require('node:test');
const assert = require('node:assert/strict');
const { isPortalNavigation, portalUrl } = require('../expo-preview/navigation.cjs');

test('allows portal pages, queries and fragments', () => {
  for (const path of ['', 'patients.html?tab=bookings#today']) {
    assert.equal(isPortalNavigation(portalUrl + path), true);
  }
});
test('keeps unrelated origins, sibling sites and local files outside the portal', () => {
  for (const url of ['https://example.org/', portalUrl + '../other/', 'file:///tmp/page', 'invalid']) {
    assert.equal(isPortalNavigation(url), false);
  }
});
