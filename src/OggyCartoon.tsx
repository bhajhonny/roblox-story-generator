import React from 'react';
import {AbsoluteFill, spring} from 'remotion';

// ---------------------------------------------------------------------------
// Oggy mode, REAL FLAT 2D CARTOON: bright saturated colours, bold black
// outlines, exaggerated slapstick. Pure SVG 1080x1920, deterministic and
// frame-driven (no clock, no randomness). Blue cat hero with white gloves,
// bandaged feet and a huge red nose; three flat cockroach buddies; warped
// shadow gag; patterned-wallpaper interiors; gold OGGY title card.
// Captions + counter overlay live in RobloxStory.tsx, shared unchanged.
// ---------------------------------------------------------------------------

export interface OggyBeat {
  id: string;
  location: string;
  camera: string;
  hussAction: string;
  hussExpression: string;
  otherVariant: string | null;
  otherAction: string;
  otherExpression: string;
  otherSide: number;
  crowd: boolean;
  counter: number | null;
  teleportAt: number | null;
  hussFrom: [number, number];
  hussTo: [number, number];
  lightsOn: boolean;
  start: number;
  end: number;
}

interface Props {
  frame: number;
  fps: number;
  beat: OggyBeat;
  progress: number;
  secondsIntoBeat: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOut = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
// Deterministic pseudo-random in [0,1) from an integer seed.
const prand = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// Palette: saturated flat cartoon.
const INK = '#191932';
const BLUE = '#2f8df0';
const BLUE_DARK = '#1c63c4';
const BLUE_DEEP = '#123a7d';
const CREAM = '#fff3d6';
const RED = '#f0303c';
const PINK = '#ff9ec7';
const GOLD = '#ffc61a';
const GOLD_LIGHT = '#ffe14d';
const PURPLE = '#5b2ee5';
const PURPLE_DEEP = '#34106e';
const TEAL = '#12c2b2';
const GREEN = '#37c94e';

const OUT = {stroke: INK, strokeWidth: 9, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const};
const OUT_THIN = {...OUT, strokeWidth: 6};

// ---------------------------------------------------------------------------
// Small flat props
// ---------------------------------------------------------------------------

const Star: React.FC<{x: number; y: number; r: number; fill?: string; rot?: number; opacity?: number}> = ({
  x, y, r, fill = GOLD_LIGHT, rot = 0, opacity = 1,
}) => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(Math.cos(ang) * rad).toFixed(1)},${(Math.sin(ang) * rad).toFixed(1)}`);
  }
  return (
    <polygon
      points={pts.join(' ')}
      fill={fill}
      opacity={opacity}
      transform={`translate(${x} ${y}) rotate(${rot})`}
      {...OUT_THIN}
    />
  );
};

const Heart: React.FC<{x: number; y: number; s: number; opacity?: number}> = ({x, y, s, opacity = 1}) => (
  <path
    d={`M0 ${s * 0.9} C ${-s * 1.5} ${-s * 0.1} ${-s * 0.7} ${-s * 1.15} 0 ${-s * 0.45} C ${s * 0.7} ${-s * 1.15} ${s * 1.5} ${-s * 0.1} 0 ${s * 0.9} Z`}
    fill="#ff5d8f"
    opacity={opacity}
    transform={`translate(${x} ${y})`}
    {...OUT_THIN}
  />
);

const Cloud: React.FC<{x: number; y: number; s: number; fill?: string}> = ({x, y, s, fill = '#ffffff'}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill={fill} {...OUT}>
    <ellipse cx={0} cy={0} rx={95} ry={48} />
    <ellipse cx={-70} cy={16} rx={62} ry={36} />
    <ellipse cx={72} cy={16} rx={66} ry={38} />
    <rect x={-95} y={-6} width={190} height={52} stroke="none" />
  </g>
);

const Sun: React.FC<{x: number; y: number; r: number; time: number}> = ({x, y, r, time}) => (
  <g transform={`translate(${x} ${y})`}>
    <g transform={`rotate(${(time * 14) % 360})`}>
      {Array.from({length: 12}, (_, i) => (
        <polygon
          key={i}
          points={`0,${-r * 1.75} ${r * 0.22},${-r * 1.08} ${-r * 0.22},${-r * 1.08}`}
          fill={GOLD}
          transform={`rotate(${i * 30})`}
          {...OUT_THIN}
        />
      ))}
    </g>
    <circle r={r} fill={GOLD_LIGHT} {...OUT} />
    <circle cx={-r * 0.34} cy={-r * 0.12} r={r * 0.11} fill={INK} />
    <circle cx={r * 0.34} cy={-r * 0.12} r={r * 0.11} fill={INK} />
    <path d={`M ${-r * 0.42} ${r * 0.22} Q 0 ${r * 0.62} ${r * 0.42} ${r * 0.22}`} fill="none" {...OUT} />
    <circle cx={-r * 0.58} cy={r * 0.28} r={r * 0.17} fill={PINK} opacity={0.85} />
    <circle cx={r * 0.58} cy={r * 0.28} r={r * 0.17} fill={PINK} opacity={0.85} />
  </g>
);

const Balloon: React.FC<{x: number; y: number; color: string; time: number; phase: number}> = ({
  x, y, color, time, phase,
}) => {
  const bob = Math.sin(time * 1.7 + phase) * 16;
  const sway = Math.sin(time * 1.1 + phase) * 7;
  return (
    <g transform={`translate(${x + sway} ${y + bob})`}>
      <path d="M0 78 Q 26 150 -8 235" fill="none" stroke={INK} strokeWidth={5} />
      <ellipse cx={0} cy={0} rx={62} ry={78} fill={color} {...OUT} />
      <ellipse cx={-24} cy={-30} rx={17} ry={30} fill="#ffffff" opacity={0.55} />
      <polygon points="-13,76 13,76 0,98" fill={color} {...OUT_THIN} />
    </g>
  );
};

const Rainbow: React.FC<{cx: number; cy: number; r: number}> = ({cx, cy, r}) => {
  const bands = ['#ff4757', '#ff9f1a', GOLD_LIGHT, GREEN, '#2f8df0', PURPLE];
  return (
    <g fill="none" strokeLinecap="round">
      {bands.map((c, i) => (
        <path
          key={c}
          d={`M ${cx - r + i * 34} ${cy} A ${r - i * 34} ${r - i * 34} 0 0 1 ${cx + r - i * 34} ${cy}`}
          stroke={c}
          strokeWidth={34}
        />
      ))}
    </g>
  );
};

const Cheese: React.FC<{x: number; y: number; s: number; rot?: number}> = ({x, y, s, rot = 0}) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <polygon points="-95,42 95,42 30,-58" fill={GOLD} {...OUT} />
    <polygon points="-95,42 95,42 95,72 -95,72" fill="#f09c00" {...OUT} />
    <circle cx={-34} cy={16} r={17} fill="#d97e06" {...OUT_THIN} />
    <circle cx={38} cy={-6} r={13} fill="#d97e06" {...OUT_THIN} />
    <circle cx={8} cy={30} r={10} fill="#d97e06" {...OUT_THIN} />
  </g>
);

const BananaPeel: React.FC<{x: number; y: number; s: number}> = ({x, y, s}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill={GOLD_LIGHT} {...OUT}>
    <path d="M0 0 Q -72 -12 -98 -66 Q -38 -52 -8 -14 Z" />
    <path d="M0 0 Q 72 -12 98 -66 Q 38 -52 8 -14 Z" />
    <path d="M0 0 Q -18 -70 6 -104 Q 30 -58 14 -10 Z" />
    <ellipse cx={0} cy={4} rx={30} ry={13} fill="#f09c00" />
  </g>
);

const Flower: React.FC<{x: number; y: number; color: string; s: number}> = ({x, y, color, s}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M0 0 Q 6 -42 0 -78" fill="none" stroke="#1e9e3a" strokeWidth={9} strokeLinecap="round" />
    {Array.from({length: 6}, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return (
        <circle
          key={i}
          cx={Math.cos(a) * 27}
          cy={-92 + Math.sin(a) * 27}
          r={21}
          fill={color}
          {...OUT_THIN}
        />
      );
    })}
    <circle cx={0} cy={-92} r={19} fill={GOLD_LIGHT} {...OUT_THIN} />
  </g>
);

const Tree: React.FC<{x: number; y: number; s: number}> = ({x, y, s}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-24 0 L-13 -190 L13 -190 L24 0 Z" fill="#9a5a24" {...OUT} />
    <circle cx={0} cy={-300} r={128} fill={GREEN} {...OUT} />
    <circle cx={-102} cy={-222} r={84} fill="#2cb84a" {...OUT} />
    <circle cx={102} cy={-222} r={84} fill="#45d95e" {...OUT} />
    <circle cx={-48} cy={-330} r={17} fill={RED} {...OUT_THIN} />
    <circle cx={58} cy={-272} r={17} fill={RED} {...OUT_THIN} />
    <circle cx={8} cy={-214} r={17} fill={RED} {...OUT_THIN} />
  </g>
);

const Bunting: React.FC<{y: number; time: number}> = ({y, time}) => {
  const colors = [RED, GOLD, TEAL, PINK, PURPLE, GREEN];
  return (
    <g>
      <path d={`M-20 ${y} Q 540 ${y + 130} 1100 ${y}`} fill="none" stroke={INK} strokeWidth={6} />
      {Array.from({length: 11}, (_, i) => {
        const t = (i + 0.5) / 11;
        const x = lerp(-20, 1100, t);
        const yy = y + Math.sin(t * Math.PI) * 96 + Math.sin(time * 3 + i) * 4;
        return (
          <polygon
            key={i}
            points={`${x - 42},${yy} ${x + 42},${yy} ${x},${yy + 88}`}
            fill={colors[i % colors.length]}
            {...OUT_THIN}
          />
        );
      })}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Flat backgrounds (1080x1920, floor line ~1560)
// ---------------------------------------------------------------------------

const FLOOR = 1560;

const House: React.FC<{x: number; y: number; w: number; h: number; wall: string; roof: string}> = ({
  x, y, w, h, wall, roof,
}) => (
  <g transform={`translate(${x} ${y})`}>
    <rect x={-w / 2} y={-h} width={w} height={h} fill={wall} {...OUT} />
    <polygon points={`${-w / 2 - 34},${-h} 0,${-h - 150} ${w / 2 + 34},${-h}`} fill={roof} {...OUT} />
    <rect x={-42} y={-150} width={84} height={150} rx={38} fill="#7a3b12" {...OUT} />
    <circle cx={24} cy={-76} r={9} fill={GOLD_LIGHT} {...OUT_THIN} />
    <rect x={-w / 2 + 28} y={-h + 62} width={76} height={76} fill="#bdeaff" {...OUT} />
    <rect x={w / 2 - 104} y={-h + 62} width={76} height={76} fill="#bdeaff" {...OUT} />
    <path d={`M ${-w / 2 + 66} ${-h + 62} V ${-h + 138} M ${w / 2 - 66} ${-h + 62} V ${-h + 138}`} stroke={INK} strokeWidth={6} />
  </g>
);

const WallpaperRoom: React.FC<{wall: string; patternId: string; floorA: string; floorB: string}> = ({
  wall, patternId, floorA, floorB,
}) => (
  <g>
    <rect x={-260} y={-260} width={1600} height={1820} fill={wall} />
    <rect x={-260} y={-260} width={1600} height={1820} fill={`url(#${patternId})`} />
    <rect x={-260} y={1230} width={1600} height={330} fill="#ffffff" opacity={0.28} />
    <rect x={-260} y={1222} width={1600} height={16} fill={INK} />
    {/* checker floor in perspective */}
    <polygon points={`-260,${FLOOR} 1340,${FLOOR} 1600,2180 -520,2180`} fill={floorA} {...OUT} />
    {Array.from({length: 7}, (_, i) => (
      <polygon
        key={i}
        points={`${-260 + i * 230},${FLOOR} ${-145 + i * 230},${FLOOR} ${-190 + i * 275},2180 ${-465 + i * 275},2180`}
        fill={floorB}
        opacity={0.85}
      />
    ))}
    <path d={`M-420 1760 H1500 M-470 1960 H1550`} stroke={INK} strokeWidth={6} opacity={0.35} />
  </g>
);

const StreetBg: React.FC<{time: number}> = ({time}) => (
  <g>
    <rect x={-260} y={-260} width={1600} height={1820} fill="#54c8ff" />
    <Rainbow cx={540} cy={1180} r={620} />
    <Sun x={905} y={265} r={105} time={time} />
    <Cloud x={210 + Math.sin(time * 0.24) * 36} y={250} s={1.05} />
    <Cloud x={690 + Math.cos(time * 0.19) * 30} y={430} s={0.72} fill="#ffe3f2" />
    <Bunting y={120} time={time} />
    <House x={185} y={FLOOR - 120} w={330} h={430} wall="#ffd93d" roof="#f0303c" />
    <House x={905} y={FLOOR - 120} w={330} h={500} wall="#ff9ec7" roof="#5b2ee5" />
    <House x={545} y={FLOOR - 170} w={300} h={360} wall="#8ff2d2" roof="#ff7a1a" />
    <rect x={-260} y={FLOOR - 130} width={1600} height={130} fill="#cfd6e4" {...OUT} />
    <rect x={-260} y={FLOOR} width={1600} height={620} fill="#3d3d8f" {...OUT} />
    {Array.from({length: 6}, (_, i) => (
      <rect key={i} x={-160 + i * 250} y={FLOOR + 175} width={140} height={30} rx={15} fill={GOLD_LIGHT} />
    ))}
    <Balloon x={120} y={760} color={RED} time={time} phase={0} />
    <Balloon x={975} y={700} color={TEAL} time={time} phase={2.1} />
    <Flower x={70} y={FLOOR - 6} color={PINK} s={0.9} />
    <Flower x={1015} y={FLOOR - 6} color={PURPLE} s={0.9} />
  </g>
);

const BedroomBg: React.FC<{time: number}> = ({time}) => (
  <g>
    <WallpaperRoom wall="#7b5cff" patternId="wpStars" floorA="#ffb3d9" floorB="#ff8fc4" />
    {/* moon window */}
    <g transform="translate(830 430)">
      <rect x={-165} y={-230} width={330} height={460} rx={26} fill="#1b2a6b" {...OUT} />
      <path d="M60 -150 A 95 95 0 1 0 60 40 A 76 76 0 1 1 60 -150 Z" fill={GOLD_LIGHT} {...OUT} />
      <Star x={-95} y={-140} r={26} rot={time * 30} />
      <Star x={-70} y={70} r={20} rot={-time * 24} />
      <Star x={105} y={140} r={18} rot={time * 20} />
      <path d="M-165 0 H165 M0 -230 V230" stroke={INK} strokeWidth={9} />
      <path d="M-165 -230 h70 v460 h-70 Z M165 -230 h-70 v460 h70 Z" fill={RED} {...OUT} />
    </g>
    {/* wardrobe */}
    <g transform={`translate(215 ${FLOOR - 40})`}>
      <rect x={-175} y={-760} width={350} height={760} rx={24} fill="#b5651d" {...OUT} />
      <rect x={-150} y={-735} width={140} height={700} rx={16} fill="#d9822b" {...OUT} />
      <rect x={10} y={-735} width={140} height={700} rx={16} fill="#d9822b" {...OUT} />
      <circle cx={-28} cy={-380} r={17} fill={GOLD_LIGHT} {...OUT_THIN} />
      <circle cx={28} cy={-380} r={17} fill={GOLD_LIGHT} {...OUT_THIN} />
      <Star x={0} y={-820} r={44} rot={Math.sin(time * 2) * 10} />
    </g>
    {/* bed */}
    <g transform={`translate(760 ${FLOOR - 30})`}>
      <rect x={-300} y={-300} width={90} height={300} rx={30} fill="#7a3b12" {...OUT} />
      <rect x={-300} y={-190} width={560} height={130} rx={34} fill="#ffffff" {...OUT} />
      <path d="M-60 -190 h320 v130 h-320 Z" fill={TEAL} {...OUT} />
      <circle cx={60} cy={-125} r={30} fill={GOLD_LIGHT} {...OUT_THIN} />
      <circle cx={170} cy={-125} r={30} fill={PINK} {...OUT_THIN} />
      <rect x={-285} y={-252} width={190} height={82} rx={40} fill="#fff3d6" {...OUT} />
    </g>
    <ellipse cx={540} cy={FLOOR + 90} rx={430} ry={92} fill={RED} {...OUT} />
    <ellipse cx={540} cy={FLOOR + 90} rx={310} ry={60} fill={GOLD} {...OUT_THIN} />
    {/* cat poster */}
    <g transform="translate(500 420) rotate(-4)">
      <rect x={-120} y={-150} width={240} height={300} fill="#fff3d6" {...OUT} />
      <circle cx={0} cy={-30} r={78} fill={BLUE} {...OUT} />
      <polygon points="-70,-82 -96,-158 -18,-104" fill={BLUE} {...OUT} />
      <polygon points="70,-82 96,-158 18,-104" fill={BLUE} {...OUT} />
      <circle cx={0} cy={-8} r={26} fill={RED} {...OUT_THIN} />
      <text x={0} y={118} textAnchor="middle" fontFamily="'Arial Black',sans-serif" fontSize={44} fontWeight={900} fill={PURPLE_DEEP}>
        OGGY
      </text>
    </g>
  </g>
);

const KitchenBg: React.FC<{time: number}> = ({time}) => {
  const doorSwing = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(time * 1.6));
  return (
    <g>
      <WallpaperRoom wall="#ffb84d" patternId="wpDots" floorA="#bdeaff" floorB="#8fd8ff" />
      {/* cabinets */}
      <g transform="translate(300 420)">
        <rect x={-270} y={-190} width={540} height={300} rx={22} fill={TEAL} {...OUT} />
        <path d="M-90 -190 V110 M90 -190 V110" stroke={INK} strokeWidth={8} />
        <circle cx={-120} cy={-40} r={15} fill={GOLD_LIGHT} {...OUT_THIN} />
        <circle cx={60} cy={-40} r={15} fill={GOLD_LIGHT} {...OUT_THIN} />
        <circle cx={240} cy={-40} r={15} fill={GOLD_LIGHT} {...OUT_THIN} />
      </g>
      {/* clock */}
      <g transform="translate(700 330)">
        <circle r={92} fill="#ffffff" {...OUT} />
        <path d={`M0 0 L ${Math.sin(time * 0.9) * 58} ${-Math.cos(time * 0.9) * 58}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
        <path d={`M0 0 L ${Math.sin(time * 0.15) * 40} ${-Math.cos(time * 0.15) * 40}`} stroke={RED} strokeWidth={11} strokeLinecap="round" />
        <circle r={13} fill={RED} {...OUT_THIN} />
      </g>
      {/* counter */}
      <g transform={`translate(330 ${FLOOR - 30})`}>
        <rect x={-320} y={-330} width={640} height={330} fill="#ff7a1a" {...OUT} />
        <rect x={-345} y={-372} width={690} height={52} rx={20} fill="#fff3d6" {...OUT} />
        <path d="M-110 -330 V0 M110 -330 V0" stroke={INK} strokeWidth={8} />
        <circle cx={-150} cy={-170} r={15} fill={INK} />
        <circle cx={70} cy={-170} r={15} fill={INK} />
        <circle cx={290} cy={-170} r={15} fill={INK} />
        <Cheese x={-170} y={-420} s={0.85} rot={-6} />
        <g transform="translate(150 -430)">
          <path d="M-70 40 A 74 74 0 0 1 70 40 Z" fill={RED} {...OUT} />
          <circle cx={-30} cy={-6} r={17} fill={GOLD_LIGHT} {...OUT_THIN} />
          <circle cx={26} cy={-24} r={15} fill={GREEN} {...OUT_THIN} />
          <circle cx={2} cy={16} r={14} fill={PINK} {...OUT_THIN} />
        </g>
      </g>
      {/* fridge with swinging door */}
      <g transform={`translate(875 ${FLOOR - 30})`}>
        <rect x={-160} y={-820} width={320} height={820} rx={34} fill="#e8f6ff" {...OUT} />
        <rect x={-132} y={-792} width={264} height={764} rx={24} fill="#bdeaff" {...OUT_THIN} />
        <path d="M-132 -540 H132 M-132 -280 H132" stroke={INK} strokeWidth={7} />
        <Cheese x={-45} y={-620} s={0.72} />
        <g transform="translate(72 -470)">
          <rect x={-34} y={-78} width={68} height={130} rx={16} fill="#ffffff" {...OUT} />
          <rect x={-34} y={-78} width={68} height={42} fill={BLUE} {...OUT_THIN} />
        </g>
        <circle cx={-72} cy={-350} r={42} fill={RED} {...OUT} />
        <path d="M-72 -392 q10 -34 42 -36" fill="none" stroke="#1e9e3a" strokeWidth={10} strokeLinecap="round" />
        <circle cx={58} cy={-140} r={52} fill={PINK} {...OUT} />
        <circle cx={58} cy={-140} r={30} fill="#fff3d6" {...OUT_THIN} />
        <g transform={`translate(-160 0) scale(${doorSwing} 1)`}>
          <rect x={0} y={-820} width={320} height={820} rx={34} fill="#cfeeff" {...OUT} />
          <path d="M0 -560 H320" stroke={INK} strokeWidth={8} />
          <rect x={258} y={-500} width={30} height={190} rx={15} fill={INK} />
          <Star x={110} y={-690} r={46} rot={12} />
          <Heart x={105} y={-330} s={52} />
        </g>
      </g>
    </g>
  );
};

const ClassroomBg: React.FC<{time: number}> = ({time}) => (
  <g>
    <WallpaperRoom wall="#8ff2d2" patternId="wpDots" floorA="#ffd93d" floorB="#ffc61a" />
    {/* board */}
    <g transform="translate(540 560)">
      <rect x={-455} y={-320} width={910} height={560} rx={26} fill="#146b4a" {...OUT} />
      <rect x={-425} y={-290} width={850} height={500} rx={18} fill="#1a8a5f" />
      <text
        x={0}
        y={-110}
        textAnchor="middle"
        fontFamily="'Noto Sans Devanagari','Arial Black',sans-serif"
        fontSize={92}
        fontWeight={900}
        fill="#ffffff"
      >
        पलक झपकाओ!
      </text>
      <text x={0} y={36} textAnchor="middle" fontFamily="'Arial Black',sans-serif" fontSize={76} fontWeight={900} fill={GOLD_LIGHT}>
        1 + 1 = 2 ★
      </text>
      <Star x={-330} y={130} r={42} rot={time * 22} />
      <Heart x={335} y={125} s={46} />
      <path d="M-300 160 q60 -44 120 0 q60 44 120 0" fill="none" stroke="#ffffff" strokeWidth={9} strokeLinecap="round" />
    </g>
    {/* teacher desk */}
    <g transform={`translate(845 ${FLOOR - 30})`}>
      <rect x={-215} y={-300} width={430} height={300} fill="#b5651d" {...OUT} />
      <rect x={-240} y={-342} width={480} height={52} rx={18} fill="#d9822b" {...OUT} />
      <circle cx={-120} cy={-410} r={46} fill={RED} {...OUT} />
      <path d="M-120 -456 q12 -36 46 -38" fill="none" stroke="#1e9e3a" strokeWidth={11} strokeLinecap="round" />
      <rect x={40} y={-428} width={130} height={86} rx={10} fill={PURPLE} {...OUT} transform="rotate(-6 105 -385)" />
    </g>
    {/* student desks */}
    {[150, 420].map((x, i) => (
      <g key={x} transform={`translate(${x} ${FLOOR + 40})`}>
        <rect x={-130} y={-210} width={260} height={210} fill={i === 0 ? TEAL : PINK} {...OUT} />
        <rect x={-150} y={-248} width={300} height={46} rx={16} fill="#fff3d6" {...OUT} />
        <rect x={-70} y={-316} width={110} height={70} rx={9} fill={i === 0 ? GOLD : BLUE} {...OUT} transform={`rotate(${i === 0 ? 5 : -7} -15 -280)`} />
      </g>
    ))}
    <Bunting y={110} time={time} />
  </g>
);

const BasketballBg: React.FC<{time: number}> = ({time}) => {
  const ballY = FLOOR - 60 - Math.abs(Math.sin(time * 2.6)) * 330;
  return (
    <g>
      <rect x={-260} y={-260} width={1600} height={1820} fill="#1b2a6b" />
      {Array.from({length: 26}, (_, i) => (
        <Star
          key={i}
          x={prand(i + 3) * 1240 - 80}
          y={prand(i + 40) * 780 + 40}
          r={13 + prand(i + 80) * 17}
          rot={time * (10 + i)}
          opacity={0.55 + 0.45 * Math.sin(time * 3 + i * 1.7)}
        />
      ))}
      <path d="M905 150 A 105 105 0 1 0 905 360 A 84 84 0 1 1 905 150 Z" fill={GOLD_LIGHT} {...OUT} />
      {/* floodlights */}
      {[130, 950].map((x) => (
        <g key={x}>
          <polygon points={`${x - 60},430 ${x + 60},430 ${x + 330},${FLOOR} ${x - 330},${FLOOR}`} fill="#fff7ae" opacity={0.22} />
          <rect x={x - 16} y={430} width={32} height={FLOOR - 430} fill="#39406e" {...OUT_THIN} />
          <rect x={x - 92} y={330} width={184} height={104} rx={20} fill="#39406e" {...OUT} />
          {[-52, 0, 52].map((dx) => (
            <circle key={dx} cx={x + dx} cy={382} r={27} fill="#fff7ae" {...OUT_THIN} />
          ))}
        </g>
      ))}
      {/* hoop */}
      <g transform="translate(540 620)">
        <rect x={-16} y={-330} width={32} height={560} fill="#39406e" {...OUT_THIN} />
        <rect x={-190} y={-300} width={380} height={250} rx={22} fill="#ffffff" {...OUT} />
        <rect x={-92} y={-190} width={184} height={140} fill="none" stroke={RED} strokeWidth={13} />
        <ellipse cx={0} cy={-38} rx={104} ry={26} fill="none" stroke="#ff7a1a" strokeWidth={17} />
        <path d="M-96 -30 L-52 112 M-48 -16 L-24 118 M0 -12 V122 M48 -16 L24 118 M96 -30 L52 112 M-70 44 H70 M-58 84 H58" stroke="#ffffff" strokeWidth={8} fill="none" />
      </g>
      {/* court */}
      <polygon points={`-260,${FLOOR - 90} 1340,${FLOOR - 90} 1600,2180 -520,2180`} fill="#ff9f1a" {...OUT} />
      <ellipse cx={540} cy={FLOOR + 210} rx={300} ry={88} fill="none" stroke="#ffffff" strokeWidth={13} />
      <path d={`M540 ${FLOOR - 90} V2180`} stroke="#ffffff" strokeWidth={11} />
      <g transform={`translate(215 ${ballY}) rotate(${time * 160})`}>
        <circle r={72} fill="#ff7a1a" {...OUT} />
        <path d="M-72 0 H72 M0 -72 V72 M-52 -52 Q0 0 -52 52 M52 -52 Q0 0 52 52" stroke={INK} strokeWidth={7} fill="none" />
      </g>
    </g>
  );
};

const ParkBg: React.FC<{time: number}> = ({time}) => (
  <g>
    <rect x={-260} y={-260} width={1600} height={1820} fill="#6fe3ff" />
    <Rainbow cx={540} cy={1120} r={640} />
    <Sun x={150} y={270} r={100} time={time} />
    <Cloud x={700 + Math.sin(time * 0.22) * 34} y={280} s={1} />
    <Cloud x={330 + Math.cos(time * 0.18) * 28} y={500} s={0.68} fill="#ffe3f2" />
    <polygon points={`-260,1180 1340,1180 1600,2180 -520,2180`} fill="#54dd6a" {...OUT} />
    <polygon points={`390,${FLOOR + 30} 690,${FLOOR + 30} 900,2180 180,2180`} fill="#ffe3a3" {...OUT} />
    <Tree x={130} y={FLOOR - 60} s={1.12} />
    <Tree x={965} y={FLOOR - 60} s={1.24} />
    {/* bench */}
    <g transform={`translate(855 ${FLOOR + 30})`}>
      <rect x={-190} y={-250} width={380} height={44} rx={20} fill="#b5651d" {...OUT} />
      <rect x={-190} y={-172} width={380} height={44} rx={20} fill="#b5651d" {...OUT} />
      <rect x={-205} y={-96} width={410} height={46} rx={20} fill="#d9822b" {...OUT} />
      <path d="M-160 -50 V70 M160 -50 V70" stroke={INK} strokeWidth={20} strokeLinecap="round" />
    </g>
    <Balloon x={255} y={820} color={PURPLE} time={time} phase={1.2} />
    <Balloon x={845} y={760} color={RED} time={time} phase={3.4} />
    {[
      [80, PINK], [240, GOLD], [430, RED], [660, PURPLE], [1010, TEAL],
    ].map(([x, c], i) => (
      <Flower key={i} x={x as number} y={FLOOR + 130 + (i % 2) * 70} color={c as string} s={0.95} />
    ))}
    <Cheese x={180} y={FLOOR + 190} s={0.9} rot={7} />
  </g>
);

const RooftopBg: React.FC<{time: number}> = ({time}) => (
  <g>
    <rect x={-260} y={-260} width={1600} height={1820} fill="#3a2a8f" />
    {Array.from({length: 22}, (_, i) => (
      <Star key={i} x={prand(i + 11) * 1240 - 80} y={prand(i + 51) * 640 + 30} r={12 + prand(i + 91) * 16} rot={time * 12} opacity={0.8} />
    ))}
    <path d="M150 130 A 92 92 0 1 0 150 314 A 73 73 0 1 1 150 130 Z" fill={GOLD_LIGHT} {...OUT} />
    {/* skyline */}
    {[
      [-60, 760, 250, '#241a5e'], [210, 640, 220, '#2e2070'], [450, 820, 260, '#241a5e'],
      [730, 680, 230, '#2e2070'], [975, 780, 240, '#241a5e'],
    ].map(([x, h, w, c], i) => (
      <g key={i}>
        <rect x={x as number} y={FLOOR - 140 - (h as number)} width={w as number} height={h as number} fill={c as string} {...OUT} />
        {Array.from({length: 12}, (_, j) => (
          <rect
            key={j}
            x={(x as number) + 28 + (j % 3) * ((w as number) / 3.4)}
            y={FLOOR - 90 - (h as number) + Math.floor(j / 3) * 150}
            width={42}
            height={58}
            fill={(j + i) % 3 === 0 ? '#39406e' : GOLD_LIGHT}
            opacity={0.95}
          />
        ))}
      </g>
    ))}
    {/* water tank */}
    <g transform={`translate(905 ${FLOOR - 140})`}>
      <path d="M-110 0 L-70 -300 M110 0 L70 -300 M-92 -150 H92" stroke={INK} strokeWidth={17} strokeLinecap="round" />
      <rect x={-140} y={-520} width={280} height={230} rx={36} fill="#ff7a1a" {...OUT} />
      <polygon points="-155,-520 0,-640 155,-520" fill={RED} {...OUT} />
      <path d="M-140 -445 H140 M-140 -370 H140" stroke={INK} strokeWidth={7} opacity={0.4} />
    </g>
    {/* string lights */}
    <path d="M-30 300 Q 540 470 1110 300" fill="none" stroke={INK} strokeWidth={6} />
    {Array.from({length: 13}, (_, i) => {
      const t = (i + 0.5) / 13;
      const x = lerp(-30, 1110, t);
      const y = 300 + Math.sin(t * Math.PI) * 128;
      const colors = [GOLD_LIGHT, PINK, TEAL, RED];
      return <circle key={i} cx={x} cy={y + 26} r={21} fill={colors[i % 4]} opacity={0.75 + 0.25 * Math.sin(time * 5 + i * 2)} {...OUT_THIN} />;
    })}
    <rect x={-260} y={FLOOR - 140} width={1600} height={760} fill="#6b5cff" {...OUT} />
    <rect x={-260} y={FLOOR - 140} width={1600} height={74} fill="#8f7dff" {...OUT} />
    {Array.from({length: 8}, (_, i) => (
      <rect key={i} x={-180 + i * 190} y={FLOOR - 128} width={92} height={50} fill="#a794ff" {...OUT_THIN} />
    ))}
    <path d={`M-260 ${FLOOR + 190} H1340 M-260 ${FLOOR + 400} H1340`} stroke={INK} strokeWidth={6} opacity={0.3} />
  </g>
);

const CinemaBg: React.FC<{time: number}> = ({time}) => (
  <g>
    <rect x={-260} y={-260} width={1600} height={1820} fill="#2a1160" />
    <rect x={-260} y={-260} width={1600} height={1820} fill="url(#wpStars)" opacity={0.5} />
    {/* marquee */}
    <g transform="translate(540 300)">
      <rect x={-430} y={-150} width={860} height={230} rx={44} fill={RED} {...OUT} />
      {Array.from({length: 12}, (_, i) => (
        <circle
          key={i}
          cx={-385 + i * 70}
          cy={-118}
          r={19}
          fill={(i + Math.floor(time * 3)) % 2 === 0 ? GOLD_LIGHT : '#fff7ae'}
          {...OUT_THIN}
        />
      ))}
      <text x={0} y={28} textAnchor="middle" fontFamily="'Noto Sans Devanagari','Arial Black',sans-serif" fontSize={104} fontWeight={900} fill="#ffffff" stroke={INK} strokeWidth={3}>
        सिनेमा
      </text>
    </g>
    {/* screen + curtains */}
    <g transform="translate(540 900)">
      <rect x={-420} y={-330} width={840} height={600} rx={30} fill="#ffffff" {...OUT} />
      <rect x={-420} y={-330} width={840} height={600} rx={30} fill="#bdeaff" opacity={0.65} />
      <Rainbow cx={0} cy={230} r={330} />
      <Sun x={255} y={-180} r={72} time={time} />
      <Cloud x={-220} y={-170} s={0.72} />
      <path d="M-420 -330 h120 q-44 300 0 600 h-120 Z" fill="#c2182e" {...OUT} />
      <path d="M420 -330 h-120 q44 300 0 600 h120 Z" fill="#c2182e" {...OUT} />
      <path d="M-420 -330 h840 v64 h-840 Z" fill="#e8323e" {...OUT} />
    </g>
    <rect x={-260} y={FLOOR - 60} width={1600} height={680} fill="#3d1a78" {...OUT} />
    {/* popcorn */}
    <g transform={`translate(150 ${FLOOR + 90})`}>
      <polygon points="-78,-40 78,-40 56,190 -56,190" fill="#ffffff" {...OUT} />
      <polygon points="-78,-40 -26,-40 -34,190 -56,190" fill={RED} />
      <polygon points="26,-40 78,-40 56,190 34,190" fill={RED} />
      {[-52, -16, 22, 54].map((x, i) => (
        <circle key={i} cx={x} cy={-66 - (i % 2) * 26} r={36} fill="#fff3d6" {...OUT} />
      ))}
    </g>
    <Cheese x={950} y={FLOOR + 210} s={0.85} rot={-8} />
  </g>
);

const Background: React.FC<{location: string; time: number}> = ({location, time}) => {
  switch (location) {
    case 'bedroom':
      return <BedroomBg time={time} />;
    case 'kitchen':
      return <KitchenBg time={time} />;
    case 'classroom':
      return <ClassroomBg time={time} />;
    case 'basketball':
      return <BasketballBg time={time} />;
    case 'park':
      return <ParkBg time={time} />;
    case 'rooftop':
      return <RooftopBg time={time} />;
    case 'cinema':
      return <CinemaBg time={time} />;
    case 'street':
    default:
      return <StreetBg time={time} />;
  }
};

// ---------------------------------------------------------------------------
// Warped shadow gag: dark-blue cat silhouette that stretches and skews
// comically, independent of the hero (classic cartoon shadow play).
// ---------------------------------------------------------------------------

const WarpedShadow: React.FC<{x: number; floorY: number; time: number; strength: number; facing: number}> = ({
  x, floorY, time, strength, facing,
}) => {
  const stretch = 1 + strength * (0.55 + 0.5 * Math.sin(time * 2.3));
  const skew = strength * 26 * Math.sin(time * 1.7 + 1.2) * facing;
  const squash = 1 - strength * 0.28 * (0.5 + 0.5 * Math.cos(time * 3.1));
  return (
    <g
      transform={`translate(${x + 130 * facing} ${floorY + 26}) skewX(${skew}) scale(${stretch * facing} ${squash})`}
      fill={BLUE_DEEP}
      opacity={0.42}
    >
      {/* flattened silhouette: body, head, ears, tail, waving arm */}
      <ellipse cx={0} cy={-16} rx={215} ry={52} />
      <ellipse cx={150} cy={-58} rx={108} ry={66} />
      <polygon points="88,-104 66,-196 140,-128" />
      <polygon points="196,-112 228,-198 238,-104" />
      <path d="M-205 -30 Q -330 -120 -300 -215 Q -262 -120 -168 -66 Z" />
      <path d={`M120 -92 Q 235 ${-190 - 60 * Math.sin(time * 4.2)} 300 ${-150 - 80 * Math.sin(time * 4.2)} L 322 -112 Q 240 -120 168 -52 Z`} />
      <ellipse cx={-95} cy={22} rx={86} ry={26} />
      <ellipse cx={95} cy={26} rx={86} ry={26} />
    </g>
  );
};

// ---------------------------------------------------------------------------
// Blue cat hero (~850px tall, origin at feet centre)
// ---------------------------------------------------------------------------

interface Pose {
  bounceY: number;
  lean: number;
  armL: number; // degrees, 0 = down
  armR: number;
  legSwing: number; // degrees
  squashX: number;
  squashY: number;
  headTilt: number;
  facing: number;
}

const Glove: React.FC<{x: number; y: number; s?: number}> = ({x, y, s = 1}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill="#ffffff" {...OUT}>
    <circle cx={0} cy={0} r={46} />
    <circle cx={-38} cy={-30} r={24} />
    <circle cx={-4} cy={-46} r={25} />
    <circle cx={32} cy={-34} r={24} />
    <circle cx={46} cy={8} r={22} />
  </g>
);

const BandagedFoot: React.FC<{x: number; y: number; flip?: number}> = ({x, y, flip = 1}) => (
  <g transform={`translate(${x} ${y}) scale(${flip} 1)`}>
    <ellipse cx={26} cy={0} rx={92} ry={42} fill={CREAM} {...OUT} />
    <path d="M-34 -34 Q -6 0 -34 34 M6 -40 Q 34 0 6 40 M46 -36 Q 72 0 46 36" fill="none" stroke="#d9b98a" strokeWidth={11} />
    <path d="M-34 -34 Q -6 0 -34 34 M6 -40 Q 34 0 6 40 M46 -36 Q 72 0 46 36" fill="none" stroke={INK} strokeWidth={3} opacity={0.35} />
  </g>
);

const CatFace: React.FC<{expression: string; time: number; lookX: number; blink: boolean}> = ({
  expression, time, lookX, blink,
}) => {
  const scared = expression === 'scared';
  const dizzy = expression === 'dizzy';
  const sleeping = expression === 'sleeping';
  const happy = expression === 'happy';
  const determined = expression === 'determined';
  const pupilY = scared ? -8 : 4;
  return (
    <g>
      {/* eyes */}
      {sleeping || blink ? (
        <g fill="none" {...OUT}>
          <path d="M-128 -668 Q -82 -632 -36 -668" />
          <path d="M36 -668 Q 82 -632 128 -668" />
        </g>
      ) : dizzy ? (
        <g fill="none" stroke={INK} strokeWidth={10} strokeLinecap="round">
          {[-82, 82].map((cx) => (
            <path
              key={cx}
              d={`M ${cx} -668 m -34 0 a34 34 0 1 1 34 34 a24 24 0 1 0 -24 -24 a14 14 0 1 1 14 14`}
              transform={`rotate(${(time * 260) % 360} ${cx} -668)`}
            />
          ))}
        </g>
      ) : (
        <g>
          <ellipse cx={-82} cy={-668} rx={56} ry={scared ? 78 : 68} fill="#ffffff" {...OUT} />
          <ellipse cx={82} cy={-668} rx={56} ry={scared ? 78 : 68} fill="#ffffff" {...OUT} />
          <circle cx={-82 + lookX * 22} cy={-668 + pupilY} r={scared ? 17 : 23} fill={INK} />
          <circle cx={82 + lookX * 22} cy={-668 + pupilY} r={scared ? 17 : 23} fill={INK} />
          <circle cx={-90 + lookX * 22} cy={-678 + pupilY} r={8} fill="#ffffff" />
          <circle cx={74 + lookX * 22} cy={-678 + pupilY} r={8} fill="#ffffff" />
        </g>
      )}
      {/* brows */}
      {determined ? (
        <g stroke={INK} strokeWidth={15} strokeLinecap="round">
          <path d="M-140 -756 L-34 -722" />
          <path d="M140 -756 L34 -722" />
        </g>
      ) : scared ? (
        <g fill="none" stroke={INK} strokeWidth={13} strokeLinecap="round">
          <path d="M-138 -762 Q -82 -796 -30 -766" />
          <path d="M30 -766 Q 82 -796 138 -762" />
        </g>
      ) : null}
      {/* muzzle + huge red nose */}
      <ellipse cx={0} cy={-566} rx={128} ry={82} fill={CREAM} {...OUT} />
      <ellipse cx={0} cy={-612} rx={64} ry={52} fill={RED} {...OUT} />
      <ellipse cx={-24} cy={-634} rx={22} ry={14} fill="#ffffff" opacity={0.85} transform="rotate(-24 -24 -634)" />
      {/* mouth */}
      {scared ? (
        <ellipse cx={0} cy={-512} rx={36} ry={48} fill="#7a1020" {...OUT} />
      ) : sleeping ? (
        <ellipse cx={0} cy={-520} rx={20} ry={26} fill="#7a1020" {...OUT_THIN} />
      ) : dizzy ? (
        <path d="M-62 -516 q31 -30 62 0 q31 30 62 0" fill="none" {...OUT} />
      ) : (
        <g>
          <path
            d={happy ? 'M-104 -548 Q 0 -430 104 -548 Q 0 -492 -104 -548 Z' : 'M-88 -544 Q 0 -452 88 -544 Q 0 -500 -88 -544 Z'}
            fill="#7a1020"
            {...OUT}
          />
          <path d="M-88 -544 Q 0 -496 88 -544 L 74 -512 Q 0 -472 -74 -512 Z" fill="#ffffff" {...OUT_THIN} />
          <path d="M-44 -506 h2 M0 -498 h2 M44 -506 h2" stroke={INK} strokeWidth={5} />
          <ellipse cx={0} cy={-478} rx={40} ry={20} fill="#ff7d9c" {...OUT_THIN} />
        </g>
      )}
      {/* blush + whiskers */}
      <circle cx={-168} cy={-578} r={34} fill={PINK} opacity={0.8} />
      <circle cx={168} cy={-578} r={34} fill={PINK} opacity={0.8} />
      <g stroke={INK} strokeWidth={7} strokeLinecap="round">
        <path d="M-118 -596 L-238 -624" />
        <path d="M-124 -566 L-244 -562" />
        <path d="M-118 -536 L-230 -498" />
        <path d="M118 -596 L238 -624" />
        <path d="M124 -566 L244 -562" />
        <path d="M118 -536 L230 -498" />
      </g>
    </g>
  );
};

const BlueCat: React.FC<{
  x: number;
  floorY: number;
  scale: number;
  pose: Pose;
  expression: string;
  time: number;
  blink: boolean;
  spin: number;
  popScale: number;
}> = ({x, floorY, scale, pose, expression, time, blink, spin, popScale}) => {
  const tailWave = Math.sin(time * 3.4) * 46;
  const earDroop = expression === 'scared' ? 26 : 0;
  const lookX = Math.sin(time * 0.9) * 0.7 + pose.facing * 0.3;
  return (
    <g
      transform={`translate(${x} ${floorY + pose.bounceY}) rotate(${spin}) scale(${scale * popScale * pose.squashX * pose.facing} ${scale * popScale * pose.squashY}) rotate(${pose.lean})`}
    >
      {/* tail */}
      <path
        d={`M-118 -215 Q -300 ${-300 + tailWave} -268 ${-520 + tailWave}`}
        fill="none"
        stroke={INK}
        strokeWidth={70}
        strokeLinecap="round"
      />
      <path
        d={`M-118 -215 Q -300 ${-300 + tailWave} -268 ${-520 + tailWave}`}
        fill="none"
        stroke={BLUE}
        strokeWidth={52}
        strokeLinecap="round"
      />
      <circle cx={-268} cy={-520 + tailWave} r={40} fill={CREAM} {...OUT} />
      {/* legs + bandaged feet */}
      <g transform={`rotate(${pose.legSwing} -62 -190)`}>
        <rect x={-102} y={-205} width={80} height={168} rx={38} fill={BLUE} {...OUT} />
        <BandagedFoot x={-62} y={-34} />
      </g>
      <g transform={`rotate(${-pose.legSwing} 62 -190)`}>
        <rect x={22} y={-205} width={80} height={168} rx={38} fill={BLUE_DARK} {...OUT} />
        <BandagedFoot x={62} y={-34} />
      </g>
      {/* body */}
      <ellipse cx={0} cy={-330} rx={172} ry={196} fill={BLUE} {...OUT} />
      <ellipse cx={0} cy={-292} rx={112} ry={142} fill={CREAM} {...OUT} />
      {/* arms + white gloves */}
      <g transform={`rotate(${pose.armL} -148 -452)`}>
        <rect x={-188} y={-470} width={78} height={212} rx={38} fill={BLUE} {...OUT} />
        <Glove x={-149} y={-238} />
      </g>
      <g transform={`rotate(${pose.armR} 148 -452)`}>
        <rect x={110} y={-470} width={78} height={212} rx={38} fill={BLUE} {...OUT} />
        <Glove x={149} y={-238} />
      </g>
      {/* head */}
      <g transform={`rotate(${pose.headTilt} 0 -640)`}>
        <polygon points="-150,-742 -196,-922 -34,-806" fill={BLUE} {...OUT} transform={`rotate(${-earDroop} -120 -790)`} />
        <polygon points="150,-742 196,-922 34,-806" fill={BLUE} {...OUT} transform={`rotate(${earDroop} 120 -790)`} />
        <polygon points="-138,-770 -164,-872 -62,-800" fill={PINK} {...OUT_THIN} transform={`rotate(${-earDroop} -120 -790)`} />
        <polygon points="138,-770 164,-872 62,-800" fill={PINK} {...OUT_THIN} transform={`rotate(${earDroop} 120 -790)`} />
        <ellipse cx={0} cy={-648} rx={208} ry={188} fill={BLUE} {...OUT} />
        {/* cheek tufts + forehead stripes */}
        <polygon points="-204,-610 -262,-566 -198,-528" fill={BLUE} {...OUT} />
        <polygon points="204,-610 262,-566 198,-528" fill={BLUE} {...OUT} />
        <path d="M-52 -822 v44 M0 -834 v50 M52 -822 v44" stroke={BLUE_DEEP} strokeWidth={15} strokeLinecap="round" />
        <CatFace expression={expression} time={time} lookX={lookX} blink={blink} />
      </g>
      {expression === 'sleeping' ? (
        <g fontFamily="'Arial Black',sans-serif" fontWeight={900} fill={PURPLE_DEEP}>
          {[0, 1, 2].map((i) => {
            const t = (time * 0.55 + i / 3) % 1;
            return (
              <text key={i} x={215 + t * 90} y={-760 - t * 190} fontSize={54 + t * 58} opacity={1 - t}>
                Z
              </text>
            );
          })}
        </g>
      ) : null}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Flat cockroaches + teacup
// ---------------------------------------------------------------------------

const ROACH_COLORS = [
  {body: '#b5651d', belly: '#e8a34d', wing: '#ffd9a0'},
  {body: '#7b4de8', belly: '#b79cff', wing: '#d9ccff'},
  {body: '#5d6b7a', belly: '#a7b6c4', wing: '#d7e6f2'},
];

const Cockroach: React.FC<{
  x: number;
  floorY: number;
  scale: number;
  idx: number;
  time: number;
  facing: number;
  bounce: number;
  spin: number;
  duck: number; // 0..1 squash down
  wave: boolean;
}> = ({x, floorY, scale, idx, time, facing, bounce, spin, duck, wave}) => {
  const c = ROACH_COLORS[idx % 3];
  const scuttle = Math.sin(time * 17 + idx * 2.4) * 17;
  const antenna = Math.sin(time * 6.5 + idx * 2.1) * 15;
  const sy = scale * (1 - duck * 0.48);
  return (
    <g transform={`translate(${x} ${floorY + bounce}) rotate(${spin}) scale(${scale * facing * (1 + duck * 0.22)} ${sy})`}>
      {/* legs */}
      <g stroke={INK} strokeWidth={13} strokeLinecap="round">
        {[-64, 0, 64].map((lx, i) => (
          <path key={lx} d={`M${lx} -52 L ${lx - 42 + (i % 2 === 0 ? scuttle : -scuttle)} 4`} />
        ))}
        {[-64, 0, 64].map((lx, i) => (
          <path key={`r${lx}`} d={`M${lx} -52 L ${lx + 42 + (i % 2 === 0 ? -scuttle : scuttle)} 4`} />
        ))}
      </g>
      {/* wings */}
      <ellipse cx={-88} cy={-168} rx={52} ry={104} fill={c.wing} opacity={0.75} {...OUT_THIN} transform="rotate(24 -88 -168)" />
      <ellipse cx={88} cy={-168} rx={52} ry={104} fill={c.wing} opacity={0.75} {...OUT_THIN} transform="rotate(-24 88 -168)" />
      {/* body */}
      <ellipse cx={0} cy={-128} rx={104} ry={128} fill={c.body} {...OUT} />
      <ellipse cx={0} cy={-96} rx={66} ry={84} fill={c.belly} {...OUT} />
      <path d="M-62 -128 H62 M-66 -88 H66 M-56 -48 H56" stroke={INK} strokeWidth={6} opacity={0.4} />
      {/* arms */}
      <path d="M-92 -168 Q -152 -140 -158 -84" fill="none" stroke={INK} strokeWidth={15} strokeLinecap="round" />
      {wave ? (
        <g transform={`rotate(${Math.sin(time * 9 + idx) * 34} 92 -168)`}>
          <path d="M92 -168 Q 158 -216 166 -282" fill="none" stroke={INK} strokeWidth={15} strokeLinecap="round" />
          <circle cx={168} cy={-290} r={24} fill={c.body} {...OUT_THIN} />
        </g>
      ) : (
        <path d="M92 -168 Q 152 -140 158 -84" fill="none" stroke={INK} strokeWidth={15} strokeLinecap="round" />
      )}
      {/* head */}
      <circle cx={0} cy={-288} r={88} fill={c.body} {...OUT} />
      <path d={`M-34 -362 Q ${-96 + antenna} -470 ${-128 + antenna * 1.6} -512`} fill="none" stroke={INK} strokeWidth={11} strokeLinecap="round" />
      <path d={`M34 -362 Q ${96 - antenna} -470 ${128 - antenna * 1.6} -512`} fill="none" stroke={INK} strokeWidth={11} strokeLinecap="round" />
      <circle cx={-128 + antenna * 1.6} cy={-516} r={17} fill={GOLD_LIGHT} {...OUT_THIN} />
      <circle cx={128 - antenna * 1.6} cy={-516} r={17} fill={GOLD_LIGHT} {...OUT_THIN} />
      <ellipse cx={-36} cy={-300} rx={31} ry={40} fill="#ffffff" {...OUT_THIN} />
      <ellipse cx={36} cy={-300} rx={31} ry={40} fill="#ffffff" {...OUT_THIN} />
      <circle cx={-30} cy={-292} r={13} fill={INK} />
      <circle cx={42} cy={-292} r={13} fill={INK} />
      <circle cx={-35} cy={-298} r={5} fill="#ffffff" />
      <circle cx={37} cy={-298} r={5} fill="#ffffff" />
      <path d="M-46 -238 Q 0 -196 46 -238 Q 0 -218 -46 -238 Z" fill="#ffffff" {...OUT_THIN} />
      <circle cx={-66} cy={-252} r={19} fill={PINK} opacity={0.85} />
      <circle cx={66} cy={-252} r={19} fill={PINK} opacity={0.85} />
    </g>
  );
};

const Teacup: React.FC<{x: number; floorY: number; time: number; children: React.ReactNode}> = ({
  x, floorY, time, children,
}) => {
  const bob = Math.sin(time * 2.6) * 13;
  const tilt = Math.sin(time * 2.1) * 5;
  return (
    <g transform={`translate(${x} ${floorY + bob}) rotate(${tilt})`}>
      {children}
      <path d="M-168 -150 h336 q-14 168 -120 196 h-96 q-106 -28 -120 -196 Z" fill={TEAL} {...OUT} />
      <ellipse cx={0} cy={-150} rx={168} ry={34} fill="#8a4b16" {...OUT} />
      <ellipse cx={0} cy={-156} rx={140} ry={24} fill="#b5651d" />
      <path d="M168 -118 q104 8 88 82 q-14 66 -104 52" fill="none" stroke={TEAL} strokeWidth={34} />
      <path d="M168 -118 q104 8 88 82 q-14 66 -104 52" fill="none" stroke={INK} strokeWidth={5} opacity={0.35} />
      <circle cx={-84} cy={-52} r={26} fill={PINK} {...OUT_THIN} />
      <circle cx={26} cy={-16} r={26} fill={GOLD_LIGHT} {...OUT_THIN} />
      <circle cx={96} cy={-70} r={20} fill="#ffffff" {...OUT_THIN} />
      <ellipse cx={0} cy={62} rx={150} ry={26} fill={PINK} {...OUT} />
      <path
        d={`M-60 -212 q${22 * Math.sin(time * 3.2)} -52 0 -96 M44 -212 q${22 * Math.cos(time * 2.8)} -52 0 -96`}
        fill="none"
        stroke="#ffffff"
        strokeWidth={13}
        strokeLinecap="round"
        opacity={0.85}
      />
    </g>
  );
};

// ---------------------------------------------------------------------------
// Flat partner characters + crowd
// ---------------------------------------------------------------------------

const PARTNER_STYLE: Record<string, {body: string; hair: string; skin: string}> = {
  mom: {body: '#ff5d8f', hair: '#5a2d0c', skin: '#ffd9b3'},
  ben: {body: '#37c94e', hair: '#2b2b3d', skin: '#ffd9b3'},
  teacher: {body: '#5b2ee5', hair: '#2b2b3d', skin: '#f2c79b'},
  bully: {body: '#f0303c', hair: '#191932', skin: '#ffd9b3'},
  girl: {body: '#ffc61a', hair: '#8a4b16', skin: '#ffe3c2'},
};

const Partner: React.FC<{
  x: number;
  floorY: number;
  variant: string;
  action: string;
  expression: string;
  time: number;
  facing: number;
}> = ({x, floorY, variant, action, expression, time, facing}) => {
  const st = PARTNER_STYLE[variant] ?? PARTNER_STYLE.ben;
  const bounce = action === 'cheer' || action === 'laugh'
    ? -Math.abs(Math.sin(time * 6.4)) * 54
    : Math.sin(time * 2.4) * 9;
  const shake = action === 'laugh' ? Math.sin(time * 17) * 5 : 0;
  const armL = action === 'cheer' ? 158 : action === 'shock' ? 128 : action === 'hold' ? 72 : 14;
  const armR = action === 'cheer'
    ? -158
    : action === 'shock'
      ? -128
      : action === 'point'
        ? -96
        : action === 'hold'
          ? -72
          : action === 'wave'
            ? -152 + Math.sin(time * 9) * 26
            : -14;
  const scared = expression === 'scared';
  const dizzy = expression === 'dizzy';
  return (
    <g transform={`translate(${x} ${floorY + bounce}) scale(${facing} 1) rotate(${shake})`}>
      <g transform={`rotate(${Math.sin(time * 2.4) * 4} -46 -150)`}>
        <rect x={-82} y={-168} width={72} height={150} rx={34} fill="#2b3a8f" {...OUT} />
        <ellipse cx={-30} cy={-18} rx={66} ry={32} fill={INK} {...OUT} />
      </g>
      <g transform={`rotate(${-Math.sin(time * 2.4) * 4} 46 -150)`}>
        <rect x={10} y={-168} width={72} height={150} rx={34} fill="#2b3a8f" {...OUT} />
        <ellipse cx={62} cy={-18} rx={66} ry={32} fill={INK} {...OUT} />
      </g>
      <path d="M-128 -452 Q 0 -512 128 -452 L 108 -150 Q 0 -112 -108 -150 Z" fill={st.body} {...OUT} />
      <g transform={`rotate(${armL} -116 -428)`}>
        <rect x={-150} y={-446} width={66} height={196} rx={32} fill={st.body} {...OUT} />
        <circle cx={-117} cy={-232} r={38} fill={st.skin} {...OUT} />
      </g>
      <g transform={`rotate(${armR} 116 -428)`}>
        <rect x={84} y={-446} width={66} height={196} rx={32} fill={st.body} {...OUT} />
        <circle cx={117} cy={-232} r={38} fill={st.skin} {...OUT} />
      </g>
      {variant === 'bully' ? (
        <path d="M-72 -470 Q 0 -388 72 -470" fill="none" stroke={GOLD} strokeWidth={20} />
      ) : null}
      {variant === 'teacher' ? (
        <polygon points="-24,-486 24,-486 12,-356 -12,-356" fill={RED} {...OUT_THIN} />
      ) : null}
      <circle cx={0} cy={-592} r={132} fill={st.skin} {...OUT} />
      <path d="M-132 -618 A 132 132 0 0 1 132 -618 L 132 -668 A 132 132 0 0 0 -132 -668 Z" fill={st.hair} {...OUT} />
      {variant === 'mom' || variant === 'girl' ? (
        <g transform="translate(96 -706)">
          <polygon points="0,0 -74,-42 -70,42" fill={RED} {...OUT} />
          <polygon points="0,0 74,-42 70,42" fill={RED} {...OUT} />
          <circle r={24} fill={GOLD_LIGHT} {...OUT_THIN} />
        </g>
      ) : null}
      {variant === 'ben' ? (
        <path d="M-132 -646 h264 l-18 -64 h-228 Z" fill={RED} {...OUT} />
      ) : null}
      {dizzy ? (
        <g fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round">
          {[-50, 50].map((cx) => (
            <path key={cx} d={`M ${cx} -596 m -26 0 a26 26 0 1 1 26 26 a17 17 0 1 0 -17 -17`} transform={`rotate(${(time * 260) % 360} ${cx} -596)`} />
          ))}
        </g>
      ) : variant === 'bully' ? (
        <g>
          <rect x={-108} y={-632} width={92} height={58} rx={26} fill={INK} {...OUT_THIN} />
          <rect x={16} y={-632} width={92} height={58} rx={26} fill={INK} {...OUT_THIN} />
          <path d="M-16 -606 H16" stroke={INK} strokeWidth={11} />
          <path d="M-92 -620 l34 30 M32 -620 l34 30" stroke="#ffffff" strokeWidth={9} strokeLinecap="round" opacity={0.8} />
        </g>
      ) : (
        <g>
          <ellipse cx={-50} cy={-596} rx={34} ry={scared ? 48 : 42} fill="#ffffff" {...OUT_THIN} />
          <ellipse cx={50} cy={-596} rx={34} ry={scared ? 48 : 42} fill="#ffffff" {...OUT_THIN} />
          <circle cx={-50} cy={-590} r={14} fill={INK} />
          <circle cx={50} cy={-590} r={14} fill={INK} />
          {variant === 'teacher' || variant === 'ben' ? (
            <g fill="none" stroke={INK} strokeWidth={8}>
              <circle cx={-50} cy={-596} r={52} />
              <circle cx={50} cy={-596} r={52} />
              <path d="M2 -596 h-4 M-102 -596 h-26 M102 -596 h26" />
            </g>
          ) : null}
        </g>
      )}
      {scared ? (
        <ellipse cx={0} cy={-500} rx={27} ry={38} fill="#7a1020" {...OUT_THIN} />
      ) : (
        <path d="M-56 -522 Q 0 -462 56 -522 Q 0 -490 -56 -522 Z" fill="#7a1020" {...OUT_THIN} />
      )}
      <circle cx={-96} cy={-528} r={25} fill={PINK} opacity={0.85} />
      <circle cx={96} cy={-528} r={25} fill={PINK} opacity={0.85} />
    </g>
  );
};

const CrowdRow: React.FC<{floorY: number; time: number}> = ({floorY, time}) => {
  const colors = [RED, TEAL, GOLD, PINK, PURPLE, GREEN];
  const skins = ['#ffd9b3', '#f2c79b', '#ffe3c2', '#e8b07d', '#ffd9b3', '#f2c79b'];
  return (
    <g>
      {colors.map((c, i) => {
        const x = 108 + i * 173;
        const bounce = -Math.abs(Math.sin(time * 5.2 + i * 1.15)) * 42;
        const armWave = Math.sin(time * 7 + i * 1.6) * 30;
        return (
          <g key={i} transform={`translate(${x} ${floorY + bounce}) scale(0.62)`}>
            <rect x={-86} y={-330} width={172} height={300} rx={64} fill={c} {...OUT} />
            <g transform={`rotate(${150 + armWave} -80 -300)`}>
              <rect x={-112} y={-318} width={60} height={176} rx={29} fill={c} {...OUT} />
              <circle cx={-82} cy={-126} r={34} fill={skins[i]} {...OUT} />
            </g>
            <g transform={`rotate(${-150 - armWave} 80 -300)`}>
              <rect x={52} y={-318} width={60} height={176} rx={29} fill={c} {...OUT} />
              <circle cx={82} cy={-126} r={34} fill={skins[i]} {...OUT} />
            </g>
            <circle cx={0} cy={-442} r={104} fill={skins[i]} {...OUT} />
            <path d="M-104 -466 A 104 104 0 0 1 104 -466 L 104 -512 A 104 104 0 0 0 -104 -512 Z" fill={i % 2 ? '#2b2b3d' : '#8a4b16'} {...OUT} />
            <circle cx={-38} cy={-442} r={13} fill={INK} />
            <circle cx={38} cy={-442} r={13} fill={INK} />
            <path d="M-44 -388 Q 0 -340 44 -388 Q 0 -362 -44 -388 Z" fill="#7a1020" {...OUT_THIN} />
            <circle cx={-72} cy={-398} r={20} fill={PINK} opacity={0.85} />
            <circle cx={72} cy={-398} r={20} fill={PINK} opacity={0.85} />
          </g>
        );
      })}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Title card + transitions + particles
// ---------------------------------------------------------------------------

const TitleCard: React.FC<{frame: number; fps: number; time: number}> = ({frame, fps, time}) => {
  const letters = ['O', 'G', 'G', 'Y'];
  const letterColors = [GOLD_LIGHT, GOLD, '#ff9f1a', GOLD_LIGHT];
  const catPose: Pose = {
    bounceY: -Math.abs(Math.sin(time * 4.4)) * 34,
    lean: Math.sin(time * 2.2) * 4,
    armL: 24,
    armR: -158 + Math.sin(time * 10) * 30,
    legSwing: Math.sin(time * 4.4) * 9,
    squashX: 1,
    squashY: 1,
    headTilt: Math.sin(time * 2.2) * 5,
    facing: 1,
  };
  return (
    <g>
      <rect x={-260} y={-260} width={1600} height={2440} fill={PURPLE_DEEP} />
      <rect x={-260} y={-260} width={1600} height={2440} fill="url(#wpTitle)" />
      {Array.from({length: 20}, (_, i) => (
        <Star
          key={i}
          x={prand(i + 7) * 1180 - 50}
          y={prand(i + 47) * 1500 + 60}
          r={16 + prand(i + 87) * 24}
          rot={time * (14 + i * 2)}
          opacity={0.65 + 0.35 * Math.sin(time * 4 + i * 2.2)}
        />
      ))}
      <ellipse cx={540} cy={1660} rx={520} ry={105} fill={PURPLE} {...OUT} />
      <ellipse cx={540} cy={1660} rx={390} ry={72} fill="#7b4de8" {...OUT_THIN} />
      {/* giant flat OGGY letters */}
      {letters.map((letter, i) => {
        const pop = spring({frame: frame - i * 4, fps, config: {damping: 9, stiffness: 170, mass: 0.8}});
        const x = 205 + i * 225;
        const y = 560 + Math.sin(time * 2.6 + i * 1.3) * 17;
        const rot = Math.sin(time * 2.1 + i * 1.7) * 5 + (i % 2 === 0 ? -3 : 3);
        return (
          <g key={i} transform={`translate(${x} ${y}) rotate(${rot}) scale(${Math.max(0.001, pop)})`}>
            <text
              x={13}
              y={16}
              textAnchor="middle"
              fontFamily="'Arial Black',sans-serif"
              fontSize={318}
              fontWeight={900}
              fill={PURPLE}
              stroke={INK}
              strokeWidth={26}
              paintOrder="stroke"
            >
              {letter}
            </text>
            <text
              x={0}
              y={0}
              textAnchor="middle"
              fontFamily="'Arial Black',sans-serif"
              fontSize={318}
              fontWeight={900}
              fill={letterColors[i]}
              stroke={INK}
              strokeWidth={22}
              paintOrder="stroke"
            >
              {letter}
            </text>
            <ellipse cx={-52} cy={-196} rx={30} ry={17} fill="#ffffff" opacity={0.75} transform="rotate(-26 -52 -196)" />
          </g>
        );
      })}
      <text
        x={540}
        y={800}
        textAnchor="middle"
        fontFamily="'Noto Sans Devanagari','Arial Black',sans-serif"
        fontSize={104}
        fontWeight={900}
        fill="#ffffff"
        stroke={INK}
        strokeWidth={14}
        paintOrder="stroke"
      >
        और कॉकरोच!
      </text>
      {/* roaches on the letters */}
      <Cockroach x={205} floorY={330} scale={0.42} idx={0} time={time} facing={1} bounce={-Math.abs(Math.sin(time * 6)) * 26} spin={0} duck={0} wave />
      <Cockroach x={880} floorY={330} scale={0.42} idx={1} time={time} facing={-1} bounce={-Math.abs(Math.cos(time * 6.4)) * 26} spin={0} duck={0} wave />
      {/* cat waving + teacup roach */}
      <WarpedShadow x={400} floorY={1660} time={time} strength={0.85} facing={1} />
      <BlueCat x={400} floorY={1660} scale={0.92} pose={catPose} expression="happy" time={time} blink={false} spin={0} popScale={1} />
      <Teacup x={830} floorY={1640} time={time}>
        <Cockroach x={0} floorY={-118} scale={0.5} idx={2} time={time} facing={1} bounce={0} spin={0} duck={0} wave />
      </Teacup>
      <Bunting y={92} time={time} />
    </g>
  );
};

const PanelFlash: React.FC<{t: number}> = ({t}) => {
  // t: 0..1 sweep progress; three bold colour panels with stars.
  const colors = [PURPLE, TEAL, '#ff5d8f'];
  const sweep = easeInOut(t);
  return (
    <g>
      {colors.map((c, i) => {
        const w = 420;
        const x = lerp(-w - i * 130, 1080 + (2 - i) * 130, sweep);
        return (
          <g key={c} transform={`translate(${x} 0) skewX(-9)`}>
            <rect x={0} y={-80} width={w} height={2080} fill={c} {...OUT} />
            <Star x={w / 2} y={520} r={88} rot={t * 240 + i * 40} />
            <Star x={w / 2} y={1080} r={64} rot={-t * 200} fill="#ffffff" />
            <Heart x={w / 2} y={1500} s={72} />
          </g>
        );
      })}
    </g>
  );
};

const Confetti: React.FC<{time: number; seedBase: number}> = ({time, seedBase}) => {
  const colors = [RED, GOLD, TEAL, PINK, PURPLE, GREEN, BLUE];
  return (
    <g>
      {Array.from({length: 46}, (_, i) => {
        const speed = 150 + prand(i + seedBase) * 190;
        const y = ((prand(i + seedBase + 60) * 2100 + time * speed) % 2150) - 120;
        const x = prand(i + seedBase + 120) * 1120 - 20 + Math.sin(time * 2.4 + i * 1.9) * 34;
        const rot = time * (140 + prand(i + seedBase + 180) * 220) + i * 37;
        return (
          <rect
            key={i}
            x={-17}
            y={-9}
            width={34}
            height={18}
            rx={5}
            fill={colors[i % colors.length]}
            transform={`translate(${x} ${y}) rotate(${rot})`}
            {...OUT_THIN}
          />
        );
      })}
    </g>
  );
};

const Petals: React.FC<{time: number}> = ({time}) => (
  <g fill={PINK} opacity={0.92}>
    {Array.from({length: 17}, (_, i) => {
      const y = ((prand(i + 5) * 2050 + time * (72 + prand(i + 35) * 70)) % 2080) - 80;
      const x = prand(i + 65) * 1120 - 20 + Math.sin(time * 1.8 + i * 2.3) * 56;
      return (
        <ellipse
          key={i}
          cx={0}
          cy={0}
          rx={25}
          ry={14}
          transform={`translate(${x} ${y}) rotate(${time * 90 + i * 53})`}
          {...OUT_THIN}
        />
      );
    })}
  </g>
);

const Sparkles: React.FC<{time: number}> = ({time}) => (
  <g>
    {Array.from({length: 14}, (_, i) => {
      const x = prand(i + 15) * 1040 + 20;
      const y = 180 + prand(i + 55) * 1250 + Math.sin(time * 1.6 + i * 2.1) * 26;
      const tw = 0.45 + 0.55 * Math.abs(Math.sin(time * 2.8 + i * 1.8));
      return <Star key={i} x={x} y={y} r={17 + prand(i + 95) * 19} rot={time * 36 + i * 29} opacity={tw} />;
    })}
    {Array.from({length: 6}, (_, i) => {
      const x = 120 + i * 170 + Math.sin(time * 1.3 + i * 2.4) * 30;
      const y = 330 + Math.sin(time * 1.9 + i * 1.7) * 74 + (i % 2) * 190;
      return <Heart key={`h${i}`} x={x} y={y} s={30} opacity={0.75} />;
    })}
  </g>
);

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const IMPACT_BEATS = new Set(['wardrobe', 'fridge', 'teachers_desk']);
const HIDE_BEATS = new Set(['wardrobe', 'classroom', 'rooftop_edge', 'ben_plan']);

export const OggyCartoon: React.FC<Props> = ({frame, fps, beat, progress, secondsIntoBeat}) => {
  const time = frame / fps;
  const beatDuration = Math.max(0.1, beat.end - beat.start);
  const titleFrames = Math.round(fps * 2.5);
  const inTitle = frame < titleFrames;

  // --- hero position: teleport snap or walk/run travel --------------------
  const hasTeleport = beat.teleportAt !== null;
  const teleportTime = hasTeleport ? (beat.teleportAt as number) * beatDuration : -10;
  const sinceTeleport = secondsIntoBeat - teleportTime;
  const teleported = hasTeleport && sinceTeleport >= 0;
  const travelling = beat.hussAction === 'walk' || beat.hussAction === 'run';
  const travelT = easeInOut(progress);
  const worldX = hasTeleport
    ? teleported
      ? beat.hussTo[0]
      : beat.hussFrom[0]
    : travelling
      ? lerp(beat.hussFrom[0], beat.hussTo[0], travelT)
      : beat.hussFrom[0];
  const depth = hasTeleport
    ? teleported
      ? beat.hussTo[1]
      : beat.hussFrom[1]
    : travelling
      ? lerp(beat.hussFrom[1], beat.hussTo[1], travelT)
      : beat.hussFrom[1];
  const heroX = Math.max(215, Math.min(865, 540 + worldX * 148));
  const floorY = FLOOR + depth * 72;
  const depthScale = 1 + depth * 0.09;

  // --- camera --------------------------------------------------------------
  const shotIndex = Math.floor(secondsIntoBeat / 2.6);
  const cameraBase =
    beat.camera === 'close' ? 1.2 : beat.camera === 'wide' ? 0.94 : beat.camera === 'push' ? 1.02 : 1.06;
  const shotZoom = [1, 1.09, 0.97, 1.13][shotIndex % 4];
  const pushIn = 1 + clamp01(secondsIntoBeat / 2.6 - shotIndex) * 0.045;
  const teleportPunch = hasTeleport && Math.abs(sinceTeleport) < 0.4
    ? 1 + 0.1 * (1 - Math.abs(sinceTeleport) / 0.4)
    : 1;
  const camScale = cameraBase * shotZoom * pushIn * teleportPunch;
  const camBounceY = Math.sin(time * Math.PI * 4) * 5; // 120bpm bounce
  const camX = 540 + (heroX - 540) * 0.24;

  // --- hero pose from action ----------------------------------------------
  const action = beat.hussAction;
  const runCycle = time * (action === 'run' ? 13.5 : 8.5);
  const blinkCycle = time % 3.1;
  const preTeleportBlink = hasTeleport && sinceTeleport > -0.34 && sinceTeleport < 0;
  const blink = blinkCycle > 2.94 || preTeleportBlink;

  // impact flatten (wardrobe / fridge / teacher desk arrivals)
  const isImpact = IMPACT_BEATS.has(beat.id) && hasTeleport && sinceTeleport >= 0 && sinceTeleport < 1.25;
  const impactT = isImpact ? sinceTeleport / 1.25 : 1;
  const flatten = isImpact ? Math.sin(clamp01(impactT * 1.15) * Math.PI) : 0;

  // banana slip on street/park while moving or idling
  const slipLocation = beat.location === 'street' || beat.location === 'park';
  const slipPhase = time % 2.35;
  const slipping = slipLocation && (travelling || action === 'idle') && slipPhase > 1.95 && slipPhase < 2.3 && !inTitle;
  const slipT = slipping ? Math.sin(((slipPhase - 1.95) / 0.35) * Math.PI) : 0;

  // teleport spin + pop
  const spin = hasTeleport && sinceTeleport >= 0 && sinceTeleport < 0.45
    ? easeOut(sinceTeleport / 0.45) * 360
    : 0;
  const popScale = hasTeleport && sinceTeleport >= 0 && sinceTeleport < 0.5
    ? 0.55 + 0.45 * easeOut(sinceTeleport / 0.5) + Math.sin(clamp01(sinceTeleport / 0.5) * Math.PI) * 0.16
    : 1;
  const beatPop = secondsIntoBeat < 0.42
    ? 0.82 + 0.18 * easeOut(secondsIntoBeat / 0.42)
    : 1;

  const facing = travelling
    ? beat.hussTo[0] >= beat.hussFrom[0]
      ? 1
      : -1
    : beat.otherSide !== 0
      ? beat.otherSide
      : 1;

  let pose: Pose = {
    bounceY: Math.sin(time * 3.2) * 10,
    lean: Math.sin(time * 1.8) * 2.5,
    armL: 16 + Math.sin(time * 2.6) * 9,
    armR: -16 - Math.cos(time * 2.6) * 9,
    legSwing: Math.sin(time * 3.2) * 4,
    squashX: 1 + Math.sin(time * 3.2) * 0.02,
    squashY: 1 - Math.sin(time * 3.2) * 0.02,
    headTilt: Math.sin(time * 1.6) * 4,
    facing,
  };
  if (action === 'walk' || action === 'run') {
    const amp = action === 'run' ? 42 : 28;
    pose = {
      ...pose,
      bounceY: -Math.abs(Math.sin(runCycle)) * (action === 'run' ? 52 : 30),
      lean: (action === 'run' ? 15 : 8) * facing,
      armL: Math.sin(runCycle) * amp * 1.5,
      armR: -Math.sin(runCycle) * amp * 1.5,
      legSwing: Math.sin(runCycle) * amp,
      squashX: 1 + Math.sin(runCycle * 2) * 0.045,
      squashY: 1 - Math.sin(runCycle * 2) * 0.045,
      headTilt: Math.sin(runCycle) * 5,
    };
  } else if (action === 'cheer' || action === 'dunk') {
    const jump = action === 'dunk'
      ? -Math.sin(clamp01(progress * 1.15) * Math.PI) * 300
      : -Math.abs(Math.sin(time * 5.6)) * 96;
    pose = {
      ...pose,
      bounceY: jump,
      armL: 162 + Math.sin(time * 7) * 16,
      armR: -162 - Math.cos(time * 7) * 16,
      legSwing: 20,
      squashX: 0.94,
      squashY: 1.09,
      headTilt: Math.sin(time * 5.6) * 6,
    };
  } else if (action === 'laugh') {
    pose = {
      ...pose,
      bounceY: -Math.abs(Math.sin(time * 9.5)) * 38,
      lean: 13 + Math.sin(time * 17) * 5,
      armL: 66,
      armR: -66,
      headTilt: -11 + Math.sin(time * 17) * 6,
      squashX: 1.06,
      squashY: 0.93,
    };
  } else if (action === 'scared' || action === 'shock') {
    pose = {
      ...pose,
      bounceY: -Math.abs(Math.sin(time * 11)) * 30,
      lean: Math.sin(time * 23) * 4,
      armL: 138 + Math.sin(time * 19) * 24,
      armR: -138 - Math.cos(time * 19) * 24,
      legSwing: Math.sin(time * 15) * 16,
      squashX: 0.93,
      squashY: 1.08,
      headTilt: Math.sin(time * 13) * 7,
    };
  } else if (action === 'point') {
    pose = {...pose, armR: -98, armL: 20, headTilt: 6, lean: 5 * facing};
  } else if (action === 'think') {
    pose = {
      ...pose,
      armR: -128,
      armL: 54,
      headTilt: 13 + Math.sin(time * 1.4) * 3,
      bounceY: Math.sin(time * 2.2) * 7,
    };
  } else if (action === 'hold') {
    pose = {...pose, armL: 78, armR: -78, lean: 7 * facing, headTilt: 5};
  } else if (action === 'wave') {
    pose = {...pose, armR: -160 + Math.sin(time * 9.5) * 30, armL: 18, headTilt: -6};
  } else if (beat.hussExpression === 'sleeping') {
    pose = {
      ...pose,
      bounceY: Math.sin(time * 1.7) * 6,
      lean: 6,
      armL: 30,
      armR: -30,
      headTilt: 15 + Math.sin(time * 1.7) * 3,
      squashX: 1.03,
      squashY: 0.97,
    };
  }
  if (flatten > 0) {
    pose = {
      ...pose,
      squashX: pose.squashX * (1 + flatten * 0.44),
      squashY: pose.squashY * (1 - flatten * 0.47),
      bounceY: pose.bounceY + flatten * 26,
      armL: 96,
      armR: -96,
    };
  }
  if (slipT > 0) {
    pose = {
      ...pose,
      lean: pose.lean - slipT * 34 * facing,
      bounceY: pose.bounceY - slipT * 66,
      armL: 150,
      armR: -150,
      legSwing: slipT * 46,
      headTilt: -slipT * 20,
    };
  }

  const expression = isImpact && sinceTeleport > 0.28 ? 'dizzy' : beat.hussExpression;

  // --- cockroach choreography ---------------------------------------------
  const happyBeat =
    beat.hussExpression === 'happy' || action === 'cheer' || action === 'laugh' || action === 'dunk';
  const ending = beat.id === 'ending_loop';
  const hideBeat = HIDE_BEATS.has(beat.id) || beat.location === 'classroom' || beat.location === 'rooftop';
  const duckPhase = (time % 2.9) / 2.9;
  const duck = hideBeat ? Math.sin(clamp01((duckPhase - 0.55) / 0.45) * Math.PI) : 0;
  const roachSpin = hasTeleport && sinceTeleport >= 0 && sinceTeleport < 0.45
    ? easeOut(sinceTeleport / 0.45) * 360
    : 0;
  const teacupBeat = beat.location === 'street' || beat.location === 'park';

  const roachPos = (idx: number): {x: number; y: number; facing: number; bounce: number} => {
    if (happyBeat && !ending) {
      // pyramid stack beside the hero
      const baseX = Math.max(190, Math.min(890, heroX + (heroX < 540 ? 330 : -330)));
      if (idx === 0) return {x: baseX - 105, y: floorY + 46, facing: 1, bounce: -Math.abs(Math.sin(time * 6.2)) * 20};
      if (idx === 1) return {x: baseX + 105, y: floorY + 46, facing: -1, bounce: -Math.abs(Math.cos(time * 6.2)) * 20};
      return {x: baseX, y: floorY - 196, facing: 1, bounce: -Math.abs(Math.sin(time * 7.4)) * 30};
    }
    if (ending) {
      const xs = [heroX - 330, heroX + 40, heroX + 330];
      return {
        x: Math.max(150, Math.min(930, xs[idx])),
        y: floorY + 52,
        facing: idx === 2 ? -1 : 1,
        bounce: -Math.abs(Math.sin(time * 5.6 + idx * 1.4)) * 34,
      };
    }
    // orbit-scuttle around the hero's feet
    const ang = time * 1.55 + idx * ((Math.PI * 2) / 3);
    const rx = 345 + Math.sin(time * 2.2 + idx * 2) * 42;
    const x = heroX + Math.cos(ang) * rx;
    const y = floorY + 58 + Math.sin(ang) * 44;
    const dance = beat.id === 'sneeze_chain' ? -Math.abs(Math.sin(time * 8.6 + idx * 2.1)) * 74 : 0;
    return {
      x: Math.max(135, Math.min(945, x)),
      y,
      facing: Math.sin(ang) > 0 ? -1 : 1,
      bounce: dance - Math.abs(Math.sin(time * 9 + idx * 2.4)) * 15,
    };
  };

  // --- partner --------------------------------------------------------------
  const partnerX = beat.otherVariant
    ? Math.max(185, Math.min(895, heroX + (beat.otherSide === 0 ? 1 : beat.otherSide) * 372))
    : 0;
  const partnerAction =
    ending && beat.otherVariant === 'mom' && teleported ? 'shock' : beat.otherAction;
  const partnerExpression =
    ending && beat.otherVariant === 'mom' && teleported ? 'scared' : beat.otherExpression;

  // --- effects ---------------------------------------------------------------
  const ringT = hasTeleport && sinceTeleport >= 0 && sinceTeleport < 0.65 ? sinceTeleport / 0.65 : -1;
  const showConfetti =
    beat.counter === 9 || beat.counter === 16 || ending || action === 'dunk';
  const outdoor = beat.location === 'street' || beat.location === 'park';
  const shadowStrength = beat.location === 'bedroom' || beat.location === 'street' ? 1 : 0.45;

  // split-screen panel flash on alternate beat changes + title exit
  const beatParity = Math.abs(Math.round(beat.start * 2)) % 2 === 0;
  const panelT = inTitle
    ? frame > titleFrames - Math.round(fps * 0.5)
      ? (frame - (titleFrames - Math.round(fps * 0.5))) / (fps * 0.5)
      : -1
    : beatParity && secondsIntoBeat < 0.5
      ? secondsIntoBeat / 0.5
      : -1;

  return (
    <AbsoluteFill style={{backgroundColor: PURPLE_DEEP, overflow: 'hidden'}}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920">
        <defs>
          <pattern id="wpStars" width={150} height={150} patternUnits="userSpaceOnUse">
            <path d="M38 18 l9 24 25 1 -20 15 7 24 -21 -15 -21 15 7 -24 -20 -15 25 -1 Z" fill="#ffffff" opacity={0.24} />
            <circle cx={112} cy={108} r={13} fill="#ffffff" opacity={0.2} />
            <circle cx={118} cy={34} r={8} fill={GOLD_LIGHT} opacity={0.4} />
          </pattern>
          <pattern id="wpDots" width={130} height={130} patternUnits="userSpaceOnUse">
            <circle cx={34} cy={34} r={17} fill="#ffffff" opacity={0.26} />
            <circle cx={98} cy={98} r={17} fill="#ffffff" opacity={0.26} />
            <circle cx={98} cy={34} r={9} fill={RED} opacity={0.3} />
            <circle cx={34} cy={98} r={9} fill={PURPLE} opacity={0.3} />
          </pattern>
          <pattern id="wpTitle" width={170} height={170} patternUnits="userSpaceOnUse">
            <circle cx={42} cy={42} r={25} fill={BLUE} opacity={0.3} />
            <circle cx={128} cy={128} r={25} fill={BLUE} opacity={0.3} />
            <path d="M126 22 l7 19 20 1 -16 12 6 19 -17 -12 -17 12 6 -19 -16 -12 20 -1 Z" fill={GOLD_LIGHT} opacity={0.42} />
          </pattern>
        </defs>

        {inTitle ? (
          <TitleCard frame={frame} fps={fps} time={time} />
        ) : (
          <g transform={`translate(540 ${1120 + camBounceY}) scale(${camScale}) translate(${-camX} -1120)`}>
            <Background location={beat.location} time={time} />
            {outdoor ? <Petals time={time} /> : null}

            {beat.crowd ? <CrowdRow floorY={floorY - 96} time={time} /> : null}

            {/* warped shadow gag behind hero */}
            <WarpedShadow x={heroX} floorY={floorY} time={time} strength={shadowStrength} facing={facing} />
            <ellipse cx={heroX} cy={floorY + 24} rx={215} ry={42} fill={INK} opacity={0.22} />

            {beat.otherVariant ? (
              <g>
                <ellipse cx={partnerX} cy={floorY + 24} rx={165} ry={36} fill={INK} opacity={0.22} />
                <Partner
                  x={partnerX}
                  floorY={floorY}
                  variant={beat.otherVariant}
                  action={partnerAction}
                  expression={partnerExpression}
                  time={time}
                  facing={beat.otherSide === 0 ? -1 : -beat.otherSide}
                />
              </g>
            ) : null}

            {/* banana peel + cheese near hero */}
            {slipLocation ? <BananaPeel x={heroX + 250 * facing} y={floorY + 66} s={0.95} /> : null}
            {beat.location === 'kitchen' ? <Cheese x={heroX - 330} y={floorY + 120} s={0.95} rot={-7} /> : null}

            {/* motion lines */}
            {(action === 'run' || beat.id === 'sneeze_chain' || slipT > 0.25) &&
              Array.from({length: 7}, (_, i) => {
                const ly = floorY - 180 - i * 92;
                const lx = heroX - facing * (300 + ((time * 620 + i * 173) % 260));
                return (
                  <path
                    key={i}
                    d={`M ${lx} ${ly} h ${facing * -150}`}
                    stroke="#ffffff"
                    strokeWidth={13}
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                );
              })}

            {/* hero */}
            <BlueCat
              x={heroX}
              floorY={floorY}
              scale={depthScale}
              pose={pose}
              expression={expression}
              time={time}
              blink={blink}
              spin={spin}
              popScale={popScale * beatPop}
            />

            {/* impact stars circling */}
            {isImpact &&
              Array.from({length: 6}, (_, i) => {
                const ang = time * 7.5 + i * ((Math.PI * 2) / 6);
                return (
                  <Star
                    key={i}
                    x={heroX + Math.cos(ang) * 255}
                    y={floorY - 690 + Math.sin(ang) * 78}
                    r={40}
                    rot={time * 260 + i * 60}
                  />
                );
              })}

            {/* teleport ring + hearts */}
            {ringT >= 0 ? (
              <g>
                <ellipse
                  cx={heroX}
                  cy={floorY - 330}
                  rx={120 + ringT * 330}
                  ry={190 + ringT * 430}
                  fill="none"
                  stroke={GOLD_LIGHT}
                  strokeWidth={20 - ringT * 12}
                  opacity={1 - ringT}
                />
                <ellipse
                  cx={heroX}
                  cy={floorY - 330}
                  rx={70 + ringT * 250}
                  ry={130 + ringT * 330}
                  fill="none"
                  stroke="#ff5d8f"
                  strokeWidth={14 - ringT * 8}
                  opacity={1 - ringT}
                />
                {Array.from({length: 7}, (_, i) => {
                  const ang = (i / 7) * Math.PI * 2 + ringT * 1.6;
                  const rr = 130 + ringT * 300;
                  return i % 2 === 0 ? (
                    <Heart
                      key={i}
                      x={heroX + Math.cos(ang) * rr}
                      y={floorY - 380 + Math.sin(ang) * rr * 1.15}
                      s={36}
                      opacity={1 - ringT}
                    />
                  ) : (
                    <Star
                      key={i}
                      x={heroX + Math.cos(ang) * rr}
                      y={floorY - 380 + Math.sin(ang) * rr * 1.15}
                      r={36}
                      rot={ringT * 280}
                      opacity={1 - ringT}
                    />
                  );
                })}
              </g>
            ) : null}

            {/* cockroaches */}
            {[0, 1, 2].map((idx) => {
              const p = roachPos(idx);
              if (idx === 2 && teacupBeat && !happyBeat && !ending) {
                const cupX = Math.max(215, Math.min(865, heroX + (heroX < 540 ? 385 : -385)));
                return (
                  <Teacup key={idx} x={cupX} floorY={floorY + 78} time={time}>
                    <Cockroach
                      x={0}
                      floorY={-118}
                      scale={0.5}
                      idx={idx}
                      time={time}
                      facing={heroX < 540 ? -1 : 1}
                      bounce={0}
                      spin={roachSpin}
                      duck={duck}
                      wave={false}
                    />
                  </Teacup>
                );
              }
              return (
                <g key={idx}>
                  <ellipse cx={p.x} cy={p.y + 16} rx={104} ry={24} fill={INK} opacity={0.2} />
                  <Cockroach
                    x={p.x}
                    floorY={p.y}
                    scale={0.52}
                    idx={idx}
                    time={time}
                    facing={p.facing}
                    bounce={p.bounce}
                    spin={roachSpin}
                    duck={duck}
                    wave={ending}
                  />
                </g>
              );
            })}

            <Sparkles time={time} />
            {showConfetti ? <Confetti time={time} seedBase={Math.round(beat.start * 10)} /> : null}
          </g>
        )}

        {panelT >= 0 ? <PanelFlash t={clamp01(panelT)} /> : null}
      </svg>
    </AbsoluteFill>
  );
};
