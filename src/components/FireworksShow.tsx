import { useEffect, useRef } from "react";
import type { ShowMode } from "./FireworksToggle";

/** Neon hues (degrees): magenta, cyan, purple, lime, yellow, hot pink, electric blue. */
const HUES = [320, 185, 270, 85, 55, 345, 215] as const;
/** Index of the darker cyan used by the bottom fountains (beyond {@link HUES}). */
const FOUNTAIN_CYAN = HUES.length;
/** Index of the reddish magenta used by the bottom fountains (beyond {@link HUES}). */
const FOUNTAIN_MAGENTA = HUES.length + 1;
/** Every glow colour: hue (degrees) and a lightness multiplier. The first entries mirror {@link HUES}. */
const SPRITE_DEFS = [...HUES.map((h) => ({ h: h as number, l: 1 })), { h: 188, l: 0.8 }, { h: 338, l: 1 }];
/** Starting cap on live particles; it shrinks on its own if frames get slow, so a big finale never stalls the UI. */
const MAX_PARTICLES = 6000;
/** Lowest the adaptive particle cap may fall to. */
const MIN_PARTICLES = 1800;
/** Number of distinct burst shapes {@link explode} knows. */
const BURST_TYPES = 9;
/** Rocket gravity (px/s², before scaling). Rockets are aimed so they peak at their burst height. */
const ROCKET_GRAVITY = 420;
/** Fraction of the regular fireworks kept in the lite mode. */
const LITE_KEEP = 0.35;
/** In the text-and-smiley-only mode, the second the smiley rocket launches. */
const OFF_SMILEY_S = 0.8;
/** Second the steady launches stop and the finale barrage starts. */
const FINALE_START_S = 5.2;
/** Second the finale barrage stops launching. */
const FINALE_END_S = 7.6;
/** Once everything else has died down (or by this second at the latest) the grand finale rocket goes up. */
const SMILEY_LATEST_S = 16;
/** The grand finale waits until no more than this many ordinary particles are left. */
const SMILEY_CALM_PARTICLES = 30;
/** Seconds the smiley's particles take to fly from the burst out to their places in the face. */
const SMILEY_FORM_S = 0.8;
/** Seconds the finished smiley hangs in the air before it starts to fall. */
const SMILEY_HOLD_S = 1.5;
/** Seconds the light rigs take to fade out once the grand finale rocket launches. */
const RIG_FADE_S = 1;
/** Seconds after the smiley starts falling that the backdrop starts fading out. */
const SMILEY_FADE_DELAY_S = 0.3;
/** Seconds the backdrop takes to fade out; the show ends when it is done. */
const SMILEY_FADE_S = 2;
/** Last-resort end of the show, in case something stalls it. */
const SHOW_HARD_END_S = 26;
/** Blurple hue (degrees) of the smiley. */
const BLURPLE_HUE = 248;
/** The smiley's radius as a fraction of the window's shorter side. */
const SMILEY_RADIUS = 0.3;
/** Roughly how many particles make up the smiley's face. */
const SMILEY_PARTICLES = 4200;
/** How much the face grows (fraction of its size) over the formation and hang time. */
const SMILEY_EXPAND = 0.1;
/** How far the face sinks (fraction of its radius) over the formation and hang time. */
const SMILEY_SINK = 0.12;
/** Outward speed (px/s at the rim) the face keeps expanding at once it starts to fall. */
const SMILEY_SPREAD = 90;
/** Extra upward speed (px/s) of the top of the face versus the bottom, so the bottom falls away faster. */
const SMILEY_LIFT = 130;
/** How quickly the falling face blurs: its particles grow by this fraction per second and fade to match. */
const SMILEY_BLUR = 1.4;
/** Marks the grand finale rocket in {@link Rocket.type}. */
const SMILEY_TYPE = -1;
/** Hues (degrees) of the surface point cloud, left (teal) to right (magenta). */
const SURFACE_HUES = [185, 195, 215, 245, 270, 300, 320];
/** Hue indexes (into {@link HUES}) the string-light bulbs cycle through. */
const BULB_HUES = [1, 0, 2, 4, 6, 3];
/** Seconds one fountain spews sparks (full strength, tapering off over the last half second). */
const FOUNTAIN_S = 1.3;
/** Seconds between the first and last fountain of a sweep firing. */
const JET_SWEEP_S = 0.5;

/** Firing order of the fountain row: `all` fires every fountain at once. */
type JetOrder = "ltr" | "rtl" | "in" | "out" | "all";

/** The fountain row's script: when each sweep starts and which way it runs. */
const JET_SHOTS: { at: number; order: JetOrder }[] = [
  { at: 0.6, order: "ltr" },
  { at: 2, order: "rtl" },
  { at: 3.4, order: "in" },
  { at: 4.8, order: "out" },
  { at: 6.2, order: "all" },
  { at: 7.6, order: "all" },
];

/** Second the last fountain of the last shot has stopped spraying. */
const FOUNTAINS_DONE_S = JET_SHOTS[JET_SHOTS.length - 1].at + JET_SWEEP_S + FOUNTAIN_S;
/** Peak opacity of the dark backdrop that makes the additive colours pop. */
const DIM_ALPHA = 0.5;
/** Pixel size of the pre-rendered glow sprites. */
const SPRITE_PX = 64;
/** A full turn, in radians. */
const TAU = Math.PI * 2;
/** Solid colours for square (glitch) particles, one per {@link SPRITE_DEFS} entry. */
const SOLID = SPRITE_DEFS.map((d) => `hsl(${d.h} 100% ${65 * d.l}%)`);
/** Solid colours for the smiley's surface point cloud, one per {@link SURFACE_HUES} entry. */
const SURFACE_SOLID = SURFACE_HUES.map((h) => `hsl(${h} 100% 62%)`);
/** Cyan ghost drawn offset to one side of a glitch square (RGB split). */
const SPLIT_CYAN = "hsl(185 100% 60%)";
/** Magenta ghost drawn offset to the other side of a glitch square (RGB split). */
const SPLIT_MAGENTA = "hsl(320 100% 60%)";

/**
 * One glowing spark or glitch square.
 */
interface Particle {
  /** Position (px). */
  x: number;
  y: number;
  /** Velocity (px/s). */
  vx: number;
  vy: number;
  /** Seconds lived so far. */
  age: number;
  /** Lifetime (s); it is removed when `age` reaches it. */
  life: number;
  /** Draw size (px). */
  size: number;
  /** Index into {@link HUES}. */
  hue: number;
  /** Exponential velocity damping (per second). */
  drag: number;
  /** Downward acceleration (px/s²). */
  grav: number;
  /** Draw as a hard square with an RGB split instead of a soft glow. */
  square: boolean;
  /** Flicker its brightness while alive. */
  twinkle: boolean;
  /** Burst into a few tiny sparks when it dies (the "crackle" effect). */
  pop: boolean;
  /** Shed short-lived glowing sparks while alive (the "willow" effect). */
  trail: boolean;
  /** Random phase offset for twinkle. */
  seed: number;
}

/**
 * A rocket climbing to its burst point.
 */
interface Rocket {
  /** Position (px). */
  x: number;
  y: number;
  /** Velocity (px/s); it bursts when `vy` rises past about -20 (near the apex). */
  vx: number;
  vy: number;
  /** Burst shape (`0..BURST_TYPES-1`) or {@link SMILEY_TYPE}. */
  type: number;
  /** Primary hue index (also the trail colour). */
  hueA: number;
  /** Secondary hue index. */
  hueB: number;
}

/** An expanding ring left by a burst. */
interface Shock {
  /** Centre (px). */
  x: number;
  y: number;
  /** Seconds lived and total lifetime. */
  age: number;
  life: number;
  /** Final radius (px). */
  max: number;
  /** Hue in degrees. */
  hue: number;
}

/** One particle of the grand finale smiley: flies from the burst to its place, hangs, then falls away. */
interface Dot {
  /** Start (the burst point). */
  sx: number;
  sy: number;
  /** Rest place in the face. */
  tx: number;
  ty: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Stagger (s) before it leaves the burst, so the face forms organically. */
  fdelay: number;
  size: number;
  /** Opacity, shaded so the face reads as a lit sphere. */
  a: number;
  seed: number;
  falling: boolean;
  /** Seconds since it let go (drives the growing blur). */
  fallAge: number;
}

/** A brief radial light flash left by a burst. */
interface Flash {
  /** Centre (px). */
  x: number;
  y: number;
  /** Current opacity; it fades by 4 per second and the flash is dropped at zero. */
  a: number;
  /** Radius (px). */
  r: number;
  /** Hue in degrees. */
  hue: number;
}

/** A translucent square drifting in the background, snapped to a coarse grid so it moves in pixel steps. */
interface BgPixel {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  /** Index into {@link HUES}. */
  hue: number;
  /** Peak opacity. */
  a: number;
  /** Flicker speed (rad/s). */
  rate: number;
  seed: number;
}

/** One sweeping laser beam: origin as a fraction of the window, resting angle, and sweep. */
interface Laser {
  /** Origin as a fraction of window width and height. */
  ox: number;
  oy: number;
  /** Resting angle (radians). */
  base: number;
  /** Sweep amplitude (radians). */
  amp: number;
  /** Sweep speed (rad/s). */
  speed: number;
  /** Sweep phase offset. */
  phase: number;
  /** Hue in degrees. */
  hue: number;
}

/** A falling column of squares, like a data stream. */
interface Stream {
  x: number;
  /** Head position (px). */
  y: number;
  speed: number;
  /** Squares in the tail. */
  len: number;
  /** Square size (px). */
  cell: number;
  /** Index into {@link HUES}. */
  hue: number;
}

/** A wide, soft colour wash (a flood-light cone) whose hue slowly cycles. */
interface Cone {
  ox: number;
  oy: number;
  base: number;
  amp: number;
  speed: number;
  phase: number;
  /** Half the cone's opening angle (radians). */
  half: number;
  hue: number;
  /** Degrees per second the hue drifts. */
  hueRate: number;
}

/** Six flood cones: three from the top edge aimed down, three from the bottom aimed up. */
const CONES: Cone[] = [
  { ox: 0.1, oy: 0, base: 1.35, amp: 0.45, speed: 0.7, phase: 0, half: 0.27, hue: 320, hueRate: 25 },
  { ox: 0.5, oy: 0, base: Math.PI / 2, amp: 0.6, speed: 0.55, phase: 1.2, half: 0.3, hue: 185, hueRate: -20 },
  { ox: 0.9, oy: 0, base: 1.79, amp: 0.45, speed: 0.8, phase: 2.4, half: 0.27, hue: 270, hueRate: 30 },
  { ox: 0.2, oy: 1, base: -1.3, amp: 0.4, speed: 0.6, phase: 3, half: 0.22, hue: 215, hueRate: 22 },
  { ox: 0.8, oy: 1, base: -1.84, amp: 0.4, speed: 0.65, phase: 4.2, half: 0.22, hue: 345, hueRate: -26 },
  { ox: 0.5, oy: 1, base: -Math.PI / 2, amp: 0.8, speed: 0.5, phase: 5.1, half: 0.2, hue: 85, hueRate: 35 },
];

/** Eight beams: bottom row aimed up and inward, top corners aimed down, and two crossing the middle. */
const LASERS: Laser[] = [
  { ox: 0, oy: 1, base: -1.2, amp: 0.6, speed: 1.3, phase: 0, hue: 185 },
  { ox: 1, oy: 1, base: -1.94, amp: 0.6, speed: 1.3, phase: 2, hue: 320 },
  { ox: 0.25, oy: 1, base: -1.35, amp: 0.5, speed: 1.7, phase: 1, hue: 270 },
  { ox: 0.75, oy: 1, base: -1.79, amp: 0.5, speed: 1.7, phase: 3, hue: 215 },
  { ox: 0, oy: 0, base: 1.1, amp: 0.5, speed: 1.1, phase: 0.5, hue: 320 },
  { ox: 1, oy: 0, base: 2.04, amp: 0.5, speed: 1.1, phase: 2.5, hue: 185 },
  { ox: 0.5, oy: 1, base: -Math.PI / 2, amp: 0.9, speed: 2.1, phase: 1.5, hue: 55 },
  { ox: 0.5, oy: 0, base: Math.PI / 2, amp: 0.8, speed: 1.9, phase: 4, hue: 270 },
];

/** Everything the animation loop simulates and draws. */
interface Scene {
  /** Window size (px). */
  w: number;
  h: number;
  /** Size factor so a small window gets proportionally smaller bursts. */
  scale: number;
  /** Current particle cap (adaptive, between {@link MIN_PARTICLES} and {@link MAX_PARTICLES}). */
  cap: number;
  /** The grand finale smiley's particles (empty until it bursts). */
  dots: Dot[];
  /** Centre and radius of the smiley's face. */
  face: { cx: number; cy: number; r: number };
  /** Drifting background pixels. */
  bg: BgPixel[];
  /** Falling data streams. */
  streams: Stream[];
  /** Live sparks. */
  particles: Particle[];
  /** Rockets still climbing. */
  rockets: Rocket[];
  /** Active shockwave rings. */
  shocks: Shock[];
  /** Active light flashes. */
  flashes: Flash[];
}

/**
 * Random number in `[a, b)`.
 *
 * @param a - Lower bound.
 * @param b - Upper bound.
 * @returns The random value.
 */
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Random hue index, optionally different from `not`.
 *
 * @param not - A hue index to avoid.
 * @returns An index into {@link HUES}.
 */
function randHue(not = -1): number {
  let i = Math.floor(Math.random() * HUES.length);
  if (i === not) i = (i + 1 + Math.floor(Math.random() * (HUES.length - 1))) % HUES.length;
  return i;
}

/**
 * Pre-renders a soft neon glow (white-hot core fading to the hue) so thousands of sparks can be
 * drawn with a cheap `drawImage` instead of per-particle gradients.
 *
 * @param hue - Hue in degrees.
 * @param light - Lightness multiplier (below 1 gives a darker, deeper colour).
 * @returns A square canvas holding the sprite.
 */
function makeSprite(hue: number, light = 1): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = SPRITE_PX;
  const g = c.getContext("2d");
  if (!g) return c;
  const r = SPRITE_PX / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, `hsla(${hue}, 100%, ${94 * light}%, 1)`);
  grad.addColorStop(0.18, `hsla(${hue}, 100%, ${68 * light}%, 0.95)`);
  grad.addColorStop(0.5, `hsla(${hue}, 100%, ${52 * light}%, 0.28)`);
  grad.addColorStop(1, `hsla(${hue}, 100%, 50%, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
  return c;
}

/**
 * Adds one particle (ignored once the scene's adaptive `cap` is reached).
 *
 * @param scene - The scene to add to.
 * @param x - Start x.
 * @param y - Start y.
 * @param angle - Launch direction (radians).
 * @param speed - Launch speed (px/s).
 * @param hue - Index into {@link HUES}.
 * @param o - Overrides for any other particle field.
 */
function spawn(
  scene: Scene,
  x: number,
  y: number,
  angle: number,
  speed: number,
  hue: number,
  o: Partial<Particle> = {},
) {
  if (scene.particles.length >= scene.cap) return;
  scene.particles.push({
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    age: 0,
    life: 1.5,
    size: 14 * scene.scale,
    hue,
    drag: 1.5,
    grav: 90 * scene.scale,
    square: false,
    twinkle: false,
    pop: false,
    trail: false,
    seed: Math.random() * TAU,
    ...o,
  });
}

/**
 * Sends a rocket up from the bottom edge, aimed to peak at a random height.
 *
 * @param scene - The scene to add to.
 * @param first - Aim the rocket at the middle of the screen (used for the opening shot).
 */
function launch(scene: Scene, first: boolean) {
  const { w, h, scale } = scene;
  const targetY = h * rnd(0.12, 0.42);
  const hueA = randHue();
  scene.rockets.push({
    x: first ? w * 0.5 : w * rnd(0.1, 0.9),
    y: h + 8,
    vx: rnd(-60, 60) * scale,
    vy: -Math.sqrt(2 * ROCKET_GRAVITY * scale * (h + 8 - targetY)),
    type: first ? 0 : Math.floor(Math.random() * BURST_TYPES),
    hueA,
    hueB: randHue(hueA),
  });
}

/**
 * Detonates a rocket: a light flash, a shockwave ring, and one of nine burst shapes
 * (peony, tilted ring, willow, crackle, glitch squares, spiral, double shell, heart, palm).
 *
 * @param scene - The scene to add to.
 * @param x - Burst x.
 * @param y - Burst y.
 * @param type - Burst shape, `0..BURST_TYPES-1`.
 * @param hA - Primary hue index.
 * @param hB - Secondary hue index.
 */
function explode(scene: Scene, x: number, y: number, type: number, hA: number, hB: number) {
  const s = scene.scale;
  const v = rnd(250, 340) * s;
  const pick = () => (Math.random() < 0.65 ? hA : hB);
  scene.flashes.push({ x, y, a: 0.55, r: 280 * s, hue: HUES[hA] });
  scene.shocks.push({ x, y, age: 0, life: 0.75, max: rnd(130, 220) * s, hue: HUES[hB] });

  switch (type) {
    case 1: {
      //=-- Tilted ring plus a small core burst.
      const tilt = rnd(0, Math.PI);
      const squash = rnd(0.25, 0.75);
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * TAU;
        const ex = Math.cos(a) * v;
        const ey = Math.sin(a) * v * squash;
        const vx = ex * Math.cos(tilt) - ey * Math.sin(tilt);
        const vy = ex * Math.sin(tilt) + ey * Math.cos(tilt);
        spawn(scene, x, y, Math.atan2(vy, vx), Math.hypot(vx, vy), hA, { life: 1.4, drag: 1.2, grav: 40 * s });
      }
      for (let i = 0; i < 30; i++) spawn(scene, x, y, rnd(0, TAU), v * rnd(0.1, 0.4), hB, { life: rnd(0.9, 1.3) });
      break;
    }
    case 2:
      //=-- Willow: slow golden-ish drooping streamers that shed sparks.
      for (let i = 0; i < 70; i++) {
        spawn(scene, x, y, rnd(0, TAU), v * 0.8 * rnd(0.5, 1), hA, {
          life: rnd(2.2, 2.8),
          drag: 1.1,
          grav: 150 * s,
          trail: true,
          twinkle: true,
          size: 13 * s,
        });
      }
      break;
    case 3:
      //=-- Crackle: each spark pops into tiny sparks as it dies.
      for (let i = 0; i < 80; i++) {
        spawn(scene, x, y, rnd(0, TAU), v * rnd(0.6, 1), pick(), { life: rnd(0.9, 1.3), pop: true });
      }
      break;
    case 4:
      //=-- Glitch: hard squares thrown along eight axes, with an RGB split.
      for (let d = 0; d < 8; d++) {
        for (let k = 0; k < 8; k++) {
          spawn(scene, x, y, (d * Math.PI) / 4 + rnd(-0.06, 0.06), v * rnd(0.25, 1), pick(), {
            square: true,
            twinkle: true,
            size: rnd(5, 9) * s,
            life: rnd(0.9, 1.5),
            drag: 2.2,
            grav: 0,
          });
        }
      }
      break;
    case 5:
      //=-- Spiral: three arms whose speed grows with the angle.
      for (let i = 0; i < 90; i++) {
        const k = Math.floor(i / 3) / 30;
        spawn(scene, x, y, (i % 3) * (TAU / 3) + k * 3, v * (0.25 + 0.75 * k), pick(), { life: 1.5 });
      }
      break;
    case 6:
      //=-- Double shell: a slow inner burst in the second colour inside a fast outer one.
      for (let i = 0; i < 50; i++) spawn(scene, x, y, rnd(0, TAU), v * 0.45, hB, { life: 1.3 });
      for (let i = 0; i < 90; i++) spawn(scene, x, y, rnd(0, TAU), v * rnd(0.9, 1), hA, { life: 1.7 });
      break;
    case 7:
      //=-- Heart: the classic parametric heart curve, thrown out so the shape survives the drag.
      for (let i = 0; i < 80; i++) {
        const a = (i / 80) * TAU;
        const hx = 16 * Math.sin(a) ** 3;
        const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
        spawn(scene, x, y, Math.atan2(hy, hx), (Math.hypot(hx, hy) / 16) * v * 0.95, hA, {
          life: 1.6,
          drag: 1.4,
          grav: 50 * s,
        });
      }
      for (let i = 0; i < 20; i++) spawn(scene, x, y, rnd(0, TAU), v * rnd(0.05, 0.3), hB, { life: rnd(0.8, 1.2) });
      break;
    case 8:
      //=-- Palm: a few thick drooping streamers that shed sparks all the way down.
      for (let i = 0; i < 14; i++) {
        spawn(scene, x, y, (i / 14) * TAU + rnd(-0.12, 0.12), v * rnd(0.65, 1), pick(), {
          life: rnd(2.2, 2.8),
          drag: 1,
          grav: 190 * s,
          trail: true,
          twinkle: true,
          size: 19 * s,
        });
      }
      break;
    default:
      //=-- Peony: the classic round shell.
      for (let i = 0; i < 120; i++) {
        spawn(scene, x, y, rnd(0, TAU), v * rnd(0.7, 1), pick(), { life: rnd(1.3, 1.9), drag: 1.6 });
      }
  }
}

/**
 * Sends the grand finale rocket straight up the middle, aimed to burst at the centre of the window.
 *
 * @param scene - The scene to add to.
 */
function launchSmiley(scene: Scene) {
  const { w, h, scale } = scene;
  scene.rockets.push({
    x: w / 2,
    y: h + 8,
    vx: 0,
    vy: -Math.sqrt(2 * ROCKET_GRAVITY * scale * (h + 8 - h * 0.5)),
    type: SMILEY_TYPE,
    hueA: 2,
    hueB: 2,
  });
}

/**
 * Detonates the grand finale: a huge blurple flash and shockwave, and a smiley face made entirely of
 * particles. The face is a dense, evenly spaced disc shaded like a lit sphere (bright upper left, a
 * brighter rim), with the eyes and the smile left as gaps. Its particles fly out from the burst to their places.
 *
 * @param scene - The scene to add to.
 * @param bx - Burst x.
 * @param by - Burst y.
 */
function burstSmiley(scene: Scene, bx: number, by: number) {
  const { w, h } = scene;
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w, h) * SMILEY_RADIUS;
  scene.face = { cx, cy, r: R };
  scene.flashes.push({ x: bx, y: by, a: 0.9, r: R * 3, hue: BLURPLE_HUE });
  scene.shocks.push({ x: bx, y: by, age: 0, life: 1, max: R * 2.2, hue: BLURPLE_HUE });

  //=-- Even spacing for roughly SMILEY_PARTICLES points on a hex lattice.
  const sp = Math.sqrt((Math.PI * R * R) / (0.866 * SMILEY_PARTICLES));
  const eyeX = 0.33 * R;
  const eyeY = -0.2 * R;
  const eyeRx = 0.095 * R;
  const eyeRy = 0.16 * R;
  const mouthY = -0.02 * R;
  const mouthR = 0.56 * R;
  const mouthLo = 0.2 * Math.PI;
  const mouthHi = 0.8 * Math.PI;
  const mouthThick = 0.085 * R;

  /**
   * Whether a point (relative to the face centre) falls in an eye or the smile, which are left empty.
   *
   * @param dx - Offset from the centre, x.
   * @param dy - Offset from the centre, y.
   * @returns True when the point is part of a feature.
   */
  const isFeature = (dx: number, dy: number): boolean => {
    for (const side of [-1, 1]) {
      const ex = (dx - side * eyeX) / eyeRx;
      const ey = (dy - eyeY) / eyeRy;
      if (ex * ex + ey * ey < 1) return true;
    }
    const my = dy - mouthY;
    const ang = Math.atan2(my, dx);
    if (ang > mouthLo && ang < mouthHi) {
      const u = (ang - mouthLo) / (mouthHi - mouthLo);
      //=-- The smile tapers to a point at both ends.
      if (Math.abs(Math.hypot(dx, my) - mouthR) < mouthThick * Math.sin(Math.PI * u) ** 0.7) return true;
    }
    return false;
  };

  scene.dots = [];
  /**
   * Adds one face particle at an offset from the centre.
   *
   * @param dx - Offset from the centre, x.
   * @param dy - Offset from the centre, y.
   * @param size - Particle size (px).
   * @param alpha - Opacity.
   */
  const add = (dx: number, dy: number, size: number, alpha: number) => {
    scene.dots.push({
      sx: bx,
      sy: by,
      tx: cx + dx,
      ty: cy + dy,
      x: bx,
      y: by,
      vx: 0,
      vy: 0,
      fdelay: rnd(0, 0.25),
      size,
      a: alpha,
      seed: rnd(0, TAU),
      falling: false,
      fallAge: 0,
    });
  };

  const rowH = sp * 0.866;
  for (let row = -Math.ceil(R / rowH); row <= Math.ceil(R / rowH); row++) {
    const y = row * rowH;
    const shift = (row & 1) * 0.5 * sp;
    for (let x = -R - sp; x <= R + sp; x += sp) {
      const dx = x + shift + rnd(-0.25, 0.25) * sp;
      const dy = y + rnd(-0.25, 0.25) * sp;
      const d = Math.hypot(dx, dy);
      if (d > R * 0.97 || isFeature(dx, dy)) continue;
      //=-- Shade as a sphere lit from the upper left: diffuse plus a small specular highlight.
      const nx = dx / R;
      const ny = dy / R;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const lit = Math.max(0, -0.4 * nx - 0.5 * ny + 0.77 * nz);
      const b = 0.34 + 0.66 * lit + 0.5 * lit ** 12;
      add(dx, dy, sp * 1.7 * (0.85 + 0.25 * lit), Math.min(1, 0.5 * b));
    }
  }
  //=-- A brighter, crisper rim around the edge.
  const rimN = Math.round((TAU * R) / (sp * 0.7));
  for (let i = 0; i < rimN; i++) {
    const a = (i / rimN) * TAU;
    add(Math.cos(a) * R, Math.sin(a) * R, sp * 1.4, 0.75);
  }
}

/**
 * Moves the smiley's particles: out from the burst to their places in the face, which slowly swells and
 * sinks while it hangs. Then the whole face lets go at once and falls together while it keeps expanding.
 * Each particle's upward speed shrinks toward the bottom of the face, so the bottom falls away a little
 * faster than the top, until everything is off the bottom of the window.
 *
 * @param scene - The scene holding the dots.
 * @param t - Seconds since the show started.
 * @param burstAt - The second the smiley burst.
 * @param dt - Seconds since the last frame.
 */
function updateDots(scene: Scene, t: number, burstAt: number, dt: number) {
  const since = t - burstAt;
  const hangEnd = SMILEY_FORM_S + SMILEY_HOLD_S;
  const { cx, cy, r } = scene.face;
  const sc = scene.scale;
  const g = 900 * sc;
  //=-- The whole face swells and sinks a little over the formation and the hang.
  const p = Math.min(1, since / hangEnd);
  const grow = 1 + SMILEY_EXPAND * p;
  const sink = SMILEY_SINK * r * p;
  const sinkSpeed = (SMILEY_SINK * r) / hangEnd;
  const dots = scene.dots;
  for (let i = 0; i < dots.length; i++) {
    const d = dots[i];
    if (!d.falling && since >= hangEnd) {
      d.falling = true;
      //=-- Everything lets go together. It carries on sinking at the face's own speed and keeps expanding
      //=-- outward from the centre; the top also gets an upward kick, so the bottom (less upward) falls faster.
      const ox = (d.tx - cx) / r;
      const oy = (d.ty - cy) / r;
      d.vx = ox * SMILEY_SPREAD * sc + rnd(-8, 8) * sc;
      d.vy = sinkSpeed + oy * SMILEY_SPREAD * sc - (1 - oy) * 0.5 * SMILEY_LIFT * sc + rnd(-8, 8) * sc;
    }
    if (d.falling) {
      d.vy += g * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.fallAge += dt;
      if (d.y > scene.h + 40 * sc + d.size * (1 + SMILEY_BLUR * d.fallAge)) {
        const tail = dots.pop();
        if (tail && i < dots.length) dots[i] = tail;
        i--;
      }
    } else {
      const hx = cx + (d.tx - cx) * grow + Math.sin(t * 3 + d.seed) * 0.8;
      const hy = cy + (d.ty - cy) * grow + sink + Math.cos(t * 2.6 + d.seed * 1.3) * 0.8;
      if (since < SMILEY_FORM_S) {
        const k = Math.min(1, Math.max(0, (since - d.fdelay) / (SMILEY_FORM_S - 0.25)));
        const e = 1 - (1 - k) ** 3;
        d.x = d.sx + (hx - d.sx) * e;
        d.y = d.sy + (hy - d.sy) * e;
      } else {
        d.x = hx;
        d.y = hy;
      }
    }
  }
}

/**
 * Draws the smiley's particles as blurple glows that shimmer slightly and blur as they fall.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene holding the dots.
 * @param sprite - The blurple glow sprite.
 * @param t - Seconds since the show started.
 * @param burstAt - The second the smiley burst.
 */
function drawDots(ctx: CanvasRenderingContext2D, scene: Scene, sprite: HTMLCanvasElement, t: number, burstAt: number) {
  const ramp = Math.min(1, (t - burstAt) * 8);
  for (const d of scene.dots) {
    //=-- Once falling, each glow grows and fades (the soft sprite makes it read as blur).
    const blur = 1 + SMILEY_BLUR * d.fallAge;
    const size = d.size * blur;
    ctx.globalAlpha = (d.a * ramp * (0.88 + 0.12 * Math.sin(t * 9 + d.seed))) / blur;
    ctx.drawImage(sprite, d.x - size / 2, d.y - size / 2, size, size);
  }
  ctx.globalAlpha = 1;
}

/**
 * Fills the background with drifting translucent pixels, sized to the window.
 *
 * @param scene - The scene whose `bg` list is rebuilt.
 */
function makeBackground(scene: Scene) {
  const n = Math.round(Math.min(520, Math.max(150, (scene.w * scene.h) / 2500)));
  scene.bg = [];
  scene.streams = [];
  const streamHues = [1, 1, 1, 0, 2, 4, 6];
  for (let x = 0; x < scene.w; x += rnd(18, 34)) {
    const cell = Math.round(rnd(6, 11));
    scene.streams.push({
      x: Math.round(x / cell) * cell,
      y: rnd(-scene.h, scene.h),
      speed: rnd(120, 420) * scene.scale,
      len: Math.round(rnd(6, 16)),
      cell,
      hue: streamHues[Math.floor(Math.random() * streamHues.length)],
    });
  }
  for (let i = 0; i < n; i++) {
    const big = Math.random() < 0.12;
    scene.bg.push({
      x: rnd(0, scene.w),
      y: rnd(0, scene.h),
      vx: rnd(-8, 8),
      vy: -rnd(8, 55),
      size: big ? rnd(18, 36) : rnd(3, 10),
      hue: randHue(),
      a: big ? rnd(0.04, 0.09) : rnd(0.12, 0.36),
      rate: rnd(1, 6),
      seed: rnd(0, TAU),
    });
  }
}

/**
 * Builds the sorted list of launch times: a steady stream, then a rapid finale barrage.
 *
 * @param mode - The show mode: `lite` thins the list out and `off` returns none.
 * @returns Launch times in seconds from the start of the show.
 */
function buildSchedule(mode: ShowMode): number[] {
  const times: number[] = [];
  //=-- Text and smiley only: no regular fireworks at all.
  if (mode === "off") return times;
  //=-- Steady stream, with the odd volley of two or three rockets at once.
  for (let t = 0.3; t < FINALE_START_S; t += rnd(0.14, 0.3)) {
    times.push(t);
    if (Math.random() < 0.3) times.push(t, ...(Math.random() < 0.5 ? [t] : []));
  }
  //=-- Finale: a pair of rockets every 60 ms.
  for (let t = FINALE_START_S; t < FINALE_END_S; t += 0.06) times.push(t, t);
  //=-- Lite: keep only about a third of them.
  return mode === "lite" ? times.filter(() => Math.random() < LITE_KEEP) : times;
}

/**
 * Cheap deterministic pseudo-random number in `[0, 1)` for a pair of inputs (so a pixel flickers
 * the same way for a whole time step instead of re-rolling every frame).
 *
 * @param a - First input.
 * @param b - Second input.
 * @returns A value in `[0, 1)`.
 */
function hash(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Braindance-style scanned surface: a perspective field of pixel points that rolls toward the viewer
 * as a wave (teal on the left, magenta on the right), dissolving and reforming, mirrored faintly above
 * the horizon, with a dithered scan band sweeping down the window.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene (window size and scale).
 * @param t - Seconds since the show started.
 * @param dim - Overall fade (0..1).
 */
function drawSurface(ctx: CanvasRenderingContext2D, scene: Scene, t: number, dim: number) {
  const { w, h, scale } = scene;
  const horizon = h * 0.58;
  const cols = 44;
  const rows = 18;
  const scroll = (t * 1.1) % 1;
  const step = Math.floor(t * 9);
  for (let c = 0; c < cols; c++) {
    const xw = (c / (cols - 1)) * 2 - 1;
    ctx.fillStyle = SURFACE_SOLID[Math.min(SURFACE_SOLID.length - 1, Math.floor((xw * 0.5 + 0.5) * SURFACE_SOLID.length))];
    for (let r = 0; r < rows; r++) {
      if (hash(c * 7.1 + r, step) < 0.1) continue;
      const p = (r + scroll) / rows;
      const y = horizon + (h - horizon) * p * p + Math.sin(xw * 4 + t * 1.6 + p * 7) * 30 * scale * p;
      const x = w / 2 + xw * w * 0.55 * (0.15 + 0.95 * p);
      const size = (1.5 + 5 * p) * scale;
      const a = (0.08 + 0.5 * p) * dim * (0.6 + 0.4 * Math.sin(t * 3 + c * 0.7 + r));
      ctx.globalAlpha = a;
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
      ctx.globalAlpha = a * 0.3;
      ctx.fillRect(x - size / 2, 2 * horizon - y - size / 2, size, size);
    }
  }

  //=-- Scan band with a dithered leading edge.
  const sy = ((t * 0.22) % 1) * h;
  const g = ctx.createLinearGradient(0, sy - 40, 0, sy + 40);
  g.addColorStop(0, "hsla(185, 100%, 60%, 0)");
  g.addColorStop(0.5, `hsla(185, 100%, 60%, ${0.14 * dim})`);
  g.addColorStop(1, "hsla(185, 100%, 60%, 0)");
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.fillRect(0, sy - 40, w, 80);
  ctx.fillStyle = SURFACE_SOLID[0];
  ctx.globalAlpha = 0.35 * dim;
  for (let x = 0; x < w; x += 10) {
    if (hash(x, step) > 0.55) ctx.fillRect(x, sy + Math.round(rnd(-5, 5) / 4) * 4, 6, 4);
  }
  ctx.globalAlpha = 1;
}

/**
 * Falling data streams: columns of squares fading along their tails, with a bright head.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene (holds the streams).
 * @param dim - Overall fade (0..1).
 */
function drawStreams(ctx: CanvasRenderingContext2D, scene: Scene, dim: number) {
  for (const s of scene.streams) {
    ctx.fillStyle = SOLID[s.hue];
    for (let k = 1; k < s.len; k++) {
      const y = Math.round((s.y - k * s.cell) / s.cell) * s.cell;
      if (y < -s.cell || y > scene.h) continue;
      const f = 1 - k / s.len;
      ctx.globalAlpha = f * f * 0.45 * dim;
      ctx.fillRect(s.x, y, s.cell - 2, s.cell - 2);
    }
    ctx.globalAlpha = 0.75 * dim;
    ctx.fillStyle = "#e8fbff";
    ctx.fillRect(s.x, Math.round(s.y / s.cell) * s.cell, s.cell - 2, s.cell - 2);
  }
  ctx.globalAlpha = 1;
}

/**
 * Flood-light colour washes: wide translucent cones that sweep and pulse while their hue drifts.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene (window size).
 * @param t - Seconds since the show started.
 * @param dim - Overall fade (0..1).
 */
function drawCones(ctx: CanvasRenderingContext2D, scene: Scene, t: number, dim: number) {
  const { w, h } = scene;
  const len = Math.hypot(w, h) * 0.95;
  const boost = t > FINALE_START_S ? 1.4 : 1;
  ctx.globalAlpha = 1;
  for (const c of CONES) {
    const ox = c.ox * w;
    const oy = c.oy * h;
    const ang = c.base + Math.sin(t * c.speed + c.phase) * c.amp;
    const hue = (((c.hue + t * c.hueRate) % 360) + 360) % 360;
    const a = 0.2 * dim * boost * (0.65 + 0.35 * Math.sin(t * 2.6 + c.phase));
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, len);
    g.addColorStop(0, `hsla(${hue}, 100%, 60%, ${a})`);
    g.addColorStop(0.6, `hsla(${hue}, 100%, 55%, ${a * 0.45})`);
    g.addColorStop(1, `hsla(${hue}, 100%, 50%, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.arc(ox, oy, len, ang - c.half, ang + c.half);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * RGB pixel-tube bars down both sides of the window (two per side), like Pavo tubes: each is one continuous
 * diffused light, not separate squares. A smooth rainbow runs along its length and ripples as a soft chase,
 * with a wide falloff glow around a thin bright core. The tubes boot up from the top and never flash or strobe.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene (window size).
 * @param t - Seconds since the show started.
 * @param dim - Overall fade (0..1).
 */
function drawTubes(ctx: CanvasRenderingContext2D, scene: Scene, t: number, dim: number) {
  const { w, h } = scene;
  const top = 44;
  const bottom = h - 40;
  const len = bottom - top;
  if (len < 60) return;
  const boot = Math.min(1, t / 1.2);
  const xs = [9, 27, w - 9, w - 27];
  //=-- Concentric strokes, wide and faint to narrow and bright, fake the soft falloff of a diffused tube.
  const layers: [number, number][] = [
    [46, 0.05],
    [32, 0.08],
    [21, 0.12],
    [13, 0.22],
    [7, 0.6],
  ];
  ctx.lineCap = "round";
  for (let k = 0; k < 4; k++) {
    const x = xs[k];
    const dir = k % 2 ? -1 : 1;
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    const stops = 28;
    for (let i = 0; i <= stops; i++) {
      const u = i / stops;
      const hue = (u * 420 + t * 150 + k * 70) % 360;
      const b = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(u * TAU * 2.2 - t * 7 * dir));
      g.addColorStop(u, `hsla(${hue}, 100%, 58%, ${b})`);
    }
    const end = top + len * boot;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, end);
    ctx.strokeStyle = g;
    for (const [lw, a] of layers) {
      ctx.lineWidth = lw;
      ctx.globalAlpha = a * dim;
      ctx.stroke();
    }
    //=-- Thin hot core.
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.35 * dim;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * A string of Christmas-style lights swagged along the top edge, in neon: glowing bulbs that cycle through
 * chase, twinkle and colour-flash patterns.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene (window size and scale).
 * @param sprites - The per-hue glow sprites.
 * @param t - Seconds since the show started.
 * @param dim - Overall fade (0..1).
 */
function drawLights(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  sprites: HTMLCanvasElement[],
  t: number,
  dim: number,
) {
  const { w, scale } = scene;
  const span = 140;
  const spans = Math.ceil(w / span);
  const per = 6;
  const sag = 20 * scale;
  const mode = Math.floor(t / 2.2) % 3;

  ctx.globalAlpha = 0.5 * dim;
  ctx.strokeStyle = "rgb(150, 110, 255)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let s = 0; s < spans; s++) {
    for (let k = 0; k <= 12; k++) {
      const u = k / 12;
      const x = (s + u) * span;
      const y = 4 + sag * Math.sin(Math.PI * u);
      if (s === 0 && k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }
  ctx.stroke();

  let i = 0;
  for (let s = 0; s < spans; s++) {
    for (let k = 0; k < per; k++, i++) {
      const u = (k + 0.5) / per;
      const x = (s + u) * span;
      const y = 7 + sag * Math.sin(Math.PI * u);
      let b: number;
      if (mode === 0) b = 0.5 + 0.5 * Math.sin(t * 7 - i * 0.8);
      else if (mode === 1) b = hash(i, Math.floor(t * 8)) > 0.5 ? 1 : 0.15;
      else b = (Math.floor(t * 4) + i) % 3 === 0 ? 1 : 0.2;
      const hue = BULB_HUES[(i + (mode === 2 ? Math.floor(t * 4) : 0)) % BULB_HUES.length];
      const size = (14 + 12 * b) * scale;
      ctx.globalAlpha = (0.35 + 0.65 * b) * dim;
      ctx.drawImage(sprites[hue], x - size / 2, y - size / 2, size, size);
      ctx.globalAlpha = b * dim;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * Rank (0..1) of jet `i` of `n` within one sweep: the jet with rank 0 fires first, rank 1 last.
 *
 * @param order - The sweep direction.
 * @param i - Jet index (left to right).
 * @param n - Jet count.
 * @returns The rank.
 */
function jetRank(order: JetOrder, i: number, n: number): number {
  const u = n > 1 ? i / (n - 1) : 0;
  const fromEdge = Math.min(u, 1 - u) * 2;
  switch (order) {
    case "ltr":
      return u;
    case "rtl":
      return 1 - u;
    case "in":
      return fromEdge;
    case "out":
      return 1 - fromEdge;
    default:
      return 0;
  }
}

/**
 * Number of fountains in the bottom row for a window of width `w`: twice the old spacing, so the streams
 * overlap and leave no gaps along the bottom edge.
 *
 * @param w - Window width (px).
 * @returns The fountain count.
 */
const fountainCount = (w: number) => 2 * Math.max(8, Math.min(24, Math.round(w / 70)));

/**
 * Colour of fountain `i` during shot `k`: pairs of neighbours share a colour, and the colours swap each shot.
 *
 * @param i - Fountain index.
 * @param k - Shot index.
 * @returns A sprite/colour index: darker cyan or reddish magenta.
 */
const fountainHue = (i: number, k: number) => ((Math.floor(i / 2) + k) % 2 === 1 ? FOUNTAIN_MAGENTA : FOUNTAIN_CYAN);

/**
 * Strength (0..1) of a fountain `tau` seconds into a shot: it snaps on, runs flat, then tapers off.
 *
 * @param tau - Seconds since this fountain's shot began (negative before it starts).
 * @returns The strength, 0 outside the shot.
 */
function fountainLevel(tau: number): number {
  if (tau < 0 || tau >= FOUNTAIN_S) return 0;
  return Math.min(1, tau / 0.08) * Math.min(1, (FOUNTAIN_S - tau) / 0.5);
}

/**
 * Feeds the bottom row of neon particle fountains. Each fountain sprays glowing sparks (and a few hard
 * glitch squares) straight up in a narrow cone, so they arc over under gravity and fall back, in a darker
 * cyan and a reddish magenta. Neighbouring fountains overlap so the row has no gaps. Which fountains run when
 * follows {@link JET_SHOTS}: left to right, right to left, edges in, middle out, then all at once. The sparks
 * join the normal particle system.
 *
 * @param scene - The scene to add particles to.
 * @param t - Seconds since the show started.
 * @param dt - Seconds since the last frame.
 */
function emitFountains(scene: Scene, t: number, dt: number) {
  const { w, h, scale } = scene;
  const n = fountainCount(w);
  const spread = Math.max(6, (w / n) * 0.55);
  for (let k = 0; k < JET_SHOTS.length; k++) {
    const shot = JET_SHOTS[k];
    const all = shot.order === "all";
    for (let i = 0; i < n; i++) {
      const tau = t - (shot.at + jetRank(shot.order, i, n) * JET_SWEEP_S);
      const level = fountainLevel(tau);
      if (level <= 0) continue;
      const hue = fountainHue(i, k);
      const x = ((i + 0.5) / n) * w;
      const tipH = Math.min(h * 0.55, 280 * scale) * (all ? 1.35 : 1) * (0.85 + 0.3 * hash(i, k));
      const grav = 700 * scale;
      const v0 = Math.sqrt(2 * grav * tipH);
      const want = 34 * level * (all ? 1.4 : 1) * dt;
      const count = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0);
      for (let c = 0; c < count; c++) {
        const square = Math.random() < 0.22;
        spawn(scene, x + rnd(-spread, spread), h + 2, -Math.PI / 2 + rnd(-0.16, 0.16), v0 * rnd(0.72, 1.04), hue, {
          life: rnd(1.4, 1.9),
          size: (square ? rnd(5, 8) : rnd(9, 14)) * scale,
          drag: 0.25,
          grav,
          square,
          twinkle: true,
          trail: !square && Math.random() < 0.12,
        });
      }
    }
  }
}

/**
 * The fountain nozzles along the bottom edge: a dim pilot light on each and a bright bloom where a
 * fountain is currently firing.
 *
 * @param ctx - Canvas context (additive compositing).
 * @param scene - The scene (window size and scale).
 * @param sprites - The glow sprites (including the two fountain colours).
 * @param t - Seconds since the show started.
 * @param dim - Overall fade (0..1).
 */
function drawNozzles(ctx: CanvasRenderingContext2D, scene: Scene, sprites: HTMLCanvasElement[], t: number, dim: number) {
  const { w, h, scale } = scene;
  const n = fountainCount(w);
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * w;
    ctx.globalAlpha = 0.3 * dim;
    ctx.fillStyle = SOLID[fountainHue(i, 0)];
    ctx.fillRect(x - 3, h - 3, 6, 3);
    for (let k = 0; k < JET_SHOTS.length; k++) {
      const shot = JET_SHOTS[k];
      const level = fountainLevel(t - (shot.at + jetRank(shot.order, i, n) * JET_SWEEP_S));
      if (level <= 0) continue;
      const size = (50 + 40 * level) * scale;
      ctx.globalAlpha = 0.7 * level * dim;
      ctx.drawImage(sprites[fountainHue(i, k)], x - size / 2, h - size / 2 - 2, size, size);
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * Cyberpunk fireworks overlay. A full-window, click-through canvas runs a layered show for about 18 s, ending with a blurple smiley made of thousands of particles:
 * a braindance-style pixel surface, falling data streams and drifting pixels in the background; flood-light
 * cones, eight sweeping lasers, diffused RGB tube side bars, a string of neon lights along the top and a row of
 * dark cyan and reddish magenta particle fountains along the bottom; and on top, rockets with nine burst shapes, shockwaves and flashes. A glitching banner sits above it. When done it asks its parent to
 * unmount it through `onDone`. Mount it with a fresh `key` to restart the show.
 *
 * Purely decorative: it is `aria-hidden` and never receives pointer events.
 *
 * @param props.banner - Text for the glitch banner (empty for none).
 * @param props.mode - `full` plays everything; `lite` drops the bottom fountains and side tubes and launches fewer fireworks; `off` shows only the banner and the final smiley.
 * @param props.onDone - Called once the show has finished.
 * @returns The overlay element.
 */
export default function FireworksShow({ banner, mode, onDone }: { banner: string; mode: ShowMode; onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  //=-- Latest callback, so the effect below can run exactly once per mount.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      doneRef.current();
      return;
    }

    const sprites = SPRITE_DEFS.map((d) => makeSprite(d.h, d.l));
    const scene: Scene = {
      w: 0,
      h: 0,
      scale: 1,
      cap: MAX_PARTICLES,
      dots: [],
      face: { cx: 0, cy: 0, r: 0 },
      bg: [],
      streams: [],
      particles: [],
      rockets: [],
      shocks: [],
      flashes: [],
    };
    const launches = buildSchedule(mode);
    const full = mode === "full";
    const bare = mode === "off";
    let nextLaunch = 0;
    //=-- When the grand finale rocket launched and when it burst (null until then).
    let smileyAt: number | null = null;
    let burstAt: number | null = null;
    const blurple = makeSprite(BLURPLE_HUE);
    let t = 0;
    let last = performance.now();
    let raf = 0;

    /**
     * Sizes the canvas to the window (device-pixel-sharp, capped at 2x) and rescales the effects.
     */
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      scene.w = window.innerWidth;
      scene.h = window.innerHeight;
      scene.scale = Math.min(1.6, Math.max(0.6, Math.min(scene.w, scene.h) / 700));
      canvas.width = Math.round(scene.w * dpr);
      canvas.height = Math.round(scene.h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      makeBackground(scene);
    };
    resize();
    window.addEventListener("resize", resize);

    /**
     * Esc cancels the show. It is handled in the capture phase and marked as handled, so the same
     * press does not also restore a maximized window.
     *
     * @param e - The keyboard event.
     */
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      doneRef.current();
    };
    window.addEventListener("keydown", onKey, true);

    /**
     * Advances the simulation and draws one frame.
     *
     * @param now - The animation-frame timestamp (ms).
     */
    const frame = (now: number) => {
      const rawDt = (now - last) / 1000;
      const dt = Math.min(0.05, rawDt);
      last = now;
      t += dt;
      //=-- Slow frames (and not just a tab coming back from the background) trim the particle cap.
      if (rawDt > 0.034 && rawDt < 0.5) scene.cap = Math.max(MIN_PARTICLES, scene.cap * 0.94);
      const { w, h, scale, particles, rockets, shocks, flashes } = scene;

      //=-- Drift the background pixels (wrapping at the edges), with the odd sideways glitch jump.
      for (const b of scene.bg) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (Math.random() < dt * 0.3) b.x += (Math.random() < 0.5 ? -1 : 1) * b.size * rnd(2, 8);
        if (b.y < -b.size) b.y = h + b.size;
        if (b.x < -b.size) b.x = w + b.size;
        else if (b.x > w + b.size) b.x = -b.size;
      }

      //=-- Data streams fall and restart above the top once their tail has left the bottom.
      for (const s of scene.streams) {
        s.y += s.speed * dt;
        if (s.y - s.len * s.cell > h) {
          s.y = -rnd(0, h * 0.4);
          s.speed = rnd(120, 420) * scale;
        }
      }

      //=-- The bottom row of particle fountains.
      if (full) emitFountains(scene, t, dt);

      //=-- Launch anything that is due.
      while (nextLaunch < launches.length && t >= launches[nextLaunch]) {
        launch(scene, nextLaunch === 0);
        nextLaunch++;
      }

      //=-- Grand finale: once everything else has died down, one big rocket goes up the middle.
      if (smileyAt === null) {
        const calm =
          nextLaunch >= launches.length &&
          rockets.length === 0 &&
          particles.length <= SMILEY_CALM_PARTICLES &&
          t > (full ? FOUNTAINS_DONE_S : bare ? OFF_SMILEY_S : FINALE_END_S);
        if (calm || t >= SMILEY_LATEST_S) {
          smileyAt = t;
          launchSmiley(scene);
        }
      }

      //=-- Rockets: climb, shed a spark trail, burst near the apex.
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.vy += ROCKET_GRAVITY * scale * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        for (let k = 0; k < 2; k++) {
          spawn(scene, r.x, r.y, rnd(0, TAU), rnd(5, 25), r.hueA, {
            life: rnd(0.3, 0.5),
            size: 8 * scale,
            drag: 3,
            grav: 30 * scale,
          });
        }
        if (r.vy > -20) {
          if (r.type === SMILEY_TYPE) {
            burstAt = t;
            burstSmiley(scene, r.x, r.y);
          } else {
            explode(scene, r.x, r.y, r.type, r.hueA, r.hueB);
          }
          rockets.splice(i, 1);
        }
      }

      //=-- Particles.
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp + p.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.age += dt;
        if (p.trail && Math.random() < dt * 22) {
          spawn(scene, p.x, p.y, rnd(0, TAU), rnd(0, 12), p.hue, {
            life: rnd(0.35, 0.6),
            size: 7 * scale,
            drag: 3,
            grav: 20 * scale,
          });
        }
        if (p.age >= p.life) {
          if (p.pop) {
            for (let k = 0; k < 4; k++) {
              spawn(scene, p.x, p.y, rnd(0, TAU), rnd(40, 110) * scale, p.hue, {
                life: rnd(0.25, 0.45),
                size: 8 * scale,
                twinkle: true,
              });
            }
          }
          const tail = particles.pop();
          if (tail && i < particles.length) particles[i] = tail;
          i--;
        }
      }

      if (burstAt !== null) updateDots(scene, t, burstAt, dt);

      for (const f of flashes) f.a -= dt * 4;
      for (const s of shocks) s.age += dt;
      scene.flashes = flashes.filter((f) => f.a > 0);
      scene.shocks = shocks.filter((s) => s.age < s.life);

      //=-- Draw: dim backdrop first, then everything additively so overlaps burn white-hot.
      //=-- The backdrop fades out only once the smiley has started to fall; the light rigs fade as it launches.
      const fadeStart = burstAt === null ? null : burstAt + SMILEY_FORM_S + SMILEY_HOLD_S + SMILEY_FADE_DELAY_S;
      const dim = Math.min(1, t / 0.5) * (fadeStart === null ? 1 : Math.max(0, 1 - (t - fadeStart) / SMILEY_FADE_S));
      const rigFade = smileyAt === null ? 1 : Math.max(0, 1 - (t - smileyAt) / RIG_FADE_S);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = `rgba(8, 4, 20, ${DIM_ALPHA * dim})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      //=-- Braindance surface and data streams sit furthest back.
      if (!bare) {
        drawSurface(ctx, scene, t, dim);
        drawStreams(ctx, scene, dim);
      }

      //=-- Background pixels: snapped to a 4 px grid so they hop in steps, flickering, behind the lasers.
      for (const b of bare ? [] : scene.bg) {
        const flicker = 0.5 + 0.5 * Math.sin(t * b.rate + b.seed);
        ctx.globalAlpha = b.a * flicker * dim;
        ctx.fillStyle = SOLID[b.hue];
        ctx.fillRect(Math.round(b.x / 4) * 4, Math.round(b.y / 4) * 4, b.size, b.size);
      }
      ctx.globalAlpha = 1;

      //=-- Light rigs (cones, lasers, side tubes, top lights, bottom flashes) fade out a little before the end.
      const rig = bare ? 0 : dim * rigFade;
      if (rig > 0) drawCones(ctx, scene, t, rig);

      //=-- Eight lasers sweeping across the window; they pulse gently (about 2 Hz, ±25%) and are a little brighter during the finale.
      const laser = bare ? 0 : Math.min(1, t / 0.6) * rigFade;
      if (laser > 0) {
        const len = Math.hypot(w, h);
        const hot = t > FINALE_START_S ? 1.5 : 1;
        ctx.lineCap = "round";
        for (const l of LASERS) {
          const ox = l.ox * w;
          const oy = l.oy * h;
          const ang = l.base + Math.sin(t * l.speed + l.phase) * l.amp;
          const strobe = 0.75 + 0.25 * Math.sin(t * 14 + l.phase * 3);
          const col = `${l.hue}, 100%, 60%`;
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
          ctx.lineWidth = 10 * scale;
          ctx.strokeStyle = `hsla(${col}, ${0.07 * laser * strobe * hot})`;
          ctx.stroke();
          ctx.lineWidth = 2;
          ctx.strokeStyle = `hsla(${col}, ${0.38 * laser * strobe * hot})`;
          ctx.stroke();
        }
      }

      if (rig > 0) {
        if (full) {
          drawNozzles(ctx, scene, sprites, t, rig);
          drawTubes(ctx, scene, t, rig);
        }
        drawLights(ctx, scene, sprites, t, rig);
      }

      for (const f of scene.flashes) {
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        g.addColorStop(0, `hsla(${f.hue}, 100%, 80%, ${f.a})`);
        g.addColorStop(1, `hsla(${f.hue}, 100%, 50%, 0)`);
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }

      for (const s of scene.shocks) {
        const k = s.age / s.life;
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3 * (1 - k) + 0.5;
        ctx.strokeStyle = `hsla(${s.hue}, 100%, 70%, ${0.7 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.max * (1 - (1 - k) * (1 - k)), 0, TAU);
        ctx.stroke();
      }

      for (const p of particles) {
        const a = Math.max(0, 1 - p.age / p.life);
        let alpha = a;
        if (p.twinkle) alpha *= 0.55 + 0.45 * Math.sin(p.age * 38 + p.seed);
        const size = p.size * (0.45 + 0.55 * a);
        if (p.square) {
          const half = size / 2;
          ctx.globalAlpha = alpha * 0.5;
          ctx.fillStyle = SPLIT_CYAN;
          ctx.fillRect(p.x - half + 2.5, p.y - half, size, size);
          ctx.fillStyle = SPLIT_MAGENTA;
          ctx.fillRect(p.x - half - 2.5, p.y - half, size, size);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = SOLID[p.hue];
          ctx.fillRect(p.x - half, p.y - half, size, size);
        } else {
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprites[p.hue], p.x - size / 2, p.y - size / 2, size, size);
        }
      }

      //=-- The grand finale smiley.
      if (burstAt !== null) drawDots(ctx, scene, blurple, t, burstAt);

      //=-- Rocket heads (the grand finale rocket is bigger and blurple).
      ctx.globalAlpha = 1;
      for (const r of rockets) {
        const big = r.type === SMILEY_TYPE;
        const size = (big ? 34 : 18) * scale;
        ctx.drawImage(big ? blurple : sprites[r.hueA], r.x - size / 2, r.y - size / 2, size, size);
      }

      if ((fadeStart !== null && t >= fadeStart + SMILEY_FADE_S) || t >= SHOW_HARD_END_S) {
        doneRef.current();
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-65 overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {banner && (
        <div className="absolute inset-x-0 top-[24%] flex justify-center px-4">
          <span className="fx-banner" data-text={banner}>
            {banner}
          </span>
        </div>
      )}
    </div>
  );
}
