const RESOURCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type VerificationJobQuery = {
  present: boolean;
  jobId: string | null;
  invalid: boolean;
};

export function isVerificationJobId(value: string | null | undefined): value is string {
  return typeof value === "string" && RESOURCE_ID.test(value);
}

/** Backend and marketplace verification links use `/workspace?job=<jobId>`. */
export function verificationJobFromSearch(search: string): VerificationJobQuery {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (!params.has("job")) return { present: false, jobId: null, invalid: false };
  const raw = (params.get("job") ?? "").trim();
  if (!isVerificationJobId(raw)) return { present: true, jobId: raw || null, invalid: true };
  return { present: true, jobId: raw, invalid: false };
}

export function verificationRecordPath(jobId: string): string {
  return `/workspace?job=${encodeURIComponent(jobId)}`;
}

export function shouldOpenVerificationWorkspace(pathname: string, search: string): boolean {
  return pathname.replace(/\/$/, "") === "/workspace" && verificationJobFromSearch(search).present;
}
