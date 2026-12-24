import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { boundedMultipartChunks, MAX_ENTERPRISE_MULTIPART_BYTES, MultipartRequestError, validateEnterpriseMultipart } from "./enterpriseMultipart";

describe("enterprise multipart gateway bounds", () => {
  it("accepts multipart boundaries and rejects missing or malformed boundaries", () => {
    expect(() => validateEnterpriseMultipart("multipart/form-data; boundary=abc", "12")).not.toThrow();
    expect(() => validateEnterpriseMultipart("multipart/form-data", "12")).toThrow(MultipartRequestError);
    expect(() => validateEnterpriseMultipart("multipart/form-data; boundary=abc", "abc")).toThrow(MultipartRequestError);
  });

  it("rejects declared oversized bodies before forwarding", () => {
    expect(() => validateEnterpriseMultipart("multipart/form-data; boundary=abc", String(MAX_ENTERPRISE_MULTIPART_BYTES + 1)))
      .toThrowError(expect.objectContaining({ status: 413 }));
  });

  it("yields streamed chunks unchanged and fails when actual bytes exceed the cap", async () => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of boundedMultipartChunks(Readable.from([Buffer.from("abc"), Buffer.from("de")]), 5)) chunks.push(chunk);
    expect(Buffer.concat(chunks).toString()).toBe("abcde");

    const tooLarge = boundedMultipartChunks(Readable.from([Buffer.from("abc"), Buffer.from("def")]), 5);
    await expect(async () => { for await (const _chunk of tooLarge) { /* consume */ } }).rejects.toMatchObject({ status: 413 });
  });
});
