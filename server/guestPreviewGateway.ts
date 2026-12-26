/** Allow only the public guest session, problem, trial, and proof routes through the gateway. */
export function isGuestPreviewGatewayPath(suffix: string): boolean {
  return /^\/(?:identity|sessions(?:\/[0-9a-f-]{36}\/runs)?|workspace-sessions|workspace-sessions\/[0-9a-f-]{36}\/catalog|workspace-sessions\/[0-9a-f-]{36}\/problems(?:\/[0-9a-f-]{36}(?:\/customer-trial)?)?|workspace-sessions\/[0-9a-f-]{36}\/jobs\/[0-9a-f-]{36}\/(?:guest-test-grants|independent-assessment|customer-evidence|build-software-artifact|software-artifact))$/i.test(suffix);
}

/** Restrict guest reads to receipt/status/catalog/evidence routes; writes remain POST-only. */
export function isGuestPreviewGatewayMethod(method: string, suffix: string): boolean {
  const normalized = method.trim().toUpperCase();
  if (normalized === "POST") return isGuestPreviewGatewayPath(suffix) && !suffix.endsWith("/software-artifact");
  if (normalized !== "GET") return false;
  return /^\/workspace-sessions\/[0-9a-f-]{36}\/(?:catalog|problems(?:\/[0-9a-f-]{36})?|jobs\/[0-9a-f-]{36}\/(?:customer-evidence|software-artifact))$/i.test(suffix);
}

/** Accept guest terminal entry from the public site and the terminal domain only. */
export function isGuestPreviewGatewayHost(host: string): boolean {
  return new Set(["uarefake.com", "www.uarefake.com", "uarefake.space", "www.uarefake.space"]).has(host.trim().toLowerCase());
}
