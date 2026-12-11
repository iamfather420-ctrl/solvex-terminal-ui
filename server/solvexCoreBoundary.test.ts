import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  assertReviewDecision,
  authorizationLabel,
  evidenceReleaseLabel,
  isSolvexReviewer,
  problemScopedJobPath,
  readSolvexCapabilities,
  PROBLEM_REVIEW_DECISIONS,
} from "@shared/solvexCoreBoundary";

describe("SOLVEX core boundary", () => {
  it("keeps marketplace and publication closed when the engine reports they are not connected", () => {
    const capabilities = readSolvexCapabilities({
      state: "AUTHENTICATED_TENANT_BOUNDARY_ACTIVE",
      capabilities: {
        problem_intake: "IMPLEMENTED_FAIL_CLOSED_REQUIRES_ENTERPRISE_DATABASE_CREDENTIAL_AND_MIGRATION",
        marketplace_orders: "NOT_CONNECTED",
        publication: "NOT_AUTHORIZED",
      },
    });
    expect(capabilities.find(item => item.key === "marketplace_orders")).toMatchObject({
      reported: "NOT_CONNECTED",
      authorized: false,
    });
    expect(capabilities.find(item => item.key === "publication")?.reported).toBe("NOT_AUTHORIZED");
    expect(capabilities.find(item => item.key === "worker_dispatch")?.reported).toBe("NOT_REPORTED");
    expect(capabilities.every(item => item.authorized === false)).toBe(true);
  });

  it("does not treat a missing session payload as an authorized tenant", () => {
    expect(readSolvexCapabilities(null).every(item => item.reported === "NOT_REPORTED" && !item.authorized)).toBe(true);
    expect(isSolvexReviewer("customer")).toBe(false);
    expect(isSolvexReviewer("VERIFIER")).toBe(false);
    expect(isSolvexReviewer("owner")).toBe(true);
    expect(isSolvexReviewer("ADMIN")).toBe(true);
  });

  it("binds a job read to the problem and keeps release flags closed unless the engine says otherwise", () => {
    expect(problemScopedJobPath("problem/1", "job 2")).toBe(
      "/api/enterprise/problems/problem%2F1/solution-jobs/job%202",
    );
    expect(authorizationLabel(false, "NOT_GRANTED")).toBe("NOT_GRANTED");
    expect(authorizationLabel(undefined, "NOT_GRANTED")).toBe("NOT_CONFIRMED");
    expect(authorizationLabel("NOT_AUTHORIZED", "NOT_GRANTED")).toBe("NOT_GRANTED");
    expect(evidenceReleaseLabel("CUSTOMER_EVIDENCE_RELEASED")).toBe("CUSTOMER_EVIDENCE_RELEASED");
    expect(evidenceReleaseLabel("CUSTOMER_EVIDENCE_NOT_RELEASED")).toBe("CUSTOMER_EVIDENCE_NOT_RELEASED");
    expect(evidenceReleaseLabel(200)).toBe("NOT_CONFIRMED");
  });

  it("accepts only the engine review decisions", () => {
    expect(assertReviewDecision("ACCEPT_FOR_ANALYSIS", PROBLEM_REVIEW_DECISIONS)).toBe("ACCEPT_FOR_ANALYSIS");
    expect(() => assertReviewDecision("APPROVE_PURCHASE", PROBLEM_REVIEW_DECISIONS)).toThrow(/accepted values/);
  });

  it("does not pull Daisy or node enrollment into the terminal pages", () => {
    const sources = [
      "client/src/pages/Home.tsx",
      "client/src/components/SolvexReviewGate.tsx",
      "client/src/components/ProofStatusPanel.tsx",
      "shared/solvexCoreBoundary.ts",
    ].map(path => readFileSync(path, "utf8")).join("\n");
    expect(sources).not.toMatch(/daisy-ai-os|DaisyBackend|DaisyVercel|node-enroll|node-console/i);
  });
});
