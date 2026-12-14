/** Allow only the public guest session, problem, trial, and test-grant routes through the gateway. */
export function isGuestPreviewGatewayPath(suffix: string): boolean {
  const uuid = "[0-9a-f-]{36}";
  return new RegExp(
    `^/(?:identity|sessions(?:/\\${uuid}/runs)?|workspace-sessions|workspace-sessions/\\${uuid}/problems(?:/\\${uuid}(?:/customer-trial)?)?|workspace-sessions/\\${uuid}/jobs/\\${uuid}/guest-test-grants)$`,
    "i",
  ).test(suffix);
}

/** Accept guest terminal entry from the public site and the terminal domain only. */
export function isGuestPreviewGatewayHost(host: string): boolean {
  return new Set(["uarefake.com", "www.uarefake.com", "uarefake.space", "www.uarefake.space"]).has(host.trim().toLowerCase());
}
