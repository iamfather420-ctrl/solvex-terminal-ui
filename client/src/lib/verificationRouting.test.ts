import { describe, expect, it } from "vitest";
import {
  isVerificationJobId,
  shouldOpenVerificationWorkspace,
  verificationJobFromSearch,
  verificationRecordPath,
} from "./verificationRouting";

const JOB = "b9a8c7d6-e5f4-4a3b-8c2d-1e0f9a8b7c6d";

describe("verification deep links", () => {
  it("accepts the backend job identifier format", () => {
    expect(isVerificationJobId(JOB)).toBe(true);
    expect(isVerificationJobId("00000000-0000-4000-8000-000000000000")).toBe(true);
    expect(isVerificationJobId("guest")).toBe(false);
  });

  it("keeps guest workspace available when no verification job is requested", () => {
    expect(shouldOpenVerificationWorkspace("/workspace", "")).toBe(false);
    expect(shouldOpenVerificationWorkspace("/workspace", "?productId=abc")).toBe(false);
    expect(shouldOpenVerificationWorkspace("/guest-preview", `?job=${JOB}`)).toBe(false);
  });

  it("routes marketplace and backend verification URLs to the requested record", () => {
    expect(verificationRecordPath(JOB)).toBe(`/workspace?job=${encodeURIComponent(JOB)}`);
    expect(verificationJobFromSearch(`job=${JOB}`).jobId).toBe(JOB);
    expect(shouldOpenVerificationWorkspace("/workspace/", `?job=${JOB}`)).toBe(true);
  });
});
