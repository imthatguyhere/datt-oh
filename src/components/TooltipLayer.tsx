import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Hover time (ms) before a tooltip appears. */
const SHOW_DELAY_MS = 350;
/** Gap (px) between the hovered element and its tooltip. */
const GAP = 10;
/** Minimum distance (px) kept between a tooltip and the window edge. */
const MARGIN = 8;

/**
 * Themed tooltips for any element with a `data-tip` attribute, replacing the browser's native
 * `title` tooltips. One floating label is shared by the whole app: it appears below the hovered (or
 * keyboard-focused) element after a short delay, flips above it when there is no room, and is kept
 * inside the window. It follows live changes to the attribute (e.g. "Copied!") and hides on press,
 * scroll, key press, or when the pointer leaves. It never receives pointer events.
 *
 * @returns The tooltip element.
 */
export default function TooltipLayer() {
  const tipRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLElement | null>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);

  /**
   * Positions the tooltip under (or, if cramped, over) the current element, clamped to the window.
   */
  const place = () => {
    const tip = tipRef.current;
    const target = hoverRef.current;
    if (!tip || !target || !target.isConnected) return;
    const r = target.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const x = Math.max(MARGIN, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - MARGIN));
    let y = r.bottom + GAP;
    if (y + h > window.innerHeight - MARGIN) y = r.top - h - GAP;
    tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  };

  //=-- Re-place whenever the text changes (its width changes) or the tooltip opens.
  useLayoutEffect(() => {
    if (open) place();
  }, [text, open]);

  useEffect(() => {
    let timer = 0;
    let observer: MutationObserver | null = null;

    /**
     * Hides the tooltip and forgets the hovered element.
     */
    const hide = () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      observer = null;
      hoverRef.current = null;
      setOpen(false);
    };

    /**
     * Shows the tooltip for `target`, following later changes to its `data-tip`.
     *
     * @param target - The element carrying `data-tip`.
     */
    const show = (target: HTMLElement) => {
      const tip = target.getAttribute("data-tip");
      if (!tip) return;
      setText(tip);
      setOpen(true);
      observer?.disconnect();
      observer = new MutationObserver(() => {
        const next = target.getAttribute("data-tip");
        if (next) setText(next);
        else hide();
      });
      observer.observe(target, { attributes: true, attributeFilter: ["data-tip"] });
    };

    /**
     * Starts the hover timer for the nearest `[data-tip]` element under the pointer, or hides.
     *
     * @param e - The pointer event.
     */
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const target = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
      if (target === hoverRef.current) return;
      hide();
      if (!target) return;
      hoverRef.current = target;
      timer = window.setTimeout(() => show(target), SHOW_DELAY_MS);
    };

    /**
     * Shows immediately for keyboard focus (not mouse focus), so keyboard users get the label too.
     *
     * @param e - The focus event.
     */
    const onFocusIn = (e: FocusEvent) => {
      const target = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
      if (!target || !target.matches(":focus-visible")) return;
      hide();
      hoverRef.current = target;
      show(target);
    };

    window.addEventListener("pointerover", onOver, true);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("focusout", hide, true);
    document.documentElement.addEventListener("mouseleave", hide);

    return () => {
      hide();
      window.removeEventListener("pointerover", onOver, true);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("focusout", hide, true);
      document.documentElement.removeEventListener("mouseleave", hide);
    };
  }, []);

  return (
    <div
      ref={tipRef}
      role="tooltip"
      aria-hidden={!open}
      data-open={open}
      className="pointer-events-none fixed top-0 left-0 z-80 max-w-xs rounded-md border border-primary/40 bg-base-200/95 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-base-content opacity-0 shadow-[0_0_12px_rgba(124,58,237,0.35),0_4px_14px_rgba(0,0,0,0.5)] backdrop-blur-md transition-opacity duration-150 data-[open=true]:opacity-100"
    >
      {text}
    </div>
  );
}
