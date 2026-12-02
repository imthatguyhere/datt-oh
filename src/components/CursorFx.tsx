import { useEffect, useRef } from "react";
import { isLeftMouseDown } from "../lib/tauri";

/** Diameter (px) of the free-floating reticle that trails the mouse. */
const FREE_SIZE = 30;
/** Horizontal gap (px) between a hovered element and the frame that wraps it. Wider than the
 * vertical gap because text and labels have almost no side slack, so the frame would sit on them. */
const PAD_X = 4;
/** Vertical gap (px) between a hovered element and the frame that wraps it. */
const PAD_Y = 4;
/** Elements the reticle morphs around when hovered. Add `data-fx` to opt any other element in. */
const TARGET_SELECTOR =
  'button, a[href], input, textarea, select, img, [role="combobox"], [role="option"], [role="button"], .badge, [data-fx]';
/** Horizontal gap (px) around hovered text. */
const TEXT_PAD_X = 8;
/** Vertical gap (px) around hovered text, tighter than {@link PAD_Y} since line boxes already add slack. */
const TEXT_PAD_Y = 2;
/** Extra slack (px) around a line of text within which hovering still counts as hovering the text. */
const TEXT_SLOP = 3;
/** Time constant (ms) of the easing that glides the reticle toward its goal. */
const EASE_MS = 70;
/**
 * The afterimages trailing the reticle. Each chases the one before it (the first chases the reticle)
 * with the given easing time constant, and is drawn dimmer and blurrier than the last.
 */
const GHOSTS = [
  { tau: 60, opacity: 0.46, blur: 1.5 },
  { tau: 60, opacity: 0.3, blur: 3 },
  { tau: 60, opacity: 0.16, blur: 5 },
];
/** Distance (px) over which an afterimage fades in as it separates from the reticle. */
const GHOST_FADE_PX = 10;
/** Distance (px) the pointer must be from the reticle before the connecting streak starts to show. */
const STREAK_MIN_PX = 8;
/** Distance (px) over which the connecting streak reaches full strength. */
const STREAK_FADE_PX = 50;
/** Peak opacity of the connecting streak (kept low so it stays subtle). */
const STREAK_OPACITY = 0.75;
/** Width (px) of the streak's fat end, at the reticle; it tapers to a point at the pointer. */
const STREAK_BASE_PX = 26;

/**
 * Position, size and corner radius of the reticle, in viewport pixels.
 */
interface Box {
  /** Left edge. */
  x: number;
  /** Top edge. */
  y: number;
  /** Width. */
  w: number;
  /** Height. */
  h: number;
  /** Corner radius. */
  r: number;
}

/**
 * Mutable state shared by the event handlers and the animation loop. Kept in a ref so mouse
 * movement never triggers a React render.
 */
interface FxState {
  /** Last pointer x (viewport px). */
  px: number;
  /** Last pointer y (viewport px). */
  py: number;
  /** Whether a pointer position has been seen yet. */
  hasPointer: boolean;
  /** Whether the pointer is inside the window (cleared on `mouseleave`). */
  inside: boolean;
  /** The element currently framed, or `null` for the free reticle. */
  target: HTMLElement | null;
  /** Set when the target is hovered text: the range over its own text nodes, used for a tight frame. */
  range: Range | null;
  /** Corner radius (px) of the framed element, before padding. */
  targetRadius: number;
  /** Whether the reticle is currently shown (and the animation loop running). */
  visible: boolean;
  /** When true the next frame jumps to the goal instead of easing (first frame after (re)appearing). */
  snap: boolean;
  /** Pending `requestAnimationFrame` id, or 0 when the loop is stopped. */
  raf: number;
  /** Timestamp of the previous frame, or 0 when there is none. */
  last: number;
  /** The reticle's current (eased) box. */
  cur: Box;
  /** Positions of the afterimages, in the same order as {@link GHOSTS}. */
  ghosts: Box[];
}

/**
 * Blurple cyberpunk cursor follower. A glowing reticle trails the mouse; when the mouse is over an
 * interactive element (button, link, input, option, badge or anything marked `data-fx`) it morphs
 * into a bracketed frame that wraps that element. It fades out while the window is unfocused or the
 * mouse is outside it. Purely decorative: it never receives pointer events.
 *
 * @param props.focused - Whether the native window is focused (the reticle hides when it is not).
 * @param props.reticle - Whether to draw the reticle, frame, afterimages and streak. When false only the
 * press/drag handling runs (the themed cursor itself is plain CSS), so the grabbing fist still works.
 * @param props.canDrag - Whether pressing a drag region really drags the window (false while maximized);
 * when true, such a press also switches the themed cursor to the grabbing fist until the press ends.
 * @returns The overlay element.
 */
export default function CursorFx({
  focused,
  canDrag,
  reticle,
}: {
  focused: boolean;
  canDrag: boolean;
  reticle: boolean;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const canDragRef = useRef(canDrag);
  canDragRef.current = canDrag;
  const stateRef = useRef<FxState>({
    px: 0,
    py: 0,
    hasPointer: false,
    inside: true,
    target: null,
    range: null,
    targetRadius: 0,
    visible: false,
    snap: true,
    raf: 0,
    last: 0,
    cur: { x: -100, y: -100, w: FREE_SIZE, h: FREE_SIZE, r: FREE_SIZE / 2 },
    ghosts: GHOSTS.map(() => ({ x: -100, y: -100, w: FREE_SIZE, h: FREE_SIZE, r: FREE_SIZE / 2 })),
  });
  const ghostRefs = useRef<(HTMLDivElement | null)[]>([]);
  const streakRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const s = stateRef.current;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /**
     * Works out where the reticle should be right now: around the hovered element, or centred on
     * the pointer when nothing interactive is hovered.
     *
     * @returns The goal box.
     */
    const goal = (): Box => {
      const t = s.target;
      if (t && t.isConnected) {
        const rect = s.range ? s.range.getBoundingClientRect() : t.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const padX = s.range ? TEXT_PAD_X : PAD_X;
          const padY = s.range ? TEXT_PAD_Y : PAD_Y;
          const w = rect.width + padX * 2;
          const h = rect.height + padY * 2;
          return {
            x: rect.left - padX,
            y: rect.top - padY,
            w,
            h,
            r: Math.min(s.targetRadius + padY, Math.min(w, h) / 2),
          };
        }
      }
      return { x: s.px - FREE_SIZE / 2, y: s.py - FREE_SIZE / 2, w: FREE_SIZE, h: FREE_SIZE, r: FREE_SIZE / 2 };
    };

    /**
     * Eases the reticle toward its goal and writes the result to the DOM. Stops rescheduling itself
     * once the reticle is hidden.
     *
     * @param t - Frame timestamp from requestAnimationFrame.
     */
    const frame = (t: number) => {
      if (!s.visible) {
        s.raf = 0;
        return;
      }
      const dt = s.last ? Math.min(64, t - s.last) : 16;
      s.last = t;
      const g = goal();
      const snapped = s.snap;
      const k = snapped || reduceMotion ? 1 : 1 - Math.exp(-dt / EASE_MS);
      s.snap = false;
      const c = s.cur;
      c.x += (g.x - c.x) * k;
      c.y += (g.y - c.y) * k;
      c.w += (g.w - c.w) * k;
      c.h += (g.h - c.h) * k;
      c.r += (g.r - c.r) * k;
      el.style.transform = `translate3d(${c.x}px, ${c.y}px, 0)`;
      el.style.width = `${c.w}px`;
      el.style.height = `${c.h}px`;
      el.style.borderRadius = `${c.r}px`;
      if (!reduceMotion) updateTrail(c, dt, snapped);
      s.raf = requestAnimationFrame(frame);
    };

    /**
     * Updates the three afterimages and the streak joining the pointer to the reticle.
     *
     * @param c - The reticle's current box.
     * @param dt - Milliseconds since the previous frame.
     * @param snapped - True on the first frame after the reticle (re)appears, so nothing trails from a stale spot.
     */
    const updateTrail = (c: Box, dt: number, snapped: boolean) => {
      const cx = c.x + c.w / 2;
      const cy = c.y + c.h / 2;

      //=-- Afterimages: each chases the previous one, so they string out behind a moving reticle and
      //=-- collapse onto it (and fade out) at rest.
      let prev: Box = c;
      GHOSTS.forEach((spec, i) => {
        const gb = s.ghosts[i];
        const node = ghostRefs.current[i];
        const k = snapped ? 1 : 1 - Math.exp(-dt / spec.tau);
        gb.x += (prev.x - gb.x) * k;
        gb.y += (prev.y - gb.y) * k;
        gb.w += (prev.w - gb.w) * k;
        gb.h += (prev.h - gb.h) * k;
        gb.r += (prev.r - gb.r) * k;
        if (node) {
          const d = Math.hypot(gb.x + gb.w / 2 - cx, gb.y + gb.h / 2 - cy);
          node.style.transform = `translate3d(${gb.x}px, ${gb.y}px, 0)`;
          node.style.width = `${gb.w}px`;
          node.style.height = `${gb.h}px`;
          node.style.borderRadius = `${gb.r}px`;
          node.style.opacity = String(spec.opacity * Math.min(1, d / GHOST_FADE_PX));
        }
        prev = gb;
      });

      //=-- Streak: a tapered cone from the real pointer to the reticle's centre, shown only while the
      //=-- reticle is not around the pointer (it is lagging, or has snapped onto a target away from it).
      const streak = streakRef.current;
      if (streak) {
        const dx = cx - s.px;
        const dy = cy - s.py;
        const dist = Math.hypot(dx, dy);
        const inside = s.px >= c.x && s.px <= c.x + c.w && s.py >= c.y && s.py <= c.y + c.h;
        const strength = inside ? 0 : Math.min(1, Math.max(0, (dist - STREAK_MIN_PX) / STREAK_FADE_PX));
        streak.style.opacity = String(strength * STREAK_OPACITY);
        if (strength > 0) {
          //=-- A cone: point at the pointer, fat end (about the reticle's width) at the reticle.
          streak.style.width = `${dist}px`;
          const h = Math.min(STREAK_BASE_PX, c.w, c.h);
          streak.style.height = `${h}px`;
          //=-- Pivot is the top-left corner, so: lift by half the height (putting the cone's point on the
          //=-- line's axis), rotate about the pointer, then move to the pointer. Using translateY(-50%) with
          //=-- a left-centre pivot shifted the cone sideways by an angle-dependent amount.
          streak.style.transform = `translate3d(${s.px}px, ${s.py}px, 0) rotate(${Math.atan2(dy, dx)}rad) translateY(${-h / 2}px)`;
        }
      }
    };

    /**
     * Hides the afterimages and streak immediately (used when the reticle itself hides).
     */
    const hideTrail = () => {
      ghostRefs.current.forEach((node) => node && (node.style.opacity = "0"));
      if (streakRef.current) streakRef.current.style.opacity = "0";
    };

    /**
     * Ends the "dragging the window" cursor (the grabbing fist, via `.fx-dragging` on <html>).
     */
    const endDrag = () => document.documentElement.classList.remove("fx-dragging");

    //=-- While a press is active, ask the OS whether the button is still down. A native window drag
    //=-- swallows the mouseup and the pointer may then stay still, so no DOM event would end the press.
    let pollId = 0;
    let pollGen = 0;
    /**
     * Stops the button-state polling and invalidates any poll answer still in flight.
     */
    const stopPoll = () => {
      pollGen += 1;
      if (pollId) window.clearInterval(pollId);
      pollId = 0;
    };

    /**
     * Ends the pressed look, the dragging fist and the button-state polling.
     */
    const release = () => {
      el.dataset.pressed = "false";
      endDrag();
      stopPoll();
    };

    /**
     * Starts polling the OS button state; the press ends as soon as it reports the button is up.
     * Stops quietly if the query is unavailable (other signals still end the press).
     */
    const startPoll = () => {
      stopPoll();
      const gen = pollGen;
      pollId = window.setInterval(async () => {
        const down = await isLeftMouseDown();
        //=-- Ignore answers that arrive after this press ended or a newer one began.
        if (gen !== pollGen) return;
        if (down === null) stopPoll();
        else if (!down) release();
      }, 50);
    };

    /**
     * Recomputes visibility from focus/pointer state, fading the reticle and starting or stopping
     * the animation loop to match.
     */
    const sync = () => {
      const active = focused && s.hasPointer && s.inside;
      const visible = reticle && active;
      if (visible && !s.visible) {
        //=-- Coming back from hidden: jump to the pointer instead of gliding from a stale spot.
        s.snap = true;
        s.last = 0;
      }
      s.visible = visible;
      el.dataset.visible = String(visible);
      //=-- Never come back from hidden (focus lost, mouse left) still showing a stale press.
      if (!active) release();
      if (!visible) hideTrail();
      if (visible && !s.raf) s.raf = requestAnimationFrame(frame);
    };

    /**
     * Builds a range over the element's own (direct) text nodes, if it has any non-blank ones.
     *
     * @param node - The element to inspect.
     * @returns The range, or `null` when the element has no text of its own.
     */
    const ownTextRange = (node: Element): Range | null => {
      let first: Text | null = null;
      let last: Text | null = null;
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
          first ??= child as Text;
          last = child as Text;
        }
      }
      if (!first || !last) return null;
      const range = document.createRange();
      range.setStart(first, 0);
      range.setEnd(last, last.length);
      return range;
    };

    /**
     * Whether the pointer is over (or just beside) one of the range's lines of text.
     *
     * @param range - The text range to test.
     * @returns `true` if the pointer is within a text line's rectangle plus a little slack.
     */
    const pointerOnText = (range: Range): boolean => {
      for (const r of range.getClientRects()) {
        if (
          s.px >= r.left - TEXT_SLOP &&
          s.px <= r.right + TEXT_SLOP &&
          s.py >= r.top - TEXT_SLOP &&
          s.py <= r.bottom + TEXT_SLOP
        ) {
          return true;
        }
      }
      return false;
    };

    /**
     * Chooses what to wrap: the nearest interactive/media ancestor of `from`, otherwise `from`
     * itself when the pointer is over its own text. Anything else leaves the free reticle.
     *
     * @param from - The element under the pointer.
     */
    const pickTarget = (from: Element | null) => {
      let t = (from?.closest?.(TARGET_SELECTOR) as HTMLElement | null) ?? null;
      //=-- The dropdown turns into a search input while open; keep framing the whole dropdown, not the
      //=-- invisible input inside it.
      const combo = t?.closest?.('[role="combobox"]') as HTMLElement | null;
      if (combo) t = combo;
      //=-- Disabled controls are still targets (they keep pointer events so they are not drag regions).
      if (t && t.closest("[inert]")) t = null;

      let range: Range | null = null;
      if (!t && from instanceof HTMLElement) {
        range = ownTextRange(from);
        if (range && pointerOnText(range)) t = from;
        else range = null;
      }

      applyTarget(t, range);
    };

    /**
     * Makes `t` the framed element (or none), recomputing its corner radius only when it changes.
     *
     * @param t - The element to frame, or `null` for the free reticle.
     * @param range - The text range when framing hovered text, else `null`.
     */
    const applyTarget = (t: HTMLElement | null, range: Range | null) => {
      //=-- Text frames track the pointer within one element, so refresh the range even if `t` is unchanged.
      s.range = range;
      if (t !== s.target) {
        s.target = t;
        s.targetRadius = t && !range ? parseFloat(getComputedStyle(t).borderTopLeftRadius) || 0 : 4;
        el.dataset.mode = t ? "target" : "free";
      }
    };

    /**
     * Restarts the short "blink" flash on the reticle (a CSS animation keyed on `data-blink`).
     */
    const blink = () => {
      el.removeAttribute("data-blink");
      void el.offsetWidth; //=-- Force a reflow so re-adding the attribute restarts the animation.
      el.setAttribute("data-blink", "true");
    };

    /**
     * Typing into the dropdown: keep its outer box framed (even if the pointer is elsewhere) and
     * blink the frame for every character added or removed.
     *
     * @param e - The keyboard event.
     */
    const onKey = (e: KeyboardEvent) => {
      if (!reticle) return;
      const combo = (e.target as Element | null)?.closest?.('[role="combobox"]') as HTMLElement | null;
      if (!combo) return;
      const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!printable && e.key !== "Backspace" && e.key !== "Delete") return;
      applyTarget(combo, null);
      blink();
    };

    /**
     * Tracks the pointer and re-picks the hovered element.
     *
     * @param e - The pointer event. Pointer events (unlike mouse events) also fire over disabled controls.
     */
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      //=-- A press on a window-drag region starts a native drag, which swallows the mouseup. The first
      //=-- move after it reports no buttons held, so use that to end the pressed state.
      if (e.buttons === 0) release();
      s.px = e.clientX;
      s.py = e.clientY;
      s.hasPointer = true;
      s.inside = true;
      if (reticle) pickTarget(e.target as Element | null);
      sync();
    };
    /**
     * The mouse left the window: hide the reticle.
     */
    const onLeave = () => {
      s.inside = false;
      sync();
    };
    /**
     * Content can scroll under a still pointer, so re-pick what is under it (reticle mode only).
     */
    const onScroll = () => {
      if (!reticle || !s.hasPointer) return;
      pickTarget(document.elementFromPoint(s.px, s.py));
    };
    /**
     * Left press: show the pressed look, switch to the grabbing fist when it lands directly on a
     * drag region (and the window can be dragged), and start polling the OS button state.
     *
     * @param e - The mouse event.
     */
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      el.dataset.pressed = "true";
      //=-- A press directly on a drag region starts a window drag: show the fist.
      if (canDragRef.current && (e.target as Element | null)?.hasAttribute?.("data-tauri-drag-region")) {
        document.documentElement.classList.add("fx-dragging");
      }
      startPoll();
    };
    /**
     * Mouse released: end the press.
     */
    const onUp = () => release();

    const root = document.documentElement;
    window.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("mouseleave", onLeave);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("mouseup", onUp, true);
    window.addEventListener("keydown", onKey, true);
    sync();

    return () => {
      window.removeEventListener("pointermove", onMove);
      root.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("mouseup", onUp, true);
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.visible = false;
      release();
    };
  }, [focused, reticle]);

  return (
    <>
      {/*=-- Afterimages and the pointer-to-reticle streak. Positioned each frame by the animation loop; they sit just under the reticle. */}
      {GHOSTS.map((spec, i) => (
        <div
          key={i}
          ref={(node) => {
            ghostRefs.current[i] = node;
          }}
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 z-69 border-[1.5px] border-primary bg-primary/10 opacity-0 shadow-[0_0_12px_rgba(124,58,237,0.6)]"
          style={{ filter: `blur(${spec.blur}px)` }}
        />
      ))}
      {/*=-- Cone streak. The blur sits on this outer box and the clip-path on the inner one, because a
          filter is applied before clip-path: blurring and clipping the same element would cut the blur off. */}
      <div
        ref={streakRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-69 origin-top-left opacity-0"
        style={{ filter: "blur(3px)" }}
      >
        <div
          className="absolute inset-0"
          style={{
            clipPath: "polygon(0 50%, 100% 0, 100% 100%)",
            background:
              "linear-gradient(90deg, rgba(124,58,237,0) 0%, rgba(124,58,237,0.35) 55%, rgba(34,211,238,0.8) 100%)",
          }}
        />
        {/*=-- Round cap: a circle centred on the cone's fat end (the reticle's centre), same colour as the
            gradient's end, so the flat edge becomes an arc that matches the reticle's curve. */}
        <div
          className="absolute top-0 left-full aspect-square h-full -translate-x-1/2 rounded-full"
          style={{ background: "rgba(34,211,238,0.8)" }}
        />
      </div>
      <div
        ref={elRef}
        aria-hidden="true"
        data-visible="false"
        data-mode="free"
        data-pressed="false"
        className="cursor-fx group pointer-events-none fixed top-0 left-0 z-70 opacity-0 transition-opacity duration-150 will-change-transform data-[visible=true]:opacity-100"
        style={{ width: FREE_SIZE, height: FREE_SIZE, borderRadius: FREE_SIZE / 2 }}
      >
        <div className="absolute inset-0 rounded-[inherit] border-[1.5px] border-primary bg-accent/5 shadow-[0_0_10px_rgba(124,58,237,0.75),0_0_26px_rgba(34,211,238,0.22),inset_0_0_10px_rgba(124,58,237,0.3)] transition-[background-color,border-color,box-shadow] duration-150 group-data-[mode=target]:border-accent/60 group-data-[mode=target]:bg-transparent group-data-[mode=target]:shadow-[0_0_10px_rgba(124,58,237,0.75),0_0_26px_rgba(34,211,238,0.22)] group-data-[pressed=true]:border-[oklch(70%_0.27_330)]! group-data-[pressed=true]:shadow-[0_0_12px_oklch(70%_0.27_330/0.9),0_0_32px_oklch(70%_0.27_330/0.55)]!">
          {/*=-- Free mode: a slowly spinning dashed ring inside the reticle. */}
          <span className="absolute inset-1 animate-spin rounded-full border border-dashed border-accent/70 group-data-[pressed=true]:border-[oklch(70%_0.27_330)]! transition-opacity duration-150 [animation-duration:5s] group-data-[mode=target]:opacity-0" />
          {/*=-- Target mode: cyan corner brackets that frame the hovered element. */}
          <span className="absolute -top-0.5 -left-0.5 size-2 rounded-tl-[3px] border-t-2 border-l-2 border-accent opacity-0 transition-opacity duration-150 group-data-[mode=target]:opacity-100" />
          <span className="absolute -top-0.5 -right-0.5 size-2 rounded-tr-[3px] border-t-2 border-r-2 border-accent opacity-0 transition-opacity duration-150 group-data-[mode=target]:opacity-100" />
          <span className="absolute -bottom-0.5 -left-0.5 size-2 rounded-bl-[3px] border-b-2 border-l-2 border-accent opacity-0 transition-opacity duration-150 group-data-[mode=target]:opacity-100" />
          <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-br-[3px] border-r-2 border-b-2 border-accent opacity-0 transition-opacity duration-150 group-data-[mode=target]:opacity-100" />
        </div>
      </div>
    </>
  );
}
