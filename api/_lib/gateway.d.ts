export function isUpstreamApiPath(path: string): boolean;
export function isLocalApiPath(path: string): boolean;
export function resolveApiPath(url: string | undefined, queryPath: string | string[] | undefined, prefix: string): string | null;
export function browserFacingLocation(value: string): string | null;
export function proxyToKinetic(req: {
  method: string;
  url?: string;
  headers: NodeJS.Dict<string | string[] | undefined>;
  body?: unknown;
}, res: {
  headersSent?: boolean;
  status(code: number): unknown;
  json(body: unknown): unknown;
  setHeader(name: string, value: string | number | readonly string[]): unknown;
  end(body?: Buffer): unknown;
}, path: string): Promise<void>;
