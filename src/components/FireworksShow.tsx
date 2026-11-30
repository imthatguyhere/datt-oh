import { useEffect, useRef } from "react";

/** Neon hues (degrees): magenta, cyan, purple, lime, yellow, hot pink, electric blue. */
const HUES = [320, 185, 270, 85, 55, 345, 215] as const;
/** Hard cap on live particles so a big finale can never drag the frame rate down. */
const MAX_PARTICLES = 2600;
/** Number of distinct burst shapes {@link explode} knows. */
const BURST_TYPES = 7;
/** Rocket gravity (px/s², before scaling). Rockets are aimed so they peak at their burst height. */
const ROCKET_GRAVITY = 420;
/** Second the steady launches stop and the finale barrage starts. */
const FINALE_START_S = 5.6;
/** Second the finale barrage stops launching. */
const FINALE_END_S = 7;
/** Second the dark backdrop starts fading out. */
const DIM_FADE_START_S = 9;
/** Second the whole show ends and the overlay unmounts. */
const SHOW_END_S = 11.6;
/** Second the laser beams finish fading out. */
const LASER_END_S = 8.5;
/** Peak opacity of the dark backdrop that makes the additive colours pop. */
const DIM_ALPHA = 0.5;
/** Pixel size of the pre-rendered glow sprites. */
const SPRITE_PX = 64;
/** A full turn, in radians. */
const TAU = Math.PI * 2;
/** Solid colours for square (glitch) particles and their RGB-split ghosts. */
const SOLID = HUES.map((h) => `hsl(${h} 100% 65%)`);
const SPLIT_CYAN = "hsl(185 100% 60%)";
const SPLIT_MAGENTA = "hsl(320 100% 60%)";

/**
 * One glowing spark or glitch square.
 */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  /** Index into {@link HUES}. */
  hue: number;
  /** Exponential velocity damping (per second). */
  drag: number;
  /** Downward acceleration (px/s²). */
  grav: number;
  /** Draw as a hard square with an RGB split instead of a soft glow. */
  square: boolean;
  twinkle: boolean;
  /** Burst into a few tiny sparks when it dies (the "crackle" effect). */
  pop: boolean;
  /** Shed short-lived glowing sparks while alive (the "willow" effect). */
  trail: boolean;
  seed: number;
}

/**
 * A rocket climbing to its burst point.
 */
interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  type: number;
  hueA: number;
  hueB: number;
}

/** An expanding ring left by a burst. */
interface Shock {
  x: number;
  y: number;
  age: number;
  life: number;
  max: number;
  hue: number;
}

/** A brief radial light flash left by a burst. */
interface Flash {
  x: number;
  y: number;
  a: number;
  r: number;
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
  ox: number;
  oy: number;
  base: number;
  amp: number;
  speed: number;
  phase: number;
  hue: number;
}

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
  w: number;
  h: number;
  /** Size factor so a small window gets proportionally smaller bursts. */
  scale: number;
  /** Strength (0..1) of the pixelation post-effect; decays to 0 and is pulsed by glitch bursts. */
  pixel: number;
  bg: BgPixel[];
  particles: Particle[];
  rockets: Rocket[];
  shocks: Shock[];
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
 * @returns A square canvas holding the sprite.
 */
function makeSprite(hue: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = SPRITE_PX;
  const g = c.getContext("2d");
  if (!g) return c;
  const r = SPRITE_PX / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, `hsla(${hue}, 100%, 94%, 1)`);
  grad.addColorStop(0.18, `hsla(${hue}, 100%, 68%, 0.95)`);
  grad.addColorStop(0.5, `hsla(${hue}, 100%, 52%, 0.28)`);
  grad.addColorStop(1, `hsla(${hue}, 100%, 50%, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
  return c;
}

/**
 * Adds one particle (ignored once {@link MAX_PARTICLES} is reached).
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
  if (scene.particles.length >= MAX_PARTICLES) return;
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
 * Detonates a rocket: a light flash, a shockwave ring, and one of seven burst shapes
 * (peony, tilted ring, willow, crackle, glitch squares, spiral, double shell).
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
  //=-- Glitch bursts also crunch the whole layer into big pixels for a moment.
  scene.pixel = Math.max(scene.pixel, type === 4 ? 0.9 : 0.18);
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
    default:
      //=-- Peony: the classic round shell.
      for (let i = 0; i < 120; i++) {
        spawn(scene, x, y, rnd(0, TAU), v * rnd(0.7, 1), pick(), { life: rnd(1.3, 1.9), drag: 1.6 });
      }
  }
}

/**
 * Fills the background with drifting translucent pixels, sized to the window.
 *
 * @param scene - The scene whose `bg` list is rebuilt.
 */
function makeBackground(scene: Scene) {
  const n = Math.round(Math.min(220, Math.max(60, (scene.w * scene.h) / 6000)));
  scene.bg = [];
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
 * @returns Launch times in seconds from the start of the show.
 */
function buildSchedule(): number[] {
  const times: number[] = [];
  for (let t = 0.3; t < FINALE_START_S; t += rnd(0.38, 0.7)) times.push(t);
  for (let t = FINALE_START_S; t < FINALE_END_S; t += 0.1) times.push(t);
  return times;
}

/**
 * Cyberpunk fireworks overlay. A full-window, click-through canvas shows rockets, seven burst shapes,
 * shockwaves, flashes, eight sweeping neon lasers, drifting background pixels and pixelation pulses for about 11 s, with a glitching banner on top, then asks
 * its parent to unmount it through `onDone`. Mount it with a fresh `key` to restart the show.
 *
 * Purely decorative: it is `aria-hidden` and never receives pointer events.
 *
 * @param props.banner - Text for the glitch banner (empty for none).
 * @param props.onDone - Called once the show has finished.
 * @returns The overlay element.
 */
export default function FireworksShow({ banner, onDone }: { banner: string; onDone: () => void }) {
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

    const sprites = HUES.map(makeSprite);
    const scene: Scene = { w: 0, h: 0, scale: 1, pixel: 0, bg: [], particles: [], rockets: [], shocks: [], flashes: [] };
    //=-- Low-resolution buffer used to pixelate the layer.
    const small = document.createElement("canvas");
    const sctx = small.getContext("2d");
    //=-- Device-pixel ratio the canvas is currently sized for (set by `resize`).
    let dpr = 1;
    const launches = buildSchedule();
    let nextLaunch = 0;
    let t = 0;
    let last = performance.now();
    let raf = 0;

    /**
     * Sizes the canvas to the window (device-pixel-sharp, capped at 2x) and rescales the effects.
     */
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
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
     * Advances the simulation and draws one frame.
     *
     * @param now - The animation-frame timestamp (ms).
     */
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const { w, h, scale, particles, rockets, shocks, flashes } = scene;

      //=-- Pixelation pulses: random ones all show long, plus a steady crunch during the finale.
      if (Math.random() < dt * 0.35) scene.pixel = Math.max(scene.pixel, rnd(0.35, 0.7));
      if (t > FINALE_START_S && t < FINALE_END_S + 1 && Math.random() < dt * 2) scene.pixel = Math.max(scene.pixel, 0.5);
      scene.pixel = Math.max(0, scene.pixel - dt * 2.2);

      //=-- Drift the background pixels (wrapping at the edges), with the odd sideways glitch jump.
      for (const b of scene.bg) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (Math.random() < dt * 0.3) b.x += (Math.random() < 0.5 ? -1 : 1) * b.size * rnd(2, 8);
        if (b.y < -b.size) b.y = h + b.size;
        if (b.x < -b.size) b.x = w + b.size;
        else if (b.x > w + b.size) b.x = -b.size;
      }

      //=-- Launch anything that is due.
      while (nextLaunch < launches.length && t >= launches[nextLaunch]) {
        launch(scene, nextLaunch === 0);
        nextLaunch++;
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
          explode(scene, r.x, r.y, r.type, r.hueA, r.hueB);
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

      for (const f of flashes) f.a -= dt * 4;
      for (const s of shocks) s.age += dt;
      scene.flashes = flashes.filter((f) => f.a > 0);
      scene.shocks = shocks.filter((s) => s.age < s.life);

      //=-- Draw: dim backdrop first, then everything additively so overlaps burn white-hot.
      const dim = Math.min(1, t / 0.5) * (t < DIM_FADE_START_S ? 1 : Math.max(0, 1 - (t - DIM_FADE_START_S) / (SHOW_END_S - DIM_FADE_START_S)));
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = `rgba(8, 4, 20, ${DIM_ALPHA * dim})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      //=-- Background pixels: snapped to a 4 px grid so they hop in steps, flickering, behind the lasers.
      for (const b of scene.bg) {
        const flicker = 0.5 + 0.5 * Math.sin(t * b.rate + b.seed);
        ctx.globalAlpha = b.a * flicker * dim;
        ctx.fillStyle = SOLID[b.hue];
        ctx.fillRect(Math.round(b.x / 4) * 4, Math.round(b.y / 4) * 4, b.size, b.size);
      }
      ctx.globalAlpha = 1;

      //=-- Eight lasers sweeping across the window; they strobe harder during the finale.
      const laser = Math.min(1, t / 0.6) * Math.max(0, Math.min(1, LASER_END_S - t));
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

      //=-- Rocket heads.
      ctx.globalAlpha = 1;
      for (const r of rockets) {
        const size = 18 * scale;
        ctx.drawImage(sprites[r.hueA], r.x - size / 2, r.y - size / 2, size, size);
      }

      //=-- Pixelation post-effect: shrink the finished frame and scale it back up without smoothing,
      //=-- then tear a few horizontal strips sideways while it is strong.
      const block = Math.round(scene.pixel * 11 * dpr);
      if (block >= 2 && sctx) {
        const cw = canvas.width;
        const ch = canvas.height;
        const sw = Math.max(1, Math.ceil(cw / block));
        const sh = Math.max(1, Math.ceil(ch / block));
        if (small.width !== sw || small.height !== sh) {
          small.width = sw;
          small.height = sh;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        sctx.clearRect(0, 0, sw, sh);
        sctx.drawImage(canvas, 0, 0, sw, sh);
        ctx.clearRect(0, 0, cw, ch);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, sw, sh, 0, 0, sw * block, sh * block);
        ctx.imageSmoothingEnabled = true;
        if (scene.pixel > 0.3) {
          for (let k = 0; k < 3; k++) {
            const sy = Math.floor(rnd(0, ch));
            const sH = Math.floor(rnd(4, 26) * dpr);
            const dx = Math.round(rnd(-40, 40) * dpr);
            ctx.drawImage(canvas, 0, sy, cw, sH, dx, sy, cw, sH);
          }
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      if (t >= SHOW_END_S) {
        doneRef.current();
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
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
