import { describe, expect, it } from "vitest";
import { guideCommand, matchGuideTarget, normalizeGuideText, type GuideTarget } from "./daisyGuide";

function target(id: string, title: string, aliases: string[]): GuideTarget {
  return { id, title, aliases, explanation: title, element: {} as HTMLElement };
}

const targets = [
  target("intake", "Problem intake", ["intake", "submit"]),
  target("evidence", "Evidence and receipts", ["evidence", "receipts", "proof"]),
  target("verification", "Terminal verification", ["verification", "verify"]),
  target("testing", "Run and test JIT software", ["test", "testing"]),
  target("signin", "Sign in", ["login"]),
];

describe("Daisy page guide", () => {
  it("matches customer questions to mapped sections", () => {
    expect(matchGuideTarget("Where are my receipts?", targets)?.id).toBe("evidence");
    expect(matchGuideTarget("How do I login?", targets)?.id).toBe("signin");
    expect(matchGuideTarget("Can you show me terminal verification?", targets)?.id).toBe("verification");
  });

  it("prioritizes an explicitly requested destination", () => {
    expect(matchGuideTarget("After the intake, take me to verification", targets)?.id).toBe("verification");
  });

  it("does not match partial words or unrelated questions", () => {
    expect(matchGuideTarget("What is the latest news?", targets)).toBeNull();
    expect(matchGuideTarget("", targets)).toBeNull();
    expect(normalizeGuideText("Daisy’s MAP!")).toBe("daisys map");
  });

  it("recognizes walkthrough and navigation commands", () => {
    expect(guideCommand("Daisy, walk me through each step", false)).toBe("tour");
    expect(guideCommand("Show me around please", false)).toBe("tour");
    expect(guideCommand("Next step", true)).toBe("next");
    expect(guideCommand("Previous step", true)).toBe("previous");
    expect(guideCommand("Stop guiding", true)).toBe("stop");
    expect(guideCommand("What happens next after release?", true)).toBeNull();
    expect(guideCommand("Back", false)).toBeNull();
  });
});
