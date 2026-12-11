import { COOKIE_NAME } from "@shared/const";

export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Route the terminal's sign-in entry point to Neon Auth. Keep the requested
// terminal destination so a successful login returns to the page the visitor opened.
export const startLogin = () => {
  const returnTo = window.location.pathname + window.location.search + window.location.hash;
  window.location.assign(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
};
