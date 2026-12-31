import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));

describe("legal footer links", () => {
  it("points Terms, Privacy, Refund, and License at uarefake.com", () => {
    const source = readFileSync(join(here, "LegalFooterLinks.tsx"), "utf8");
    for (const path of ["/terms", "/privacy", "/refund", "/license"]) {
      expect(source).toContain(`https://uarefake.com/#${path.slice(1)}`);
    }
  });
});
