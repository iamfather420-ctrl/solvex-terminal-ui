import type { Readable } from "node:stream";

export const MAX_ENTERPRISE_MULTIPART_BYTES = 16 * 1024 * 1024;

export class MultipartRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "MultipartRequestError";
    this.status = status;
  }
}

export function validateEnterpriseMultipart(contentType: string | undefined, contentLength: string | undefined): void {
  if (!contentType || !/^multipart\/form-data\s*;\s*boundary=(?:"[^"]{1,200}"|[^;\s]{1,200})\s*$/i.test(contentType)) {
    throw new MultipartRequestError(400, "A valid multipart/form-data boundary is required.");
  }
  if (contentLength !== undefined) {
    if (!/^\d+$/.test(contentLength)) throw new MultipartRequestError(400, "Invalid multipart content length.");
    if (Number(contentLength) > MAX_ENTERPRISE_MULTIPART_BYTES) throw new MultipartRequestError(413, "Multipart request exceeds the gateway 16 MiB limit.");
  }
}

/** A one-pass iterator for fetch: bytes are forwarded as received, never accumulated. */
export async function* boundedMultipartChunks(source: Readable, maxBytes = MAX_ENTERPRISE_MULTIPART_BYTES): AsyncGenerator<Uint8Array> {
  let total = 0;
  try {
    for await (const raw of source) {
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      total += chunk.byteLength;
      if (total > maxBytes) throw new MultipartRequestError(413, "Multipart request exceeds the gateway limit.");
      yield chunk;
    }
  } catch (error) {
    source.destroy();
    throw error;
  }
}
