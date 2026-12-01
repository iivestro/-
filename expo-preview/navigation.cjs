const portal = new URL('https://iivestro.github.io/-/');

function isPortalNavigation(value) {
  try {
    const url = new URL(value);
    return url.origin === portal.origin && !url.username && !url.password &&
      url.pathname.startsWith(portal.pathname);
  } catch {
    return false;
  }
}

module.exports = { portalUrl: portal.href, isPortalNavigation };
