import { COOKIE_NAME } from "@shared/const";

export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// SOLVEX OIDC is hosted by the existing Full-Build auth service. The same-origin
// gateway proxies /api/login and /api/callback, so the HttpOnly sid cookie is
// issued for this application host rather than attempting to share .com cookies.
export const startLogin = () => {
  const returnTo = window.location.pathname + window.location.search + window.location.hash;
  window.location.assign(`/api/login?return_to=${encodeURIComponent(returnTo)}`);
};
