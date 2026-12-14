/** Allow only the public guest session, problem, trial, and test-grant routes through the gateway. */
export function isGuestPreviewGatewayPath(suffix: string): boolean {
  return /^\/(?:identity|sessions(?:\/[0-9a-f-]{36}\/runs)?|workspace-sessions|workspace-sessions\/[0-9a-f-]{36}\/problems(?:\/[0-9a-f-]{36}(?:\/customer-trial)?)?|workspace-sessions\/[0-9a-f-]{36}\/jobs\/[0-9a-f-]{36}\/guest-test-grants)$/i.test(suffix);
}

/** Accept guest terminal entry from the public site and the terminal domain only. */
export function isGuestPreviewGatewayHost(host: string): boolean {
  return new Set(["uarefake.com", "www.uarefake.com", "uarefake.space", "www.uarefake.space"]).has(host.trim().toLowerCase());
}
