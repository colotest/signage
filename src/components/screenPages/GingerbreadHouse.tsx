import { useId, type CSSProperties } from "react";

// The Snow Globe's own picture, until one is uploaded for it (Edit Snow
// Globe, in the library): a little gingerbread house standing in the snow,
// its windows lit. Drawn rather than shipped as a file so it is sharp at
// any size and costs no request. Square, and its base is the bottom of the
// box, as an uploaded cut-out's should be, so it stands in the snowbank
// the same way.

const ICING = "#fffdf8";
const GUMDROPS = ["#d7263d", "#2e9e5b", "#f2b631", "#d7263d", "#2e9e5b"];

// Points evenly along a line, from a to b, centred in their stretches.
function along(a: [number, number], b: [number, number], count: number) {
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;
  });
}

// Both slopes of the roof, the left one as given and the right mirrored.
function bothSlopes(a: [number, number], b: [number, number], count: number) {
  const left = along(a, b, count);
  return [...left, ...left.map(([x, y]) => [400 - x, y] as const)];
}

// A peppermint: white, with red wedges.
function Peppermint({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const wedges = Array.from({ length: 4 }, (_, i) => {
    const from = (i / 4) * Math.PI * 2;
    const to = from + Math.PI / 4;
    const p = (angle: number) => `${cx + r * Math.cos(angle)} ${cy + r * Math.sin(angle)}`;
    return `M${cx} ${cy} L${p(from)} A${r} ${r} 0 0 1 ${p(to)} Z`;
  });
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#fff" />
      {wedges.map((d) => (
        <path key={d} d={d} fill="#d7263d" />
      ))}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#e9e2d8" strokeWidth={1.2} />
    </g>
  );
}

function Window({ id, x, y, size }: { id: string; x: number; y: number; size: number }) {
  const half = size / 2;
  return (
    <g>
      <rect x={x} y={y} width={size} height={size} rx={6} fill={`url(#${id}window)`} />
      <path d={`M${x + half} ${y} V${y + size} M${x} ${y + half} H${x + size}`} stroke={ICING} strokeWidth={3.5} />
      <rect x={x} y={y} width={size} height={size} rx={6} fill="none" stroke={ICING} strokeWidth={5} />
      {/* Snow on the sill. */}
      <rect x={x - 6} y={y + size - 2} width={size + 12} height={9} rx={4.5} fill={`url(#${id}snow)`} />
    </g>
  );
}

function CandyCane({ x, flip = false }: { x: number; flip?: boolean }) {
  const d = flip ? `M${x} 356 V292 a12 12 0 0 0 -24 0` : `M${x} 356 V292 a12 12 0 0 1 24 0`;
  return (
    <g fill="none" strokeLinecap="round" strokeWidth={8}>
      <path d={d} stroke="#fff" />
      <path d={d} stroke="#d7263d" strokeDasharray="7 7" />
    </g>
  );
}

export function GingerbreadHouse({ className, style }: { className?: string; style?: CSSProperties }) {
  // Its gradients' ids, its own: a dashboard can show several houses at
  // once, and one of them hidden would take the others' gradients with it.
  const id = `gb${useId().replace(/[^a-zA-Z0-9]/g, "")}-`;
  return (
    <svg viewBox="0 0 400 400" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id={`${id}ginger`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cf8746" />
          <stop offset="1" stopColor="#a65a26" />
        </linearGradient>
        <linearGradient id={`${id}roof`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#94501f" />
          <stop offset="1" stopColor="#7a3d16" />
        </linearGradient>
        <radialGradient id={`${id}window`} cx="0.5" cy="0.45" r="0.7">
          <stop offset="0" stopColor="#fff4c8" />
          <stop offset="0.55" stopColor="#ffcd66" />
          <stop offset="1" stopColor="#f09a36" />
        </radialGradient>
        <radialGradient id={`${id}halo`}>
          <stop offset="0" stopColor="#ffc070" stopOpacity={0.55} />
          <stop offset="1" stopColor="#ffc070" stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${id}snow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d9e4f3" />
        </linearGradient>
      </defs>

      {/* The chimney, behind the roof, with snow on top. */}
      <rect x={262} y={92} width={36} height={90} fill={`url(#${id}ginger)`} />
      <rect x={256} y={84} width={48} height={16} rx={8} fill={`url(#${id}snow)`} />

      {/* The gable end, facing out. */}
      <path d="M92 214 L200 110 L308 214 L308 352 L92 352 Z" fill={`url(#${id}ginger)`} />
      <path d="M200 110 L308 214 L308 352 L200 352 Z" fill="#000" opacity={0.08} />

      {/* Light from the windows, out onto the walls. */}
      <circle cx={138} cy={264} r={46} fill={`url(#${id}halo)`} />
      <circle cx={262} cy={264} r={46} fill={`url(#${id}halo)`} />
      <circle cx={200} cy={178} r={34} fill={`url(#${id}halo)`} />

      {/* The round window up in the gable. */}
      <circle cx={200} cy={178} r={18} fill={`url(#${id}window)`} />
      <path d="M200 160 V196 M182 178 H218" stroke={ICING} strokeWidth={3} />
      <circle cx={200} cy={178} r={18} fill="none" stroke={ICING} strokeWidth={5} />

      <Window id={id} x={114} y={240} size={48} />
      <Window id={id} x={238} y={240} size={48} />

      {/* Icing piped down the corners. */}
      {[96, 304].map((x) =>
        Array.from({ length: 8 }, (_, i) => <circle key={`${x}-${i}`} cx={x} cy={224 + i * 16} r={3.6} fill={ICING} />),
      )}

      <Peppermint cx={138} cy={322} r={11} />
      <Peppermint cx={262} cy={322} r={11} />

      {/* The door, with a wreath. */}
      <path d="M176 352 V306 A24 24 0 0 1 224 306 V352 Z" fill="#6b3417" />
      <path d="M176 352 V306 A24 24 0 0 1 224 306 V352" fill="none" stroke={ICING} strokeWidth={5} strokeLinejoin="round" />
      <circle cx={200} cy={312} r={9} fill="none" stroke="#2e8b57" strokeWidth={5} />
      <circle cx={200} cy={321} r={3} fill="#d7263d" />
      <circle cx={214} cy={332} r={3.5} fill="#ffd24a" />

      {/* The roof: a slab down each side, snow along its top, icing beads
          along its eaves, and gumdrops between. */}
      <path d="M200 76 L350 220 L334 236 L200 106 L66 236 L50 220 Z" fill={`url(#${id}roof)`} />
      {bothSlopes([72, 238], [196, 116], 9).map(([x, y], i) => (
        <circle key={`bead-${i}`} cx={x} cy={y} r={4.2} fill={ICING} />
      ))}
      {bothSlopes([66, 224], [190, 104], 5).map(([x, y], i) => (
        <g key={`gum-${i}`}>
          <circle cx={x} cy={y} r={7} fill={GUMDROPS[i % GUMDROPS.length]} />
          <circle cx={x - 2.2} cy={y - 2.4} r={2.2} fill="#fff" opacity={0.55} />
        </g>
      ))}
      <path d="M48 218 L200 72 L352 218" fill="none" stroke={`url(#${id}snow)`} strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" />
      {bothSlopes([56, 224], [194, 88], 8).map(([x, y], i) => (
        <ellipse key={`drip-${i}`} cx={x + 4} cy={y + 4} rx={4.5} ry={i % 2 ? 7 : 5} fill="#fff" />
      ))}

      {/* Snow banked up against it, and a candy cane either side. */}
      <CandyCane x={50} />
      <CandyCane x={350} flip />
      <ellipse cx={200} cy={356} rx={182} ry={20} fill={`url(#${id}snow)`} />
      <ellipse cx={110} cy={350} rx={46} ry={11} fill="#fff" />
      <ellipse cx={300} cy={351} rx={40} ry={10} fill="#fff" />
    </svg>
  );
}
