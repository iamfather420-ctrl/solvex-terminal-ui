/** Allow only the public guest identity, session, and run routes through the gateway. */
export function isGuestPreviewGatewayPath(suffix: string): boolean {
  return /^\/(?:identity|sessions(?:\/[0-9a-f-]{36}\/runs)?)$/i.test(suffix);
}
