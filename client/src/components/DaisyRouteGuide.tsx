import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { DaisyHologramGuide, type GuideView } from "@/components/DaisyHologramGuide";
import { welcome } from "@/lib/daisyPoseImages";
import { guideCommand, matchGuideTarget, readGuidePage, type GuideTarget } from "@/lib/daisyGuide";

export const ROUTE_GUIDE_EVENT = "solvex:open-daisy-route-guide";

function readRouteTargets(): GuideTarget[] {
  const targets = readGuidePage(Boolean(document.querySelector(".uarefake-header .uarefake-session.is-verified")));
  document.querySelectorAll<HTMLElement>("main h1, main h2, main h3").forEach(heading => {
    if (heading.closest("[data-daisy-overlay], [hidden], [inert]")) return;
    if (!heading.getClientRects().length || getComputedStyle(heading).display === "none") return;
    if (heading.closest("details:not([open])")) return;
    const title = (heading.textContent ?? "").replace(/\s+/g, " ").trim();
    if (title.length < 3 || title.length > 100) return;
    if (targets.some(t => t.title.toLowerCase() === title.toLowerCase())) return;
    const element = heading.parentElement ?? heading;
    const paragraph = element.querySelector("p");
    const description = (paragraph?.textContent ?? "").replace(/\s+/g, " ").trim();
    targets.push({
      id: "route-" + title.toLowerCase(),
      title,
      element,
      aliases: [title],
      explanation: description ? title + ". " + description.slice(0, 360) : "Here is " + title + ".",
    });
  });
  return targets.sort((a, b) => {
    if (a.element === b.element) return 0;
    return a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

/** Read-only page guidance for terminal routes that do not embed the main Daisy chat. */
export default function DaisyRouteGuide() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<GuideTarget[]>([]);
  const [view, setView] = useState<GuideView>({ target: null, caption: "", sequence: 0 });
  const [notice, setNotice] = useState("Ask about a section on this page, or start a tour.");

  useEffect(() => {
    const show = () => {
      setHidden(false);
      setOptions(readRouteTargets());
      setOpen(true);
    };
    window.addEventListener(ROUTE_GUIDE_EVENT, show);
    return () => window.removeEventListener(ROUTE_GUIDE_EVENT, show);
  }, []);

  const showTarget = (target: GuideTarget, caption = target.explanation) => {
    setHidden(false);
    setView(previous => ({ target, caption, sequence: previous.sequence + 1 }));
    setNotice(caption);
  };

  const stop = () => {
    setView(previous => ({ target: null, caption: "", sequence: previous.sequence + 1 }));
    setNotice("The guided walkthrough has ended. Ask me whenever you need help.");
  };

  const step = (direction: 1 | -1) => {
    const targets = readRouteTargets();
    if (!targets.length) {
      setNotice("No sections are available on this page yet.");
      return;
    }
    const current = view.target ? targets.findIndex(t => t.id === view.target?.id) : -1;
    const index = current < 0 ? 0 : current + direction;
    if (index < 0 || index >= targets.length) {
      setNotice(index < 0 ? "This is the first section." : "This is the last section.");
      return;
    }
    showTarget(targets[index], "Step " + (index + 1) + " of " + targets.length + ": " + targets[index].explanation);
  };

  const ask = () => {
    const text = question.trim();
    if (!text) return;
    const command = guideCommand(text, Boolean(view.target));
    const targets = readRouteTargets();
    if (command === "hide") { setHidden(true); setOpen(false); setQuestion(""); return; }
    if (command === "show") { setHidden(false); setQuestion(""); return; }
    if (command === "stop") { stop(); setQuestion(""); return; }
    if (command === "next" || command === "previous") {
      step(command === "next" ? 1 : -1);
    } else if (command === "repeat" && view.target) {
      const target = targets.find(t => t.id === view.target?.id);
      if (target) showTarget(target, view.caption);
      else stop();
    } else {
      const matched = matchGuideTarget(text, targets);
      if (command === "tour" && targets.length) {
        showTarget(targets[0], "Step 1 of " + targets.length + ": " + targets[0].explanation);
        setOpen(false);
      } else if (matched) {
        showTarget(matched);
        setOpen(false);
      } else {
        setOptions(targets);
        setNotice("I couldn't match that to a section on this page. Choose a section, or open Daisy chat.");
        return;
      }
    }
    setQuestion("");
  };

  const buttonStyle = {
    pointerEvents: "auto" as const,
    border: "1px solid rgba(125, 211, 252, .5)",
    borderRadius: 8,
    background: "rgba(3, 12, 25, .96)",
    color: "#e0f7ff",
    padding: "8px 11px",
    cursor: "pointer",
    minHeight: 38,
  };

  return <>
    <DaisyHologramGuide
      welcome={welcome}
      view={view}
      listening={false}
      hidden={hidden}
      onToggleHidden={() => setHidden(value => !value)}
    />
    {createPortal(
      <div id="daisy-route-guide" data-daisy-overlay="true"
        style={{ position: "fixed", left: 10, bottom: 10, zIndex: 80, pointerEvents: "auto", maxWidth: "calc(100vw - 20px)" }}>
        {open && (
          <section role="dialog" aria-label="Ask Daisy about this page"
            onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}
            style={{ width: 340, maxWidth: "100%", maxHeight: "70vh", overflowY: "auto", boxSizing: "border-box",
              marginBottom: 8, padding: 14, borderRadius: 12, border: "1px solid rgba(125,211,252,.55)",
              background: "#030c19", color: "#e0f7ff", boxShadow: "0 0 28px rgba(34,211,238,.2)" }}>
            <strong>DAISY · PAGE GUIDE</strong>
            <p role="status" aria-live="polite" style={{ fontSize: 13, margin: "8px 0" }}>{notice}</p>
            <form onSubmit={event => { event.preventDefault(); ask(); }} style={{ display: "flex", gap: 6 }}>
              <input aria-label="Ask Daisy about this page" maxLength={500} value={question}
                onChange={event => setQuestion(event.target.value)} placeholder="Where is the verification evidence?"
                style={{ flex: 1, minWidth: 0, padding: 8, borderRadius: 8, background: "#091525", color: "#fff", border: "1px solid #38536b" }} />
              <button type="submit" style={buttonStyle}>Show me</button>
            </form>
            <select aria-label="Choose a section for Daisy" value=""
              onFocus={() => setOptions(readRouteTargets())}
              onChange={event => {
                const target = readRouteTargets().find(t => t.id === event.target.value);
                if (target) { showTarget(target); setOpen(false); }
              }}
              style={{ ...buttonStyle, width: "100%", marginTop: 8 }}>
              <option value="">Choose a section…</option>
              {options.map(target => <option key={target.id} value={target.id}>{target.title}</option>)}
            </select>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              <button type="button" style={buttonStyle} onClick={() => step(-1)}>Previous</button>
              <button type="button" style={buttonStyle} onClick={() => step(1)}>Next step</button>
              <button type="button" style={buttonStyle} onClick={stop}>End guide</button>
            </div>
            <a href="/#daisy-assistant" style={{ display: "inline-block", marginTop: 12, color: "#fde68a", textDecoration: "underline" }}>
              Open Daisy AI chat and voice
            </a>
          </section>
        )}
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" style={buttonStyle} aria-expanded={open} onClick={() => {
            if (!open) { setOptions(readRouteTargets()); setHidden(false); }
            setOpen(!open);
          }}>{open ? "Close Daisy guide" : "Ask Daisy"}</button>
          {!open && view.target && <>
            <button type="button" style={buttonStyle} onClick={() => step(1)}>Next</button>
            <button type="button" style={buttonStyle} onClick={stop}>End</button>
          </>}
        </div>
      </div>, document.body)}
  </>;
}
