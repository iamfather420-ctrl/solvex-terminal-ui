/** Shared operator contract mirrors Full-Build SOLVEX_UNIVERSAL_OPERATOR_CATALOG_V1. */

export type OperatorAvailability =
  | "UNAVAILABLE"
  | "ROUTE_AVAILABLE"
  | "WORKER_CONFIGURED"
  | "HEALTH_UNKNOWN";

export type OperatorLifecycleStatus =
  | "SOURCE_PACKAGE_ONLY"
  | "ROUTE_AVAILABLE"
  | "BUILD_DISPATCHED"
  | "BUILD_COMPLETED"
  | "ARTIFACT_VERIFIED"
  | "INSTALL_VERIFIED"
  | "LAUNCH_VERIFIED"
  | "PHYSICAL_DEVICE_VERIFIED"
  | "MARKETPLACE_ELIGIBLE";

export interface OperatorStatusReport {
  id: string;
  displayName: string;
  availability: OperatorAvailability;
  platforms: string[];
  capabilities: string[];
  missingEnv: string[];
  workerConfigured: boolean;
  physicalDeviceVerified: false;
  maxClaimWithoutEvidence: OperatorLifecycleStatus;
  blockers: string[];
  adapterFamily?: string;
}

export interface UniversalOperatorCatalog {
  schema: "SOLVEX_UNIVERSAL_OPERATOR_CATALOG_V1";
  operators: OperatorStatusReport[];
  routeAvailableCount: number;
  workerConfiguredCount: number;
  unavailableCount: number;
  physicalDeviceVerifiedAny: false;
}

export type OperatorCatalogResponse = {
  state: "OPERATOR_CATALOG" | "AUTHORIZATION_REQUIRED" | string;
  tenant_id?: string;
} & Partial<UniversalOperatorCatalog>;

/** Backend path on Full-Build enterprise router. */
export const OPERATORS_CATALOG_PATH = "/api/enterprise/operators";

export async function fetchOperatorCatalog(
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; body: OperatorCatalogResponse }> {
  const response = await fetch(OPERATORS_CATALOG_PATH, {
    credentials: "include",
    cache: "no-store",
    ...init,
  });
  let body: OperatorCatalogResponse = { state: "OPERATOR_CATALOG" };
  try {
    body = await response.json() as OperatorCatalogResponse;
  } catch {
    body = { state: "INVALID_RESPONSE" };
  }
  return { ok: response.ok, status: response.status, body };
}
