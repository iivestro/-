const portal = new URL('https://iivestro.github.io/-/');

export function isPortalNavigation(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.origin === portal.origin &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith(portal.pathname)
    );
  } catch {
    return false;
  }
}

export const portalUrl: string = portal.href;
