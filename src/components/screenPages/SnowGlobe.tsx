"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isMotionFrozen } from "@/lib/animation/motionFreeze";
import { createBrowserClient } from "@/lib/supabase/client";
import { mediaPublicUrl, type MediaItem } from "@/types/domain";
import { GingerbreadHouse } from "./GingerbreadHouse";

// The inside of a snow globe, the size of the screen: a picture filling
// it — one picked for it from the library (Edit Snow Globe…, linked on the
// row as page_media_id, so a Replace of that file shows here straight
// away), or until then a gingerbread house of its own on a night sky — and big flakes of snow drifting down over it. Every minute
// or two the globe is shaken: the snow whirls up, and settles again.
//
// The scene is all in the picture — ground, sky, whatever stands in the
// middle — so changing it is a matter of uploading another. The page only
// adds the snow, and shows an upload as it is: cropped to the screen's
// shape rather than squeezed, and nothing laid over it but the flakes.
//
// Glitter's sister page, and the flakes catch the light the way its do: a
// flake is a flat thing tumbling, and it flashes for the moment its tilt
// lines up with the reflection of a slowly wandering light. But where
// Glitter is a cloud of hundreds of thousands of specks standing still,
// this is a hundred-odd big flakes that travel — few enough to move one
// by one in plain script and draw as sprites on a 2D canvas, which every
// stick can do. So there is no shader, and nothing to fall back to.
//
// The flakes are of three kinds: six-armed crystals, flat glittery flecks
// (the ones that flash hardest, and throw a cross of light), and soft
// clumps of snow, which hardly shine at all.

export const SNOW_GLOBE_TUNING = {
  // How many flakes, per square of the screen's short side: a 16:9 screen
  // has 1.78 of those.
  flakes: 140,
  // How big they are, against their own sizes.
  size: 0.95,
  // Of the flakes, the share that are crystals, and the share that are
  // glittery flecks; the rest are soft snow.
  crystals: 0.22,
  glitter: 0.3,
  // How fast they fall, against their own speeds.
  fall: 1,
  // How far they sway from side to side as they fall.
  sway: 1,
  // The current always moving through the globe, between shakes.
  swirl: 1,
  // Seconds between shakes, on average (0 is never), and how hard one is.
  shakeEvery: 100,
  shake: 1,
  // How fast the flakes turn as they fall — what carries them through a
  // flash — and how exactly one has to line up to flash. Smaller is rarer,
  // briefer, sharper.
  tumble: 1,
  sparkle: 0.12,
  // How bright a flash gets, and how strong the cross of light through
  // the brightest.
  gain: 1.6,
  rays: 1,
  // The share of flashes that are gold or ice blue rather than white.
  colour: 0.45,
  // How fast the light wanders, and the flashes' hotspot with it.
  lightSpeed: 1,
  // Frames a second, at most.
  fps: 30,
  // The flashes' gold and ice blue.
  warmHue: 42,
  coolHue: 200,
  // The night inside the globe, behind the gingerbread house (and behind
  // any see-through part of an uploaded picture): its colour at the
  // middle, darkening to the edges.
  skyHue: 217,
  skySaturation: 52,
  skyLightness: 27,
  // The snow's colour: its hue, and how strongly it takes it — 0 is pure
  // white, 1 the faint cool tint of real snow, more is coloured snow.
  snowHue: 214,
  snowTint: 1,
};

export type SnowGlobeTuning = typeof SNOW_GLOBE_TUNING;
export type SnowGlobeStats = { fps: number; flakes: number };

// The most device pixels down the short side the flakes are drawn in, as
// for Glitter: a 4K screen gets the 1080p snow stretched up.
const MAX_SHORT_PX = 1080;
// Sizes, in short sides: a far flake, and a near one, before its own
// variety and the size dial.
const SIZE_FAR = 0.01;
const SIZE_NEAR = 0.062;
// The gingerbread house's height, as a fraction of the screen's short
// side.
const HOUSE = 0.67;
// How far past the screen's edge a flake goes before it comes round the
// other side, in short sides: enough that it's gone before it jumps.
const MARGIN = 0.12;
// How fast a flake falls, in short sides a second, at its own speed: a
// middling one crosses a 16:9 screen top to bottom in about twenty seconds.
const FALL = 0.05;
// The current's speed, and a shake's whirl and stir at their strongest,
// in short sides a second.
const CURRENT = 0.035;
const WHIRL = 1;
const STIR = 0.2;
// How long a shake takes to build, and how long its whirl takes to die
// away (to a third), in seconds.
const SHAKE_RISE = 1.2;
const SHAKE_FADE = 7;
// How far the hotspot wanders from the middle, and how fast the reflection
// a flake needs changes across the screen — as Glitter's.
const HOTSPOT_WANDER = 0.45;
const SWEEP = 0.35;

// The night inside the globe, from its colour at the middle (the sky
// dials), darker and a little deeper towards the edges.
function sky(t: SnowGlobeTuning) {
  const at = (saturation: number, lightness: number) =>
    `hsl(${t.skyHue}, ${clamp(t.skySaturation * saturation, 0, 100)}%, ${clamp(t.skyLightness * lightness, 0, 100)}%)`;
  return `radial-gradient(ellipse 120% 95% at 50% 32%, ${at(1, 1)} 0%, ${at(1.08, 0.63)} 42%, ${at(1.13, 0.3)} 100%)`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function SnowGlobe({
  item,
  tuning,
  onStats,
}: {
  now?: () => number;
  item?: MediaItem;
  tuning?: Partial<SnowGlobeTuning>;
  preview?: "live" | "still";
  onStats?: (stats: SnowGlobeStats) => void;
} = {}) {
  const t = { ...SNOW_GLOBE_TUNING, ...tuning };
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  // Read by the loop rather than restarting it on every change, so a dial
  // turned doesn't throw the snow back to the start.
  const tuningRef = useRef(t);
  const statsRef = useRef(onStats);
  useEffect(() => {
    tuningRef.current = t;
    statsRef.current = onStats;
  });

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    function measure() {
      if (root) setSize({ width: root.clientWidth, height: root.clientHeight });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const { width, height } = size;
  const short = Math.min(width, height);
  const pixelScale =
    short > 0 ? Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, MAX_SHORT_PX / short) : 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width === 0 || height === 0) return;
    canvas.width = Math.max(Math.round(width * pixelScale), 1);
    canvas.height = Math.max(Math.round(height * pixelScale), 1);
    const context = canvas.getContext("2d");
    if (!context) return;
    return runGlobe(canvas, context, width / short, height / short, short * pixelScale, tuningRef, statsRef);
  }, [width, height, short, pixelScale]);

  const picture = useLinkedPicture(item?.page_media_id ?? null);
  // A copy made for the globe before pictures were linked (0056).
  const imagePath = item?.page_media_id ? picture : (item?.page_image_path ?? null);

  return (
    <div ref={rootRef} className="relative h-full w-full overflow-hidden" style={{ background: sky(t) }}>
      {short > 0 && (
        <>
          <Pictures path={imagePath} width={width} height={height} short={short} />
          <canvas ref={canvasRef} className="pointer-events-none absolute left-0 top-0 block h-full w-full" />
        </>
      )}
    </div>
  );
}

// Where the library picture the globe is linked to is kept, followed live:
// a Replace in the library repoints that row at a new file, and the globe
// changes over as a screen showing the picture on its own would. undefined
// until it's known — the sky alone, rather than the house for a moment —
// and null if it's gone or no longer a picture, for the house.
//
// Each page remembers what it last found, so the globe coming round again
// in a playlist starts with its picture rather than looking it up afresh.
const linkedPaths = new Map<string, string | null>();
let linkedChannels = 0;

function useLinkedPicture(id: string | null): string | null | undefined {
  const [found, setFound] = useState<{ id: string; path: string | null } | null>(null);

  useEffect(() => {
    if (!id) return;
    const supabase = createBrowserClient();
    let live = true;
    const take = (row: { storage_path?: string | null; media_type?: string | null } | null) => {
      const path = row?.media_type === "image" && row.storage_path ? row.storage_path : null;
      linkedPaths.set(id, path);
      if (live) setFound({ id, path });
    };
    const look = async () => {
      const { data, error } = await supabase.from("media_items").select("storage_path, media_type").eq("id", id).maybeSingle();
      // Offline, or the like: keep whatever was there.
      if (!error) take(data);
    };
    look();
    const channel = supabase
      .channel(`snowglobe-picture:${id}:${++linkedChannels}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "media_items", filter: `id=eq.${id}` }, (payload) =>
        take(payload.new as { storage_path?: string | null; media_type?: string | null }),
      )
      // A reconnect doesn't replay what was missed while away.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") look();
      });
    return () => {
      live = false;
      supabase.removeChannel(channel);
    };
  }, [id]);

  if (!id) return null;
  if (found?.id === id) return found.path;
  return linkedPaths.get(id);
}

// How long a new picture takes to fade in over the one before.
const PICTURE_FADE_MS = 700;

type Layer = { path: string | null; loaded: boolean };

// The picture: the one picked for it, filling the screen, or else the
// gingerbread house (path null). undefined while it isn't known yet.
//
// A new picture — an addition going in, a Replace, another one picked —
// loads on top of the one showing, and fades in only once it's loaded in
// full, rather than the old one going first and leaving the snow on the
// bare sky; the one below goes once the fade is done. A picture that
// can't be loaded leaves the one before it there, or the house.
function Pictures({ path, width, height, short }: { path: string | null | undefined; width: number; height: number; short: number }) {
  const [layers, setLayers] = useState<Layer[]>(path === undefined ? [] : [{ path, loaded: false }]);
  const [current, setCurrent] = useState(path);
  if (path !== current) {
    setCurrent(path);
    // Still being looked up: whatever's showing stays.
    if (path !== undefined) {
      setLayers((stack) => [
        ...stack.filter((layer) => layer.path !== path),
        { path, loaded: stack.find((layer) => layer.path === path)?.loaded ?? false },
      ]);
    }
  }

  const loaded = (which: string | null) =>
    setLayers((stack) => stack.map((layer) => (layer.path === which ? { ...layer, loaded: true } : layer)));
  const failed = (which: string | null) =>
    setLayers((stack) => {
      const rest = stack.filter((layer) => layer.path !== which);
      return rest.length ? rest : [{ path: null, loaded: false }];
    });

  // The house is there at once; a frame's wait lets it fade in like the
  // rest.
  const houseWaiting = layers.some((layer) => layer.path === null && !layer.loaded);
  useEffect(() => {
    if (!houseWaiting) return;
    const frame = requestAnimationFrame(() => loaded(null));
    return () => cancelAnimationFrame(frame);
  }, [houseWaiting]);

  // Once the one on top is in, the ones below it go.
  const top = layers.at(-1);
  useEffect(() => {
    if (!top?.loaded || layers.length < 2) return;
    const timer = setTimeout(
      () =>
        setLayers((stack) => {
          const at = stack.findIndex((layer) => layer.path === top.path);
          return at > 0 && stack[at].loaded ? stack.slice(at) : stack;
        }),
      PICTURE_FADE_MS + 100,
    );
    return () => clearTimeout(timer);
  }, [top?.path, top?.loaded, layers.length]);

  return layers.map((layer) => (
    <div
      key={layer.path ?? ""}
      className="pointer-events-none absolute inset-0 transition-opacity"
      style={{ opacity: layer.loaded ? 1 : 0, transitionDuration: `${PICTURE_FADE_MS}ms` }}
    >
      {layer.path ? (
        // eslint-disable-next-line @next/next/no-img-element -- a storage object, shown as it is
        <img
          src={mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, layer.path)}
          alt=""
          draggable={false}
          onLoad={() => loaded(layer.path)}
          onError={() => failed(layer.path)}
          className="absolute inset-0 block h-full w-full object-cover"
        />
      ) : (
        <HouseScene width={width} height={height} short={short} />
      )}
    </div>
  ));
}

// The page's own scene, until a picture is uploaded: the gingerbread house
// in the middle of the night, warm light round it, and the globe's glass —
// its edges darkening as it curves away, and a soft reflection up in one
// corner.
function HouseScene({ width, height, short }: { width: number; height: number; short: number }) {
  const houseHeight = HOUSE * short;
  const houseTop = height * 0.54 - houseHeight / 2;
  return (
    <>
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle ${short * 0.62}px at ${width / 2}px ${houseTop + houseHeight * 0.55}px, rgba(255, 178, 96, 0.25) 0%, rgba(255, 150, 80, 0.08) 45%, rgba(255, 140, 70, 0) 100%)`,
        }}
      />
      <GingerbreadHouse
        className="pointer-events-none absolute block"
        style={{ left: (width - houseHeight) / 2, top: houseTop, width: houseHeight, height: houseHeight }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 44% 30% at 20% 14%, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0) 100%), radial-gradient(ellipse 78% 80% at 50% 48%, rgba(2, 4, 12, 0) 62%, rgba(2, 4, 12, 0.5) 100%)",
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// The snow.

type Kind = "crystal" | "fleck" | "snow";

type Flake = {
  // Where, in short sides from the screen's top left, and how fast it's
  // moving through the water (falling and swaying) in short sides a second.
  x: number;
  y: number;
  vx: number;
  vy: number;
  // How near, 0 the furthest and 1 the nearest. Near flakes are bigger,
  // brighter and travel further across the screen for the same speed.
  z: number;
  // Its own share of the kinds, size and speed, so a dial that changes the
  // mix or the size changes them evenly rather than shuffling them.
  pick: number;
  scale: number;
  fall: number;
  // How long it takes to come round to a change in its fall and sway, in
  // seconds.
  lag: number;
  swayAmount: number;
  swayRate: number;
  swayPhase: number;
  // Its turn in the plane of the screen, and its tumble: the angle it is
  // tipped through, about an axis lying in the screen at an angle of its
  // own, which itself turns slowly.
  spin: number;
  spinRate: number;
  tumble: number;
  tumbleRate: number;
  axis: number;
  axisRate: number;
  // Which of its kind's sprites, how bright its flash can get, and in which
  // of the three colours.
  variant: number;
  peak: number;
  tint: number;
  tintPick: number;
};

function kindOf(flake: Flake, tune: SnowGlobeTuning): Kind {
  const crystals = Math.max(tune.crystals, 0);
  const glitter = Math.max(tune.glitter, 0);
  if (flake.pick < crystals) return "crystal";
  if (flake.pick < crystals + glitter) return "fleck";
  return "snow";
}

function newFlake(across: number, down: number): Flake {
  const z = Math.random();
  return {
    x: Math.random() * across,
    y: Math.random() * (down + MARGIN * 2) - MARGIN,
    vx: 0,
    vy: 0,
    z,
    pick: Math.random(),
    scale: 0.7 + Math.random() * 0.6,
    fall: 0.75 + Math.random() * 0.5,
    lag: 0.5 + Math.random() * 0.6,
    swayAmount: 0.012 + Math.random() * 0.022,
    swayRate: 0.35 + Math.random() * 0.6,
    swayPhase: Math.random() * Math.PI * 2,
    spin: Math.random() * Math.PI * 2,
    spinRate: (Math.random() - 0.5) * 0.9,
    tumble: Math.random() * Math.PI * 2,
    tumbleRate: (0.7 + Math.random() * 1.6) * (Math.random() < 0.5 ? -1 : 1),
    axis: Math.random() * Math.PI * 2,
    axisRate: (Math.random() - 0.5) * 0.5,
    variant: Math.floor(Math.random() * 12),
    peak: 0.3 + 0.7 * Math.random() ** 2,
    tint: 0,
    tintPick: Math.random(),
  };
}

// The slow current through the globe: the curl of a few long, drifting
// waves, which goes round and round and never gathers the snow into one
// place or thins it out of another. Each wave's speed is about one; their
// sum is scaled by whoever asks.
const WAVES = [
  { length: 1.6, angle: 0.4, rate: 0.11, phase: 0 },
  { length: 1.1, angle: 2.3, rate: 0.17, phase: 1.9 },
  { length: 0.75, angle: 4.1, rate: 0.23, phase: 4.2 },
].map(({ length, angle, rate, phase }) => {
  const k = (Math.PI * 2) / length;
  return { kx: k * Math.cos(angle), ky: k * Math.sin(angle), rate, phase, gain: 1 / (k * Math.sqrt(3)) };
});

function current(x: number, y: number, time: number): [number, number] {
  let u = 0;
  let v = 0;
  for (const wave of WAVES) {
    const c = Math.cos(wave.kx * x + wave.ky * y + wave.rate * time + wave.phase) * wave.gain;
    u += c * wave.ky;
    v -= c * wave.kx;
  }
  return [u, v];
}

// The loop: moves every flake, draws them over the picture, far to near,
// and reports the rate it manages once a second. Stopped by what it returns.
function runGlobe(
  surface: Element,
  ctx: CanvasRenderingContext2D,
  // The screen, in short sides, and a short side in canvas pixels.
  across: number,
  down: number,
  shortPx: number,
  tuningRef: { current: SnowGlobeTuning },
  statsRef: { current: ((stats: SnowGlobeStats) => void) | undefined },
) {
  let flakes: Flake[] = [];
  let sprites = createSprites(tuningRef.current);
  let frame = 0;
  let last = -1;
  let counted = 0;
  let countedSince = -1;
  let time = 0;
  let light = 0;
  // Shaken as it comes on, as a globe picked up is: the first whirl starts
  // the moment it appears.
  let shakeAt = 0.4;
  let shakeSign = Math.random() < 0.5 ? 1 : -1;
  let shakeStarted = -Infinity;

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    if (isMotionFrozen(surface)) {
      last = -1;
      return;
    }
    const tune = tuningRef.current;
    if (last >= 0 && now - last < 1000 / tune.fps - 2) return;
    const step = last < 0 ? 0 : Math.min((now - last) / 1000, 0.1);
    last = now;
    time += step;
    light += step * tune.lightSpeed;

    // As many flakes as the dial says, the newest anywhere on the screen.
    const wanted = Math.max(Math.round(tune.flakes * across * down), 0);
    if (flakes.length !== wanted) {
      while (flakes.length < wanted) flakes.push(newFlake(across, down));
      flakes.length = wanted;
      // Drawn far to near, so the near ones cover the far.
      flakes = [...flakes].sort((a, b) => a.z - b.z);
    }
    sprites = sprites.key === spriteKey(tune) ? sprites : createSprites(tune);

    // A shake, at random about as often as the dial says, never rhythmic.
    if (tune.shakeEvery > 0 && time >= shakeAt) {
      shakeStarted = time;
      shakeSign = -shakeSign;
      shakeAt = time + tune.shakeEvery * (0.7 + Math.random() * 0.6);
    } else if (tune.shakeEvery <= 0) {
      shakeAt = time;
    }
    const since = time - shakeStarted;
    const shaking =
      since < 0 ? 0 : smoothstep(since / SHAKE_RISE) * Math.exp(-Math.max(since - SHAKE_RISE, 0) / SHAKE_FADE) * tune.shake;

    move(flakes, step, tune, shaking);
    draw(flakes, tune, shaking);

    counted++;
    if (countedSince < 0) countedSince = now;
    if (now - countedSince >= 1000) {
      statsRef.current?.({ fps: Math.round((counted * 1000) / (now - countedSince)), flakes: flakes.length });
      counted = 0;
      countedSince = now;
    }
  }

  function move(all: Flake[], step: number, tune: SnowGlobeTuning, shaking: number) {
    const cx = across / 2;
    const cy = down * 0.55;
    const stir = CURRENT * tune.swirl + STIR * shaking;
    for (const flake of all) {
      // Near flakes cross more of the screen for the same speed: parallax.
      const travel = 0.45 + 0.9 * flake.z;
      const [u, v] = current(flake.x, flake.y, time);
      // A shake's whirl round the middle of the globe, strongest a little
      // way out from it and dying away beyond.
      const dx = flake.x - cx;
      const dy = flake.y - cy;
      const whirl = (WHIRL * shaking * shakeSign * 0.35) / (dx * dx + dy * dy + 0.12);
      const sway = flake.swayAmount * tune.sway * Math.sin(time * flake.swayRate + flake.swayPhase);
      // The water carries the flake exactly. Only what it does in the
      // water — falling, swaying — comes round with a lag, so a flake
      // eases into its fall rather than snapping to it. (Lagging behind
      // the water itself would fling the snow out of every eddy and empty
      // the middle of the globe after a shake.)
      const catchUp = 1 - Math.exp(-step / flake.lag);
      flake.vx += (sway - flake.vx) * catchUp;
      flake.vy += (FALL * tune.fall * flake.fall - flake.vy) * catchUp;
      flake.x += (u * stir - dy * whirl + flake.vx) * travel * step;
      flake.y += (v * stir + dx * whirl + flake.vy) * travel * step;

      // Round the other side once it's out of sight. One that fell out of
      // the bottom comes back in at the top somewhere new, so the snow
      // never repeats.
      const span = across + MARGIN * 2;
      if (flake.x < -MARGIN) flake.x += span;
      else if (flake.x > across + MARGIN) flake.x -= span;
      if (flake.y > down + MARGIN) {
        flake.y -= down + MARGIN * 2;
        flake.x = Math.random() * across;
      } else if (flake.y < -MARGIN) {
        flake.y += down + MARGIN * 2;
      }

      // Tossed about by a shake, they turn faster too.
      const turning = step * tune.tumble * (1 + 2.5 * shaking);
      flake.spin += flake.spinRate * turning;
      flake.tumble += flake.tumbleRate * turning;
      flake.axis += flake.axisRate * step;
    }
  }

  function draw(all: Flake[], tune: SnowGlobeTuning, shaking: number) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    // The light, and so the hotspot, wanders slowly, like Glitter's.
    const hx = HOTSPOT_WANDER * Math.sin(light * 0.031 + 0.4);
    const hy = HOTSPOT_WANDER * 0.7 * Math.sin(light * 0.021 + 2.1);
    const sharpness = 1 / Math.max(tune.sparkle * tune.sparkle, 1e-6);
    const sizeDial = Math.max(tune.size, 0);
    const glints: { x: number; y: number; size: number; strength: number; tint: number; rays: boolean }[] = [];

    for (const flake of all) {
      const kind = kindOf(flake, tune);
      const size =
        (SIZE_FAR + (SIZE_NEAR - SIZE_FAR) * flake.z ** 1.6) * flake.scale * sizeDial * shortPx;
      if (size < 0.5) continue;
      const x = flake.x * shortPx;
      const y = flake.y * shortPx;
      // Far flakes are dimmer, through more of the globe's water.
      const depthLight = 0.42 + 0.58 * flake.z;

      // The tumble: the flake is squashed across its axis as it turns edge
      // on, and its face points that way, by that much.
      const facing = Math.cos(flake.tumble);
      const flat = kind === "crystal" ? Math.max(Math.abs(facing), 0.22) : kind === "fleck" ? Math.max(Math.abs(facing), 0.12) : 1;
      const ca = Math.cos(flake.axis);
      const sa = Math.sin(flake.axis);
      const cs = Math.cos(flake.spin);
      const ss = Math.sin(flake.spin);
      // R(axis) · squash · R(-axis) · R(spin), scaled to the flake's size.
      const m00 = ca * ca + flat * sa * sa;
      const m01 = (1 - flat) * ca * sa;
      const m11 = sa * sa + flat * ca * ca;
      const k = size / SPRITE;
      const a = (m00 * cs + m01 * ss) * k;
      const b = (m01 * cs + m11 * ss) * k;
      const c = (-m00 * ss + m01 * cs) * k;
      const d = (-m01 * ss + m11 * cs) * k;

      const set = sprites[kind];
      ctx.setTransform(a, b, c, d, x, y);
      ctx.globalAlpha =
        kind === "snow" ? 0.85 * depthLight : depthLight * (0.6 + 0.4 * Math.abs(facing));
      ctx.drawImage(set[flake.variant % set.length], -SPRITE / 2, -SPRITE / 2);

      // The flash: how near the flake's tilt is to the one that would
      // reflect the light at this point on the screen.
      const tilt = Math.sin(flake.tumble) * (kind === "snow" ? 0.6 : 1);
      const nx = -sa * tilt;
      const ny = ca * tilt;
      const rx = -hx * SWEEP + (flake.x - across / 2) * SWEEP;
      const ry = -hy * SWEEP + (flake.y - down / 2) * SWEEP;
      const off = ((nx - rx) ** 2 + (ny - ry) ** 2) * sharpness;
      if (off > 6) continue;
      const strength =
        Math.exp(-off) * flake.peak * tune.gain * depthLight * (kind === "snow" ? 0.25 : kind === "crystal" ? 0.7 : 1) * (1 + shaking * 0.3);
      if (strength < 0.02) continue;
      const tint = flake.tintPick < tune.colour ? 1 + (flake.variant % 2) : 0;
      glints.push({ x, y, size, strength, tint, rays: kind !== "snow" && flake.z > 0.3 });
    }

    // The flashes, over every flake, added on as light is.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    for (const glint of glints) {
      const glow = glint.size * (1.3 + 1.4 * Math.min(glint.strength, 1.5));
      ctx.globalAlpha = Math.min(glint.strength, 1);
      ctx.drawImage(sprites.glow[glint.tint], glint.x - glow / 2, glint.y - glow / 2, glow, glow);
      if (glint.rays && glint.strength > 0.45 && tune.rays > 0) {
        const span = glint.size * 4.5 * Math.min(glint.strength, 1.6);
        ctx.globalAlpha = Math.min((glint.strength - 0.45) * 0.9 * tune.rays, 1);
        ctx.drawImage(sprites.star, glint.x - span / 2, glint.y - span / 2, span, span);
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    flakes = [];
  };
}

function smoothstep(x: number) {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// The sprites, drawn once — each flake is one of these, turned, squashed
// and scaled — and drawn again only when a colour dial moves.

// A sprite's side, in its own pixels: about the size of the largest flake
// on a 1080p screen, so none is drawn much larger than it was made.
const SPRITE = 112;

type Sprites = Record<Kind, HTMLCanvasElement[]> & { glow: HTMLCanvasElement[]; star: HTMLCanvasElement; key: string };

function spriteKey(tune: SnowGlobeTuning) {
  return [tune.warmHue, tune.coolHue, tune.snowHue, tune.snowTint].join(" ");
}

// The snow's colour at a saturation and lightness of its own, as the
// snow dials take it: tinted not at all at 0, as given at 1, and past that
// deeper — more saturated, and darker, so the colour can show at all in
// something nearly white.
function snowColour(tune: SnowGlobeTuning, saturation: number, lightness: number, alpha = 1) {
  const tint = Math.max(tune.snowTint, 0);
  const deeper = Math.max(tint - 1, 0);
  const s = clamp(saturation * tint, 0, 100);
  const l = clamp(lightness - deeper * (lightness - 50) * 0.2, 0, 100);
  return `hsla(${tune.snowHue}, ${s}%, ${l}%, ${alpha})`;
}

function createSprites(tune: SnowGlobeTuning): Sprites {
  return {
    key: spriteKey(tune),
    crystal: Array.from({ length: 6 }, (_, i) => paintCrystal(i, tune)),
    fleck: Array.from({ length: 4 }, () => paintFleck(tune)),
    snow: Array.from({ length: 3 }, () => paintClump(tune)),
    glow: [
      paintGlow(snowColour(tune, 60, 94)),
      paintGlow(`hsla(${tune.warmHue}, 95%, 62%, 1)`),
      paintGlow(`hsla(${tune.coolHue}, 90%, 68%, 1)`),
    ],
    star: paintStar(),
  };
}

function sprite(side = SPRITE) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  return [canvas, canvas.getContext("2d")!] as const;
}

// A snow crystal: six arms, each with a few pairs of branches off it at
// sixty degrees, made from a seed so no two variants match.
function paintCrystal(seed: number, tune: SnowGlobeTuning) {
  const [canvas, ctx] = sprite();
  const random = seeded(seed * 7919 + 13);
  const centre = SPRITE / 2;
  const arm = SPRITE * 0.44;
  const count = 2 + Math.floor(random() * 2);
  const branches = Array.from({ length: count }, (_, i) => ({
    at: 0.3 + (0.55 * (i + random() * 0.5)) / count,
    length: 0.18 + random() * 0.22,
  }));
  const tip = random() < 0.5;
  ctx.translate(centre, centre);
  ctx.strokeStyle = ctx.fillStyle = snowColour(tune, 100, 98);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowColor = snowColour(tune, 100, 87, 0.9);
  ctx.shadowBlur = SPRITE * 0.04;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.lineWidth = SPRITE * 0.045;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -arm);
    for (const branch of branches) {
      const y = -arm * branch.at;
      const reach = arm * branch.length * (1 - branch.at * 0.4);
      for (const side of [-1, 1]) {
        ctx.moveTo(0, y);
        ctx.lineTo(side * reach * Math.sin(Math.PI / 3), y - reach * Math.cos(Math.PI / 3));
      }
    }
    ctx.stroke();
    if (tip) {
      ctx.beginPath();
      ctx.arc(0, -arm, SPRITE * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  // A small plate at the middle.
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    ctx.lineTo(Math.sin(angle) * SPRITE * 0.09, -Math.cos(angle) * SPRITE * 0.09);
  }
  ctx.closePath();
  ctx.fill();
  return canvas;
}

// A flat fleck of glitter: an uneven six-sided plate, silver, lit across.
function paintFleck(tune: SnowGlobeTuning) {
  const [canvas, ctx] = sprite();
  const centre = SPRITE / 2;
  const gradient = ctx.createLinearGradient(SPRITE * 0.2, SPRITE * 0.2, SPRITE * 0.8, SPRITE * 0.8);
  gradient.addColorStop(0, snowColour(tune, 100, 100));
  gradient.addColorStop(0.5, snowColour(tune, 47, 89));
  gradient.addColorStop(1, snowColour(tune, 37, 75));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3 + (Math.random() - 0.5) * 0.4;
    const radius = SPRITE * (0.2 + Math.random() * 0.1);
    ctx.lineTo(centre + Math.cos(angle) * radius, centre + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
  return canvas;
}

// A soft clump of snow: a few overlapping soft spots.
function paintClump(tune: SnowGlobeTuning) {
  const [canvas, ctx] = sprite();
  const centre = SPRITE / 2;
  for (let i = 0; i < 4; i++) {
    const x = centre + (Math.random() - 0.5) * SPRITE * 0.16;
    const y = centre + (Math.random() - 0.5) * SPRITE * 0.16;
    const radius = SPRITE * (0.14 + Math.random() * 0.1);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, snowColour(tune, 100, 100, 0.8));
    gradient.addColorStop(0.5, snowColour(tune, 100, 98, 0.5));
    gradient.addColorStop(1, snowColour(tune, 100, 96, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, SPRITE, SPRITE);
  }
  return canvas;
}

// A flash: a white-hot core in its colour's halo.
function paintGlow(colour: string) {
  const [canvas, ctx] = sprite(64);
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
  gradient.addColorStop(0.16, colour);
  gradient.addColorStop(0.42, withAlpha(colour, 0.25));
  gradient.addColorStop(1, withAlpha(colour, 0));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return canvas;
}

// The cross of light through the brightest flashes.
function paintStar() {
  const side = 128;
  const [canvas, ctx] = sprite(side);
  for (const across of [true, false]) {
    const gradient = across ? ctx.createLinearGradient(0, 0, side, 0) : ctx.createLinearGradient(0, 0, 0, side);
    gradient.addColorStop(0, "rgba(255, 248, 235, 0)");
    gradient.addColorStop(0.5, "rgba(255, 248, 235, 0.85)");
    gradient.addColorStop(1, "rgba(255, 248, 235, 0)");
    ctx.fillStyle = gradient;
    if (across) ctx.fillRect(0, side / 2 - 1, side, 2);
    else ctx.fillRect(side / 2 - 1, 0, 2, side);
  }
  return canvas;
}

// An hsla() colour with its alpha swapped.
function withAlpha(colour: string, alpha: number) {
  return colour.replace(/, [\d.]+\)$/, `, ${alpha})`);
}

// Random numbers from a seed, so a crystal's shape is the same each time.
function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}
