export const PORTAL_NAVIGATE_EVENT = 'portal:navigate';

export function navigatePortal(nextUrl: string, replace = false) {
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (currentUrl !== nextUrl) {
    if (replace) {
      window.history.replaceState(null, '', nextUrl);
    } else {
      window.history.pushState(null, '', nextUrl);
    }
  }
  window.dispatchEvent(new Event(PORTAL_NAVIGATE_EVENT));
}
