import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SUPPORTING_COUNT_LIMIT,
  SUPPORTING_FILE_EXTENSIONS,
  SUPPORTING_FILE_LIMIT_BYTES,
  SUPPORTING_TOTAL_LIMIT_BYTES,
  isAllowedSupportingExtension,
} from "./supportingDocumentLimits";

const here = dirname(fileURLToPath(import.meta.url));

describe("supporting document intake limits (Full-Build contract)", () => {
  it("matches problem_attachments byte and count bounds", () => {
    expect(SUPPORTING_FILE_LIMIT_BYTES).toBe(524_288);
    expect(SUPPORTING_TOTAL_LIMIT_BYTES).toBe(614_400);
    expect(SUPPORTING_COUNT_LIMIT).toBe(3);
    expect(SUPPORTING_TOTAL_LIMIT_BYTES).toBeGreaterThanOrEqual(SUPPORTING_FILE_LIMIT_BYTES);
    expect(SUPPORTING_COUNT_LIMIT * SUPPORTING_FILE_LIMIT_BYTES).toBeGreaterThanOrEqual(
      SUPPORTING_TOTAL_LIMIT_BYTES,
    );
  });

  it("allows only Full-Build content-type extensions", () => {
    expect([...SUPPORTING_FILE_EXTENSIONS].sort()).toEqual(
      ["jpeg", "jpg", "json", "pdf", "png", "txt"].sort(),
    );
    for (const ok of SUPPORTING_FILE_EXTENSIONS) {
      expect(isAllowedSupportingExtension(ok)).toBe(true);
      expect(isAllowedSupportingExtension(ok.toUpperCase())).toBe(true);
    }
    for (const bad of ["docx", "csv", "webp", "gif", "exe", ""]) {
      expect(isAllowedSupportingExtension(bad)).toBe(false);
    }
  });

  it("SolvexProblemIntake.tsx still embeds the same bounds", () => {
    const intakePath = join(here, "..", "components", "SolvexProblemIntake.tsx");
    const src = readFileSync(intakePath, "utf8");
    expect(src).toMatch(/SUPPORTING_FILE_LIMIT\s*=\s*512\s*\*\s*1024/);
    expect(src).toMatch(/SUPPORTING_TOTAL_LIMIT\s*=\s*600\s*\*\s*1024/);
    expect(src).toMatch(/SUPPORTING_COUNT_LIMIT\s*=\s*3\b/);
    expect(src).not.toMatch(/SUPPORTING_FILE_LIMIT\s*=\s*5\s*\*\s*1024\s*\*\s*1024/);
    expect(src).not.toMatch(/SUPPORTING_COUNT_LIMIT\s*=\s*5\b/);
    expect(src).not.toMatch(/\bdocx\b/);
    expect(src).not.toMatch(/\bwebp\b/);
  });
});
