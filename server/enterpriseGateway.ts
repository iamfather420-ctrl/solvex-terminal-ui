export {
  isUpstreamApiPath,
  isLocalApiPath,
  resolveApiPath,
  browserFacingLocation,
  kineticUpstreamPath,
  proxyToKinetic,
} from "../api/_lib/gateway.js";

export type GatewayRequest = {
  method: string;
  url?: string;
  headers: NodeJS.Dict<string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type GatewayResponse = {
  headersSent?: boolean;
  status(code: number): GatewayResponse;
  json(body: unknown): GatewayResponse;
  setHeader(name: string, value: string | number | readonly string[]): GatewayResponse;
  end(body?: Buffer): GatewayResponse;
};
