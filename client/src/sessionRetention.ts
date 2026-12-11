export type SessionProbe = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * The Full-Build tenant session is authoritative. A tRPC "Please login"
 * error alone is not sufficient to restart OIDC because another request may
 * have already established a valid sid session.
 */
export async function shouldRestartOidc(
  fetchImpl: SessionProbe = globalThis.fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl("/api/auth/tenant-session", {
      credentials: "include",
      cache: "no-store",
    });
    return response.status === 401 || response.status === 403;
  } catch {
    // A transport failure is not proof that the identity session expired.
    return false;
  }
}
