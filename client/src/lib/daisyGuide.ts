export type GuideTarget = {
  id: string;
  title: string;
  element: HTMLElement;
  explanation: string;
  aliases: string[];
};

export const WORKFLOW_TOUR = ["signin", "intake", "progress", "testing", "evidence", "verification"] as const;

type Definition = {
  id: string;
  title: string;
  find: () => HTMLElement | null;
  explanation: string;
  aliases: string[];
};

function rendered(element: HTMLElement): boolean {
  if (!element.isConnected || element.closest("[hidden], [inert], [data-daisy-overlay]")) return false;
  // Content inside a closed workflow panel is still reachable by opening that panel.
  let node: HTMLElement | null = element;
  while (node) {
    if (node.hidden || getComputedStyle(node).display === "none") return false;
    node = node.parentElement;
  }
  return true;
}

function query(...selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const elements = document.querySelectorAll<HTMLElement>(selector);
    for (const element of elements) {
      if (rendered(element)) return element;
    }
  }
  return null;
}

function detail(title: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>("details.solvex-workspace-detail")) {
    const label = element.querySelector(":scope > summary")?.textContent?.trim() ?? "";
    if (label.toLowerCase().startsWith(title.toLowerCase()) && rendered(element)) return element;
  }
  return null;
}

function field(title: string): HTMLElement | null {
  for (const label of document.querySelectorAll<HTMLElement>("#solvex-intake .terminal-intake-form label")) {
    const first = Array.from(label.childNodes).find(node => node.nodeType === Node.TEXT_NODE)?.textContent?.trim();
    const text = first || label.textContent?.trim() || "";
    if (text.toLowerCase().startsWith(title.toLowerCase()) && rendered(label)) return label;
  }
  return null;
}

function named(scope: string, titles: string[]): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(scope)) {
    const text = element.textContent?.trim().toLowerCase() ?? "";
    if (titles.some(title => text.startsWith(title.toLowerCase()))) {
      if (rendered(element)) return element.closest<HTMLElement>(".workspace-section") ?? element.parentElement ?? element;
    }
  }
  return null;
}

export function normalizeGuideText(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function contains(text: string, phrase: string): boolean {
  const p = normalizeGuideText(phrase);
  return p.length > 0 && (" " + text + " ").includes(" " + p + " ");
}

export function readGuidePage(authenticated: boolean): GuideTarget[] {
  const definitions: Definition[] = [
    {
      id: "banner", title: "SOLVEX banner", find: () => query(".solvex-banner"),
      explanation: "This is the SOLVEX banner. SOLVEX takes a business problem through a controlled process to a solution and its proof.",
      aliases: ["banner", "solvex banner"],
    },
    {
      id: "overview", title: "SOLVEX overview", find: () => query(".uarefake-hero"),
      explanation: "This overview explains SOLVEX. Submit a business problem with its constraints, then follow the controlled solution process. Identity, authorization, execution, verification, and release remain separate.",
      aliases: ["overview", "what is solvex", "homepage", "home page"],
    },
    {
      id: "signin", title: authenticated ? "Account session" : "Sign in",
      find: () => authenticated
        ? query(".uarefake-header .uarefake-session")
        : query('#solvex-intake a[href^="/api/login"]', ".uarefake-header .uarefake-header-right"),
      explanation: authenticated
        ? "You are signed in. Your session status is in the header, where you can also sign out."
        : "Start here by signing in with your verified business account. Sign-in opens your tenant's intake form and the Daisy conversation. You can also enter as a guest from the header.",
      aliases: ["sign in", "signin", "sign up", "login", "log in", "logging in", "signing in", "account", "authenticate", "authentication", "my session", "sign out", "logout", "log out"],
    },
    {
      id: "guest", title: "Guest preview", find: () => query(".uarefake-header-guest"),
      explanation: "Enter as guest opens the guest preview. Sign in with a verified business account to use your tenant's workspace.",
      aliases: ["guest", "guest preview", "enter as guest"],
    },
    {
      id: "storefront", title: "Public storefront", find: () => query('.uarefake-header a[href="https://uarefake.com"]'),
      explanation: "This link opens the public SOLVEX storefront on uarefake.com.",
      aliases: ["storefront", "public website", "public site", "marketplace"],
    },
    {
      id: "intake", title: "Problem intake", find: () => query("#solvex-intake"),
      explanation: authenticated
        ? "Use problem intake to submit one complete engineering specification with all 17 required sections: title, industry, problem description, operating environment, capabilities, data sources, processing logic, integrations, security, functional and nonfunctional requirements, constraints, failure recovery, deliverables, acceptance criteria, deployment requirements, and final result. The intake validates and stores each section separately. Submission does not itself authorize production execution or release."
        : "This is the structured 17-section engineering intake. After verified sign-in, paste the complete specification and optionally attach supporting documents. The intake validates all 17 sections before persisting the problem under your tenant.",
      aliases: ["intake", "problem intake", "submit a problem", "submit my problem", "submit problem", "submit a business problem", "new problem", "describe my problem", "describe a problem", "business problem", "intake form", "submit", "submission", "canonical engine", "run the engine"],
    },
    {
      id: "readiness", title: "Intake readiness", find: () => query("#solvex-intake .terminal-readiness-note"),
      explanation: "This notice shows whether tenant identity and storage are ready for intake. If readiness is blocked, read the notice and use Refresh to check again.",
      aliases: ["readiness", "blocked", "cant submit", "cannot submit", "unable to submit", "persistence"],
    },
    {
      id: "problem-title", title: "Problem title", find: () => field("Problem title"),
      explanation: "Enter a short title for the business problem you need to solve.",
      aliases: ["problem title"],
    },
    {
      id: "industry", title: "Industry", find: () => field("Industry"),
      explanation: "Enter the industry for your business problem, such as manufacturing or logistics.",
      aliases: ["industry"],
    },
    {
      id: "description", title: "Problem description", find: () => field("Problem description"),
      explanation: "Describe the situation, the affected systems, and the problem you want solved. The description needs at least 20 characters.",
      aliases: ["problem description", "description field"],
    },
    {
      id: "constraints", title: "Constraints", find: () => field("Constraints"),
      explanation: "Enter your constraints here, one per line. Examples include budget, compliance, timing, and integrations.",
      aliases: ["constraint", "constraints", "limitations", "requirements"],
    },
    {
      id: "outcome", title: "Expected outcome", find: () => field("Expected outcome"),
      explanation: "Optionally describe what should improve or be delivered once the problem is solved.",
      aliases: ["expected outcome", "desired outcome", "desired result"],
    },
    {
      id: "documents", title: "Supporting documents", find: () => query("#solvex-intake .supporting-documents"),
      explanation: "Attach supporting documents here. You can add up to 3 PDF, TXT, JSON, PNG, or JPEG files, 512 KiB each and 600 KiB in total.",
      aliases: ["supporting documents", "supporting document", "upload", "uploads", "upload a file", "attach", "attachment", "attachments", "add files", "documents"],
    },
    {
      id: "submission-receipt", title: "Last submission receipt", find: () => query("#solvex-intake .terminal-receipt"),
      explanation: "This receipt records your last problem submission and the status of any supporting documents.",
      aliases: ["submission receipt", "last submission receipt"],
    },
    {
      id: "history", title: "Problem history", find: () => query("#solvex-intake .terminal-problem-list"),
      explanation: "Problem history lists your tenant's recorded problems and the status of their intake, solution, evidence, and release.",
      aliases: ["problem history", "my problems", "previous problems", "past problems", "submitted problems", "history"],
    },
    {
      id: "daisy", title: "Daisy chat and voice", find: () => query("#daisy-assistant"),
      explanation: authenticated
        ? "Type a question here or hold the microphone button while you speak. I can explain SOLVEX and guide you around the terminal. A conversation does not submit or execute a problem."
        : "Sign in to use the Daisy AI conversation and canonical voice. Local page guidance can still point out sections of this terminal.",
      aliases: ["daisy chat", "chat", "voice", "microphone", "mic", "talk to you", "speak to you", "tenant memory", "memory", "coordinator", "mmti", "assistant"],
    },
    {
      id: "operators", title: "Universal operators", find: () => detail("Universal operators"),
      explanation: "Universal operators is the catalog shared with the unified APK. Check each operator's reported availability here. Having a capability does not grant permission to execute it.",
      aliases: ["universal operators", "operators", "operator", "operator catalog", "apk"],
    },
    {
      id: "progress", title: "Solution progress", find: () => detail("Solution progress"),
      explanation: "Solution progress shows generation and execution status. When signed in, select a recorded problem to review acceptance criteria, solution operations, and authorization.",
      aliases: ["solution progress", "progress", "workflow", "generation", "execution workspace", "my job", "job status", "status of my"],
    },
    {
      id: "criteria", title: "Acceptance criteria",
      find: () => named(".operational-workspace .panel-title", ["ACCEPTANCE CRITERIA"]),
      explanation: "Acceptance criteria describe measurable conditions for accepting a solution, together with the method used to test them.",
      aliases: ["acceptance criteria", "acceptance criterion", "test method"],
    },
    {
      id: "runtime", title: "Runtime validator",
      find: () => named(".operational-workspace .panel-title", ["DIGEST-BOUND RUNTIME VALIDATOR"]),
      explanation: "This section contains the digest-bound runtime validator for isolated validation of a solution artifact.",
      aliases: ["runtime validator", "digest bound", "validator"],
    },
    {
      id: "authorization", title: "Authorization and evidence",
      find: () => named(".operational-workspace .panel-title", ["AUTHORIZATION + EVIDENCE"]),
      explanation: "Authorization and evidence controls are separate from proposing a solution. Customer actions here remain subject to your tenant's permissions.",
      aliases: ["request approval", "authorization section"],
    },
    {
      id: "testing", title: "Run and test JIT software", find: () => detail("Run and test JIT software"),
      explanation: "Run and test JIT software is where you start a bounded, customer-controlled pre-purchase test and watch its recorded stages. A test result does not authorize production release, delivery, or payment.",
      aliases: ["run and test", "test", "testing", "tests", "jit", "trial", "sandbox", "run the software", "run software", "run my software", "execute", "execution", "candidate", "live terminal"],
    },
    {
      id: "evidence", title: "Evidence and receipts", find: () => detail("Evidence and receipts"),
      explanation: "Evidence and receipts contains the proof records for your tenant. Review the actual results and recorded pipeline stages here. A completed stage does not mean that later stages passed.",
      aliases: ["evidence", "receipt", "receipts", "proof", "proof records", "supporting records", "results", "purchase gate", "artifact"],
    },
    {
      id: "verification", title: "Terminal verification", find: () => detail("Terminal verification"),
      explanation: "Terminal verification lets you inspect independently verified generated software before marketplace publication. Verification does not itself grant permission to execute or release software.",
      aliases: ["verification", "verify", "verified software", "re verification", "reverify", "verification records"],
    },
    {
      id: "checksums", title: "Checksums and provenance",
      find: () => named('[aria-label="SOLVEX terminal verification"] h3', ["Checksums and provenance"]),
      explanation: "Checksums and provenance show the identity and origin of the inspected software artifact.",
      aliases: ["checksum", "checksums", "provenance", "hash"],
    },
    {
      id: "isolated-receipt", title: "Isolated execution receipt",
      find: () => named('[aria-label="SOLVEX terminal verification"] h3', ["Isolated execution receipt"]),
      explanation: "This is the recorded receipt for the isolated execution.",
      aliases: ["isolated execution receipt"],
    },
    {
      id: "checks", title: "Verification checks",
      find: () => named('[aria-label="SOLVEX terminal verification"] h3', ["Checks"]),
      explanation: "These are the recorded verification checks for the selected software.",
      aliases: ["verification checks"],
    },
    {
      id: "verdict", title: "Verification verdict",
      find: () => named('[aria-label="SOLVEX terminal verification"] h3', ["Verdict"]),
      explanation: "The verdict reports the verification outcome for the selected software.",
      aliases: ["verdict"],
    },
    {
      id: "price", title: "Price",
      find: () => named('[aria-label="SOLVEX terminal verification"] h3', ["Price"]),
      explanation: "This section shows the price associated with the selected verified software.",
      aliases: ["price", "pricing", "cost", "how much"],
    },
    {
      id: "review", title: "Approval and release controls", find: () => detail("Approval and release controls"),
      explanation: "Approval and release controls are restricted to authorized owners and administrators. Review the evidence before making any decision; this guide does not approve or release anything.",
      aliases: ["approval", "approve", "release controls", "release", "admin controls", "administrative controls"],
    },
    {
      id: "inquiries", title: "Business inquiry inbox", find: () => query(".admin-inquiry-inbox"),
      explanation: "This owner-only inbox contains business inquiries.",
      aliases: ["inquiry inbox", "inquiries", "enquiry", "enquiries"],
    },
    {
      id: "boundaries", title: "SOLVEX safety boundaries", find: () => query('.uarefake-main section[aria-label="Unified SOLVEX customer terminal"] > .terminal-boundary-note'),
      explanation: "These reminders distinguish capability, authority, authorization, and execution. Information is not evidence, and evidence is not proof.",
      aliases: ["boundaries", "safety boundaries", "security boundaries"],
    },
    {
      id: "legal", title: "Legal information", find: () => query(".uarefake-footer"),
      explanation: "The footer contains links to the terms, privacy policy, refund information, and license.",
      aliases: ["legal", "terms", "privacy", "privacy policy", "refund", "refunds", "license", "footer"],
    },
  ];

  const targets: GuideTarget[] = [];
  for (const d of definitions) {
    const element = d.find();
    if (element) targets.push({ id: d.id, title: d.title, element, explanation: d.explanation, aliases: d.aliases });
  }

  // Discover additional headings that appear as the customer loads records or changes panels.
  const seen = new Set(targets.map(t => normalizeGuideText(t.title)));
  document.querySelectorAll<HTMLElement>(".uarefake-main h2, .uarefake-main h3, .uarefake-main h4, .uarefake-main .panel-title, .uarefake-main details > summary").forEach(heading => {
    if (heading.closest("#daisy-assistant, [data-daisy-overlay]") || !rendered(heading)) return;
    const raw = heading.matches("details > summary")
      ? heading.querySelector("span")?.textContent ?? heading.textContent ?? ""
      : heading.textContent ?? "";
    const title = raw.replace(/\s+/g, " ").trim();
    const key = normalizeGuideText(title);
    if (key.length < 3 || title.length > 100 || seen.has(key)) return;
    seen.add(key);
    if (targets.some(t => t.aliases.some(alias => normalizeGuideText(alias) === key))) return;
    const element = heading.matches("summary") ? heading.parentElement! :
      heading.matches(".workspace-section") ? heading :
      heading.closest<HTMLElement>(".workspace-section") ?? heading.parentElement ?? heading;
    if (element.querySelector("#daisy-assistant")) return;
    const paragraph = Array.from(element.querySelectorAll<HTMLElement>("p")).find(p => (p.textContent ?? "").trim().length > 0);
    const description = (paragraph?.textContent ?? "").replace(/\s+/g, " ").trim();
    targets.push({
      id: "page-" + key,
      title,
      element,
      aliases: [title],
      explanation: description
        ? title + ". " + (description.length > 360 ? description.slice(0, 357) + "…" : description)
        : "Here is " + title + ". Review the information and controls in this section.",
    });
  });
  return targets;
}

export function matchGuideTarget(text: string, targets: GuideTarget[]): GuideTarget | null {
  const normalized = normalizeGuideText(text);
  if (!normalized) return null;
  // Give priority to the destination in an explicit navigation request.
  const destination = normalized.match(/(?:where (?:is|are|can i find|do i find)|take me to|go to|show me|point to|point at|navigate to|find)\s+(.+)/)?.[1] ?? "";
  let best: GuideTarget | null = null;
  let bestScore = 0;
  for (const target of targets) {
    let score = 0;
    for (const alias of [target.title, ...target.aliases]) {
      const phrase = normalizeGuideText(alias);
      if (!contains(normalized, phrase)) continue;
      const words = phrase.split(" ").length;
      let value = 10 + words * 8 + Math.min(phrase.length, 30) / 10;
      if (destination && contains(destination, phrase)) value += 12;
      score = Math.max(score, value);
    }
    if (score > bestScore) {
      best = target;
      bestScore = score;
    }
  }
  return best;
}

export type GuideCommand = "tour" | "next" | "previous" | "stop" | "repeat" | "hide" | "show" | null;

export function guideCommand(text: string, touring: boolean): GuideCommand {
  const n = normalizeGuideText(text).replace(/^(?:(?:hey|hi|okay|ok) )?daisy /, "").replace(/^please /, "").replace(/ please$/, "");
  if (/^(hide|hide yourself|hide the hologram|hide hologram)$/.test(n)) return "hide";
  if (/^(show yourself|show the hologram|show hologram|come back)$/.test(n)) return "show";
  if (/^(stop|stop guiding|stop the tour|end the tour|end tour|cancel the tour|cancel tour|thats enough)$/.test(n)) return "stop";
  if (/^(next|next step|next one|continue|go on|whats next|what is next|take me to the next step|show me the next step|proceed)$/.test(n)) return "next";
  if (/^(previous|previous step|back|go back|last step|take me back)$/.test(n) && (touring || n.includes("previous"))) return "previous";
  if (/^(repeat|repeat that|say that again|explain again|explain this again)$/.test(n)) return "repeat";
  if (/\b(walk me through|walk us through|guide me through|guide me|show me around|give me a tour|take me on a tour|start (?:a |the )?tour|step by step|get started|getting started|help me start|how do i start|how to start|how do i use (?:this|the|solvex)|how to use (?:this|the|solvex))\b/.test(n)) return "tour";
  return null;
}
