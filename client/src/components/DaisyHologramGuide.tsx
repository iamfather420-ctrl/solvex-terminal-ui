import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { GuideTarget } from "@/lib/daisyGuide";
import daisyPoseImages from "@/lib/daisyPoseImages";

const { point, walk, present, listen } = daisyPoseImages;

export type GuideView = {
  target: GuideTarget | null;
  caption: string;
  sequence: number;
};

type Layout = {
  x: number;
  y: number;
  width: number;
  height: number;
  facingRight: boolean;
  highlight: { left: number; top: number; width: number; height: number } | null;
  line: { x1: number; y1: number; x2: number; y2: number } | null;
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function headerBottom() {
  const header = document.querySelector<HTMLElement>(".uarefake-header");
  return header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
}

export function DaisyHologramGuide({
  welcome,
  view,
  listening,
  hidden,
  onToggleHidden,
}: {
  welcome: string;
  view: GuideView;
  listening: boolean;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [moving, setMoving] = useState(false);
  const [reduced, setReduced] = useState(reducedMotion);
  const [wander, setWander] = useState(0);
  const [failedPoses, setFailedPoses] = useState<string[]>([]);
  const previous = useRef<{ x: number; y: number } | null>(null);
  const travelTimer = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    if (hidden || reduced || listening || view.target) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setWander(value => value + 1);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [hidden, reduced, listening, view.target]);

  useEffect(() => {
    const target = view.target;
    if (!target || hidden || !target.element.isConnected) return;
    let parent: HTMLElement | null = target.element;
    while (parent) {
      if (parent instanceof HTMLDetailsElement && !parent.open) parent.open = true;
      parent = parent.parentElement;
    }
    if (!target.element.closest(".uarefake-header") && target.id !== "banner") {
      const rect = target.element.getBoundingClientRect();
      const top = headerBottom() + 18;
      const mobile = window.innerWidth <= 700;
      // Leave room on mobile for the smaller hologram beneath the highlighted area.
      const desiredTop = mobile ? top : top + Math.max(0, Math.min(70, (window.innerHeight - 500) * .12));
      window.scrollTo({
        top: Math.max(0, window.scrollY + rect.top - desiredTop),
        behavior: reducedMotion() ? "auto" : "smooth",
      });
    } else if (target.id === "banner") {
      const rect = target.element.getBoundingClientRect();
      window.scrollTo({
        top: Math.max(0, window.scrollY + rect.top - headerBottom() - 12),
        behavior: reducedMotion() ? "auto" : "smooth",
      });
    }
  }, [view.sequence, hidden]);

  useLayoutEffect(() => {
    if (hidden) return;
    let frame = 0;

    const moveTimer = (x: number, y: number, threshold: number) => {
      const old = previous.current;
      previous.current = { x, y };
      if (!old || reducedMotion()) return;
      if (Math.hypot(x - old.x, y - old.y) > threshold) {
        setMoving(true);
        window.clearTimeout(travelTimer.current);
        travelTimer.current = window.setTimeout(() => setMoving(false), 900);
      }
    };

    const update = (trackTravel: boolean) => {
      frame = 0;
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = window.innerHeight;
      const mobile = vw <= 700;
      const margin = mobile ? 8 : 18;
      const topLimit = headerBottom() + 12;
      const captionSpace = mobile ? 112 : 112;
      const bottomLimit = vh - 48;
      let height = mobile
        ? clamp(vh * .30, 150, 235)
        : clamp(vh * .43, 220, 390);
      height = Math.min(height, Math.max(120, vh - topLimit - captionSpace - 60));

      const banner = document.querySelector<HTMLElement>(".solvex-banner")?.getBoundingClientRect();
      const visibleBannerBottom = banner && banner.bottom > topLimit && banner.top < vh ? banner.bottom : 0;
      let minY = topLimit;
      if (visibleBannerBottom > 0) {
        // Keep the SOLVEX banner unobstructed whenever space below it permits.
        const available = bottomLimit - visibleBannerBottom - 8;
        if (available >= 110) {
          minY = visibleBannerBottom + 8;
          height = Math.min(height, available);
        }
      }

      const width = height * 520 / 696;
      const target = viewRef.current.target;
      let x = vw - width - margin;
      let y = Math.max(minY, bottomLimit - height - (viewRef.current.caption ? captionSpace : 0));
      let facingRight = false;
      let highlight: Layout["highlight"] = null;
      let line: Layout["line"] = null;

      if (target && target.element.isConnected) {
        const rect = target.element.getBoundingClientRect();
        const inHeader = Boolean(target.element.closest(".uarefake-header"));
        const hTop = Math.max(inHeader ? 2 : topLimit - 4, rect.top - 5);
        const hBottom = Math.min(vh - 4, rect.bottom + 5);
        const hLeft = Math.max(3, rect.left - 5);
        const hRight = Math.min(vw - 3, rect.right + 5);
        if (hBottom > hTop && hRight > hLeft && rect.bottom > 0 && rect.top < vh) {
          highlight = { left: hLeft, top: hTop, width: hRight - hLeft, height: hBottom - hTop };
        }

        const anchorY = clamp(rect.top + Math.min(rect.height / 2, 65), topLimit + 12, vh - 30);
        // Prefer standing outside the target. Most terminal panels span the workspace,
        // so otherwise stand at the edge opposite the start of the text.
        if (rect.right + width + margin * 2 <= vw) {
          x = rect.right + margin;
          facingRight = false;
        } else if (rect.left - width - margin * 2 >= 0) {
          x = rect.left - width - margin;
          facingRight = true;
        } else if ((rect.left + rect.right) / 2 > vw * .65) {
          x = margin;
          facingRight = true;
        } else {
          x = vw - width - margin;
          facingRight = false;
        }

        y = anchorY - height * .208;
        y = clamp(y, minY, Math.max(minY, bottomLimit - height - captionSpace));

        if (mobile) {
          // On narrow screens keep Daisy near the bottom so the section remains readable.
          y = Math.max(minY, bottomLimit - height - captionSpace);
        }

        if (highlight) {
          const tipX = x + width * (facingRight ? 1 - .162 : .162);
          const tipY = y + height * .208;
          const endX = clamp(
            facingRight ? rect.left + Math.min(rect.width * .65, width + 100) : rect.right - width - 90,
            hLeft + 12,
            Math.max(hLeft + 12, hRight - 12),
          );
          const endY = clamp(anchorY, hTop + 4, Math.max(hTop + 4, hBottom - 4));
          line = { x1: tipX, y1: tipY, x2: endX, y2: endY };
        }
      } else {
        // Roam across both sides of the current viewport without moving the page.
        const positions = [
          { x: 1, y: 1 },
          { x: .08, y: .65 },
          { x: .48, y: .3 },
          { x: .92, y: .45 },
          { x: .2, y: 1 },
        ];
        const position = positions[wander % positions.length];
        x = margin + position.x * Math.max(0, vw - width - margin * 2);
        const lowest = Math.max(minY, bottomLimit - height - (viewRef.current.caption ? captionSpace : 0));
        y = minY + position.y * (lowest - minY);
        if (previous.current && Math.abs(x - previous.current.x) > 4) facingRight = x > previous.current.x;
      }

      x = clamp(x, margin, Math.max(margin, vw - width - margin));
      y = clamp(y, topLimit, Math.max(topLimit, vh - height - 4));
      if (trackTravel) moveTimer(x, y, 35);
      else previous.current = { x, y };
      setLayout({ x, y, width, height, facingRight, highlight, line });
    };

    update(true);
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(() => update(false));
    };
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    const root = document.getElementById("root");
    if (root) observer?.observe(root);
    if (view.target?.element) observer?.observe(view.target.element);
    const mutations = new MutationObserver(schedule);
    if (root) mutations.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden"] });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      observer?.disconnect();
      mutations.disconnect();
    };
  }, [view, wander, hidden, reduced]);

  useEffect(() => () => window.clearTimeout(travelTimer.current), []);

  useEffect(() => {
    // Preload local poses so switching does not flash an empty figure.
    [point, walk, present, listen].forEach(src => {
      const image = new Image();
      image.src = src;
    });
  }, []);

  let pose = "welcome";
  let source = welcome;
  if (listening) { pose = "listen"; source = listen; }
  else if (moving && !reduced) { pose = "walk"; source = walk; }
  else if (view.target) { pose = "point"; source = point; }
  else if (wander > 0 && wander % 2 === 0) { pose = "present"; source = present; }
  if (failedPoses.includes(source)) { source = welcome; pose = "welcome"; }

  const vw = document.documentElement.clientWidth || window.innerWidth;
  const captionWidth = layout ? Math.min(310, vw - 16) : 310;
  const captionLeft = layout ? clamp(layout.x + layout.width / 2 - captionWidth / 2, 8, Math.max(8, vw - captionWidth - 8)) : 8;

  // If there is insufficient room below the banner, do not cover the banner.
  const bannerRect = document.querySelector<HTMLElement>(".solvex-banner")?.getBoundingClientRect();
  const insufficientBannerSpace = Boolean(
    bannerRect && bannerRect.bottom > headerBottom() &&
    window.innerHeight - 48 - bannerRect.bottom - 8 < 110,
  );

  return createPortal(
    <div className="daisy-guide-overlay" data-daisy-overlay="true" data-reduced-motion={reduced ? "true" : "false"}>
      {!hidden && layout && (
        <>
          <div aria-hidden="true">
            {layout.highlight && (
              <div className="daisy-guide-highlight" data-guide-target={view.target?.id}
                style={{ left: layout.highlight.left, top: layout.highlight.top, width: layout.highlight.width, height: layout.highlight.height }}>
                <span>{view.target?.title}</span>
              </div>
            )}
            {!insufficientBannerSpace && layout.line && (!moving || reduced) && (
              <svg className="daisy-guide-pointer">
                <line {...layout.line} />
                <circle cx={layout.line.x2} cy={layout.line.y2} r="7" />
                <circle cx={layout.line.x2} cy={layout.line.y2} r="2.5" className="daisy-guide-pointer-center" />
              </svg>
            )}
            {!insufficientBannerSpace && (
              <>
                <div className={"daisy-guide-avatar" + (moving && !reduced ? " is-moving" : "")}
                  data-pose={pose}
                  style={{ width: layout.width, height: layout.height, transform: `translate3d(${layout.x}px, ${layout.y}px, 0)` }}>
                  <div className="daisy-guide-float">
                    <img src={source} alt="" draggable={false}
                      style={{ transform: layout.facingRight ? "scaleX(-1)" : undefined }}
                      onError={() => {
                        if (source !== welcome) setFailedPoses(current => current.includes(source) ? current : [...current, source]);
                      }} />
                  </div>
                  <span className="daisy-guide-projector" />
                </div>
                {view.caption && (
                  <div className="daisy-guide-caption" style={{ left: captionLeft, top: Math.min(layout.y + layout.height + 8, window.innerHeight - 150), width: captionWidth }}>
                    <strong>DAISY{view.target ? " · " + view.target.title.toUpperCase() : ""}</strong>
                    <p>{view.caption}</p>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
      <div className="daisy-guide-dock">
        {!hidden && insufficientBannerSpace ? (
          <button type="button" onClick={() => {
            const hero = document.querySelector<HTMLElement>("#solvex-intake");
            if (hero) window.scrollTo({
              top: Math.max(0, window.scrollY + hero.getBoundingClientRect().top - headerBottom() - 18),
              behavior: reducedMotion() ? "auto" : "smooth",
            });
          }}>
            Meet Daisy
          </button>
        ) : (
          <button type="button" onClick={onToggleHidden} aria-pressed={!hidden}>
            {hidden ? "Show Daisy" : "Hide Daisy"}
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
