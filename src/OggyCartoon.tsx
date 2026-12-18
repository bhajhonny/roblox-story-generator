import React from 'react';
import {AbsoluteFill, spring} from 'remotion';

// ---------------------------------------------------------------------------
// Oggy-style 2D flat cartoon mode: pure SVG, flat colours, thick black
// outlines, deterministic frame-driven animation. Reuses the same beat
// timing / positions as the 3D mode; captions + counter overlay live in
// RobloxStory.tsx and render identically on top.
// ---------------------------------------------------------------------------

export interface OggyBeat {
  id: string;
  location: string;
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

const INK = '#20242e';
const BLUE = '#3f8fe0';
const BLUE_DARK = '#2b6cb8';
const CREAM = '#fff3d6';
const PINK = '#ff9ec7';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);
const easeInOut = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
// World x (-2.7..2.7) -> SVG px; ground line for feet.
const px = (x: number) => 540 + x * 175;
const GROUND = 1560;

// ---------------------------------------------------------------------------
// Flat 2D backgrounds per location
// ---------------------------------------------------------------------------

const Sun: React.FC<{frame: number; x?: number; y?: number}> = ({
  frame,
  x = 900,
  y = 230,
}) => (
  <g transform={`translate(${x} ${y})`}>
    <g transform={`rotate(${frame * 0.4})`}>
      {Array.from({length: 8}, (_, i) => (
        <line
          key={i}
          x1={0}
          y1={-105}
          x2={0}
          y2={-140}
          stroke="#ffb703"
          strokeWidth={16}
          strokeLinecap="round"
          transform={`rotate(${i * 45})`}
        />
      ))}
    </g>
    <circle r={88} fill="#ffd93b" stroke={INK} strokeWidth={9} />
    <circle cx={-30} cy={-12} r={10} fill={INK} />
    <circle cx={30} cy={-12} r={10} fill={INK} />
    <path d="M -34 22 Q 0 52 34 22" fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" />
    <circle cx={-52} cy={16} r={15} fill={PINK} opacity={0.85} />
    <circle cx={52} cy={16} r={15} fill={PINK} opacity={0.85} />
  </g>
);

const Cloud: React.FC<{x: number; y: number; s?: number; fill?: string}> = ({
  x,
  y,
  s = 1,
  fill = '#ffffff',
}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill={fill} stroke={INK} strokeWidth={8}>
    <ellipse cx={0} cy={0} rx={95} ry={52} />
    <ellipse cx={-70} cy={18} rx={62} ry={40} />
    <ellipse cx={72} cy={18} rx={66} ry={42} />
    <rect x={-95} y={-6} width={190} height={58} stroke="none" />
  </g>
);

const Rainbow: React.FC<{x: number; y: number; r: number}> = ({x, y, r}) => (
  <g fill="none" strokeWidth={34}>
    {['#ff595e', '#ff924c', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93'].map(
      (c, i) => (
        <path
          key={c}
          d={`M ${x - r + i * 34} ${y} A ${r - i * 34} ${r - i * 34} 0 0 1 ${x + r - i * 34} ${y}`}
          stroke={c}
          opacity={0.9}
        />
      ),
    )}
  </g>
);

const House: React.FC<{x: number; wall: string; roof: string; s?: number}> = ({
  x,
  wall,
  roof,
  s = 1,
}) => (
  <g transform={`translate(${x} 1180) scale(${s})`} stroke={INK} strokeWidth={9}>
    <rect x={-150} y={-260} width={300} height={260} fill={wall} />
    <polygon points="-185,-260 0,-420 185,-260" fill={roof} strokeLinejoin="round" />
    <rect x={-42} y={-150} width={84} height={150} rx={10} fill="#8a5a2b" />
    <circle cx={26} cy={-78} r={9} fill="#ffd93b" stroke="none" />
    <rect x={-128} y={-215} width={72} height={72} fill="#bdeaff" />
    <rect x={58} y={-215} width={72} height={72} fill="#bdeaff" />
    <line x1={-92} y1={-215} x2={-92} y2={-143} />
    <line x1={94} y1={-215} x2={94} y2={-143} />
  </g>
);

const Tree: React.FC<{x: number; y?: number; s?: number}> = ({x, y = 1240, s = 1}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} stroke={INK} strokeWidth={9}>
    <rect x={-26} y={-190} width={52} height={190} rx={16} fill="#8a5a2b" />
    <circle cx={0} cy={-300} r={130} fill="#57cc5e" />
    <circle cx={-105} cy={-225} r={88} fill="#3fb84d" />
    <circle cx={105} cy={-225} r={88} fill="#7ee06f" />
    {[
      [-60, -320],
      [45, -270],
      [0, -380],
      [-110, -230],
      [115, -240],
    ].map(([ax, ay], i) => (
      <circle key={i} cx={ax} cy={ay} r={17} fill="#ff595e" strokeWidth={6} />
    ))}
  </g>
);

const Bunting: React.FC<{frame: number}> = ({frame}) => (
  <g>
    <path d="M -20 90 Q 540 230 1100 90" fill="none" stroke={INK} strokeWidth={6} />
    {Array.from({length: 11}, (_, i) => {
      const x = 40 + i * 100;
      const y = 108 + Math.sin((i / 10) * Math.PI) * 62 + Math.sin(frame * 0.08 + i) * 5;
      const colors = ['#ff595e', '#ffca3a', '#57cc5e', '#3ec6e0', '#ff9ec7'];
      return (
        <polygon
          key={i}
          points={`${x - 34},${y} ${x + 34},${y} ${x},${y + 74}`}
          fill={colors[i % colors.length]}
          stroke={INK}
          strokeWidth={6}
          strokeLinejoin="round"
        />
      );
    })}
  </g>
);

const Balloon: React.FC<{x: number; y: number; c: string; frame: number; ph: number}> = ({
  x,
  y,
  c,
  frame,
  ph,
}) => (
  <g transform={`translate(${x + Math.sin(frame * 0.05 + ph) * 14} ${y + Math.sin(frame * 0.07 + ph) * 18})`}>
    <path d="M 0 78 Q 18 130 -6 185" fill="none" stroke={INK} strokeWidth={5} />
    <ellipse rx={62} ry={78} fill={c} stroke={INK} strokeWidth={8} />
    <ellipse cx={-22} cy={-30} rx={17} ry={30} fill="#ffffff" opacity={0.55} />
    <polygon points="-12,76 12,76 0,98" fill={c} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
  </g>
);

const Background: React.FC<{location: string; frame: number}> = ({location, frame}) => {
  const drift = (frame * 0.7) % 1300;
  switch (location) {
    case 'bedroom':
      return (
        <g stroke={INK} strokeWidth={9}>
          <rect width={1080} height={1920} fill="#cdb4f6" stroke="none" />
          <rect y={1400} width={1080} height={520} fill="#f4a261" stroke="none" />
          <line x1={0} y1={1400} x2={1080} y2={1400} />
          {/* window + moon */}
          <rect x={90} y={180} width={330} height={400} rx={18} fill="#27407c" />
          <circle cx={320} cy={300} r={52} fill="#fff3b0" />
          <circle cx={295} cy={285} r={46} fill="#27407c" stroke="none" />
          {[[160, 260], [210, 420], [350, 480], [140, 520]].map(([sx, sy], i) => (
            <path key={i} d={`M ${sx} ${sy - 20} L ${sx + 6} ${sy - 6} L ${sx + 20} ${sy} L ${sx + 6} ${sy + 6} L ${sx} ${sy + 20} L ${sx - 6} ${sy + 6} L ${sx - 20} ${sy} L ${sx - 6} ${sy - 6} Z`} fill="#ffd93b" strokeWidth={4} />
          ))}
          <line x1={255} y1={180} x2={255} y2={580} />
          {/* wardrobe */}
          <g>
            <rect x={690} y={430} width={330} height={970} rx={16} fill="#b07a45" />
            <line x1={855} y1={430} x2={855} y2={1400} />
            <circle cx={822} cy={920} r={16} fill="#ffd93b" />
            <circle cx={888} cy={920} r={16} fill="#ffd93b" />
            <rect x={720} y={480} width={105} height={380} rx={12} fill="#c98d54" />
            <rect x={885} y={480} width={105} height={380} rx={12} fill="#c98d54" />
          </g>
          {/* bed */}
          <g>
            <rect x={40} y={1180} width={470} height={220} rx={26} fill="#ff8fab" />
            <rect x={40} y={1060} width={90} height={340} rx={22} fill="#8a5a2b" />
            <rect x={120} y={1130} width={190} height={95} rx={40} fill="#ffffff" />
            <path d="M 40 1280 Q 275 1200 510 1280 L 510 1400 L 40 1400 Z" fill="#3ec6e0" />
          </g>
          <ellipse cx={540} cy={1620} rx={430} ry={95} fill="#ff9ec7" />
          <ellipse cx={540} cy={1620} rx={300} ry={62} fill="#ffd6f2" stroke="none" />
          {/* poster */}
          <rect x={500} y={220} width={210} height={270} rx={12} fill="#fff3d6" transform="rotate(-3 605 355)" />
          <circle cx={605} cy={325} r={62} fill={BLUE} transform="rotate(-3 605 355)" />
          <polygon points="565,285 585,205 625,270" fill={BLUE} strokeLinejoin="round" />
          <polygon points="645,285 625,205 585,270" fill={BLUE} strokeLinejoin="round" />
        </g>
      );
    case 'kitchen': {
      const doorSwing = 8 + (Math.sin(frame * 0.045) * 0.5 + 0.5) * 52;
      return (
        <g stroke={INK} strokeWidth={9}>
          <rect width={1080} height={1920} fill="#ffeec9" stroke="none" />
          <rect y={1400} width={1080} height={520} fill="#a8dadc" stroke="none" />
          <line x1={0} y1={1400} x2={1080} y2={1400} />
          {Array.from({length: 6}, (_, i) => (
            <line key={i} x1={i * 200} y1={1400} x2={i * 200 - 120} y2={1920} stroke="#7fc8bc" strokeWidth={7} />
          ))}
          {/* cabinets */}
          <rect x={40} y={240} width={560} height={300} rx={16} fill="#5fbfae" />
          <line x1={227} y1={240} x2={227} y2={540} />
          <line x1={413} y1={240} x2={413} y2={540} />
          {[180, 366, 553].map((hx) => (
            <circle key={hx} cx={hx} cy={500} r={14} fill="#ffd93b" />
          ))}
          {/* counter */}
          <rect x={20} y={1010} width={600} height={390} fill="#5fbfae" />
          <rect x={0} y={960} width={640} height={58} rx={14} fill="#ffffff" />
          <circle cx={150} cy={900} r={58} fill="#e63b4e" />
          <rect x={128} y={800} width={44} height={52} rx={10} fill="#c9ced6" />
          <ellipse cx={420} cy={930} rx={105} ry={34} fill="#e63b4e" />
          <circle cx={370} cy={895} r={36} fill="#ff8a3d" />
          <circle cx={435} cy={885} r={36} fill="#7ed957" />
          <circle cx={405} cy={852} r={36} fill="#ffd93b" />
          {/* fridge with swinging door */}
          <g>
            <rect x={700} y={330} width={340} height={1070} rx={26} fill="#dfe9f2" />
            <rect x={730} y={380} width={280} height={300} rx={14} fill="#bdeaff" />
            <rect x={730} y={720} width={280} height={620} rx={14} fill="#cfe8ff" />
            {/* food inside */}
            <circle cx={800} cy={560} r={44} fill="#ff595e" />
            <rect x={890} y={470} width={70} height={130} rx={12} fill="#ffffff" />
            <polygon points="770,1010 950,1010 860,880" fill="#ffd93b" strokeLinejoin="round" />
            <circle cx={850} cy={960} r={22} fill="#f4a261" stroke="none" />
            <circle cx={905} cy={985} r={15} fill="#f4a261" stroke="none" />
            <g transform={`translate(1040 330) skewY(${doorSwing * 0.22}) scale(${1 - doorSwing / 130} 1)`}>
              <rect x={-340} y={0} width={340} height={1070} rx={26} fill="#f2f5f7" />
              <line x1={-340} y1={360} x2={0} y2={360} />
              <rect x={-312} y={420} width={26} height={220} rx={13} fill="#9aa4ae" />
              <rect x={-312} y={90} width={26} height={160} rx={13} fill="#9aa4ae" />
              {[[ -220, 140, '#e63b4e'], [-120, 210, '#ffd93b'], [-240, 760, '#3ec6e0'], [-130, 860, '#ff8fab']].map(([mx, my, mc], i) => (
                <rect key={i} x={mx as number} y={my as number} width={52} height={52} rx={10} fill={mc as string} transform={`rotate(18 ${mx} ${my})`} />
              ))}
            </g>
          </g>
          <circle cx={320} cy={130} r={72} fill="#ffffff" />
          <line x1={320} y1={130} x2={320} y2={82} strokeWidth={10} strokeLinecap="round" />
          <line x1={320} y1={130} x2={362} y2={150} strokeWidth={10} strokeLinecap="round" />
        </g>
      );
    }
    case 'classroom':
      return (
        <g stroke={INK} strokeWidth={9}>
          <rect width={1080} height={1920} fill="#d8f3dc" stroke="none" />
          <rect y={1400} width={1080} height={520} fill="#e9c46a" stroke="none" />
          <line x1={0} y1={1400} x2={1080} y2={1400} />
          <rect x={110} y={170} width={860} height={520} rx={20} fill="#2d6a4f" />
          <rect x={140} y={200} width={800} height={460} rx={12} fill="#40916c" stroke="none" />
          <text x={540} y={400} textAnchor="middle" fontSize={150} fontWeight={900} fill="#ffffff" stroke="none" fontFamily="'Noto Sans Devanagari', sans-serif">
            पलक झपकाओ!
          </text>
          <text x={540} y={560} textAnchor="middle" fontSize={92} fontWeight={900} fill="#ffd93b" stroke="none">
            1 + 1 = 2 ★
          </text>
          {/* teacher desk */}
          <rect x={640} y={1080} width={400} height={320} rx={16} fill="#b07a45" />
          <rect x={615} y={1030} width={450} height={58} rx={14} fill="#d9a066" />
          <rect x={720} y={950} width={130} height={85} rx={8} fill="#e63b4e" transform="rotate(-8 785 992)" />
          <circle cx={955} cy={985} r={42} fill="#ff595e" />
          <path d="M 955 945 Q 975 915 1000 920" fill="none" stroke="#2d6a4f" strokeWidth={10} strokeLinecap="round" />
          {/* student desks */}
          {[70, 400].map((dx) => (
            <g key={dx}>
              <rect x={dx} y={1230} width={260} height={170} rx={14} fill="#f4a261" />
              <rect x={dx - 18} y={1185} width={296} height={52} rx={12} fill="#ffd6a5" />
              <rect x={dx + 55} y={1120} width={110} height={70} rx={8} fill="#3ec6e0" transform={`rotate(6 ${dx + 110} 1155)`} />
            </g>
          ))}
          <circle cx={130} cy={860} r={66} fill="#ffffff" />
          <line x1={130} y1={860} x2={130} y2={815} strokeWidth={9} strokeLinecap="round" />
          <line x1={130} y1={860} x2={168} y2={878} strokeWidth={9} strokeLinecap="round" />
          <Bunting frame={frame} />
        </g>
      );
    case 'basketball':
      return (
        <g stroke={INK} strokeWidth={9}>
          <rect width={1080} height={1920} fill="#3a4a8c" stroke="none" />
          <circle cx={905} cy={215} r={72} fill="#fff3b0" />
          <circle cx={878} cy={198} r={64} fill="#3a4a8c" stroke="none" />
          {[[120, 180], [300, 110], [520, 210], [700, 120], [180, 360], [960, 420]].map(([sx, sy], i) => (
            <circle key={i} cx={sx} cy={sy} r={9} fill="#ffffff" stroke="none" opacity={0.9} />
          ))}
          <rect y={1280} width={1080} height={640} fill="#e07a3f" stroke="none" />
          <line x1={0} y1={1280} x2={1080} y2={1280} />
          <ellipse cx={540} cy={1620} rx={330} ry={110} fill="none" stroke="#ffffff" strokeWidth={12} />
          <line x1={0} y1={1620} x2={1080} y2={1620} stroke="#ffffff" strokeWidth={10} />
          {/* hoop */}
          <rect x={838} y={300} width={26} height={760} fill="#5d6672" />
          <rect x={640} y={300} width={230} height={165} rx={12} fill="#ffffff" />
          <rect x={700} y={345} width={110} height={82} fill="none" stroke="#e63b4e" strokeWidth={10} />
          <ellipse cx={742} cy={492} rx={86} ry={24} fill="none" stroke="#ff7b00" strokeWidth={14} />
          <path d="M 665 500 L 700 640 M 742 512 L 742 655 M 820 500 L 785 640 M 685 575 L 800 575" fill="none" stroke="#ffffff" strokeWidth={7} />
          {/* floodlights */}
          {[120, 960].map((lx) => (
            <g key={lx}>
              <rect x={lx - 12} y={430} width={24} height={850} fill="#5d6672" />
              <circle cx={lx} cy={395} r={52} fill="#fff3b0" />
              <circle cx={lx} cy={395} r={95} fill="#fff3b0" stroke="none" opacity={0.22} />
            </g>
          ))}
          <Bunting frame={frame} />
        </g>
      );
    case 'park':
      return (
        <g>
          <rect width={1080} height={1920} fill="#aee7ff" />
          <Sun frame={frame} x={150} y={240} />
          <Cloud x={((drift + 500) % 1300) - 110} y={300} s={0.9} />
          <Cloud x={((drift * 0.6 + 150) % 1300) - 110} y={480} s={0.7} fill="#ffe3f1" />
          <Rainbow x={820} y={1230} r={430} />
          <rect y={1180} width={1080} height={740} fill="#7ed957" />
          <ellipse cx={540} cy={1560} rx={620} ry={210} fill="#95e86e" />
          <path d="M 330 1920 Q 500 1500 470 1280 L 640 1280 Q 650 1520 820 1920 Z" fill="#ffe3ae" stroke={INK} strokeWidth={8} />
          <Tree x={120} y={1300} s={1.05} />
          <Tree x={965} y={1280} s={0.9} />
          {/* bench */}
          <g stroke={INK} strokeWidth={9}>
            <rect x={60} y={1330} width={300} height={36} rx={14} fill="#b07a45" />
            <rect x={60} y={1405} width={300} height={36} rx={14} fill="#b07a45" />
            <rect x={85} y={1441} width={30} height={95} fill="#5d6672" />
            <rect x={305} y={1441} width={30} height={95} fill="#5d6672" />
          </g>
          {Array.from({length: 14}, (_, i) => {
            const fx = 60 + ((i * 173) % 960);
            const fy = 1460 + ((i * 97) % 380);
            const cols = ['#ff595e', '#ffd93b', '#ff9ec7', '#ffffff'];
            return (
              <g key={i} transform={`translate(${fx} ${fy})`}>
                {[0, 72, 144, 216, 288].map((a) => (
                  <circle key={a} cx={Math.cos((a * Math.PI) / 180) * 17} cy={Math.sin((a * Math.PI) / 180) * 17} r={14} fill={cols[i % 4]} stroke={INK} strokeWidth={4} />
                ))}
                <circle r={11} fill="#ffca3a" stroke={INK} strokeWidth={4} />
              </g>
            );
          })}
          <Balloon x={905} y={760} c="#ff595e" frame={frame} ph={1} />
          <Balloon x={120} y={820} c="#3ec6e0" frame={frame} ph={4} />
        </g>
      );
    case 'rooftop':
      return (
        <g stroke={INK} strokeWidth={9}>
          <rect width={1080} height={1920} fill="#5a4a9c" stroke="none" />
          <circle cx={890} cy={230} r={80} fill="#fff3b0" />
          <circle cx={858} cy={210} r={70} fill="#5a4a9c" stroke="none" />
          {Array.from({length: 26}, (_, i) => (
            <circle key={i} cx={(i * 197) % 1080} cy={90 + ((i * 131) % 620)} r={6 + (i % 3) * 3} fill="#ffffff" stroke="none" opacity={0.55 + (i % 4) * 0.12} />
          ))}
          {/* skyline */}
          {[
            [0, 760, 210, 620, '#3d348b'],
            [230, 640, 190, 740, '#463f9e'],
            [440, 820, 230, 560, '#3d348b'],
            [690, 600, 200, 780, '#463f9e'],
            [905, 780, 200, 600, '#3d348b'],
          ].map(([bx, by, bw, bh, bc], i) => (
            <g key={i}>
              <rect x={bx as number} y={by as number} width={bw as number} height={bh as number} fill={bc as string} />
              {Array.from({length: 8}, (_, w) => (
                <rect
                  key={w}
                  x={(bx as number) + 28 + (w % 3) * 58}
                  y={(by as number) + 45 + Math.floor(w / 3) * 105}
                  width={34}
                  height={48}
                  fill={(w + i) % 3 === 0 ? '#5a4a9c' : '#ffd93b'}
                  stroke="none"
                />
              ))}
            </g>
          ))}
          {/* roof floor + parapet */}
          <rect y={1380} width={1080} height={540} fill="#8d99ae" stroke="none" />
          <line x1={0} y1={1380} x2={1080} y2={1380} />
          <rect x={0} y={1300} width={1080} height={84} fill="#6c7a89" />
          {Array.from({length: 9}, (_, i) => (
            <line key={i} x1={i * 135} y1={1300} x2={i * 135} y2={1384} stroke="#57636f" strokeWidth={7} />
          ))}
          {/* water tank + antenna */}
          <g>
            <rect x={70} y={1010} width={210} height={290} rx={26} fill="#e07a3f" />
            <polygon points="55,1010 175,905 295,1010" fill="#b3541e" strokeLinejoin="round" />
            <line x1={930} y1={1300} x2={930} y2={900} strokeWidth={12} />
            <line x1={855} y1={965} x2={1005} y2={965} strokeWidth={9} />
            <line x1={875} y1={1040} x2={985} y2={1040} strokeWidth={9} />
            <circle cx={930} cy={888} r={17} fill="#ff595e" />
          </g>
          {/* string lights */}
          <path d="M 0 700 Q 540 850 1080 680" fill="none" stroke={INK} strokeWidth={6} />
          {Array.from({length: 10}, (_, i) => {
            const lx = 60 + i * 107;
            const ly = 712 + Math.sin((i / 9) * Math.PI) * 72 - i * 2;
            const cols = ['#ffd93b', '#ff9ec7', '#3ec6e0', '#7ed957'];
            return <circle key={i} cx={lx} cy={ly + 26} r={19} fill={cols[i % 4]} strokeWidth={6} />;
          })}
        </g>
      );
    case 'cinema':
      return (
        <g stroke={INK} strokeWidth={9}>
          <rect width={1080} height={1920} fill="#2b2d5c" stroke="none" />
          <rect y={1400} width={1080} height={520} fill="#4a2b6b" stroke="none" />
          <line x1={0} y1={1400} x2={1080} y2={1400} />
          {/* screen */}
          <rect x={120} y={190} width={840} height={560} rx={24} fill="#ffffff" />
          <rect x={155} y={225} width={770} height={490} rx={16} fill="#aee7ff" stroke="none" />
          <circle cx={790} cy={340} r={58} fill="#ffd93b" />
          <polygon points="155,715 430,430 650,715" fill="#57cc5e" strokeLinejoin="round" />
          <polygon points="480,715 730,470 925,715" fill="#3fb84d" strokeLinejoin="round" />
          <text x={540} y={855} textAnchor="middle" fontSize={96} fontWeight={900} fill="#ffd93b" stroke="none" fontFamily="'Noto Sans Devanagari', sans-serif">
            ★ सिनेमा ★
          </text>
          {/* curtains */}
          <path d="M 0 120 Q 130 500 60 980 L 0 980 Z" fill="#c9184a" />
          <path d="M 1080 120 Q 950 500 1020 980 L 1080 980 Z" fill="#c9184a" />
          <rect x={0} y={70} width={1080} height={80} fill="#a4133c" />
          {Array.from({length: 12}, (_, i) => (
            <circle key={i} cx={50 + i * 90} cy={110} r={17} fill={i % 2 ? '#ffd93b' : '#fff3b0'} strokeWidth={5} />
          ))}
          {/* seats */}
          {[60, 300, 540, 780].map((sx) => (
            <g key={sx}>
              <rect x={sx} y={1500} width={210} height={240} rx={44} fill="#e63b4e" />
              <rect x={sx + 22} y={1532} width={166} height={150} rx={34} fill="#ff5d73" stroke="none" />
            </g>
          ))}
          {/* popcorn */}
          <g transform="translate(905 1240)">
            <polygon points="-78,40 78,40 56,230 -56,230" fill="#ffffff" strokeLinejoin="round" />
            <polygon points="-30,40 6,40 -4,230 -38,230" fill="#e63b4e" stroke="none" />
            <polygon points="34,40 70,40 52,230 24,230" fill="#e63b4e" stroke="none" />
            {[-58, -18, 24, 60].map((cx, i) => (
              <circle key={i} cx={cx} cy={18 - (i % 2) * 26} r={38} fill="#fff3d6" />
            ))}
          </g>
        </g>
      );
    case 'street':
    default:
      return (
        <g>
          <rect width={1080} height={1920} fill="#8fd8ff" />
          <Sun frame={frame} />
          <Cloud x={((drift + 250) % 1300) - 110} y={290} />
          <Cloud x={((drift * 0.55 + 800) % 1300) - 110} y={500} s={0.75} fill="#ffe3f1" />
          <Rainbow x={180} y={1210} r={380} />
          <House x={185} wall="#ffd6a5" roof="#e63b4e" s={0.92} />
          <House x={545} wall="#caffbf" roof="#3a86ff" s={1.08} />
          <House x={905} wall="#ffc6ff" roof="#8338ec" s={0.92} />
          <Tree x={355} y={1255} s={0.8} />
          <Tree x={735} y={1255} s={0.8} />
          {/* sidewalk + road */}
          <rect y={1180} width={1080} height={270} fill="#e8e3d9" />
          <line x1={0} y1={1180} x2={1080} y2={1180} stroke={INK} strokeWidth={9} />
          {Array.from({length: 6}, (_, i) => (
            <line key={i} x1={i * 200} y1={1180} x2={i * 200} y2={1450} stroke="#c9c2b4" strokeWidth={7} />
          ))}
          <rect y={1450} width={1080} height={470} fill="#4a4e69" />
          <line x1={0} y1={1450} x2={1080} y2={1450} stroke={INK} strokeWidth={9} />
          {Array.from({length: 5}, (_, i) => (
            <rect key={i} x={40 + i * 230} y={1665} width={130} height={26} rx={13} fill="#ffd93b" />
          ))}
          <Balloon x={95} y={760} c="#ff9ec7" frame={frame} ph={2} />
          <Balloon x={985} y={700} c="#ffd93b" frame={frame} ph={5} />
          <Bunting frame={frame} />
        </g>
      );
  }
};

// ---------------------------------------------------------------------------
// 2D blue cat hero (local coords: feet at 0,0, ~800px tall)
// ---------------------------------------------------------------------------

interface CatProps {
  frame: number;
  action: string;
  expression: string;
  forceBlink: boolean;
  dizzy: boolean;
  flattened: number; // 0..1 impact flatten amount
  slip: number; // -1..1 slip tilt amount
  lookSide: number;
}

const CatHero: React.FC<CatProps> = ({
  frame,
  action,
  expression,
  forceBlink,
  dizzy,
  flattened,
  slip,
  lookSide,
}) => {
  const t = frame / 24;
  const running = action === 'run';
  const walking = action === 'walk' || running;
  const phase = frame * (running ? 0.62 : 0.34);
  const swing = walking ? Math.sin(phase) : 0;

  let bob = Math.abs(Math.sin(t * 3.4)) * 14;
  let lean = Math.sin(t * 1.3) * 3;
  let squash = 1 + Math.sin(t * 2.1) * 0.025;
  let armL = Math.sin(t * 2.6) * 14 - 8;
  let armR = -Math.sin(t * 2.6) * 14 + 8;
  let headTilt = Math.sin(t * 1.5) * 5;

  if (walking) {
    bob = Math.abs(Math.sin(phase)) * (running ? 34 : 16);
    lean = running ? 17 : 7;
    squash = 1 + Math.sin(phase * 2) * (running ? 0.07 : 0.04);
    armL = swing * (running ? 62 : 42);
    armR = -swing * (running ? 62 : 42);
  } else if (action === 'cheer' || action === 'wave') {
    const jump = Math.abs(Math.sin(t * 7));
    bob = jump * 85;
    squash = 0.9 + jump * 0.18;
    armL = -155 + Math.sin(t * 14) * 16;
    armR = 155 - Math.sin(t * 14) * 16;
    headTilt = Math.sin(t * 7) * 7;
  } else if (action === 'scared' || action === 'shock') {
    bob = Math.abs(Math.sin(t * 11)) * 20;
    squash = 0.95 + Math.sin(t * 24) * 0.03;
    armL = -128 + Math.sin(t * 22) * 13;
    armR = 128 - Math.sin(t * 22) * 13;
    headTilt = Math.sin(t * 15) * 6;
    lean = -4;
  } else if (action === 'laugh') {
    const shake = Math.sin(t * 16);
    bob = Math.abs(shake) * 16;
    lean = 13 + shake * 4;
    squash = 0.94 + Math.abs(shake) * 0.07;
    armL = -38 + shake * 9;
    armR = 38 - shake * 9;
    headTilt = Math.sin(t * 8) * 10;
  } else if (action === 'point') {
    bob = Math.abs(Math.sin(t * 6.5)) * 26;
    squash = 0.94 + Math.abs(Math.sin(t * 6.5)) * 0.1;
    armR = 96 + Math.sin(t * 13) * 6;
    armL = -34;
    headTilt = 6;
  } else if (action === 'think') {
    bob = Math.sin(t * 2.2) * 5;
    armR = 58;
    armL = -52;
    headTilt = 13;
    lean = 3;
  } else if (action === 'hold') {
    bob = Math.abs(Math.sin(t * 2.4)) * 12;
    armR = lookSide >= 0 ? 78 : 10;
    armL = lookSide >= 0 ? -10 : -78;
  } else if (action === 'dunk') {
    const jump = Math.max(0, Math.sin(t * 2.6));
    bob = jump * jump * 300;
    squash = 1 + jump * 0.09;
    armR = 168 - Math.max(0, Math.sin(t * 2.6 - 0.7)) * 42;
    armL = -70;
    lean = 9;
  } else if (action === 'sleeping' || expression === 'sleeping') {
    bob = Math.sin(t * 1.55) * 6;
    squash = 1 + Math.sin(t * 1.55) * 0.03;
    armL = -14;
    armR = 14;
    headTilt = 17 + Math.sin(t * 0.45) * 5;
    lean = -6;
  }

  const flatY = 1 - flattened * 0.48;
  const flatX = 1 + flattened * 0.42;
  const scaleY = squash * flatY;
  const scaleX = (2 - squash) * flatX * 0.5 + 0.5 * flatX;
  const shakeX =
    action === 'scared' ? Math.sin(frame * 1.7) * 7 : 0;
  const blinking =
    forceBlink ||
    expression === 'sleeping' ||
    ((expression === 'normal' || expression === 'determined') && frame % 96 < 4);
  const tailWag = Math.sin(frame * (walking ? 0.34 : 0.2)) * 17;
  const pupilX = lookSide * 13 + (walking ? 8 : Math.sin(t * 0.55) * 9);
  const earDroop = expression === 'scared' || dizzy ? 16 : 0;

  const legSwingL = walking ? swing * 48 : action === 'cheer' ? -17 : -6;
  const legSwingR = walking ? -swing * 48 : action === 'cheer' ? 17 : 6;

  const eye = (cx: number) => {
    if (dizzy) {
      // Spiral dizzy eye
      return (
        <g transform={`translate(${cx} -598)`} fill="none" stroke={INK} strokeWidth={8} strokeLinecap="round">
          <circle r={40} fill="#ffffff" />
          <path d={`M 0 0 m -6 0 a 6 6 0 1 1 12 0 a 13 13 0 1 1 -26 0 a 21 21 0 1 1 42 0`} transform={`rotate(${frame * 9})`} />
        </g>
      );
    }
    if (blinking) {
      return (
        <path
          d={`M ${cx - 36} -598 Q ${cx} -572 ${cx + 36} -598`}
          fill="none"
          stroke={INK}
          strokeWidth={11}
          strokeLinecap="round"
        />
      );
    }
    const wide = expression === 'scared' ? 1.18 : 1;
    return (
      <g>
        <ellipse cx={cx} cy={-598} rx={40 * wide} ry={54 * wide} fill="#ffffff" stroke={INK} strokeWidth={8} />
        <circle cx={cx + pupilX} cy={-590} r={17} fill={INK} />
        <circle cx={cx + pupilX + 6} cy={-598} r={6} fill="#ffffff" />
        {expression === 'determined' ? (
          <line
            x1={cx + (cx < 0 ? -42 : 42)}
            y1={-668}
            x2={cx + (cx < 0 ? 38 : -38)}
            y2={-646}
            stroke={INK}
            strokeWidth={13}
            strokeLinecap="round"
          />
        ) : null}
      </g>
    );
  };

  const mouth = () => {
    if (expression === 'happy' || action === 'laugh' || action === 'cheer') {
      return (
        <g>
          <path d="M -58 -492 Q 0 -408 58 -492 Q 0 -462 -58 -492 Z" fill="#7a2e2e" stroke={INK} strokeWidth={8} strokeLinejoin="round" />
          <ellipse cx={0} cy={-452} rx={30} ry={15} fill="#ff8fab" />
          <rect x={-34} y={-500} width={68} height={17} rx={7} fill="#ffffff" stroke={INK} strokeWidth={5} />
        </g>
      );
    }
    if (expression === 'scared' || action === 'shock') {
      return <ellipse cx={0} cy={-468} rx={27} ry={36} fill="#7a2e2e" stroke={INK} strokeWidth={8} />;
    }
    if (expression === 'dizzy' || dizzy) {
      return (
        <path d="M -48 -472 Q -24 -492 0 -472 Q 24 -452 48 -472" fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" />
      );
    }
    if (expression === 'sleeping') {
      return <ellipse cx={0} cy={-474} rx={15} ry={11} fill="#7a2e2e" stroke={INK} strokeWidth={6} />;
    }
    return (
      <g fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round">
        <path d="M 0 -492 Q -6 -464 -44 -472" />
        <path d="M 0 -492 Q 6 -464 44 -472" />
      </g>
    );
  };

  const arm = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 118} -392) rotate(${angle})`}>
      <path
        d={`M 0 0 Q ${side * 34} 95 ${side * 22} 185`}
        fill="none"
        stroke={BLUE}
        strokeWidth={62}
        strokeLinecap="round"
      />
      <path
        d={`M 0 0 Q ${side * 34} 95 ${side * 22} 185`}
        fill="none"
        stroke={INK}
        strokeWidth={62}
        strokeLinecap="round"
        opacity={0}
      />
      <circle cx={side * 22} cy={198} r={44} fill="#ffffff" stroke={INK} strokeWidth={8} />
      <path d={`M ${side * 4} 182 L ${side * 4} 210 M ${side * 34} 180 L ${side * 34} 212`} stroke={INK} strokeWidth={6} strokeLinecap="round" />
    </g>
  );

  const leg = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 62} -150) rotate(${angle})`}>
      <rect x={-38} y={-12} width={76} height={118} rx={34} fill={BLUE} stroke={INK} strokeWidth={8} />
      <ellipse cx={side * 6} cy={122} rx={66} ry={34} fill="#ffffff" stroke={INK} strokeWidth={8} />
      <path d={`M ${side * 30} 104 L ${side * 30} 132`} stroke={INK} strokeWidth={6} strokeLinecap="round" />
    </g>
  );

  return (
    <g transform={`translate(${shakeX} ${-bob}) rotate(${lean + slip * 26}) scale(${scaleX} ${scaleY})`}>
      {/* Tail */}
      <g transform={`translate(-105 -205) rotate(${-18 + tailWag})`}>
        <path d="M 0 0 Q -150 -30 -185 -190" fill="none" stroke={INK} strokeWidth={58} strokeLinecap="round" />
        <path d="M 0 0 Q -150 -30 -185 -190" fill="none" stroke={BLUE} strokeWidth={42} strokeLinecap="round" />
        <circle cx={-185} cy={-196} r={34} fill="#ffffff" stroke={INK} strokeWidth={8} />
      </g>
      {leg(-1, legSwingL)}
      {leg(1, legSwingR)}
      {/* Body */}
      <ellipse cx={0} cy={-285} rx={148} ry={172} fill={BLUE} stroke={INK} strokeWidth={10} />
      <ellipse cx={0} cy={-245} rx={94} ry={122} fill={CREAM} stroke={INK} strokeWidth={7} />
      {arm(-1, armL)}
      {arm(1, armR)}
      {/* Head */}
      <g transform={`translate(0 -8) rotate(${headTilt})`}>
        {/* Ears */}
        {([-1, 1] as const).map((side) => (
          <g key={side} transform={`translate(${side * 118} -712) rotate(${side * (14 + earDroop)})`}>
            <polygon points="-78,42 0,-138 82,42" fill={BLUE} stroke={INK} strokeWidth={10} strokeLinejoin="round" />
            <polygon points="-42,26 0,-82 44,26" fill={PINK} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
          </g>
        ))}
        <circle cx={0} cy={-578} r={198} fill={BLUE} stroke={INK} strokeWidth={11} />
        {/* Forehead stripes */}
        {[-62, 0, 62].map((sx) => (
          <path key={sx} d={`M ${sx} -762 Q ${sx + 8} -716 ${sx} -682`} fill="none" stroke={BLUE_DARK} strokeWidth={17} strokeLinecap="round" />
        ))}
        {/* Cheek tufts */}
        <polygon points="-196,-520 -252,-486 -192,-452" fill={BLUE} stroke={INK} strokeWidth={8} strokeLinejoin="round" />
        <polygon points="196,-520 252,-486 192,-452" fill={BLUE} stroke={INK} strokeWidth={8} strokeLinejoin="round" />
        {/* Muzzle */}
        <ellipse cx={-56} cy={-492} rx={76} ry={58} fill={CREAM} stroke={INK} strokeWidth={7} />
        <ellipse cx={56} cy={-492} rx={76} ry={58} fill={CREAM} stroke={INK} strokeWidth={7} />
        <ellipse cx={0} cy={-532} rx={34} ry={25} fill="#e63946" stroke={INK} strokeWidth={7} />
        <ellipse cx={-11} cy={-541} rx={11} ry={7} fill="#ffffff" opacity={0.75} />
        {eye(-74)}
        {eye(74)}
        {mouth()}
        {/* Blush */}
        <ellipse cx={-148} cy={-512} rx={34} ry={19} fill={PINK} opacity={0.9} />
        <ellipse cx={148} cy={-512} rx={34} ry={19} fill={PINK} opacity={0.9} />
        {/* Whiskers */}
        {([-1, 1] as const).map((side) => (
          <g key={side} stroke={INK} strokeWidth={7} strokeLinecap="round">
            <line x1={side * 118} y1={-512} x2={side * 238} y2={-536} />
            <line x1={side * 122} y1={-486} x2={side * 244} y2={-478} />
            <line x1={side * 116} y1={-460} x2={side * 228} y2={-424} />
          </g>
        ))}
        {expression === 'sleeping' ? (
          <text x={185} y={-700} fontSize={92} fontWeight={900} fill="#6a4c93" stroke="#ffffff" strokeWidth={3}>
            Z z
          </text>
        ) : null}
      </g>
    </g>
  );
};

// ---------------------------------------------------------------------------
// Cockroach buddy (local coords: feet at 0,0, ~300px tall)
// ---------------------------------------------------------------------------

interface RoachProps {
  frame: number;
  color: string;
  belly: string;
  phase: number;
  mode: 'scuttle' | 'stack' | 'dance' | 'hide' | 'wave';
  flip: number;
}

const Cockroach: React.FC<RoachProps> = ({frame, color, belly, phase, mode, flip}) => {
  const t = frame / 24 + phase;
  const dancing = mode === 'dance' || mode === 'stack' || mode === 'wave';
  const bob = dancing
    ? Math.abs(Math.sin(t * 8)) * 30
    : Math.abs(Math.sin(t * 11)) * 9;
  const hideCycle = ((frame + phase * 57) % 150) / 150;
  const hidden = mode === 'hide' && hideCycle > 0.72;
  const squash = hidden ? 0.42 : 1 + Math.sin(t * (dancing ? 16 : 9)) * 0.05;
  const tilt = dancing ? Math.sin(t * 8) * 9 : Math.sin(t * 5) * 4;
  const antennaWiggle = Math.sin(frame * 0.32 + phase * 3) * 13;
  const scuttle = Math.sin(frame * 0.55 + phase * 4) * (mode === 'scuttle' ? 22 : 8);

  return (
    <g transform={`scale(${flip} 1) translate(0 ${-bob}) rotate(${tilt}) scale(${2 - squash > 1.3 ? 1.25 : 1} ${squash})`}>
      {/* Six legs */}
      {([-1, 1] as const).map((side) =>
        [0, 1, 2].map((i) => (
          <g
            key={`${side}-${i}`}
            transform={`translate(${side * 62} ${-78 + i * 34}) rotate(${side * (38 + (i - 1) * 20) + (i % 2 === 0 ? scuttle : -scuttle) * side})`}
          >
            <line x1={0} y1={0} x2={side * 58} y2={52} stroke={INK} strokeWidth={15} strokeLinecap="round" />
            <ellipse cx={side * 66} cy={58} rx={22} ry={13} fill={INK} />
          </g>
        )),
      )}
      {/* Wings */}
      <ellipse cx={-78} cy={-168} rx={42} ry={96} fill="#ffffff" opacity={0.5} stroke={INK} strokeWidth={6} transform="rotate(24 -78 -168)" />
      <ellipse cx={78} cy={-168} rx={42} ry={96} fill="#ffffff" opacity={0.5} stroke={INK} strokeWidth={6} transform="rotate(-24 78 -168)" />
      {/* Body */}
      <ellipse cx={0} cy={-128} rx={88} ry={118} fill={color} stroke={INK} strokeWidth={9} />
      <ellipse cx={0} cy={-105} rx={56} ry={86} fill={belly} stroke={INK} strokeWidth={6} />
      {[-158, -118, -78].map((sy) => (
        <path key={sy} d={`M -52 ${sy} Q 0 ${sy + 20} 52 ${sy}`} fill="none" stroke={INK} strokeWidth={6} opacity={0.55} />
      ))}
      {/* Arms */}
      {([-1, 1] as const).map((side) => {
        const waveAngle =
          mode === 'wave' && side === 1
            ? -150 + Math.sin(frame * 0.35 + phase) * 28
            : dancing
              ? side * -118 + Math.sin(t * 16) * 18 * side
              : side * 24 + Math.sin(t * 9) * 12;
        return (
          <g key={side} transform={`translate(${side * 76} -178) rotate(${waveAngle})`}>
            <line x1={0} y1={0} x2={side * 16} y2={72} stroke={color} strokeWidth={30} strokeLinecap="round" />
            <circle cx={side * 18} cy={82} r={21} fill={belly} stroke={INK} strokeWidth={6} />
          </g>
        );
      })}
      {/* Head */}
      <g transform={`translate(0 -262) rotate(${Math.sin(t * 4.2) * 6})`}>
        {([-1, 1] as const).map((side) => (
          <g key={side} transform={`translate(${side * 34} -52) rotate(${side * (16 + antennaWiggle)})`}>
            <path d={`M 0 0 Q ${side * 44} -78 ${side * 96} -104`} fill="none" stroke={INK} strokeWidth={11} strokeLinecap="round" />
            <circle cx={side * 100} cy={-106} r={17} fill="#ffd93b" stroke={INK} strokeWidth={6} />
          </g>
        ))}
        <circle r={76} fill={color} stroke={INK} strokeWidth={9} />
        <ellipse cx={0} cy={34} rx={44} ry={32} fill={belly} stroke={INK} strokeWidth={5} />
        {[-30, 30].map((ex) => (
          <g key={ex}>
            <ellipse cx={ex} cy={-16} rx={25} ry={34} fill="#ffffff" stroke={INK} strokeWidth={6} />
            <circle cx={ex + Math.sin(t * 2.4) * 7} cy={-8} r={11} fill={INK} />
            <circle cx={ex + 4} cy={-15} r={4} fill="#ffffff" />
          </g>
        ))}
        <path d="M -30 38 Q 0 62 30 38" fill="none" stroke={INK} strokeWidth={8} strokeLinecap="round" />
        <ellipse cx={-54} cy={22} rx={17} ry={10} fill={PINK} opacity={0.9} />
        <ellipse cx={54} cy={22} rx={17} ry={10} fill={PINK} opacity={0.9} />
        {/* Teeth grin */}
        <rect x={-17} y={42} width={34} height={17} rx={5} fill="#ffffff" stroke={INK} strokeWidth={4} />
        <line x1={0} y1={42} x2={0} y2={59} stroke={INK} strokeWidth={4} />
      </g>
    </g>
  );
};

// ---------------------------------------------------------------------------
// Simple 2D partner character (Mom / Ben / Teacher / Bully / Girl)
// ---------------------------------------------------------------------------

const PARTNER_STYLE: Record<string, {body: string; hair: string; skin: string}> = {
  mom: {body: '#ff8fab', hair: '#6b3f1d', skin: '#ffd9b8'},
  ben: {body: '#ff9e9e', hair: '#26221f', skin: '#f2c79b'},
  teacher: {body: '#b8c7e8', hair: '#b8bcc2', skin: '#eec39a'},
  bully: {body: '#c3b2e8', hair: '#17120e', skin: '#e8b98d'},
  girl: {body: '#ffb3c8', hair: '#17120e', skin: '#ffd9b8'},
};

const Partner: React.FC<{
  frame: number;
  variant: string;
  action: string;
  expression: string;
}> = ({frame, variant, action, expression}) => {
  const style = PARTNER_STYLE[variant] ?? PARTNER_STYLE.ben;
  const t = frame / 24 + 1.3;
  const jump =
    action === 'cheer' || action === 'wave'
      ? Math.abs(Math.sin(t * 7)) * 62
      : action === 'laugh'
        ? Math.abs(Math.sin(t * 16)) * 14
        : Math.abs(Math.sin(t * 3.2)) * 10;
  const armUp = action === 'cheer' || action === 'shock' || action === 'scared';
  const armL = armUp ? -142 + Math.sin(t * 13) * 13 : action === 'hold' ? -76 : -14 + Math.sin(t * 2.8) * 11;
  const armR = armUp ? 142 - Math.sin(t * 13) * 13 : action === 'wave' ? 152 + Math.sin(t * 12) * 24 : 14 - Math.sin(t * 2.8) * 11;
  const tilt = action === 'laugh' ? Math.sin(t * 16) * 5 + 7 : Math.sin(t * 1.6) * 3;
  const female = variant === 'mom' || variant === 'girl';

  const arm = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 102} -408) rotate(${angle})`}>
      <line x1={0} y1={0} x2={side * 18} y2={168} stroke={style.body} strokeWidth={56} strokeLinecap="round" />
      <circle cx={side * 20} cy={184} r={36} fill={style.skin} stroke={INK} strokeWidth={8} />
    </g>
  );

  return (
    <g transform={`translate(0 ${-jump}) rotate(${tilt})`}>
      {/* Legs + shoes */}
      {([-1, 1] as const).map((side) => (
        <g key={side}>
          <rect x={side * 58 - 34} y={-178} width={68} height={150} rx={26} fill={female ? style.skin : '#3a5a9c'} stroke={INK} strokeWidth={8} />
          <ellipse cx={side * 58 + 8} cy={-16} rx={58} ry={28} fill={variant === 'bully' ? '#e63b4e' : '#ffffff'} stroke={INK} strokeWidth={8} />
        </g>
      ))}
      {/* Body / dress */}
      {female ? (
        <polygon points="-96,-452 96,-452 152,-150 -152,-150" fill={style.body} stroke={INK} strokeWidth={10} strokeLinejoin="round" />
      ) : (
        <rect x={-112} y={-462} width={224} height={318} rx={52} fill={style.body} stroke={INK} strokeWidth={10} />
      )}
      {variant === 'teacher' ? (
        <polygon points="-22,-452 22,-452 12,-300 0,-262 -12,-300" fill="#e63b4e" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      ) : null}
      {variant === 'bully' ? (
        <path d="M -62 -430 Q 0 -356 62 -430" fill="none" stroke="#ffd93b" strokeWidth={17} strokeLinecap="round" />
      ) : null}
      {arm(-1, armL)}
      {arm(1, armR)}
      {/* Head */}
      <g transform={`rotate(${Math.sin(t * 1.9) * 4})`}>
        {female ? (
          <path d="M -128 -560 Q -140 -760 0 -772 Q 140 -760 128 -560 L 142 -392 Q 70 -440 0 -428 Q -70 -440 -142 -392 Z" fill={style.hair} stroke={INK} strokeWidth={9} strokeLinejoin="round" />
        ) : null}
        <circle cx={0} cy={-592} r={128} fill={style.skin} stroke={INK} strokeWidth={10} />
        {!female ? (
          <path d="M -128 -612 Q -118 -738 8 -742 Q 126 -736 128 -612 Q 62 -678 0 -664 Q -70 -678 -128 -612 Z" fill={style.hair} stroke={INK} strokeWidth={8} strokeLinejoin="round" />
        ) : (
          <path d="M -126 -618 Q -60 -730 70 -716 Q 128 -700 126 -618 Q 40 -682 -40 -664 Q -104 -652 -126 -618 Z" fill={style.hair} stroke={INK} strokeWidth={8} strokeLinejoin="round" />
        )}
        {female ? (
          <g transform="translate(88 -712)">
            <polygon points="0,0 -58,-34 -58,34" fill="#e63b4e" stroke={INK} strokeWidth={7} strokeLinejoin="round" />
            <polygon points="0,0 58,-34 58,34" fill="#e63b4e" stroke={INK} strokeWidth={7} strokeLinejoin="round" />
            <circle r={17} fill="#ffd93b" stroke={INK} strokeWidth={6} />
          </g>
        ) : null}
        {variant === 'bully' ? (
          <g>
            <rect x={-104} y={-640} width={208} height={58} rx={26} fill="#17120e" stroke={INK} strokeWidth={7} />
            <line x1={-70} y1={-628} x2={-34} y2={-600} stroke="#ffffff" strokeWidth={9} strokeLinecap="round" opacity={0.65} />
            <line x1={34} y1={-628} x2={70} y2={-600} stroke="#ffffff" strokeWidth={9} strokeLinecap="round" opacity={0.65} />
          </g>
        ) : (
          [-46, 46].map((ex) => (
            <g key={ex}>
              <ellipse cx={ex} cy={-606} rx={26} ry={36} fill="#ffffff" stroke={INK} strokeWidth={6} />
              <circle cx={ex} cy={-598} r={12} fill={INK} />
              <circle cx={ex + 4} cy={-604} r={4} fill="#ffffff" />
            </g>
          ))
        )}
        {variant === 'ben' || variant === 'teacher' ? (
          <g fill="none" stroke={INK} strokeWidth={8}>
            <circle cx={-46} cy={-606} r={42} />
            <circle cx={46} cy={-606} r={42} />
            <line x1={-4} y1={-612} x2={4} y2={-612} />
          </g>
        ) : null}
        {expression === 'scared' || action === 'shock' ? (
          <ellipse cx={0} cy={-512} rx={22} ry={30} fill="#7a2e2e" stroke={INK} strokeWidth={7} />
        ) : (
          <path d="M -42 -524 Q 0 -478 42 -524 Q 0 -502 -42 -524 Z" fill="#7a2e2e" stroke={INK} strokeWidth={7} strokeLinejoin="round" />
        )}
        <ellipse cx={-88} cy={-540} rx={25} ry={14} fill={PINK} opacity={0.9} />
        <ellipse cx={88} cy={-540} rx={25} ry={14} fill={PINK} opacity={0.9} />
      </g>
    </g>
  );
};

// ---------------------------------------------------------------------------
// Slapstick props / effects
// ---------------------------------------------------------------------------

const BananaPeel: React.FC<{x: number; y: number}> = ({x, y}) => (
  <g transform={`translate(${x} ${y})`} stroke={INK} strokeWidth={7} strokeLinejoin="round">
    <ellipse cx={0} cy={6} rx={88} ry={17} fill={INK} opacity={0.16} stroke="none" />
    {[-58, -20, 20, 58].map((a) => (
      <path
        key={a}
        d="M 0 0 Q 16 -62 52 -84 Q 30 -30 12 2 Z"
        fill="#ffd93b"
        transform={`rotate(${a})`}
      />
    ))}
    <rect x={-9} y={-34} width={18} height={38} rx={8} fill="#8a5a2b" />
  </g>
);

const Cheese: React.FC<{x: number; y: number; s?: number}> = ({x, y, s = 1}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} stroke={INK} strokeWidth={8} strokeLinejoin="round">
    <ellipse cx={0} cy={10} rx={125} ry={20} fill={INK} opacity={0.16} stroke="none" />
    <polygon points="-125,0 125,0 30,-128" fill="#ffd93b" />
    <polygon points="-125,0 125,0 108,34 -108,34" fill="#f4a261" />
    <circle cx={-38} cy={-42} r={24} fill="#f4a261" stroke="none" />
    <circle cx={42} cy={-66} r={17} fill="#f4a261" stroke="none" />
    <circle cx={68} cy={-26} r={13} fill="#f4a261" stroke="none" />
  </g>
);

const StarBurst: React.FC<{x: number; y: number; frame: number; amount: number}> = ({
  x,
  y,
  frame,
  amount,
}) => (
  <g transform={`translate(${x} ${y})`} opacity={amount}>
    {Array.from({length: 8}, (_, i) => {
      const a = (i * Math.PI) / 4 + frame * 0.03;
      const r1 = 235;
      const r2 = 235 + 95 * amount + Math.sin(frame * 0.4 + i * 2) * 18;
      return (
        <line
          key={i}
          x1={Math.cos(a) * r1}
          y1={Math.sin(a) * r1}
          x2={Math.cos(a) * r2}
          y2={Math.sin(a) * r2}
          stroke="#ffd93b"
          strokeWidth={20}
          strokeLinecap="round"
        />
      );
    })}
    {Array.from({length: 6}, (_, i) => {
      const a = frame * 0.09 + (i * Math.PI) / 3;
      const sx = Math.cos(a) * 265;
      const sy = Math.sin(a) * 120 - 60;
      return (
        <path
          key={`s-${i}`}
          d={`M ${sx} ${sy - 34} L ${sx + 10} ${sy - 10} L ${sx + 34} ${sy} L ${sx + 10} ${sy + 10} L ${sx} ${sy + 34} L ${sx - 10} ${sy + 10} L ${sx - 34} ${sy} L ${sx - 10} ${sy - 10} Z`}
          fill="#ffd93b"
          stroke={INK}
          strokeWidth={5}
          strokeLinejoin="round"
        />
      );
    })}
  </g>
);

const Hearts: React.FC<{x: number; y: number; amount: number; frame: number}> = ({
  x,
  y,
  amount,
  frame,
}) => (
  <g opacity={amount}>
    {[-150, -52, 52, 150].map((hx, i) => {
      const hy = y - amount * 190 - i * 34 + Math.sin(frame * 0.18 + i * 2) * 12;
      const s = 0.75 + i * 0.16;
      return (
        <path
          key={i}
          d="M 0 34 C -58 -14 -34 -62 0 -34 C 34 -62 58 -14 0 34 Z"
          fill="#ff5d8f"
          stroke={INK}
          strokeWidth={6}
          strokeLinejoin="round"
          transform={`translate(${x + hx} ${hy}) scale(${s})`}
        />
      );
    })}
  </g>
);

const MotionLines: React.FC<{x: number; y: number; frame: number; dir: number}> = ({
  x,
  y,
  frame,
  dir,
}) => (
  <g stroke="#ffffff" strokeWidth={17} strokeLinecap="round" opacity={0.92}>
    {[-330, -210, -90, 30].map((dy, i) => {
      const len = 150 + ((frame * 23 + i * 67) % 130);
      const sx = x - dir * 235;
      return (
        <line
          key={i}
          x1={sx}
          y1={y + dy}
          x2={sx - dir * len}
          y2={y + dy}
        />
      );
    })}
  </g>
);

const CrowdRow: React.FC<{frame: number}> = ({frame}) => (
  <g>
    {[-3.4, -2.3, -1.2, 1.2, 2.3, 3.4].map((cx, i) => {
      const bob = Math.abs(Math.sin(frame * 0.14 + i * 1.4)) * 34;
      const cols = ['#ff9e9e', '#a0e7a0', '#ffd93b', '#b8c7e8', '#ffb3c8', '#9be7d8'];
      return (
        <g key={i} transform={`translate(${px(cx)} ${1335 - bob})`}>
          <rect x={-72} y={-58} width={144} height={150} rx={42} fill={cols[i]} stroke={INK} strokeWidth={8} />
          <circle cy={-128} r={76} fill="#ffd9b8" stroke={INK} strokeWidth={8} />
          <path d="M -76 -146 Q -60 -216 20 -210 Q 76 -202 76 -146 Q 20 -182 -30 -172 Q -66 -164 -76 -146 Z" fill={i % 2 ? '#26221f' : '#6b3f1d'} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
          <circle cx={-27} cy={-128} r={9} fill={INK} />
          <circle cx={27} cy={-128} r={9} fill={INK} />
          <path d="M -26 -96 Q 0 -70 26 -96" fill="none" stroke={INK} strokeWidth={8} strokeLinecap="round" />
          <line x1={-66} y1={-30} x2={-118} y2={-118 + Math.sin(frame * 0.3 + i) * 22} stroke={cols[i]} strokeWidth={38} strokeLinecap="round" />
          <line x1={66} y1={-30} x2={118} y2={-118 - Math.sin(frame * 0.3 + i) * 22} stroke={cols[i]} strokeWidth={38} strokeLinecap="round" />
        </g>
      );
    })}
  </g>
);

// ---------------------------------------------------------------------------
// Scene assembly
// ---------------------------------------------------------------------------

const ROACH_COLORS = [
  {color: '#a06a35', belly: '#f2d5a7'},
  {color: '#8e6cc8', belly: '#e3d7ff'},
  {color: '#7d8ca3', belly: '#dde6f2'},
];

export const OggyCartoon: React.FC<Props> = ({
  frame,
  fps,
  beat,
  progress,
  secondsIntoBeat,
}) => {
  const beatDuration = Math.max(0.001, beat.end - beat.start);
  const teleportTime =
    beat.teleportAt !== null ? beat.start + beat.teleportAt * beatDuration : null;
  const teleportFrame =
    teleportTime !== null ? Math.round(teleportTime * fps) : null;
  const framesSinceTeleport =
    teleportFrame !== null ? frame - teleportFrame : null;
  const teleported = framesSinceTeleport !== null && framesSinceTeleport >= 0;
  const secondsSinceTeleport =
    teleported && framesSinceTeleport !== null ? framesSinceTeleport / fps : null;

  // Hero placement (mirrors 3D logic).
  let heroX: number;
  if (beat.teleportAt !== null) {
    heroX = (teleported ? beat.hussTo : beat.hussFrom)[0];
  } else if (
    beat.hussAction === 'walk' &&
    Math.abs(beat.hussTo[0] - beat.hussFrom[0]) < 0.05
  ) {
    heroX = lerp(-1.7, 1.7, progress); // chase across the frame
  } else {
    heroX = lerp(beat.hussFrom[0], beat.hussTo[0], easeInOut(progress));
  }

  const showOther = beat.otherVariant !== null && beat.otherAction !== 'missing';
  const holding = beat.otherAction === 'hold' || beat.hussAction === 'hold';
  const isEnding = beat.id === 'ending_loop';
  let otherX = beat.otherSide === 0 ? 0 : beat.otherSide * (holding ? 1.45 : 1.6);
  let otherAction = beat.otherAction;
  let otherExpression = beat.otherExpression;
  if (showOther && beat.otherSide !== 0 && !isEnding) {
    heroX =
      beat.otherSide > 0
        ? Math.min(heroX, otherX - 1.65)
        : Math.max(heroX, otherX + 1.65);
  }

  let heroVisible = true;
  if (isEnding) {
    otherX = -1.1;
    if (!teleported) {
      heroX = 0.85;
    } else if (progress > 0.9) {
      heroX = 1.75;
      otherAction = 'laugh';
      otherExpression = 'happy';
    } else {
      heroVisible = false;
      const sincePop = secondsSinceTeleport ?? 0;
      otherAction = sincePop < 1.1 ? 'shock' : 'laugh';
      otherExpression = sincePop < 1.1 ? 'scared' : 'happy';
    }
  }

  // Action emphasis like the 3D mode.
  const shotIndex = Math.floor(secondsIntoBeat / 2.6);
  let heroAction = beat.hussAction;
  if (
    beat.hussExpression === 'happy' &&
    (heroAction === 'idle' || heroAction === 'point')
  ) {
    heroAction = 'cheer';
  } else if (heroAction === 'idle') {
    if (isEnding && progress > 0.45) {
      heroAction = 'cheer';
    } else if (shotIndex === 1) {
      heroAction = 'point';
    } else if (shotIndex === 2) {
      heroAction = 'laugh';
    } else if (shotIndex === 3) {
      heroAction = 'cheer';
    }
  }

  // Teleport pop + spin.
  let heroScale = 1;
  if (teleported && framesSinceTeleport !== null && framesSinceTeleport < fps) {
    const pop = spring({
      frame: framesSinceTeleport,
      fps,
      config: {damping: 9, stiffness: 180, mass: 0.8},
    });
    heroScale = 0.45 + 0.55 * pop;
  }
  const spin =
    secondsSinceTeleport !== null && secondsSinceTeleport < 0.4
      ? easeInOut(secondsSinceTeleport / 0.4) * 360
      : 0;
  const forceBlink =
    teleportFrame !== null && frame < teleportFrame && frame >= teleportFrame - 3;

  // Slapstick impact flatten + dizzy on wardrobe / fridge arrivals.
  const impactBeat = beat.id === 'wardrobe' || beat.id === 'fridge';
  let flattened = 0;
  let dizzy = beat.hussExpression === 'dizzy';
  if (impactBeat && secondsSinceTeleport !== null) {
    if (secondsSinceTeleport < 0.32) {
      flattened = Math.sin((secondsSinceTeleport / 0.32) * Math.PI);
    } else if (secondsSinceTeleport < 1.25) {
      dizzy = true;
    }
  }
  const starAmount =
    impactBeat && secondsSinceTeleport !== null && secondsSinceTeleport < 1.25
      ? 1 - secondsSinceTeleport / 1.25
      : 0;

  // Banana-peel slip on street / park walks and runs.
  const slipZone = beat.location === 'street' || beat.location === 'park';
  const slipPhase = Math.sin(frame * 0.075);
  const slip =
    slipZone && (heroAction === 'walk' || heroAction === 'run') && slipPhase > 0.86
      ? (slipPhase - 0.86) / 0.14
      : 0;
  const chase =
    heroAction === 'run' || beat.id === 'sneeze_chain' || slip > 0;
  const moveDir =
    beat.hussTo[0] >= beat.hussFrom[0] ? 1 : -1;

  const happyBeat =
    beat.hussExpression === 'happy' ||
    heroAction === 'cheer' ||
    heroAction === 'laugh';

  // Cockroach placement.
  const roachPop =
    secondsIntoBeat < 0.4
      ? 0.5 +
        0.5 *
          spring({
            frame: Math.round(secondsIntoBeat * fps),
            fps,
            config: {damping: 10, stiffness: 200, mass: 0.7},
          })
      : 1;
  const stackSide = showOther && beat.otherSide < 0 ? 1 : -1;
  const roaches = ROACH_COLORS.map((c, i) => {
    let rx: number;
    let ry = GROUND + 26;
    let mode: RoachProps['mode'] = 'scuttle';
    if (isEnding) {
      mode = 'wave';
      rx = px(-2.15 + i * 0.78);
      ry = GROUND + 30;
    } else if (happyBeat) {
      // Pyramid stack beside the hero.
      mode = i === 2 ? 'dance' : 'stack';
      const baseX = heroX + stackSide * 1.5;
      rx = px(baseX + (i === 0 ? -0.42 : i === 1 ? 0.42 : 0));
      ry = GROUND + 26 - (i === 2 ? 265 : 0);
    } else if (
      beat.id === 'wardrobe' ||
      beat.id === 'teachers_desk' ||
      beat.location === 'rooftop'
    ) {
      mode = 'hide';
      rx = px([-2.45, 2.45, -1.55][i]);
      ry = GROUND + 30;
    } else {
      // Scuttle in an orbit around the hero's feet.
      const angle = frame * 0.021 * (i + 1) + i * 2.1;
      rx = px(
        Math.max(-2.75, Math.min(2.75, heroX + Math.cos(angle) * 1.45)),
      );
      ry = GROUND + 34 + Math.sin(angle) * 42;
      mode = beat.id === 'sneeze_chain' ? 'dance' : 'scuttle';
    }
    const twirl =
      secondsSinceTeleport !== null && secondsSinceTeleport < 0.45
        ? easeInOut(secondsSinceTeleport / 0.45) * 360
        : 0;
    return {...c, rx, ry, mode, twirl, flip: rx < px(heroX) ? 1 : -1};
  });

  const heartAmount =
    secondsSinceTeleport !== null && secondsSinceTeleport < 0.7
      ? 1 - secondsSinceTeleport / 0.7
      : 0;

  return (
    <AbsoluteFill>
      <svg
        width={1080}
        height={1920}
        viewBox="0 0 1080 1920"
        style={{display: 'block'}}
      >
        <Background location={beat.location} frame={frame} />

        {/* Floating sparkles */}
        {Array.from({length: 7}, (_, i) => {
          const sx = 90 + ((i * 157) % 900);
          const sy = 620 + ((i * 211) % 620) + Math.sin(frame * 0.06 + i * 2) * 22;
          const tw = 0.55 + Math.sin(frame * 0.11 + i * 1.7) * 0.45;
          return (
            <path
              key={i}
              d={`M ${sx} ${sy - 30 * tw} L ${sx + 9 * tw} ${sy - 9 * tw} L ${sx + 30 * tw} ${sy} L ${sx + 9 * tw} ${sy + 9 * tw} L ${sx} ${sy + 30 * tw} L ${sx - 9 * tw} ${sy + 9 * tw} L ${sx - 30 * tw} ${sy} L ${sx - 9 * tw} ${sy - 9 * tw} Z`}
              fill="#fff3b0"
              stroke={INK}
              strokeWidth={4}
              strokeLinejoin="round"
              opacity={0.55 + tw * 0.45}
            />
          );
        })}

        {beat.crowd ? <CrowdRow frame={frame} /> : null}

        {/* Slapstick props */}
        {slipZone ? <BananaPeel x={px(heroX + 1.05)} y={GROUND + 44} /> : null}
        {beat.location === 'kitchen' || beat.location === 'park' ? (
          <Cheese x={px(-2.35)} y={GROUND + 40} s={0.95} />
        ) : null}
        {beat.location === 'street' ? (
          <Cheese x={px(2.5)} y={GROUND + 46} s={0.8} />
        ) : null}

        {/* Partner */}
        {showOther && beat.otherVariant ? (
          <g transform={`translate(${px(otherX)} ${GROUND})`}>
            <ellipse cx={0} cy={8} rx={150} ry={30} fill={INK} opacity={0.18} />
            <Partner
              frame={frame}
              variant={beat.otherVariant}
              action={otherAction}
              expression={otherExpression}
            />
          </g>
        ) : null}

        {/* Motion lines behind hero on chase beats */}
        {chase && heroVisible ? (
          <MotionLines x={px(heroX)} y={GROUND - 240} frame={frame} dir={moveDir} />
        ) : null}

        {/* Hero */}
        {heroVisible ? (
          <g
            transform={`translate(${px(heroX)} ${GROUND}) rotate(${spin}) scale(${heroScale})`}
          >
            <ellipse cx={0} cy={10} rx={185} ry={36} fill={INK} opacity={0.2} />
            <CatHero
              frame={frame}
              action={heroAction}
              expression={beat.hussExpression}
              forceBlink={forceBlink}
              dizzy={dizzy}
              flattened={flattened}
              slip={slip}
              lookSide={beat.otherVariant ? beat.otherSide : 0}
            />
          </g>
        ) : null}

        {starAmount > 0 && heroVisible ? (
          <StarBurst
            x={px(heroX)}
            y={GROUND - 590}
            frame={frame}
            amount={starAmount}
          />
        ) : null}
        {heartAmount > 0 ? (
          <Hearts
            x={px(isEnding ? 0.85 : heroX)}
            y={GROUND - 780}
            amount={heartAmount}
            frame={frame}
          />
        ) : null}

        {/* Teleport ring */}
        {secondsSinceTeleport !== null && secondsSinceTeleport < 0.55 ? (
          <ellipse
            cx={px(isEnding ? 0.85 : heroX)}
            cy={GROUND - 330}
            rx={120 + secondsSinceTeleport * 520}
            ry={(120 + secondsSinceTeleport * 520) * 1.55}
            fill="none"
            stroke="#ffd93b"
            strokeWidth={20}
            opacity={1 - secondsSinceTeleport / 0.55}
          />
        ) : null}

        {/* Cockroach buddies */}
        {roaches.map((r, i) => (
          <g
            key={i}
            transform={`translate(${r.rx} ${r.ry}) rotate(${r.twirl}) scale(${roachPop})`}
          >
            <ellipse cx={0} cy={8} rx={105} ry={24} fill={INK} opacity={0.18} />
            <Cockroach
              frame={frame}
              color={r.color}
              belly={r.belly}
              phase={i * 1.7 + 0.6}
              mode={r.mode}
              flip={r.flip}
            />
          </g>
        ))}

        {/* Falling petals outdoors */}
        {slipZone
          ? Array.from({length: 14}, (_, i) => {
              const fall = ((frame * 0.0075 + i * 0.173) % 1 + 1) % 1;
              const petalX =
                60 + ((i * 149) % 960) + Math.sin(frame * 0.045 + i * 2.1) * 42;
              const petalY = 240 + fall * 1330;
              return (
                <ellipse
                  key={i}
                  cx={petalX}
                  cy={petalY}
                  rx={19}
                  ry={12}
                  fill={i % 3 === 0 ? '#ffd6f2' : PINK}
                  stroke={INK}
                  strokeWidth={4}
                  transform={`rotate(${frame * 2.4 + i * 47} ${petalX} ${petalY})`}
                  opacity={0.92}
                />
              );
            })
          : null}
      </svg>
    </AbsoluteFill>
  );
};
