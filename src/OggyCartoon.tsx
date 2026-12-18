import React, {useLayoutEffect, useMemo} from 'react';
import {AbsoluteFill, spring} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Oggy mode, 3D Pixar-style: fluffy blue cat hero, glossy cockroach buddies,
// chunky gold "OGGY" opening title card on deep purple, saturated
// purple/blue/gold/red palette, soft cinematic lighting faked cheaply.
//
// Perf invariants (same as Roblox mode, SwiftShader-safe):
//  - antialias: false, dpr 1, NO shadow maps (blob shadows only)
//  - max 1 pointLight (night sets / title card)
//  - Lambert on characters + hero props; sets are unlit meshBasicMaterial
//    with directional shading baked into vertex colours
//  - gloss = white highlight decals + gradient vertex colours (no Standard)
//  - deterministic, frame-driven animation only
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

type V3 = [number, number, number];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);
const easeInOut = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const clampX = (v: number) => Math.max(-2.75, Math.min(2.75, v));

// Palette: saturated purple / blue / gold / red, Pixar-cinematic.
const BLUE = '#2f7fe8';
const BLUE_LIGHT = '#5aa7ff';
const BLUE_DARK = '#1d56b8';
const CREAM = '#fff1d4';
const GOLD = '#f6b81f';
const GOLD_LIGHT = '#ffd95e';
const RED = '#e8323e';
const PINK = '#ff9ec7';
const PURPLE_DEEP = '#2a1160';
const INK = '#241536';

// ---------------------------------------------------------------------------
// Shared unit geometries + baked vertex shading for unlit set pieces
// ---------------------------------------------------------------------------

function shadeGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = geo.attributes.normal;
  const colors = new Float32Array(normal.count * 3);
  for (let i = 0; i < normal.count; i++) {
    const nx = normal.getX(i);
    const ny = normal.getY(i);
    const nz = normal.getZ(i);
    let shade: number;
    if (Math.abs(ny) > 0.9) {
      shade = ny > 0 ? 1.12 : 0.52;
    } else if (Math.abs(nz) > 0.9) {
      shade = nz > 0 ? 1.0 : 0.66;
    } else if (Math.abs(nx) > 0.9) {
      shade = nx > 0 ? 0.85 : 0.66;
    } else {
      shade = 0.72 + 0.46 * Math.max(0, nx * 0.45 + ny * 0.55 + nz * 0.72);
    }
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

interface UnitGeos {
  box: THREE.BufferGeometry;
  boxShaded: THREE.BufferGeometry;
  sphereHi: THREE.BufferGeometry;
  sphereHiShaded: THREE.BufferGeometry;
  sphereLo: THREE.BufferGeometry;
  sphereLoShaded: THREE.BufferGeometry;
  cyl: THREE.BufferGeometry;
  cylShaded: THREE.BufferGeometry;
  cone: THREE.BufferGeometry;
  coneShaded: THREE.BufferGeometry;
  plane: THREE.BufferGeometry;
  circle: THREE.BufferGeometry;
  star: THREE.BufferGeometry;
  heart: THREE.BufferGeometry;
  triangle: THREE.BufferGeometry;
}

let unitGeos: UnitGeos | null = null;
function geos(): UnitGeos {
  if (unitGeos) {
    return unitGeos;
  }
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 1 : 0.45;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) {
      starShape.moveTo(x, y);
    } else {
      starShape.lineTo(x, y);
    }
  }
  starShape.closePath();
  const heartShape = new THREE.Shape();
  heartShape.moveTo(0, -0.85);
  heartShape.bezierCurveTo(-1.15, -0.05, -0.72, 0.95, 0, 0.42);
  heartShape.bezierCurveTo(0.72, 0.95, 1.15, -0.05, 0, -0.85);
  const triShape = new THREE.Shape();
  triShape.moveTo(-0.5, 0.5);
  triShape.lineTo(0.5, 0.5);
  triShape.lineTo(0, -0.5);
  triShape.closePath();
  unitGeos = {
    box: new THREE.BoxGeometry(1, 1, 1),
    boxShaded: shadeGeometry(new THREE.BoxGeometry(1, 1, 1)),
    sphereHi: new THREE.SphereGeometry(1, 22, 16),
    sphereHiShaded: shadeGeometry(new THREE.SphereGeometry(1, 20, 14)),
    sphereLo: new THREE.SphereGeometry(1, 12, 9),
    sphereLoShaded: shadeGeometry(new THREE.SphereGeometry(1, 12, 9)),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
    cylShaded: shadeGeometry(new THREE.CylinderGeometry(1, 1, 1, 14)),
    cone: new THREE.ConeGeometry(1, 1, 14),
    coneShaded: shadeGeometry(new THREE.ConeGeometry(1, 1, 12)),
    plane: new THREE.PlaneGeometry(1, 1),
    circle: new THREE.CircleGeometry(1, 24),
    star: new THREE.ShapeGeometry(starShape),
    heart: new THREE.ShapeGeometry(heartShape),
    triangle: new THREE.ShapeGeometry(triShape),
  };
  return unitGeos;
}

// ---------------------------------------------------------------------------
// Procedural canvas textures (cached): gradients, glow, blob shadow, text
// ---------------------------------------------------------------------------

const textureCache = new Map<string, THREE.CanvasTexture>();
function cachedTexture(
  key: string,
  factory: () => THREE.CanvasTexture,
): THREE.CanvasTexture {
  let tex = textureCache.get(key);
  if (!tex) {
    tex = factory();
    textureCache.set(key, tex);
  }
  return tex;
}

function makeTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2d canvas context unavailable');
  }
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

function gradientTexture(top: string, mid: string, bottom: string) {
  return cachedTexture(`grad-${top}-${mid}-${bottom}`, () =>
    makeTexture(64, 512, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, top);
      g.addColorStop(0.55, mid);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 512);
    }),
  );
}

function radialTexture(key: string) {
  return cachedTexture(key, () =>
    makeTexture(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }),
  );
}

function textTexture(text: string, fg: string, bg: string) {
  return cachedTexture(`text-${text}-${fg}-${bg}`, () =>
    makeTexture(512, 256, (ctx) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = fg;
      ctx.font = "900 92px 'Noto Sans Devanagari', 'Arial Black', sans-serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = text.split('\n');
      lines.forEach((line, i) => {
        ctx.fillText(line, 256, 128 + (i - (lines.length - 1) / 2) * 104);
      });
    }),
  );
}

// ---------------------------------------------------------------------------
// Primitive mesh helpers
// ---------------------------------------------------------------------------

type MatKind = 'basic' | 'lambert';

interface PrimProps {
  p?: V3;
  r?: V3;
  s?: V3;
  c?: string;
  mat?: MatKind;
  opacity?: number;
  emissive?: string;
  renderOrder?: number;
}

const Mat: React.FC<{
  c: string;
  mat: MatKind;
  opacity?: number;
  emissive?: string;
  vertexColors?: boolean;
  map?: THREE.Texture;
  additive?: boolean;
  depthWrite?: boolean;
  side?: THREE.Side;
}> = ({c, mat, opacity, emissive, vertexColors, map, additive, depthWrite, side}) => {
  const transparent = opacity !== undefined && opacity < 1;
  if (mat === 'lambert') {
    return (
      <meshLambertMaterial
        color={c}
        emissive={emissive ?? '#000000'}
        transparent={transparent}
        opacity={opacity ?? 1}
        map={map}
        side={side}
      />
    );
  }
  return (
    <meshBasicMaterial
      color={c}
      vertexColors={vertexColors}
      transparent={transparent || additive}
      opacity={opacity ?? 1}
      map={map}
      blending={additive ? THREE.AdditiveBlending : THREE.NormalBlending}
      depthWrite={depthWrite ?? !additive}
      side={side}
    />
  );
};

const Box: React.FC<PrimProps> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [1, 1, 1],
  c = '#ffffff',
  mat = 'basic',
  opacity,
  emissive,
  renderOrder,
}) => (
  <mesh
    geometry={mat === 'basic' ? geos().boxShaded : geos().box}
    position={p}
    rotation={r}
    scale={s}
    renderOrder={renderOrder}
  >
    <Mat c={c} mat={mat} opacity={opacity} emissive={emissive} vertexColors={mat === 'basic'} />
  </mesh>
);

const Sph: React.FC<PrimProps & {hi?: boolean}> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [0.5, 0.5, 0.5],
  c = '#ffffff',
  mat = 'lambert',
  opacity,
  emissive,
  hi,
  renderOrder,
}) => (
  <mesh
    geometry={
      mat === 'basic'
        ? hi
          ? geos().sphereHiShaded
          : geos().sphereLoShaded
        : hi
          ? geos().sphereHi
          : geos().sphereLo
    }
    position={p}
    rotation={r}
    scale={s}
    renderOrder={renderOrder}
  >
    <Mat c={c} mat={mat} opacity={opacity} emissive={emissive} vertexColors={mat === 'basic'} />
  </mesh>
);

const Cyl: React.FC<PrimProps> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [0.3, 1, 0.3],
  c = '#ffffff',
  mat = 'basic',
  opacity,
  emissive,
}) => (
  <mesh
    geometry={mat === 'basic' ? geos().cylShaded : geos().cyl}
    position={p}
    rotation={r}
    scale={s}
  >
    <Mat c={c} mat={mat} opacity={opacity} emissive={emissive} vertexColors={mat === 'basic'} />
  </mesh>
);

const Cone: React.FC<PrimProps> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [0.4, 0.8, 0.4],
  c = '#ffffff',
  mat = 'basic',
  opacity,
  emissive,
}) => (
  <mesh
    geometry={mat === 'basic' ? geos().coneShaded : geos().cone}
    position={p}
    rotation={r}
    scale={s}
  >
    <Mat c={c} mat={mat} opacity={opacity} emissive={emissive} vertexColors={mat === 'basic'} />
  </mesh>
);

const Tor: React.FC<
  PrimProps & {radius: number; tube: number; arc?: number}
> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [1, 1, 1],
  c = '#ffffff',
  mat = 'lambert',
  opacity,
  emissive,
  radius,
  tube,
  arc = Math.PI * 2,
}) => (
  <mesh position={p} rotation={r} scale={s}>
    <torusGeometry args={[radius, tube, 10, 28, arc]} />
    <Mat c={c} mat={mat} opacity={opacity} emissive={emissive} />
  </mesh>
);

const PlaneMesh: React.FC<
  PrimProps & {
    map?: THREE.Texture;
    additive?: boolean;
    depthWrite?: boolean;
    doubleSide?: boolean;
  }
> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [1, 1, 1],
  c = '#ffffff',
  opacity,
  map,
  additive,
  depthWrite,
  doubleSide,
  renderOrder,
}) => (
  <mesh geometry={geos().plane} position={p} rotation={r} scale={s} renderOrder={renderOrder}>
    <Mat
      c={c}
      mat="basic"
      opacity={opacity}
      map={map}
      additive={additive}
      depthWrite={depthWrite}
      side={doubleSide ? THREE.DoubleSide : undefined}
    />
  </mesh>
);

const BlobShadow: React.FC<{p: V3; s: [number, number]; opacity?: number}> = ({
  p,
  s,
  opacity = 0.34,
}) => {
  const tex = useMemo(() => radialTexture('blob'), []);
  return (
    <PlaneMesh
      p={p}
      r={[-Math.PI / 2, 0, 0]}
      s={[s[0], s[1], 1]}
      c="#160a38"
      opacity={opacity}
      map={tex}
      depthWrite={false}
      renderOrder={2}
    />
  );
};

const Glow: React.FC<{p: V3; s: number; c: string; opacity?: number}> = ({
  p,
  s,
  c,
  opacity = 0.5,
}) => {
  const tex = useMemo(() => radialTexture('glow'), []);
  return (
    <PlaneMesh
      p={p}
      s={[s, s, 1]}
      c={c}
      opacity={opacity}
      map={tex}
      additive
      depthWrite={false}
      renderOrder={6}
    />
  );
};

const StarMesh: React.FC<PrimProps> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [0.2, 0.2, 1],
  c = GOLD_LIGHT,
  opacity,
}) => (
  <mesh geometry={geos().star} position={p} rotation={r} scale={s} renderOrder={7}>
    <Mat c={c} mat="basic" opacity={opacity} depthWrite={false} side={THREE.DoubleSide} />
  </mesh>
);

const HeartMesh: React.FC<PrimProps> = ({
  p = [0, 0, 0],
  r = [0, 0, 0],
  s = [0.2, 0.2, 1],
  c = '#ff5e8a',
  opacity,
}) => (
  <mesh geometry={geos().heart} position={p} rotation={r} scale={s} renderOrder={7}>
    <Mat c={c} mat="basic" opacity={opacity} depthWrite={false} side={THREE.DoubleSide} />
  </mesh>
);

/** Glossy highlight decal: tiny white flattened sphere on a shiny surface. */
const Shine: React.FC<{p: V3; s: V3; r?: V3; opacity?: number}> = ({
  p,
  s,
  r = [0, 0, -0.5],
  opacity = 0.9,
}) => <Sph p={p} r={r} s={s} c="#ffffff" mat="basic" opacity={opacity} renderOrder={5} />;

// Limb: capsule hanging from a shoulder/hip pivot group.
const Limb: React.FC<{
  p: V3;
  r: V3;
  len: number;
  radius: number;
  c: string;
  pawC?: string;
  pawScale?: V3;
  pawForward?: number;
}> = ({p, r, len, radius, c, pawC, pawScale, pawForward = 0}) => (
  <group position={p} rotation={r}>
    <mesh position={[0, -len / 2, 0]}>
      <capsuleGeometry args={[radius, Math.max(0.05, len - radius * 2), 4, 10]} />
      <Mat c={c} mat="lambert" />
    </mesh>
    {pawC ? (
      <Sph
        p={[0, -len, pawForward]}
        s={pawScale ?? [radius * 1.25, radius * 1.05, radius * 1.25]}
        c={pawC}
      />
    ) : null}
  </group>
);

// ---------------------------------------------------------------------------
// Fluffy blue cat hero (~2.4 units + ears), Pixar-style soft shapes
// ---------------------------------------------------------------------------

interface CatProps {
  frame: number;
  action: string;
  expression: string;
  forceBlink?: boolean;
  dizzy?: boolean;
  flattened?: number; // 0..1 impact squash
  slip?: number; // 0..1 banana slip tilt
  lookSide?: number;
}

const CatEye: React.FC<{
  p: V3;
  blink: boolean;
  dizzy: boolean;
  scared: boolean;
  frame: number;
  lookSide: number;
  side: number;
}> = ({p, blink, dizzy, scared, frame, lookSide, side}) => {
  if (dizzy) {
    // Spiral eyes: two concentric rings rotating.
    return (
      <group position={p} rotation={[0, 0, frame * 0.22 * side]}>
        <Tor radius={0.085} tube={0.02} c={INK} mat="basic" />
        <Tor radius={0.04} tube={0.018} c={INK} mat="basic" p={[0, 0, 0.012]} />
      </group>
    );
  }
  const eyeScaleY = blink ? 0.1 : scared ? 1.18 : 1;
  const pupilR = scared ? 0.045 : 0.062;
  return (
    <group position={p} scale={[1, eyeScaleY, 1]}>
      {/* white of eye */}
      <Sph s={[0.145, 0.185, 0.09]} c="#ffffff" hi />
      {/* glossy green iris */}
      <Sph
        p={[lookSide * 0.035, 0.01, 0.062]}
        s={[0.088, 0.118, 0.05]}
        c="#1fae5f"
        mat="basic"
      />
      <Sph
        p={[lookSide * 0.035, 0.01, 0.095]}
        s={[pupilR, pupilR * 1.35, 0.035]}
        c="#0c2417"
        mat="basic"
      />
      {/* twin sparkle highlights */}
      <Sph p={[lookSide * 0.035 - 0.035, 0.075, 0.125]} s={[0.032, 0.032, 0.02]} c="#ffffff" mat="basic" />
      <Sph p={[lookSide * 0.035 + 0.04, -0.045, 0.12]} s={[0.018, 0.018, 0.014]} c="#ffffff" mat="basic" />
      {/* upper lid line */}
      <Tor
        radius={0.15}
        tube={0.02}
        arc={Math.PI * 0.85}
        r={[0, 0, Math.PI * 0.08]}
        p={[0, 0.03, 0.075]}
        c={BLUE_DARK}
        mat="basic"
      />
    </group>
  );
};

const CatHero: React.FC<CatProps> = ({
  frame,
  action,
  expression,
  forceBlink = false,
  dizzy = false,
  flattened = 0,
  slip = 0,
  lookSide = 0,
}) => {
  const t = frame / 24;
  const sleeping = expression === 'sleeping';
  const scared = expression === 'scared' || action === 'scared' || action === 'shock';
  const happy = expression === 'happy' || action === 'cheer' || action === 'laugh' || action === 'wave';
  const determined = expression === 'determined' || action === 'think' || action === 'point';
  const running = action === 'run';
  const walking = action === 'walk';
  const moving = running || walking;
  const moveFreq = running ? 0.62 : 0.4;
  const swing = moving ? Math.sin(frame * moveFreq) : 0;
  const swing2 = moving ? Math.sin(frame * moveFreq + Math.PI) : 0;

  // Body motion: bounce / squash / lean per action.
  let bounce = Math.abs(Math.sin(frame * 0.14)) * 0.035; // idle breathing hop
  let squashY = 1 + Math.sin(frame * 0.14) * 0.022;
  let leanZ = Math.sin(frame * 0.07) * 0.03;
  let leanX = 0;
  if (moving) {
    bounce = Math.abs(Math.sin(frame * moveFreq)) * (running ? 0.16 : 0.09);
    squashY = 1 + Math.sin(frame * moveFreq * 2) * 0.05;
    leanX = running ? 0.24 : 0.1;
    leanZ = Math.sin(frame * moveFreq) * 0.07;
  } else if (action === 'cheer' || action === 'wave') {
    bounce = Math.abs(Math.sin(frame * 0.3)) * 0.22;
    squashY = 1 + Math.sin(frame * 0.6) * 0.07;
    leanZ = Math.sin(frame * 0.3) * 0.08;
  } else if (action === 'laugh') {
    bounce = Math.abs(Math.sin(frame * 0.45)) * 0.07;
    squashY = 0.94 + Math.sin(frame * 0.9) * 0.045;
    leanX = 0.16 + Math.sin(frame * 0.45) * 0.05;
  } else if (action === 'dunk') {
    bounce = Math.abs(Math.sin(frame * 0.16)) * 0.55;
    squashY = 1.06;
    leanX = -0.08;
  } else if (scared) {
    bounce = Math.abs(Math.sin(frame * 0.5)) * 0.05;
    squashY = 0.96 + Math.sin(frame * 1.0) * 0.03;
    leanZ = Math.sin(frame * 0.9) * 0.045; // tremble
  } else if (sleeping) {
    bounce = 0;
    squashY = 1 + Math.sin(frame * 0.06) * 0.03;
    leanZ = 0.06;
  }
  // Impact flatten overrides squash.
  const flatY = lerp(1, 0.52, flattened);
  const flatX = lerp(1, 1.45, flattened);
  const slipTilt = slip * -0.85;
  const slipLift = slip * 0.35;

  // Arms.
  let armL: V3 = [swing2 * 0.75, 0, 0.5 + Math.sin(frame * 0.1) * 0.07];
  let armR: V3 = [swing * 0.75, 0, -0.5 - Math.cos(frame * 0.1) * 0.07];
  if (action === 'cheer') {
    armL = [0, 0, 2.55 + Math.sin(frame * 0.3) * 0.25];
    armR = [0, 0, -2.55 - Math.cos(frame * 0.3) * 0.25];
  } else if (action === 'wave') {
    armL = [0, 0, 0.55];
    armR = [0, 0, -2.75 + Math.sin(frame * 0.55) * 0.5];
  } else if (action === 'laugh') {
    armL = [-0.7, 0, 0.95 + Math.sin(frame * 0.45) * 0.2];
    armR = [-0.7, 0, -0.95 - Math.cos(frame * 0.45) * 0.2];
  } else if (scared) {
    armL = [0, 0, 2.3 + Math.sin(frame * 0.85) * 0.45];
    armR = [0, 0, -2.3 - Math.cos(frame * 0.85) * 0.45];
  } else if (action === 'point') {
    armL = [0, 0, 0.5];
    armR = [-1.35, 0, -0.25 + Math.sin(frame * 0.2) * 0.08];
  } else if (action === 'think') {
    armL = [-0.5, 0, 0.8];
    armR = [-1.9, 0, -0.55]; // paw to chin
  } else if (action === 'hold') {
    armL = [-1.15, 0, 0.45];
    armR = [-1.15, 0, -0.45];
  } else if (action === 'dunk') {
    armL = [0, 0, 2.7];
    armR = [-0.4, 0, -2.7];
  } else if (sleeping) {
    armL = [0.15, 0, 0.35];
    armR = [0.15, 0, -0.35];
  }
  // Legs.
  const legL: V3 = [swing * (running ? 1.05 : 0.7), 0, 0.1];
  const legR: V3 = [swing2 * (running ? 1.05 : 0.7), 0, -0.1];
  const legLiftL = moving ? Math.max(0, Math.sin(frame * moveFreq + 0.6)) * 0.1 : 0;
  const legLiftR = moving ? Math.max(0, Math.sin(frame * moveFreq + Math.PI + 0.6)) * 0.1 : 0;

  const blink = forceBlink || sleeping || frame % 76 < 3;
  const earDroop = scared || sleeping ? 0.55 : 0;
  const earWiggle = Math.sin(frame * 0.18) * 0.06;
  const headTilt =
    (action === 'think' ? 0.16 : 0) +
    (dizzy ? Math.sin(frame * 0.3) * 0.14 : 0) +
    Math.sin(frame * 0.09) * 0.035;
  const tailWag = Math.sin(frame * (happy ? 0.34 : 0.16)) * (happy ? 0.5 : 0.3);
  const grinOpen = action === 'laugh' ? 1 : happy ? 0.75 : determined ? 0.45 : 0.55;

  return (
    <group
      position={[0, bounce + slipLift, 0]}
      rotation={[leanX, 0, leanZ + slipTilt]}
      scale={[flatX, squashY * flatY, 1]}
    >
      {/* Tail: segmented curve up the back-right, cream tip */}
      <group position={[0.34, 0.78, -0.34]} rotation={[0, 0, tailWag]}>
        <Sph p={[0.1, 0.05, -0.05]} s={[0.13, 0.13, 0.13]} c={BLUE} />
        <Sph p={[0.24, 0.28, -0.08]} s={[0.12, 0.12, 0.12]} c={BLUE} />
        <Sph p={[0.3, 0.55, -0.08]} s={[0.11, 0.11, 0.11]} c={BLUE_LIGHT} />
        <Sph p={[0.28, 0.82, -0.06]} s={[0.13, 0.15, 0.13]} c={CREAM} />
      </group>

      {/* Legs + big white feet */}
      <group position={[-0.27, 0.62 + legLiftL, 0]}>
        <Limb
          p={[0, 0, 0]}
          r={legL}
          len={0.5}
          radius={0.16}
          c={BLUE}
          pawC="#ffffff"
          pawScale={[0.21, 0.13, 0.3]}
          pawForward={0.1}
        />
      </group>
      <group position={[0.27, 0.62 + legLiftR, 0]}>
        <Limb
          p={[0, 0, 0]}
          r={legR}
          len={0.5}
          radius={0.16}
          c={BLUE}
          pawC="#ffffff"
          pawScale={[0.21, 0.13, 0.3]}
          pawForward={0.1}
        />
      </group>

      {/* Soft round body */}
      <Sph p={[0, 1.02, 0]} s={[0.58, 0.62, 0.5]} c={BLUE} hi />
      <Sph p={[-0.2, 1.3, 0.34]} s={[0.2, 0.26, 0.16]} c={BLUE_LIGHT} opacity={0.55} />
      {/* Cream belly */}
      <Sph p={[0, 0.92, 0.34]} s={[0.38, 0.46, 0.26]} c={CREAM} hi />
      {/* Chest fur tuft */}
      <Cone p={[0, 1.42, 0.42]} r={[Math.PI, 0, 0]} s={[0.17, 0.34, 0.1]} c={CREAM} mat="lambert" />
      <Cone p={[-0.16, 1.36, 0.4]} r={[Math.PI, 0, 0.4]} s={[0.12, 0.26, 0.08]} c={CREAM} mat="lambert" />
      <Cone p={[0.16, 1.36, 0.4]} r={[Math.PI, 0, -0.4]} s={[0.12, 0.26, 0.08]} c={CREAM} mat="lambert" />
      {/* Body stripes */}
      <Tor radius={0.55} tube={0.045} r={[Math.PI / 2.25, 0, 0]} p={[0, 1.22, -0.02]} s={[1, 1, 0.9]} c={BLUE_DARK} mat="basic" opacity={0.75} />

      {/* Arms + white paws with toe beans */}
      <Limb p={[-0.52, 1.32, 0.06]} r={armL} len={0.52} radius={0.145} c={BLUE} pawC="#ffffff" pawScale={[0.19, 0.17, 0.19]} />
      <Limb p={[0.52, 1.32, 0.06]} r={armR} len={0.52} radius={0.145} c={BLUE} pawC="#ffffff" pawScale={[0.19, 0.17, 0.19]} />

      {/* Head */}
      <group position={[0, 1.92, 0]} rotation={[sleeping ? 0.14 : 0, lookSide * 0.14, headTilt]}>
        {/* Ears: big triangles, pink inners, fur tufts */}
        {([-1, 1] as const).map((side) => (
          <group
            key={side}
            position={[side * 0.42, 0.44, -0.04]}
            rotation={[0, 0, side * (-0.28 - earDroop) + earWiggle * side]}
          >
            <Cone s={[0.3, 0.62, 0.17]} c={BLUE} mat="lambert" />
            <Cone p={[0, -0.05, 0.1]} s={[0.18, 0.42, 0.08]} c={PINK} mat="lambert" />
            <Cone p={[side * 0.05, 0.34, 0]} r={[0, 0, side * -0.35]} s={[0.07, 0.24, 0.05]} c={BLUE_LIGHT} mat="lambert" />
          </group>
        ))}
        {/* Skull: big soft sphere, slightly wide */}
        <Sph s={[0.64, 0.58, 0.56]} c={BLUE} hi />
        <Sph p={[-0.24, 0.3, 0.4]} s={[0.24, 0.2, 0.14]} c={BLUE_LIGHT} opacity={0.5} />
        {/* Forehead stripes */}
        {[-0.2, 0, 0.2].map((x) => (
          <Box key={x} p={[x, 0.48, 0.42]} r={[0.5, 0, x * 0.8]} s={[0.07, 0.2, 0.05]} c={BLUE_DARK} mat="basic" opacity={0.8} />
        ))}
        {/* Head-top fur tuft */}
        <Cone p={[0, 0.62, 0.05]} r={[0, 0, 0.15]} s={[0.11, 0.3, 0.08]} c={BLUE_LIGHT} mat="lambert" />
        <Cone p={[-0.14, 0.58, 0.02]} r={[0, 0, 0.5]} s={[0.09, 0.24, 0.07]} c={BLUE} mat="lambert" />
        <Cone p={[0.14, 0.58, 0.02]} r={[0, 0, -0.4]} s={[0.09, 0.24, 0.07]} c={BLUE} mat="lambert" />
        {/* Cheek fur tufts: clusters of flattened cones */}
        {([-1, 1] as const).map((side) => (
          <group key={side} position={[side * 0.58, -0.18, 0.12]}>
            <Cone r={[0, 0, side * 1.85]} s={[0.13, 0.36, 0.09]} c={BLUE} mat="lambert" />
            <Cone p={[side * 0.03, -0.17, 0.02]} r={[0, 0, side * 2.25]} s={[0.11, 0.3, 0.08]} c={BLUE_LIGHT} mat="lambert" />
            <Cone p={[0, 0.16, 0]} r={[0, 0, side * 1.45]} s={[0.1, 0.28, 0.08]} c={BLUE} mat="lambert" />
          </group>
        ))}

        {/* Cream muzzle: two plump cheeks + chin */}
        <Sph p={[-0.2, -0.26, 0.42]} s={[0.27, 0.21, 0.2]} c={CREAM} hi />
        <Sph p={[0.2, -0.26, 0.42]} s={[0.27, 0.21, 0.2]} c={CREAM} hi />
        <Sph p={[0, -0.42, 0.4]} s={[0.24, 0.16, 0.17]} c={CREAM} />
        {/* Blush */}
        <Sph p={[-0.47, -0.12, 0.42]} s={[0.13, 0.08, 0.05]} c="#ff7fae" mat="basic" opacity={0.65} />
        <Sph p={[0.47, -0.12, 0.42]} s={[0.13, 0.08, 0.05]} c="#ff7fae" mat="basic" opacity={0.65} />

        {/* Huge glossy red nose */}
        <Sph p={[0, -0.1, 0.58]} s={[0.21, 0.16, 0.15]} c={RED} hi emissive="#5c0a10" />
        <Shine p={[-0.08, -0.02, 0.71]} s={[0.07, 0.045, 0.03]} />
        <Shine p={[0.09, -0.16, 0.7]} s={[0.035, 0.025, 0.02]} opacity={0.7} />
        {/* Philtrum */}
        <Box p={[0, -0.26, 0.6]} s={[0.025, 0.12, 0.02]} c="#c9a877" mat="basic" />

        {/* Mouth */}
        {scared && !dizzy ? (
          <group position={[0, -0.42, 0.55]}>
            <Sph s={[0.11, 0.14, 0.05]} c="#7c1d2e" mat="basic" />
            <Sph p={[0, -0.06, 0.03]} s={[0.07, 0.05, 0.03]} c="#ff8fab" mat="basic" />
          </group>
        ) : sleeping ? (
          <Tor radius={0.09} tube={0.022} arc={Math.PI * 0.8} r={[0, 0, Math.PI * 1.1]} p={[0, -0.36, 0.56]} c="#8a5a3b" mat="basic" />
        ) : (
          <group position={[0, -0.4, 0.52]}>
            {/* Wide toothy grin: dark mouth, white teeth row, tongue */}
            <Sph s={[0.3, 0.17 * grinOpen + 0.05, 0.07]} c="#7c1d2e" mat="basic" />
            {[-0.18, -0.06, 0.06, 0.18].map((x) => (
              <Box
                key={x}
                p={[x, 0.1 * grinOpen, 0.045]}
                s={[0.105, 0.13 * grinOpen + 0.03, 0.04]}
                c="#ffffff"
                mat="basic"
              />
            ))}
            {/* Fangs */}
            <Cone p={[-0.26, 0.02, 0.04]} r={[Math.PI, 0, 0]} s={[0.045, 0.13, 0.03]} c="#ffffff" mat="basic" />
            <Cone p={[0.26, 0.02, 0.04]} r={[Math.PI, 0, 0]} s={[0.045, 0.13, 0.03]} c="#ffffff" mat="basic" />
            <Sph p={[0, -0.11 * grinOpen, 0.04]} s={[0.17, 0.07 * grinOpen + 0.02, 0.04]} c="#ff8fab" mat="basic" />
            <Shine p={[-0.12, 0.13 * grinOpen, 0.075]} s={[0.06, 0.025, 0.015]} opacity={0.85} />
          </group>
        )}

        {/* Eyes + brows */}
        <CatEye p={[-0.25, 0.14, 0.48]} blink={blink} dizzy={dizzy} scared={scared} frame={frame} lookSide={lookSide} side={-1} />
        <CatEye p={[0.25, 0.14, 0.48]} blink={blink} dizzy={dizzy} scared={scared} frame={frame} lookSide={lookSide} side={1} />
        {determined && !blink ? (
          <>
            <Box p={[-0.25, 0.4, 0.52]} r={[0, 0, -0.5]} s={[0.24, 0.055, 0.04]} c={BLUE_DARK} mat="basic" />
            <Box p={[0.25, 0.4, 0.52]} r={[0, 0, 0.5]} s={[0.24, 0.055, 0.04]} c={BLUE_DARK} mat="basic" />
          </>
        ) : scared ? (
          <>
            <Box p={[-0.25, 0.44, 0.52]} r={[0, 0, 0.35]} s={[0.22, 0.05, 0.04]} c={BLUE_DARK} mat="basic" />
            <Box p={[0.25, 0.44, 0.52]} r={[0, 0, -0.35]} s={[0.22, 0.05, 0.04]} c={BLUE_DARK} mat="basic" />
          </>
        ) : null}

        {/* Whiskers */}
        {([-1, 1] as const).map((side) =>
          [-0.14, 0, 0.14].map((dy, i) => (
            <Cyl
              key={`${side}-${i}`}
              p={[side * 0.62, -0.22 + dy, 0.42]}
              r={[0, 0, Math.PI / 2 + side * (dy * 1.6)]}
              s={[0.011, 0.55, 0.011]}
              c="#ffffff"
              mat="basic"
              opacity={0.9}
            />
          )),
        )}
        {/* Sleeping Zzz */}
        {sleeping ? (
          <group position={[0.62, 0.55 + Math.sin(frame * 0.08) * 0.06, 0.3]}>
            {[0, 1, 2].map((i) => (
              <group key={i} position={[i * 0.16, i * 0.2, 0]} scale={0.7 + i * 0.35}>
                <Box p={[0, 0.09, 0]} s={[0.18, 0.045, 0.03]} c="#bfe3ff" mat="basic" />
                <Box r={[0, 0, -0.85]} s={[0.045, 0.24, 0.03]} c="#bfe3ff" mat="basic" />
                <Box p={[0, -0.09, 0]} s={[0.18, 0.045, 0.03]} c="#bfe3ff" mat="basic" />
              </group>
            ))}
          </group>
        ) : null}
      </group>
      {/* t referenced for future timing tweaks */}
      <group position={[0, -10, 0]} scale={0.001 + t * 0} />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Glossy cockroach buddies
// ---------------------------------------------------------------------------

type RoachMode = 'scuttle' | 'dance' | 'stack' | 'hide' | 'wave' | 'ride';

const ROACH_COLORS = [
  {body: '#8a4b2a', belly: '#f2c894', wing: '#c98a5a'},
  {body: '#6d3bbf', belly: '#d9c2ff', wing: '#9a6fe0'},
  {body: '#5a6274', belly: '#cfd6e4', wing: '#8b94a8'},
];

const Cockroach: React.FC<{
  frame: number;
  color: (typeof ROACH_COLORS)[number];
  phase: number;
  mode: RoachMode;
  flip: number;
}> = ({frame, color, phase, mode, flip}) => {
  const dance = mode === 'dance' || mode === 'stack';
  const hop = dance
    ? Math.abs(Math.sin(frame * 0.32 + phase)) * 0.16
    : mode === 'scuttle' || mode === 'ride'
      ? Math.abs(Math.sin(frame * 0.55 + phase)) * 0.045
      : Math.abs(Math.sin(frame * 0.12 + phase)) * 0.02;
  const duck =
    mode === 'hide' ? Math.max(0, Math.sin(frame * 0.09 + phase)) * 0.55 : 0;
  const spin = mode === 'dance' ? Math.sin(frame * 0.16 + phase) * 0.5 : 0;
  const wiggle = Math.sin(frame * 0.3 + phase) * 0.16;
  const armWave = mode === 'wave' || mode === 'ride' ? Math.sin(frame * 0.55 + phase) * 0.55 : 0;
  const legSwing = Math.sin(frame * (mode === 'scuttle' ? 0.9 : 0.35) + phase);

  return (
    <group
      position={[0, hop - duck * 0.22, 0]}
      rotation={[0, flip * 0.25 + spin, dance ? Math.sin(frame * 0.32 + phase) * 0.1 : 0]}
      scale={[1 + duck * 0.25, 1 - duck * 0.45, 1]}
    >
      {/* Six scuttling legs */}
      {([-1, 1] as const).map((side) =>
        [0, 1, 2].map((i) => (
          <Cyl
            key={`${side}-${i}`}
            p={[side * 0.3, 0.16, 0.16 - i * 0.17]}
            r={[
              (i - 1) * 0.5 + legSwing * (i % 2 === 0 ? 0.35 : -0.35),
              0,
              side * 1.05,
            ]}
            s={[0.028, 0.42, 0.028]}
            c={INK}
            mat="lambert"
          />
        )),
      )}
      {/* Oval glossy body, tilted upright like the show */}
      <group position={[0, 0.52, 0]} rotation={[0.32, 0, 0]}>
        <Sph s={[0.34, 0.46, 0.3]} c={color.body} hi />
        {/* Shell highlight stripe (gloss) */}
        <Sph p={[-0.13, 0.16, 0.24]} r={[0, 0, 0.5]} s={[0.07, 0.3, 0.05]} c="#ffffff" mat="basic" opacity={0.55} />
        <Shine p={[-0.16, 0.34, 0.26]} s={[0.06, 0.04, 0.025]} />
        {/* Belly */}
        <Sph p={[0, -0.08, 0.2]} s={[0.24, 0.34, 0.16]} c={color.belly} />
        {[-0.2, -0.02, 0.16].map((y) => (
          <Tor key={y} radius={0.23} tube={0.018} r={[Math.PI / 2.15, 0, 0]} p={[0, y, 0.13]} s={[1, 1, 0.75]} c={color.body} mat="basic" opacity={0.65} />
        ))}
        {/* Translucent wings */}
        <Sph p={[-0.3, 0.18, -0.16]} r={[0.2, 0.5, 0.75]} s={[0.1, 0.4, 0.2]} c={color.wing} opacity={0.5} />
        <Sph p={[0.3, 0.18, -0.16]} r={[0.2, -0.5, -0.75]} s={[0.1, 0.4, 0.2]} c={color.wing} opacity={0.5} />
      </group>
      {/* Head */}
      <group position={[0, 1.02, 0.14]} rotation={[0, 0, wiggle * 0.5]}>
        <Sph s={[0.3, 0.27, 0.26]} c={color.body} hi />
        <Sph p={[0, -0.12, 0.16]} s={[0.2, 0.15, 0.13]} c={color.belly} />
        {/* Big eyes */}
        {([-1, 1] as const).map((side) => (
          <group key={side} position={[side * 0.13, 0.08, 0.2]}>
            <Sph s={[0.105, 0.14, 0.07]} c="#ffffff" />
            <Sph p={[flip * 0.02, 0.01, 0.055]} s={[0.05, 0.07, 0.035]} c="#181226" mat="basic" />
            <Sph p={[flip * 0.02 - 0.025, 0.05, 0.085]} s={[0.024, 0.024, 0.015]} c="#ffffff" mat="basic" />
          </group>
        ))}
        {/* Tooth grin */}
        <Sph p={[0, -0.16, 0.24]} s={[0.15, 0.08, 0.04]} c="#5c1a24" mat="basic" />
        {[-0.07, 0.07].map((x) => (
          <Box key={x} p={[x, -0.12, 0.27]} s={[0.11, 0.07, 0.03]} c="#ffffff" mat="basic" />
        ))}
        <Sph p={[-0.24, -0.06, 0.18]} s={[0.07, 0.045, 0.03]} c="#ff7fae" mat="basic" opacity={0.65} />
        <Sph p={[0.24, -0.06, 0.18]} s={[0.07, 0.045, 0.03]} c="#ff7fae" mat="basic" opacity={0.65} />
        {/* Antennae with gold tips */}
        {([-1, 1] as const).map((side) => (
          <group
            key={side}
            position={[side * 0.12, 0.24, 0.02]}
            rotation={[0, 0, side * (-0.35 + wiggle)]}
          >
            <Cyl p={[side * 0.08, 0.16, 0]} r={[0, 0, side * -0.45]} s={[0.02, 0.38, 0.02]} c={INK} mat="lambert" />
            <Cyl p={[side * 0.24, 0.4, 0]} r={[0, 0, side * -1.0]} s={[0.016, 0.3, 0.016]} c={INK} mat="lambert" />
            <Sph p={[side * 0.38, 0.5, 0]} s={[0.055, 0.055, 0.055]} c={GOLD} emissive="#6b4200" />
            <Shine p={[side * 0.36, 0.54, 0.045]} s={[0.02, 0.014, 0.01]} />
          </group>
        ))}
      </group>
      {/* Arms */}
      <Limb
        p={[-0.3, 0.72, 0.12]}
        r={dance || mode === 'wave' || mode === 'ride' ? [0, 0, 2.4 + armWave] : [legSwing * 0.5, 0, 0.7]}
        len={0.34}
        radius={0.055}
        c={color.body}
        pawC={color.belly}
        pawScale={[0.075, 0.07, 0.075]}
      />
      <Limb
        p={[0.3, 0.72, 0.12]}
        r={dance || mode === 'wave' || mode === 'ride' ? [0, 0, -2.4 - armWave] : [-legSwing * 0.5, 0, -0.7]}
        len={0.34}
        radius={0.055}
        c={color.body}
        pawC={color.belly}
        pawScale={[0.075, 0.07, 0.075]}
      />
    </group>
  );
};

/** Giant teacup the cockroaches ride in (reference montage prop). */
const Teacup: React.FC<{frame: number}> = ({frame}) => {
  const rock = Math.sin(frame * 0.16) * 0.07;
  const bob = Math.abs(Math.sin(frame * 0.16)) * 0.05;
  return (
    <group position={[0, bob, 0]} rotation={[0, Math.sin(frame * 0.05) * 0.2, rock]}>
      {/* Saucer */}
      <Cyl p={[0, 0.05, 0]} s={[0.85, 0.09, 0.85]} c="#ff5e8a" mat="lambert" />
      <Cyl p={[0, 0.11, 0]} s={[0.62, 0.05, 0.62]} c="#ffd6e8" mat="lambert" />
      {/* Cup body: tapered cylinder via lathe-like stacked rings */}
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.72, 0.45, 0.68, 24, 1, true]} />
        <meshLambertMaterial color="#12b5a5" side={THREE.DoubleSide} />
      </mesh>
      <Cyl p={[0, 0.14, 0]} s={[0.46, 0.06, 0.46]} c="#0d8f83" mat="lambert" />
      {/* Gold rim + tea surface */}
      <Tor radius={0.72} tube={0.05} r={[Math.PI / 2, 0, 0]} p={[0, 0.79, 0]} c={GOLD} emissive="#6b4200" />
      <mesh geometry={geos().circle} position={[0, 0.76, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.68, 0.68, 1]}>
        <Mat c="#8a4b2a" mat="basic" />
      </mesh>
      <Shine p={[-0.3, 0.78, 0.3]} s={[0.22, 0.02, 0.08]} r={[0, 0.6, 0]} opacity={0.5} />
      {/* Handle */}
      <Tor radius={0.3} tube={0.07} arc={Math.PI * 1.15} r={[0, 0, -Math.PI * 0.58]} p={[0.82, 0.48, 0]} c="#12b5a5" />
      {/* Polka dots + shine stripe */}
      {[-0.45, 0, 0.45].map((x, i) => (
        <Sph key={x} p={[x, 0.42 + (i % 2) * 0.16, 0.58 - Math.abs(x) * 0.35]} s={[0.09, 0.09, 0.04]} c={i === 1 ? GOLD_LIGHT : '#ffffff'} mat="basic" opacity={0.9} />
      ))}
      <Shine p={[-0.42, 0.55, 0.5]} s={[0.07, 0.2, 0.03]} opacity={0.65} />
      {/* Steam curls */}
      {[0, 1].map((i) => (
        <Tor
          key={i}
          radius={0.14}
          tube={0.03}
          arc={Math.PI * 1.2}
          p={[-0.25 + i * 0.5, 1.15 + Math.sin(frame * 0.12 + i * 2) * 0.07, 0]}
          r={[0, 0, frame * 0.05 + i]}
          c="#ffffff"
          mat="basic"
          opacity={0.55}
        />
      ))}
    </group>
  );
};

// ---------------------------------------------------------------------------
// Partner characters (Mom / Ben / Teacher / Bully / Girl), soft 3D humans
// ---------------------------------------------------------------------------

const PARTNER_STYLE: Record<
  string,
  {skin: string; hair: string; top: string; bottom: string; dress?: boolean; bow?: boolean; glasses?: boolean; shades?: boolean; chain?: boolean; bun?: boolean}
> = {
  mom: {skin: '#ffd9b3', hair: '#5a3421', top: '#ff5e8a', bottom: '#7b2ff7', dress: true, bow: true, bun: true},
  ben: {skin: '#ffcf9e', hair: '#2b2118', top: '#12b5a5', bottom: '#2f4bd8', glasses: true},
  teacher: {skin: '#f2c094', hair: '#3a3a44', top: '#5a3ec8', bottom: '#2a2a3a', glasses: true, bun: true},
  bully: {skin: '#e8a877', hair: '#17171f', top: '#e8323e', bottom: '#23233a', shades: true, chain: true},
  girl: {skin: '#ffe0c2', hair: '#8a4b2a', top: '#ffb703', bottom: '#ff5e8a', dress: true, bow: true},
};

const Partner: React.FC<{
  frame: number;
  variant: string;
  action: string;
  expression: string;
  phase?: number;
}> = ({frame, variant, action, expression, phase = 0}) => {
  const st = PARTNER_STYLE[variant] ?? PARTNER_STYLE.girl;
  const f = frame + phase;
  const scared = expression === 'scared' || action === 'shock';
  const happy = expression === 'happy' || action === 'laugh' || action === 'cheer' || action === 'wave';
  const bounce =
    action === 'cheer' || action === 'laugh' || action === 'wave'
      ? Math.abs(Math.sin(f * 0.3)) * 0.16
      : Math.abs(Math.sin(f * 0.12)) * 0.03;
  let armL: V3 = [0, 0, 0.45 + Math.sin(f * 0.1) * 0.06];
  let armR: V3 = [0, 0, -0.45 - Math.cos(f * 0.1) * 0.06];
  if (action === 'cheer' || action === 'wave') {
    armL = [0, 0, 2.5 + Math.sin(f * 0.3) * 0.2];
    armR = [0, 0, -2.6 + Math.sin(f * 0.55) * 0.45];
  } else if (action === 'laugh') {
    armL = [-0.6, 0, 0.9];
    armR = [-0.6, 0, -0.9];
  } else if (scared) {
    armL = [0, 0, 2.25 + Math.sin(f * 0.8) * 0.4];
    armR = [0, 0, -2.25 - Math.cos(f * 0.8) * 0.4];
  } else if (action === 'point') {
    armR = [-1.35, 0, -0.25];
  } else if (action === 'hold') {
    armL = [-1.1, 0, 0.4];
    armR = [-1.1, 0, -0.4];
  }
  const blink = f % 82 < 3;
  return (
    <group position={[0, bounce, 0]} rotation={[action === 'laugh' ? 0.12 : 0, 0, Math.sin(f * 0.08) * 0.03]}>
      {/* Legs + shoes */}
      {([-1, 1] as const).map((side) => (
        <group key={side}>
          <Limb p={[side * 0.2, 0.72, 0]} r={[0, 0, side * 0.08]} len={0.62} radius={0.13} c={st.dress ? st.skin : st.bottom} />
          <Sph p={[side * 0.24, 0.09, 0.1]} s={[0.17, 0.1, 0.26]} c={variant === 'bully' ? '#ffffff' : RED} />
        </group>
      ))}
      {/* Body: dress cone or rounded torso */}
      {st.dress ? (
        <>
          <Cone p={[0, 1.02, 0]} s={[0.62, 1.05, 0.5]} c={st.top} mat="lambert" />
          <Tor radius={0.6} tube={0.05} r={[Math.PI / 2, 0, 0]} p={[0, 0.52, 0]} s={[1, 0.82, 1]} c={GOLD_LIGHT} mat="basic" />
          <Sph p={[0, 1.42, 0]} s={[0.42, 0.36, 0.34]} c={st.top} />
        </>
      ) : (
        <>
          <Sph p={[0, 1.14, 0]} s={[0.5, 0.56, 0.4]} c={st.top} hi />
          <Box p={[0, 0.78, 0]} s={[0.72, 0.3, 0.52]} c={st.bottom} mat="lambert" />
          <Shine p={[-0.22, 1.38, 0.36]} s={[0.09, 0.16, 0.03]} opacity={0.45} />
        </>
      )}
      {st.chain ? (
        <Tor radius={0.3} tube={0.045} arc={Math.PI} r={[0.25, 0, Math.PI]} p={[0, 1.52, 0.3]} c={GOLD} emissive="#6b4200" />
      ) : null}
      {/* Arms */}
      <Limb p={[-0.46, 1.44, 0.04]} r={armL} len={0.52} radius={0.12} c={st.top} pawC={st.skin} pawScale={[0.14, 0.13, 0.14]} />
      <Limb p={[0.46, 1.44, 0.04]} r={armR} len={0.52} radius={0.12} c={st.top} pawC={st.skin} pawScale={[0.14, 0.13, 0.14]} />
      {/* Head */}
      <group position={[0, 2.02, 0]} rotation={[0, 0, Math.sin(f * 0.09) * 0.04]}>
        <Sph s={[0.47, 0.5, 0.44]} c={st.skin} hi />
        {/* Hair cap + bun / spikes */}
        <Sph p={[0, 0.2, -0.1]} s={[0.5, 0.38, 0.46]} c={st.hair} />
        <Sph p={[0, 0.38, 0.18]} s={[0.44, 0.2, 0.3]} c={st.hair} />
        {st.bun ? <Sph p={[0, 0.56, -0.18]} s={[0.2, 0.2, 0.2]} c={st.hair} /> : null}
        {variant === 'bully'
          ? [-0.25, 0, 0.25].map((x) => (
              <Cone key={x} p={[x, 0.58, 0]} r={[0, 0, x * -0.9]} s={[0.13, 0.34, 0.13]} c={st.hair} mat="lambert" />
            ))
          : null}
        {st.bow ? (
          <group position={[0.34, 0.48, 0.22]} rotation={[0, 0, 0.3]}>
            <Cone r={[0, 0, 1.35]} p={[-0.13, 0, 0]} s={[0.11, 0.24, 0.06]} c={RED} mat="lambert" />
            <Cone r={[0, 0, -1.35]} p={[0.13, 0, 0]} s={[0.11, 0.24, 0.06]} c={RED} mat="lambert" />
            <Sph s={[0.08, 0.08, 0.06]} c={GOLD} />
          </group>
        ) : null}
        {/* Eyes */}
        {st.shades ? (
          <group position={[0, 0.06, 0.42]}>
            <Box s={[0.72, 0.2, 0.08]} c="#14141f" mat="lambert" />
            <Shine p={[-0.18, 0.04, 0.05]} s={[0.14, 0.035, 0.02]} opacity={0.8} />
            <Shine p={[0.2, 0.04, 0.05]} s={[0.1, 0.03, 0.02]} opacity={0.6} />
          </group>
        ) : (
          ([-1, 1] as const).map((side) => (
            <group key={side} position={[side * 0.18, 0.05, 0.4]} scale={[1, blink ? 0.12 : 1, 1]}>
              <Sph s={[0.1, 0.135, 0.06]} c="#ffffff" />
              <Sph p={[0, 0, 0.045]} s={[0.055, 0.08, 0.035]} c="#241536" mat="basic" />
              <Sph p={[-0.025, 0.045, 0.075]} s={[0.024, 0.024, 0.015]} c="#ffffff" mat="basic" />
            </group>
          ))
        )}
        {st.glasses ? (
          <group position={[0, 0.05, 0.44]}>
            <Tor radius={0.15} tube={0.022} p={[-0.18, 0, 0]} c={INK} mat="basic" />
            <Tor radius={0.15} tube={0.022} p={[0.18, 0, 0]} c={INK} mat="basic" />
            <Box s={[0.14, 0.035, 0.03]} c={INK} mat="basic" />
          </group>
        ) : null}
        {/* Nose, blush, mouth */}
        <Sph p={[0, -0.1, 0.44]} s={[0.055, 0.07, 0.05]} c="#e8a877" />
        <Sph p={[-0.32, -0.14, 0.36]} s={[0.1, 0.06, 0.04]} c="#ff7fae" mat="basic" opacity={0.6} />
        <Sph p={[0.32, -0.14, 0.36]} s={[0.1, 0.06, 0.04]} c="#ff7fae" mat="basic" opacity={0.6} />
        {scared ? (
          <Sph p={[0, -0.3, 0.4]} s={[0.09, 0.12, 0.04]} c="#7c1d2e" mat="basic" />
        ) : (
          <group position={[0, -0.28, 0.4]}>
            <Sph s={[0.19, happy ? 0.13 : 0.09, 0.045]} c="#7c1d2e" mat="basic" />
            <Box p={[0, 0.055, 0.03]} s={[0.3, 0.07, 0.03]} c="#ffffff" mat="basic" />
            {happy ? <Sph p={[0, -0.07, 0.025]} s={[0.11, 0.05, 0.03]} c="#ff8fab" mat="basic" /> : null}
          </group>
        )}
      </group>
    </group>
  );
};

const CROWD_COLORS = ['#ff5e8a', '#12b5a5', '#ffb703', '#7b2ff7', '#2f7fe8', '#e8323e'];
const MiniKid: React.FC<{frame: number; i: number}> = ({frame, i}) => {
  const bounce = Math.abs(Math.sin(frame * 0.28 + i * 1.3)) * 0.18;
  const c = CROWD_COLORS[i % CROWD_COLORS.length];
  return (
    <group position={[0, bounce, 0]} rotation={[0, 0, Math.sin(frame * 0.28 + i) * 0.07]}>
      <Sph p={[0, 0.62, 0]} s={[0.42, 0.52, 0.34]} c={c} />
      <Limb p={[-0.4, 0.92, 0]} r={[0, 0, 2.45 + Math.sin(frame * 0.3 + i) * 0.3]} len={0.44} radius={0.1} c={c} pawC="#ffd9b3" pawScale={[0.11, 0.1, 0.11]} />
      <Limb p={[0.4, 0.92, 0]} r={[0, 0, -2.45 - Math.cos(frame * 0.3 + i) * 0.3]} len={0.44} radius={0.1} c={c} pawC="#ffd9b3" pawScale={[0.11, 0.1, 0.11]} />
      <Sph p={[0, 1.42, 0]} s={[0.4, 0.42, 0.38]} c="#ffd9b3" />
      <Sph p={[0, 1.66, -0.08]} s={[0.42, 0.26, 0.4]} c={i % 2 ? '#2b2118' : '#8a4b2a'} />
      {([-1, 1] as const).map((side) => (
        <group key={side} position={[side * 0.15, 1.44, 0.34]}>
          <Sph s={[0.085, 0.11, 0.05]} c="#ffffff" />
          <Sph p={[0, 0, 0.04]} s={[0.045, 0.065, 0.03]} c="#241536" mat="basic" />
          <Sph p={[-0.02, 0.04, 0.065]} s={[0.02, 0.02, 0.012]} c="#ffffff" mat="basic" />
        </group>
      ))}
      <Sph p={[0, 1.2, 0.34]} s={[0.15, 0.1, 0.04]} c="#7c1d2e" mat="basic" />
      <Box p={[0, 1.26, 0.37]} s={[0.24, 0.06, 0.025]} c="#ffffff" mat="basic" />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Set dressing helpers + 8 locations (purple/gold cinematic palette)
// ---------------------------------------------------------------------------

const Backdrop: React.FC<{top: string; mid: string; bottom: string}> = ({top, mid, bottom}) => {
  const tex = useMemo(() => gradientTexture(top, mid, bottom), [top, mid, bottom]);
  return <PlaneMesh p={[0, 3.4, -4.6]} s={[18, 10.5, 1]} map={tex} />;
};

const Ground: React.FC<{c: string; accent?: string}> = ({c, accent}) => (
  <group>
    <Box p={[0, -0.16, -0.6]} s={[18, 0.32, 9]} c={c} />
    {accent ? <Box p={[0, 0.012, 1.55]} s={[18, 0.03, 0.5]} c={accent} /> : null}
    {/* Soft stage pool of light under the action */}
    <Glow p={[0, 1.5, -2.2]} s={7.5} c="#ffe9b8" opacity={0.16} />
  </group>
);

const CloudPuff: React.FC<{p: V3; s?: number; c?: string}> = ({p, s = 1, c = '#ffffff'}) => (
  <group position={p} scale={[s, s, s]}>
    <Sph s={[0.62, 0.36, 0.3]} c={c} mat="basic" />
    <Sph p={[-0.45, -0.08, 0]} s={[0.42, 0.28, 0.26]} c={c} mat="basic" />
    <Sph p={[0.45, -0.06, 0]} s={[0.46, 0.3, 0.26]} c={c} mat="basic" />
    <Sph p={[0.05, 0.2, 0]} s={[0.4, 0.3, 0.26]} c={c} mat="basic" />
  </group>
);

const SunBall: React.FC<{frame: number; p?: V3}> = ({frame, p = [3.1, 4.6, -4.2]}) => (
  <group position={p}>
    <Glow p={[0, 0, -0.1]} s={3.4} c="#ffd93b" opacity={0.55} />
    <group rotation={[0, 0, frame * 0.008]}>
      {Array.from({length: 8}, (_, i) => (
        <Cone
          key={i}
          p={[Math.cos((i / 8) * Math.PI * 2) * 0.85, Math.sin((i / 8) * Math.PI * 2) * 0.85, -0.05]}
          r={[0, 0, (i / 8) * Math.PI * 2 - Math.PI / 2]}
          s={[0.14, 0.5, 0.08]}
          c="#ffb703"
        />
      ))}
    </group>
    <Sph s={[0.58, 0.58, 0.3]} c="#ffd93b" mat="basic" hi />
    <Sph p={[-0.18, 0.08, 0.27]} s={[0.06, 0.09, 0.04]} c={INK} mat="basic" />
    <Sph p={[0.18, 0.08, 0.27]} s={[0.06, 0.09, 0.04]} c={INK} mat="basic" />
    <Tor radius={0.2} tube={0.035} arc={Math.PI * 0.8} r={[0, 0, Math.PI * 1.1]} p={[0, -0.05, 0.28]} c={INK} mat="basic" />
    <Sph p={[-0.34, -0.08, 0.24]} s={[0.1, 0.06, 0.04]} c="#ff7fae" mat="basic" opacity={0.8} />
    <Sph p={[0.34, -0.08, 0.24]} s={[0.1, 0.06, 0.04]} c="#ff7fae" mat="basic" opacity={0.8} />
  </group>
);

const RainbowArcs: React.FC<{p: V3; r?: number}> = ({p, r = 4.6}) => (
  <group position={p}>
    {['#ff595e', '#ff924c', '#ffca3a', '#8ac926', '#1982c4', '#7b2ff7'].map((c, i) => (
      <Tor
        key={c}
        radius={r - i * 0.34}
        tube={0.17}
        arc={Math.PI}
        c={c}
        mat="basic"
        opacity={0.88}
      />
    ))}
  </group>
);

const LollipopTree: React.FC<{p: V3; s?: number; c?: string; frame: number; phase?: number}> = ({
  p,
  s = 1,
  c = '#2fbf71',
  frame,
  phase = 0,
}) => (
  <group position={p} scale={[s, s, s]} rotation={[0, 0, Math.sin(frame * 0.05 + phase) * 0.025]}>
    <Cyl p={[0, 0.8, 0]} s={[0.16, 1.6, 0.16]} c="#7a4a2b" />
    <Sph p={[0, 2.15, 0]} s={[0.95, 0.95, 0.8]} c={c} mat="basic" hi />
    <Sph p={[-0.62, 1.75, 0.15]} s={[0.55, 0.55, 0.45]} c={c} mat="basic" />
    <Sph p={[0.62, 1.8, 0.1]} s={[0.58, 0.58, 0.45]} c={c} mat="basic" />
    <Sph p={[-0.3, 2.5, 0.55]} s={[0.34, 0.24, 0.16]} c="#ffffff" mat="basic" opacity={0.35} />
    {[-0.4, 0.25, 0.55].map((x, i) => (
      <Sph key={x} p={[x, 2.0 + (i % 2) * 0.45, 0.72]} s={[0.11, 0.11, 0.08]} c={i === 1 ? GOLD : RED} mat="basic" />
    ))}
  </group>
);

const House: React.FC<{p: V3; wall: string; roof: string; s?: number}> = ({p, wall, roof, s = 1}) => (
  <group position={p} scale={[s, s, s]}>
    <Box p={[0, 1.05, 0]} s={[1.9, 2.1, 1.2]} c={wall} />
    <Cone p={[0, 2.62, 0]} r={[0, Math.PI / 4, 0]} s={[1.65, 1.15, 1.65]} c={roof} />
    <Box p={[0, 0.62, 0.63]} s={[0.55, 1.24, 0.08]} c="#5a3421" />
    <Sph p={[0.17, 0.62, 0.7]} s={[0.05, 0.05, 0.04]} c={GOLD} mat="basic" />
    {[-0.58, 0.58].map((x) => (
      <group key={x} position={[x, 1.45, 0.62]}>
        <Box s={[0.52, 0.62, 0.07]} c="#fff3b0" mat="lambert" emissive="#8a6a1a" />
        <Box s={[0.56, 0.07, 0.09]} c="#ffffff" />
        <Box s={[0.07, 0.66, 0.09]} c="#ffffff" />
      </group>
    ))}
    <Glow p={[0, 1.5, 0.9]} s={2.2} c="#ffdf8a" opacity={0.22} />
  </group>
);

const StringLights: React.FC<{frame: number; y?: number; z?: number; span?: number}> = ({
  frame,
  y = 4.35,
  z = -2.6,
  span = 7.6,
}) => (
  <group>
    {Array.from({length: 13}, (_, i) => {
      const x = -span / 2 + (i / 12) * span;
      const sag = Math.sin((i / 12) * Math.PI) * -0.42;
      const tw = 0.65 + Math.sin(frame * 0.16 + i * 1.4) * 0.35;
      const c = ['#ffd93b', '#ff5e8a', '#12b5a5', '#5aa7ff'][i % 4];
      return (
        <group key={i} position={[x, y + sag, z]}>
          <Cyl p={[0, 0.12, 0]} s={[0.018, 0.24, 0.018]} c={INK} />
          <Sph s={[0.11 * tw + 0.04, 0.13 * tw + 0.04, 0.11]} c={c} mat="basic" />
          {i % 3 === 0 ? <Glow p={[0, 0, 0.12]} s={0.85} c={c} opacity={0.4 * tw} /> : null}
        </group>
      );
    })}
  </group>
);

const Bunting: React.FC<{y?: number; z?: number}> = ({y = 4.7, z = -3.1}) => (
  <group>
    {Array.from({length: 11}, (_, i) => {
      const x = -3.6 + i * 0.72;
      const sag = Math.sin((i / 10) * Math.PI) * -0.35;
      return (
        <mesh
          key={i}
          geometry={geos().triangle}
          position={[x, y + sag, z]}
          scale={[0.58, 0.72, 1]}
        >
          <Mat c={['#ff595e', '#ffca3a', '#12b5a5', '#ff5e8a', '#5aa7ff'][i % 5]} mat="basic" side={THREE.DoubleSide} />
        </mesh>
      );
    })}
  </group>
);

const Balloon: React.FC<{frame: number; p: V3; c: string; phase?: number}> = ({frame, p, c, phase = 0}) => (
  <group position={[p[0] + Math.sin(frame * 0.06 + phase) * 0.14, p[1] + Math.sin(frame * 0.09 + phase) * 0.16, p[2]]}>
    <Sph s={[0.42, 0.52, 0.42]} c={c} hi />
    <Shine p={[-0.15, 0.2, 0.36]} s={[0.09, 0.16, 0.04]} opacity={0.75} />
    <Cone p={[0, -0.56, 0]} r={[Math.PI, 0, 0]} s={[0.09, 0.14, 0.09]} c={c} mat="lambert" />
    <Cyl p={[0.05, -1.15, 0]} r={[0, 0, 0.08]} s={[0.014, 1.1, 0.014]} c="#ffffff" mat="basic" opacity={0.8} />
  </group>
);

const CheeseWedge: React.FC<{p: V3; s?: number; r?: V3}> = ({p, s = 1, r = [0, 0.5, 0]}) => (
  <group position={p} rotation={r} scale={[s, s, s]}>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[0.62, 0.62, 0.34, 20, 1, false, 0, Math.PI * 0.62]} />
      <meshLambertMaterial color="#ffca3a" emissive="#5c3d00" />
    </mesh>
    {[
      [-0.18, 0.12, 0.19],
      [0.16, -0.05, 0.19],
      [0.02, 0.3, 0.19],
    ].map((pos, i) => (
      <Sph key={i} p={pos as V3} s={[0.09, 0.09, 0.035]} c="#e09f00" mat="basic" />
    ))}
    <Shine p={[-0.28, 0.34, 0.16]} s={[0.14, 0.05, 0.03]} opacity={0.7} />
  </group>
);

const BananaPeel: React.FC<{p: V3}> = ({p}) => (
  <group position={p}>
    {[0, 1, 2, 3].map((i) => {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      return (
        <Cone
          key={i}
          p={[Math.cos(a) * 0.26, 0.1, Math.sin(a) * 0.26]}
          r={[Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25]}
          s={[0.13, 0.52, 0.06]}
          c="#ffd93b"
          mat="lambert"
        />
      );
    })}
    <Cyl p={[0, 0.16, 0]} s={[0.06, 0.24, 0.06]} c="#8ac926" mat="lambert" />
  </group>
);

const LampPost: React.FC<{p: V3}> = ({p}) => (
  <group position={p}>
    <Cyl p={[0, 1.5, 0]} s={[0.07, 3, 0.07]} c="#3a2a6e" />
    <Sph p={[0, 3.18, 0]} s={[0.26, 0.3, 0.26]} c="#fff3b0" mat="lambert" emissive="#9a7414" />
    <Cone p={[0, 3.52, 0]} s={[0.4, 0.32, 0.4]} c={PURPLE_DEEP} />
    <Glow p={[0, 3.18, 0.25]} s={1.9} c="#ffdf8a" opacity={0.5} />
  </group>
);

const Flowers: React.FC<{count?: number; z?: number}> = ({count = 22, z = 0.9}) => (
  <group>
    {Array.from({length: count}, (_, i) => {
      const x = -4.3 + ((i * 0.83) % 8.6);
      const zz = z + ((i * 37) % 10) * 0.13 - 0.4;
      const c = ['#ff5e8a', '#ffd93b', '#ff924c', '#c77dff'][i % 4];
      return (
        <group key={i} position={[x, 0, zz]}>
          <Cyl p={[0, 0.14, 0]} s={[0.025, 0.28, 0.025]} c="#2fbf71" />
          <Sph p={[0, 0.34, 0]} s={[0.11, 0.11, 0.08]} c={c} mat="basic" />
          <Sph p={[0, 0.36, 0.06]} s={[0.05, 0.05, 0.04]} c="#fff3b0" mat="basic" />
        </group>
      );
    })}
  </group>
);

const Stars: React.FC<{frame: number; count?: number}> = ({frame, count = 26}) => (
  <group>
    {Array.from({length: count}, (_, i) => {
      const x = -5.2 + ((i * 1.37) % 10.4);
      const y = 3.1 + ((i * 0.71) % 3.4);
      const tw = 0.5 + Math.sin(frame * 0.14 + i * 2.2) * 0.5;
      return (
        <StarMesh
          key={i}
          p={[x, y, -4.3]}
          r={[0, 0, frame * 0.02 + i]}
          s={[0.07 + tw * 0.07, 0.07 + tw * 0.07, 1]}
          c={i % 3 === 0 ? GOLD_LIGHT : '#ffffff'}
          opacity={0.45 + tw * 0.55}
        />
      );
    })}
  </group>
);

const LocationSet: React.FC<{location: string; frame: number}> = ({location, frame}) => {
  switch (location) {
    case 'bedroom':
      return (
        <group>
          <Backdrop top="#5a2ea6" mid="#9a4fd8" bottom="#ff9ec7" />
          <Ground c="#6d3bbf" accent="#ffca3a" />
          {/* Moon window */}
          <group position={[-3.1, 3.7, -4.35]}>
            <Box s={[1.7, 2.1, 0.12]} c="#1d2a6e" />
            <Sph p={[0.3, 0.45, 0.1]} s={[0.34, 0.34, 0.08]} c="#fff3b0" mat="basic" />
            <Sph p={[0.46, 0.55, 0.12]} s={[0.3, 0.3, 0.08]} c="#1d2a6e" mat="basic" />
            {[[-0.55, 0.7], [-0.35, 0.15], [-0.6, -0.45], [0.15, -0.65]].map(([x, y], i) => (
              <StarMesh key={i} p={[x, y, 0.1]} r={[0, 0, frame * 0.04 + i]} s={[0.09, 0.09, 1]} c="#fff3b0" opacity={0.9} />
            ))}
            <Box s={[1.82, 0.14, 0.16]} c="#ffffff" />
            <Box p={[0, 1.08, 0]} s={[1.82, 0.14, 0.16]} c="#ffffff" />
            <Box p={[0, -1.08, 0]} s={[1.82, 0.14, 0.16]} c="#ffffff" />
            <Box p={[-0.88, 0, 0]} s={[0.14, 2.24, 0.16]} c="#ffffff" />
            <Box p={[0.88, 0, 0]} s={[0.14, 2.24, 0.16]} c="#ffffff" />
          </group>
          {/* Wardrobe with ajar door */}
          <group position={[3.05, 0, -3.2]}>
            <Box p={[0, 1.85, 0]} s={[1.9, 3.7, 0.85]} c="#8a4b2a" />
            <Box p={[-0.47, 1.85, 0.46]} s={[0.86, 3.45, 0.08]} c="#a85f36" />
            <group position={[0.92, 1.85, 0.46]} rotation={[0, -0.55 - Math.sin(frame * 0.06) * 0.08, 0]}>
              <Box p={[-0.43, 0, 0]} s={[0.86, 3.45, 0.08]} c="#a85f36" />
              <Sph p={[-0.78, 0, 0.09]} s={[0.06, 0.06, 0.05]} c={GOLD} mat="basic" />
            </group>
            <Box p={[0, 3.82, 0]} s={[2.05, 0.24, 0.95]} c={GOLD} />
          </group>
          {/* Bed */}
          <group position={[-3.0, 0, -1.7]} rotation={[0, 0.25, 0]}>
            <Box p={[0, 0.42, 0]} s={[2.5, 0.5, 1.35]} c="#5a3421" />
            <Box p={[0, 0.78, 0]} s={[2.4, 0.34, 1.28]} c="#ffffff" />
            <Box p={[0.35, 0.92, 0]} s={[1.65, 0.24, 1.32]} c="#ff5e8a" />
            <Sph p={[-0.85, 0.98, 0]} s={[0.42, 0.17, 0.5]} c="#fff1d4" mat="basic" />
            <Box p={[-1.3, 0.95, 0]} s={[0.18, 1.7, 1.35]} c="#7a4a2b" />
          </group>
          {/* Rug + toy blocks + lamp */}
          <mesh geometry={geos().circle} position={[0, 0.03, 0.55]} rotation={[-Math.PI / 2, 0, 0]} scale={[2.5, 1.25, 1]}>
            <Mat c="#ff8fab" mat="basic" />
          </mesh>
          <mesh geometry={geos().circle} position={[0, 0.045, 0.55]} rotation={[-Math.PI / 2, 0, 0]} scale={[1.9, 0.92, 1]}>
            <Mat c="#ffd6e8" mat="basic" />
          </mesh>
          {[
            [-2.2, '#e8323e'],
            [-1.85, '#12b5a5'],
            [-2.02, '#ffb703'],
          ].map(([x, c], i) => (
            <Box key={i} p={[x as number, 0.2 + (i === 2 ? 0.38 : 0), 0.95]} r={[0, i * 0.5, 0]} s={[0.38, 0.38, 0.38]} c={c as string} mat="lambert" />
          ))}
          <group position={[2.35, 0, -1.5]}>
            <Cyl p={[0, 0.75, 0]} s={[0.05, 1.5, 0.05]} c={INK} />
            <Cone p={[0, 1.72, 0]} s={[0.42, 0.55, 0.42]} c="#ffd93b" mat="lambert" emissive="#7a5600" />
            <Glow p={[0, 1.66, 0.3]} s={2.1} c="#ffdf8a" opacity={0.5} />
          </group>
          <StringLights frame={frame} y={5.0} z={-3.6} />
        </group>
      );
    case 'kitchen': {
      const doorSwing = 0.55 + Math.sin(frame * 0.09) * 0.38;
      return (
        <group>
          <Backdrop top="#0d7a8a" mid="#12b5a5" bottom="#b8f1e4" />
          <Ground c="#5a3ec8" accent="#ffd93b" />
          {/* Cabinets + counter */}
          <group position={[-2.9, 0, -3.35]}>
            <Box p={[0, 1.0, 0]} s={[2.7, 2.0, 0.9]} c="#ff8fab" />
            <Box p={[0, 2.08, 0]} s={[2.85, 0.18, 1.0]} c="#ffffff" />
            {[-0.85, 0, 0.85].map((x) => (
              <Box key={x} p={[x, 1.05, 0.48]} s={[0.72, 1.7, 0.06]} c="#ff6f9c" />
            ))}
            <Box p={[0, 3.85, 0]} s={[2.7, 1.15, 0.75]} c="#ff8fab" />
            {[-0.85, 0, 0.85].map((x) => (
              <Box key={x} p={[x, 3.85, 0.4]} s={[0.72, 0.95, 0.06]} c="#ff6f9c" />
            ))}
            {/* Cupcakes on counter */}
            {[-0.8, -0.25, 0.35].map((x, i) => (
              <group key={x} position={[x, 2.18, 0.25]}>
                <Cone r={[Math.PI, 0, 0]} s={[0.17, 0.26, 0.17]} c="#e8a877" mat="lambert" />
                <Sph p={[0, 0.17, 0]} s={[0.18, 0.13, 0.18]} c={['#ff5e8a', '#ffffff', '#7b2ff7'][i]} />
                <Sph p={[0, 0.32, 0]} s={[0.06, 0.06, 0.06]} c={RED} mat="basic" />
              </group>
            ))}
          </group>
          {/* Fridge with swinging door + food inside */}
          <group position={[3.05, 0, -3.15]}>
            <Box p={[0, 1.95, 0]} s={[1.75, 3.9, 1.05]} c="#dff6ff" />
            <Box p={[0, 1.95, 0.34]} s={[1.5, 3.6, 0.4]} c="#bfeaff" />
            {[1.05, 1.95, 2.85].map((y) => (
              <Box key={y} p={[0, y, 0.52]} s={[1.42, 0.07, 0.3]} c="#ffffff" />
            ))}
            <CheeseWedge p={[-0.35, 2.35, 0.55]} s={0.72} r={[0, 0.3, 0]} />
            <Sph p={[0.42, 3.18, 0.55]} s={[0.2, 0.2, 0.18]} c={RED} />
            <Sph p={[0.45, 1.38, 0.55]} s={[0.18, 0.24, 0.18]} c="#ff924c" />
            <Cyl p={[-0.45, 1.42, 0.55]} s={[0.14, 0.5, 0.14]} c="#ffffff" mat="lambert" />
            <group position={[0.88, 1.95, 0.55]} rotation={[0, -doorSwing, 0]}>
              <Box p={[-0.85, 0, 0]} s={[1.7, 3.85, 0.12]} c="#aee6ff" mat="lambert" />
              <Box p={[-1.58, 0.5, 0.12]} s={[0.09, 1.1, 0.09]} c="#5a7a9e" />
              <Sph p={[-0.45, 1.15, 0.1]} s={[0.17, 0.17, 0.05]} c="#ff5e8a" mat="basic" />
              <StarMesh p={[-1.15, 0.45, 0.1]} s={[0.2, 0.2, 1]} c={GOLD} />
              <Shine p={[-1.25, 1.45, 0.08]} s={[0.12, 0.55, 0.03]} opacity={0.55} />
            </group>
            <Glow p={[0, 2.2, 0.9]} s={3.2} c="#bfeaff" opacity={0.3} />
          </group>
          {/* Window + clock */}
          <group position={[0.15, 4.15, -4.35]}>
            <Box s={[2.0, 1.55, 0.12]} c="#bfeaff" />
            <group position={[0.55, 0.32, 0.15]} scale={[0.42, 0.42, 0.42]}>
              <SunBall frame={frame} p={[0, 0, 0]} />
            </group>
            <Box s={[2.12, 0.13, 0.16]} c="#ffffff" />
            <Box p={[0, 0.82, 0]} s={[2.12, 0.13, 0.16]} c="#ffffff" />
            <Box p={[0, -0.82, 0]} s={[2.12, 0.13, 0.16]} c="#ffffff" />
            <Box p={[-1.02, 0, 0]} s={[0.13, 1.72, 0.16]} c="#ffffff" />
            <Box p={[1.02, 0, 0]} s={[0.13, 1.72, 0.16]} c="#ffffff" />
          </group>
          <group position={[-3.6, 4.7, -4.3]}>
            <Cyl r={[Math.PI / 2, 0, 0]} s={[0.48, 0.1, 0.48]} c="#ffffff" mat="lambert" />
            <Tor radius={0.48} tube={0.06} c={RED} mat="basic" />
            <Box p={[0, 0.14, 0.08]} r={[0, 0, frame * 0.02]} s={[0.05, 0.34, 0.03]} c={INK} mat="basic" />
            <Box p={[0.12, 0, 0.08]} r={[0, 0, -1.2]} s={[0.05, 0.26, 0.03]} c={INK} mat="basic" />
          </group>
          <Bunting y={5.35} z={-3.7} />
        </group>
      );
    }
    case 'classroom': {
      const boardTex = textTexture('पलक\nझपकाओ!', '#ffffff', '#14532d');
      return (
        <group>
          <Backdrop top="#3a2a8e" mid="#6d5bd8" bottom="#c9b8ff" />
          <Ground c="#4a3a8e" accent="#ffca3a" />
          {/* Blackboard */}
          <group position={[0, 3.85, -4.35]}>
            <Box s={[5.4, 2.5, 0.14]} c="#8a4b2a" />
            <PlaneMesh p={[0, 0, 0.09]} s={[5.05, 2.18, 1]} map={boardTex} />
            <Box p={[0, -1.38, 0.15]} s={[5.0, 0.12, 0.3]} c="#a85f36" />
            <Box p={[-1.8, -1.28, 0.28]} s={[0.42, 0.09, 0.12]} c="#ffffff" />
          </group>
          {/* Teacher desk + apple */}
          <group position={[2.75, 0, -2.5]}>
            <Box p={[0, 0.72, 0]} s={[1.9, 1.15, 0.95]} c="#a85f36" />
            <Box p={[0, 1.38, 0]} s={[2.05, 0.16, 1.05]} c="#c97a45" />
            <Sph p={[-0.55, 1.62, 0.15]} s={[0.17, 0.17, 0.17]} c={RED} />
            <Cyl p={[-0.55, 1.82, 0.15]} r={[0, 0, 0.3]} s={[0.025, 0.16, 0.025]} c="#5a3421" />
            <Box p={[0.45, 1.55, 0]} r={[0, 0.4, 0]} s={[0.62, 0.14, 0.45]} c="#2f7fe8" mat="lambert" />
            <Box p={[0.45, 1.68, 0]} r={[0, 0.15, 0]} s={[0.55, 0.12, 0.4]} c="#e8323e" mat="lambert" />
          </group>
          {/* Student desks */}
          {[-3.3, -1.9, 3.5].map((x, i) => (
            <group key={x} position={[x, 0, -1.15 - (i % 2) * 0.7]} rotation={[0, i === 2 ? -0.2 : 0.18, 0]}>
              <Box p={[0, 0.68, 0]} s={[1.15, 0.14, 0.75]} c="#ffb703" />
              <Box p={[-0.45, 0.32, 0]} s={[0.14, 0.64, 0.6]} c="#8a4b2a" />
              <Box p={[0.45, 0.32, 0]} s={[0.14, 0.64, 0.6]} c="#8a4b2a" />
              <Box p={[0, 0.82, 0]} r={[0, i * 0.4, 0]} s={[0.5, 0.09, 0.36]} c={['#ff5e8a', '#12b5a5', '#7b2ff7'][i]} mat="lambert" />
            </group>
          ))}
          {/* Windows */}
          {[-4.1, 4.1].map((x) => (
            <group key={x} position={[x, 4.1, -4.35]}>
              <Box s={[1.25, 1.9, 0.12]} c="#bfeaff" />
              <Box s={[1.36, 0.12, 0.16]} c="#ffffff" />
              <Box p={[0, 0.98, 0]} s={[1.36, 0.12, 0.16]} c="#ffffff" />
              <Box p={[0, -0.98, 0]} s={[1.36, 0.12, 0.16]} c="#ffffff" />
            </group>
          ))}
          <Bunting y={5.6} z={-3.8} />
          <StringLights frame={frame} y={5.15} z={-3.4} />
        </group>
      );
    }
    case 'basketball':
      return (
        <group>
          <Backdrop top="#160a38" mid="#3a1c8e" bottom="#7b2ff7" />
          <Stars frame={frame} />
          <Ground c="#8a4b2a" accent="#ffffff" />
          {/* Court lines */}
          <Tor radius={1.5} tube={0.045} r={[Math.PI / 2, 0, 0]} p={[0, 0.04, 0.3]} s={[1, 0.62, 1]} c="#ffffff" mat="basic" opacity={0.9} />
          <Box p={[0, 0.03, -1.9]} s={[9, 0.03, 0.14]} c="#ffffff" opacity={0.85} />
          {/* Hoop */}
          <group position={[2.9, 0, -3.3]}>
            <Cyl p={[0, 2.1, 0]} s={[0.11, 4.2, 0.11]} c="#3a3a5e" />
            <Box p={[-0.55, 4.15, 0.25]} s={[1.5, 1.05, 0.1]} c="#ffffff" mat="lambert" opacity={0.92} />
            <Box p={[-0.55, 4.15, 0.32]} s={[0.72, 0.55, 0.05]} c="#ff924c" mat="basic" />
            <Tor radius={0.34} tube={0.045} r={[Math.PI / 2, 0, 0]} p={[-0.55, 3.72, 0.62]} c="#e8323e" mat="lambert" />
            <mesh position={[-0.55, 3.38, 0.62]}>
              <coneGeometry args={[0.32, 0.62, 10, 3, true]} />
              <meshBasicMaterial color="#ffffff" wireframe transparent opacity={0.75} />
            </mesh>
            <Glow p={[-0.55, 4.0, 0.7]} s={2.4} c="#ffdf8a" opacity={0.35} />
          </group>
          {/* Floodlights */}
          {[-3.9, 4.3].map((x) => (
            <group key={x} position={[x, 0, -3.6]}>
              <Cyl p={[0, 2.4, 0]} s={[0.08, 4.8, 0.08]} c="#2a2a44" />
              <Box p={[0, 4.95, 0.15]} s={[0.95, 0.55, 0.18]} c="#2a2a44" />
              {[-0.28, 0, 0.28].map((dx) => (
                <Sph key={dx} p={[dx, 4.95, 0.28]} s={[0.13, 0.13, 0.08]} c="#fff3b0" mat="basic" />
              ))}
              <Glow p={[0, 4.9, 0.5]} s={3.0} c="#ffe9b8" opacity={0.55} />
            </group>
          ))}
          {/* Ball */}
          <group position={[-2.75, 0.42 + Math.abs(Math.sin(frame * 0.22)) * 0.35, -0.9]} rotation={[frame * 0.05, 0, frame * 0.03]}>
            <Sph s={[0.42, 0.42, 0.42]} c="#ff7b1c" hi />
            <Tor radius={0.42} tube={0.025} c="#3a2410" mat="basic" />
            <Tor radius={0.42} tube={0.025} r={[Math.PI / 2, 0, 0]} c="#3a2410" mat="basic" />
            <Shine p={[-0.16, 0.2, 0.36]} s={[0.09, 0.06, 0.03]} opacity={0.7} />
          </group>
          <BlobShadow p={[-2.75, 0.04, -0.9]} s={[1.0, 0.55]} opacity={0.3} />
          <StringLights frame={frame} y={5.5} z={-3.9} />
        </group>
      );
    case 'park':
      return (
        <group>
          <Backdrop top="#2a6fd8" mid="#5aa7ff" bottom="#c9f2ff" />
          <RainbowArcs p={[0, 0.4, -4.35]} r={5.0} />
          <SunBall frame={frame} />
          <CloudPuff p={[-3.2 + Math.sin(frame * 0.02) * 0.4, 5.0, -4.2]} s={1.15} />
          <CloudPuff p={[1.8 + Math.cos(frame * 0.017) * 0.4, 5.6, -4.25]} s={0.9} c="#ffe3f2" />
          <Ground c="#2fbf71" accent="#ffe9b8" />
          <Box p={[0, 0.025, 0.7]} s={[2.4, 0.05, 5.2]} c="#ffe3b3" />
          <LollipopTree p={[-3.7, 0, -2.7]} s={1.25} frame={frame} />
          <LollipopTree p={[3.8, 0, -2.9]} s={1.1} c="#12b5a5" frame={frame} phase={2} />
          <LollipopTree p={[-4.6, 0, -1.2]} s={0.85} c="#ff8fab" frame={frame} phase={4} />
          {/* Bench */}
          <group position={[3.15, 0, -1.35]} rotation={[0, -0.3, 0]}>
            <Box p={[0, 0.55, 0]} s={[1.9, 0.14, 0.55]} c="#a85f36" />
            <Box p={[0, 1.05, -0.28]} s={[1.9, 0.55, 0.12]} c="#a85f36" />
            <Box p={[-0.8, 0.26, 0]} s={[0.14, 0.52, 0.5]} c="#3a3a5e" />
            <Box p={[0.8, 0.26, 0]} s={[0.14, 0.52, 0.5]} c="#3a3a5e" />
          </group>
          <Balloon frame={frame} p={[-3.15, 3.3, -2.2]} c="#ff5e8a" />
          <Balloon frame={frame} p={[3.45, 3.75, -2.4]} c="#ffb703" phase={2.4} />
          <Balloon frame={frame} p={[-4.15, 2.6, -1.6]} c="#7b2ff7" phase={4.1} />
          <Flowers />
          <Bunting y={5.15} z={-3.5} />
        </group>
      );
    case 'rooftop':
      return (
        <group>
          <Backdrop top="#2a1160" mid="#7b2ff7" bottom="#ff924c" />
          <Stars frame={frame} count={20} />
          <Sph p={[-3.6, 5.15, -4.3]} s={[0.5, 0.5, 0.16]} c="#fff3b0" mat="basic" />
          <Sph p={[-3.38, 5.3, -4.22]} s={[0.44, 0.44, 0.16]} c="#3a1c8e" mat="basic" />
          {/* Skyline */}
          {[
            [-4.4, 2.6, '#241536'],
            [-3.1, 3.6, '#2e1a52'],
            [-1.7, 2.2, '#241536'],
            [1.9, 3.1, '#2e1a52'],
            [3.3, 2.4, '#241536'],
            [4.5, 3.9, '#2e1a52'],
          ].map(([x, h, c], i) => (
            <group key={i} position={[x as number, 0, -4.15]}>
              <Box p={[0, (h as number) / 2, 0]} s={[1.15, h as number, 0.5]} c={c as string} />
              {Array.from({length: 6}, (_, w) => (
                <Box
                  key={w}
                  p={[-0.3 + (w % 2) * 0.6, 0.55 + Math.floor(w / 2) * 0.75, 0.28]}
                  s={[0.24, 0.34, 0.05]}
                  c={(w + i) % 3 === 0 ? '#5a4a7a' : '#ffd93b'}
                  mat="basic"
                  opacity={0.95}
                />
              ))}
            </group>
          ))}
          <Ground c="#4a3a7e" accent="#ffca3a" />
          {/* Parapet */}
          <Box p={[0, 0.42, 2.15]} s={[11, 0.85, 0.4]} c="#6d4fc2" />
          <Box p={[0, 0.9, 2.15]} s={[11, 0.14, 0.52]} c={GOLD} />
          {/* Water tank + antenna */}
          <group position={[-3.55, 0, -2.5]}>
            <Cyl p={[0, 1.7, 0]} s={[0.85, 1.7, 0.85]} c="#c97a45" />
            <Cone p={[0, 2.95, 0]} s={[1.0, 0.85, 1.0]} c="#8a4b2a" />
            {[-0.55, 0.55].map((x) => (
              <Box key={x} p={[x, 0.45, 0]} s={[0.16, 0.9, 0.16]} c="#3a3a5e" />
            ))}
          </group>
          <group position={[3.8, 0, -2.7]}>
            <Cyl p={[0, 1.9, 0]} s={[0.045, 3.8, 0.045]} c="#cfd6e4" />
            {[2.7, 3.25, 3.8].map((y, i) => (
              <Box key={y} p={[0, y, 0]} s={[1.15 - i * 0.28, 0.05, 0.05]} c="#cfd6e4" />
            ))}
            <Sph p={[0, 3.95, 0]} s={[0.11, 0.11, 0.11]} c={RED} mat="basic" opacity={0.55 + Math.sin(frame * 0.25) * 0.45} />
            <Glow p={[0, 3.95, 0.2]} s={0.9} c={RED} opacity={0.45} />
          </group>
          <StringLights frame={frame} y={4.55} z={-2.2} span={8.4} />
          <Balloon frame={frame} p={[2.7, 3.1, -1.9]} c="#ff5e8a" phase={1.2} />
        </group>
      );
    case 'cinema': {
      const screenTex = textTexture('OGGY', GOLD_LIGHT, '#3a1c8e');
      return (
        <group>
          <Backdrop top="#160a38" mid="#2a1160" bottom="#4a1c7e" />
          <Ground c="#2e1a52" accent={GOLD} />
          {/* Screen */}
          <group position={[0, 4.05, -4.35]}>
            <Box s={[6.3, 3.3, 0.16]} c={INK} />
            <PlaneMesh p={[0, 0, 0.1]} s={[5.95, 2.98, 1]} map={screenTex} />
            <Glow p={[0, 0, 0.45]} s={6.5} c="#8a6fff" opacity={0.3} />
            <StarMesh p={[-2.2, 0.95, 0.16]} r={[0, 0, frame * 0.05]} s={[0.34, 0.34, 1]} />
            <StarMesh p={[2.25, -0.85, 0.16]} r={[0, 0, -frame * 0.04]} s={[0.28, 0.28, 1]} c="#ff5e8a" />
          </group>
          {/* Curtains */}
          {([-1, 1] as const).map((side) => (
            <group key={side} position={[side * 3.85, 0, -3.9]}>
              {[0, 1, 2].map((i) => (
                <Cyl
                  key={i}
                  p={[side * i * 0.42, 2.9, -i * 0.12]}
                  s={[0.34, 5.8, 0.3]}
                  c={i % 2 ? '#b81f2e' : RED}
                />
              ))}
              <Tor radius={0.62} tube={0.07} r={[Math.PI / 2.4, 0, 0]} p={[side * 0.4, 1.55, 0.25]} c={GOLD} emissive="#6b4200" />
            </group>
          ))}
          <Box p={[0, 6.05, -3.9]} s={[9.6, 0.75, 0.5]} c={RED} />
          <Box p={[0, 5.62, -3.85]} s={[9.6, 0.14, 0.55]} c={GOLD} />
          {/* Marquee bulbs */}
          {Array.from({length: 15}, (_, i) => {
            const x = -4.2 + i * 0.6;
            const on = Math.sin(frame * 0.35 + i * 1.1) > 0;
            return (
              <Sph
                key={i}
                p={[x, 6.05, -3.6]}
                s={[0.11, 0.11, 0.08]}
                c={on ? GOLD_LIGHT : '#8a6a1a'}
                mat="basic"
              />
            );
          })}
          {/* Seat rows at frame edges (keep centre clear) */}
          {([-1, 1] as const).map((side) =>
            [0, 1].map((row) => (
              <group key={`${side}-${row}`} position={[side * (3.15 + row * 0.35), 0, 0.7 + row * 1.05]} rotation={[0, side * -0.22, 0]}>
                <Box p={[0, 0.52, 0]} s={[1.35, 0.34, 0.95]} c="#c22438" mat="lambert" />
                <Box p={[0, 1.12, -0.42]} r={[-0.16, 0, 0]} s={[1.35, 1.15, 0.3]} c={RED} mat="lambert" />
                <Shine p={[-0.35, 1.45, -0.24]} s={[0.3, 0.07, 0.03]} opacity={0.5} />
              </group>
            )),
          )}
          {/* Popcorn bucket */}
          <group position={[-2.55, 0, 0.85]} rotation={[0, 0.4, 0]}>
            <mesh position={[0, 0.42, 0]}>
              <cylinderGeometry args={[0.42, 0.3, 0.84, 18, 1, true]} />
              <meshLambertMaterial color="#ffffff" side={THREE.DoubleSide} />
            </mesh>
            {[-0.24, 0, 0.24].map((x) => (
              <Box key={x} p={[x, 0.42, 0.36 - Math.abs(x) * 0.5]} s={[0.15, 0.8, 0.05]} c={RED} />
            ))}
            {[
              [-0.2, 0.92, 0.05],
              [0.05, 1.0, -0.08],
              [0.26, 0.9, 0.1],
              [-0.02, 0.94, 0.22],
            ].map((pos, i) => (
              <Sph key={i} p={pos as V3} s={[0.17, 0.15, 0.17]} c="#fff3d6" />
            ))}
          </group>
          <StringLights frame={frame} y={5.35} z={-2.9} />
        </group>
      );
    }
    case 'street':
    default:
      return (
        <group>
          <Backdrop top="#2a4fd8" mid="#5aa7ff" bottom="#c9f2ff" />
          <RainbowArcs p={[-0.6, 0.3, -4.4]} r={5.3} />
          <SunBall frame={frame} />
          <CloudPuff p={[-3.4 + Math.sin(frame * 0.02) * 0.4, 5.15, -4.2]} s={1.1} />
          <CloudPuff p={[1.4 + Math.cos(frame * 0.016) * 0.4, 5.75, -4.25]} s={0.85} c="#ffe3f2" />
          <House p={[-3.55, 0, -3.55]} wall="#ffd6e8" roof="#7b2ff7" s={1.12} />
          <House p={[3.65, 0, -3.65]} wall="#fff1d4" roof={RED} s={1.05} />
          <House p={[0.15, 0, -4.15]} wall="#c9f2ff" roof="#12b5a5" s={0.82} />
          <Ground c="#3a3a7e" accent={GOLD_LIGHT} />
          {/* Sidewalk + road dashes */}
          <Box p={[0, 0.06, -1.55]} s={[13, 0.12, 1.7]} c="#b8c4e8" />
          {Array.from({length: 7}, (_, i) => (
            <Box key={i} p={[-4.5 + i * 1.5, 0.03, 1.15]} s={[0.85, 0.04, 0.2]} c="#ffffff" opacity={0.9} />
          ))}
          <LollipopTree p={[-4.55, 0, -2.1]} s={0.95} frame={frame} phase={1} />
          <LollipopTree p={[4.65, 0, -2.2]} s={0.9} c="#ff8fab" frame={frame} phase={3} />
          <LampPost p={[-2.85, 0, -2.35]} />
          <LampPost p={[2.95, 0, -2.45]} />
          <Balloon frame={frame} p={[-3.5, 3.55, -2.3]} c="#12b5a5" phase={0.7} />
          <Balloon frame={frame} p={[3.75, 3.95, -2.5]} c="#ff5e8a" phase={2.9} />
          <Flowers count={14} z={-0.75} />
          <Bunting y={5.3} z={-3.4} />
          <StringLights frame={frame} y={4.8} z={-3.0} />
        </group>
      );
  }
};

// ---------------------------------------------------------------------------
// Opening title card: giant gold 3D "OGGY" on deep purple patterned bg
// ---------------------------------------------------------------------------

function goldTextTexture() {
  return cachedTexture('gold-subtitle', () =>
    makeTexture(1024, 256, (ctx) => {
      ctx.clearRect(0, 0, 1024, 256);
      ctx.font = "900 118px 'Noto Sans Devanagari', 'Arial Black', sans-serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 22;
      ctx.strokeStyle = '#2a1160';
      ctx.strokeText('और कॉकरोच!', 512, 132);
      const g = ctx.createLinearGradient(0, 30, 0, 226);
      g.addColorStop(0, '#ffe98a');
      g.addColorStop(0.55, '#f6b81f');
      g.addColorStop(1, '#e07b00');
      ctx.fillStyle = g;
      ctx.fillText('और कॉकरोच!', 512, 132);
    }),
  );
}

const LetterShape: React.FC<{kind: 'O' | 'G' | 'Y'; c: string; emissive?: string}> = ({
  kind,
  c,
  emissive,
}) => {
  if (kind === 'O') {
    return <Tor radius={0.47} tube={0.215} c={c} emissive={emissive} />;
  }
  if (kind === 'G') {
    return (
      <group>
        <Tor radius={0.47} tube={0.215} arc={Math.PI * 1.54} r={[0, 0, 0.72]} c={c} emissive={emissive} />
        <Box p={[0.3, -0.04, 0]} s={[0.58, 0.21, 0.4]} c={c} mat="lambert" emissive={emissive} />
        <Box p={[0.52, -0.3, 0]} s={[0.21, 0.58, 0.4]} c={c} mat="lambert" emissive={emissive} />
      </group>
    );
  }
  return (
    <group>
      <Box p={[-0.29, 0.34, 0]} r={[0, 0, 0.62]} s={[0.36, 1.0, 0.42]} c={c} mat="lambert" emissive={emissive} />
      <Box p={[0.29, 0.34, 0]} r={[0, 0, -0.62]} s={[0.36, 1.0, 0.42]} c={c} mat="lambert" emissive={emissive} />
      <Box p={[0, -0.4, 0]} s={[0.36, 0.9, 0.42]} c={c} mat="lambert" emissive={emissive} />
      <Sph p={[0, 0.02, 0]} s={[0.24, 0.24, 0.22]} c={c} emissive={emissive} />
    </group>
  );
};

const GoldLetter: React.FC<{
  kind: 'O' | 'G' | 'Y';
  p: V3;
  frame: number;
  fps: number;
  delay: number;
}> = ({kind, p, frame, fps, delay}) => {
  const pop = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: {damping: 8, stiffness: 170, mass: 0.9},
  });
  const bob = Math.sin(frame * 0.14 + delay) * 0.07;
  const scale = 1.18 * (0.2 + 0.8 * pop);
  return (
    <group
      position={[p[0], p[1] + bob, p[2]]}
      rotation={[0, Math.sin(frame * 0.07 + delay) * 0.13, Math.sin(frame * 0.11 + delay) * 0.04]}
      scale={[scale, scale, scale]}
    >
      {/* Extruded purple shadow layer */}
      <group position={[0.09, -0.1, -0.2]} scale={[1.05, 1.05, 1]}>
        <LetterShape kind={kind} c="#1d0a45" />
      </group>
      {/* Chunky metallic gold body */}
      <LetterShape kind={kind} c={GOLD} emissive="#7a4a00" />
      {/* Front bevel highlight */}
      <group position={[0, 0, 0.17]} scale={[0.92, 0.92, 0.5]}>
        <LetterShape kind={kind} c={GOLD_LIGHT} emissive="#8a5c00" />
      </group>
      {/* White shine stripe sweeping the face */}
      <Box
        p={[-0.28 + Math.sin(frame * 0.09 + delay) * 0.18, 0.18, 0.34]}
        r={[0, 0, -0.55]}
        s={[0.13, 0.95, 0.03]}
        c="#ffffff"
        mat="basic"
        opacity={0.5}
      />
      <Shine p={[-0.34, 0.48, 0.36]} s={[0.11, 0.06, 0.03]} />
    </group>
  );
};

const TitleScene: React.FC<{frame: number; fps: number}> = ({frame, fps}) => {
  const subtitleTex = useMemo(goldTextTexture, []);
  const catPop = spring({frame: Math.max(0, frame - 6), fps, config: {damping: 9, stiffness: 160, mass: 0.8}});
  const cupPop = spring({frame: Math.max(0, frame - 14), fps, config: {damping: 9, stiffness: 160, mass: 0.8}});
  return (
    <group>
      <Backdrop top="#1d0a45" mid="#3a1c8e" bottom="#6d1c9e" />
      {/* Patterned motif: offset rows of blue / lavender dots + stars */}
      {Array.from({length: 7}, (_, row) =>
        Array.from({length: 9}, (_, col) => {
          const x = -5.2 + col * 1.3 + (row % 2) * 0.65;
          const y = 0.7 + row * 0.95;
          const tw = 0.6 + Math.sin(frame * 0.12 + row * 1.7 + col) * 0.4;
          return (row + col) % 4 === 0 ? (
            <StarMesh
              key={`${row}-${col}`}
              p={[x, y, -4.45]}
              r={[0, 0, frame * 0.03 + col]}
              s={[0.13 * tw + 0.05, 0.13 * tw + 0.05, 1]}
              c={GOLD_LIGHT}
              opacity={0.75}
            />
          ) : (
            <mesh
              key={`${row}-${col}`}
              geometry={geos().circle}
              position={[x, y, -4.45]}
              scale={[0.14, 0.14, 1]}
            >
              <Mat c={(row + col) % 2 ? '#2f7fe8' : '#9a6fe0'} mat="basic" opacity={0.5} />
            </mesh>
          );
        }),
      )}
      <Ground c="#2a1160" accent={GOLD} />
      <Tor radius={2.35} tube={0.06} r={[Math.PI / 2, 0, 0]} p={[0, 0.05, 0.45]} s={[1, 0.55, 1]} c={GOLD} emissive="#6b4200" />
      <Glow p={[0, 3.3, -1.6]} s={8.5} c="#f6b81f" opacity={0.3} />

      {/* Giant gold OGGY */}
      <GoldLetter kind="O" p={[-2.12, 3.42, -0.7]} frame={frame} fps={fps} delay={2} />
      <GoldLetter kind="G" p={[-0.72, 3.42, -0.7]} frame={frame} fps={fps} delay={7} />
      <GoldLetter kind="G" p={[0.72, 3.42, -0.7]} frame={frame} fps={fps} delay={12} />
      <GoldLetter kind="Y" p={[2.12, 3.42, -0.7]} frame={frame} fps={fps} delay={17} />
      <PlaneMesh p={[0.55, 2.02, -0.75]} s={[3.1, 0.78, 1]} map={subtitleTex} opacity={0.99} />

      {/* Cat waving beside the letters */}
      <BlobShadow p={[-1.3, 0.04, 0.6]} s={[1.9, 0.95]} />
      <group position={[-1.3, 0.02, 0.55]} scale={[0.98 * catPop, 0.98 * catPop, 0.98 * catPop]}>
        <CatHero frame={frame} action="wave" expression="happy" />
      </group>

      {/* Cockroaches popping around the letters */}
      <group position={[-2.15, 4.32 + Math.abs(Math.sin(frame * 0.3)) * 0.14, -0.25]} scale={[0.6, 0.6, 0.6]}>
        <Cockroach frame={frame} color={ROACH_COLORS[0]} phase={0.6} mode="dance" flip={1} />
      </group>
      <group position={[2.2, 4.38 + Math.abs(Math.cos(frame * 0.28)) * 0.14, -0.25]} scale={[0.6, 0.6, 0.6]}>
        <Cockroach frame={frame} color={ROACH_COLORS[1]} phase={2.3} mode="wave" flip={-1} />
      </group>
      {/* Third roach riding the teacup */}
      <BlobShadow p={[1.6, 0.04, 0.75]} s={[1.9, 0.95]} />
      <group position={[1.6, 0.02, 0.7]} scale={[1.08 * cupPop, 1.08 * cupPop, 1.08 * cupPop]}>
        <Teacup frame={frame} />
        <group position={[0, 0.55, 0]} scale={[0.68, 0.68, 0.68]}>
          <Cockroach frame={frame} color={ROACH_COLORS[2]} phase={4.1} mode="ride" flip={-1} />
        </group>
      </group>

      <StringLights frame={frame} y={5.65} z={-3.2} span={8.6} />
      <Sparkles frame={frame} />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

const Sparkles: React.FC<{frame: number}> = ({frame}) => (
  <group>
    {Array.from({length: 8}, (_, i) => {
      const x = -3.6 + ((i * 1.13) % 7.2);
      const y = 1.1 + ((i * 0.83) % 3.6) + Math.sin(frame * 0.07 + i * 2) * 0.16;
      const tw = 0.55 + Math.sin(frame * 0.16 + i * 1.7) * 0.45;
      return (
        <StarMesh
          key={i}
          p={[x, y, -1.4 + (i % 3) * 0.5]}
          r={[0, 0, frame * 0.045 + i]}
          s={[0.1 + tw * 0.11, 0.1 + tw * 0.11, 1]}
          c={i % 3 === 0 ? '#ff9ec7' : '#fff3b0'}
          opacity={0.5 + tw * 0.5}
        />
      );
    })}
  </group>
);

const Petals: React.FC<{frame: number}> = ({frame}) => (
  <group>
    {Array.from({length: 14}, (_, i) => {
      const fall = (((frame * 0.006 + i * 0.173) % 1) + 1) % 1;
      const x = -4.2 + ((i * 0.71) % 8.4) + Math.sin(frame * 0.05 + i * 2.1) * 0.35;
      const y = 5.4 - fall * 5.2;
      return (
        <Sph
          key={i}
          p={[x, y, 0.9 + (i % 3) * 0.35]}
          r={[frame * 0.06 + i, frame * 0.04, i]}
          s={[0.13, 0.08, 0.03]}
          c={i % 3 === 0 ? '#ffd6f2' : PINK}
          mat="basic"
          opacity={0.92}
        />
      );
    })}
  </group>
);

const Confetti: React.FC<{secondsSince: number}> = ({secondsSince}) => {
  if (secondsSince > 2.4) {
    return null;
  }
  return (
    <group>
      {Array.from({length: 34}, (_, i) => {
        const x = -3.9 + ((i * 0.53) % 7.8) + Math.sin(secondsSince * 3 + i) * 0.18;
        const y = 5.6 - secondsSince * (1.5 + (i % 5) * 0.22) - (i % 4) * 0.3;
        if (y < 0.15) {
          return null;
        }
        return (
          <Box
            key={i}
            p={[x, y, 0.6 + (i % 4) * 0.3]}
            r={[secondsSince * 4 + i, secondsSince * 3, i]}
            s={[0.16, 0.09, 0.02]}
            c={['#ff595e', '#ffca3a', '#12b5a5', '#ff5e8a', '#5aa7ff'][i % 5]}
            mat="basic"
            opacity={0.95}
          />
        );
      })}
    </group>
  );
};

const TeleportFx: React.FC<{x: number; z: number; secondsSince: number; frame: number}> = ({
  x,
  z,
  secondsSince,
  frame,
}) => {
  if (secondsSince > 0.75) {
    return null;
  }
  const p = secondsSince / 0.75;
  return (
    <group position={[x, 0, z]}>
      <Tor
        radius={0.45 + p * 1.35}
        tube={0.07 * (1 - p) + 0.02}
        r={[Math.PI / 2, 0, 0]}
        p={[0, 0.12 + p * 0.5, 0]}
        c="#ffd93b"
        mat="basic"
        opacity={1 - p}
      />
      <Tor
        radius={0.3 + p * 0.9}
        tube={0.05}
        p={[0, 1.35, 0.25]}
        c="#ff9ec7"
        mat="basic"
        opacity={(1 - p) * 0.9}
      />
      <Glow p={[0, 1.35, 0.45]} s={2.6 * (1 - p) + 0.6} c="#ffe98a" opacity={(1 - p) * 0.65} />
      {Array.from({length: 6}, (_, i) => {
        const a = (i / 6) * Math.PI * 2 + frame * 0.06;
        const r = 0.55 + p * 1.05;
        return (
          <HeartMesh
            key={i}
            p={[Math.cos(a) * r, 1.15 + Math.sin(a) * 0.75 + p * 0.65, 0.5]}
            r={[0, 0, Math.sin(frame * 0.2 + i) * 0.3]}
            s={[0.17 * (1 - p * 0.4), 0.17 * (1 - p * 0.4), 1]}
            c={i % 2 ? '#ff5e8a' : PINK}
            opacity={1 - p}
          />
        );
      })}
      {Array.from({length: 5}, (_, i) => {
        const a = (i / 5) * Math.PI * 2 - frame * 0.08;
        return (
          <StarMesh
            key={i}
            p={[Math.cos(a) * (0.5 + p), 2.15 + Math.sin(a) * 0.4, 0.5]}
            r={[0, 0, frame * 0.15 + i]}
            s={[0.15, 0.15, 1]}
            opacity={1 - p}
          />
        );
      })}
    </group>
  );
};

const ImpactStars: React.FC<{x: number; z: number; frame: number; amount: number}> = ({
  x,
  z,
  frame,
  amount,
}) => {
  if (amount <= 0) {
    return null;
  }
  return (
    <group position={[x, 2.85, z + 0.35]}>
      {Array.from({length: 5}, (_, i) => {
        const a = frame * 0.16 + (i / 5) * Math.PI * 2;
        return (
          <StarMesh
            key={i}
            p={[Math.cos(a) * 0.72, Math.sin(a) * 0.24, Math.sin(a) * 0.2]}
            r={[0, 0, frame * 0.2 + i]}
            s={[0.17, 0.17, 1]}
            c={i % 2 ? GOLD : '#fff3b0'}
            opacity={amount}
          />
        );
      })}
    </group>
  );
};

const MotionLines: React.FC<{x: number; z: number; frame: number; dir: number}> = ({
  x,
  z,
  frame,
  dir,
}) => (
  <group position={[x - dir * 0.95, 0, z + 0.15]}>
    {[0.55, 1.05, 1.55, 2.0].map((y, i) => {
      const slide = ((frame * 0.09 + i * 0.27) % 1) * 0.85;
      return (
        <Box
          key={y}
          p={[-dir * slide, y, 0]}
          s={[0.72 - slide * 0.35, 0.055, 0.03]}
          c="#ffffff"
          mat="basic"
          opacity={0.75 - slide * 0.6}
        />
      );
    })}
  </group>
);

// ---------------------------------------------------------------------------
// Camera rig: shot cuts ~2.6s, cinematic push-in, teleport punch-zoom
// ---------------------------------------------------------------------------

const SHOT_PATTERNS: Record<string, string[]> = {
  wide: ['wide', 'medium', 'close', 'medium'],
  medium: ['medium', 'close', 'medium', 'wide'],
  close: ['close', 'medium', 'close', 'medium'],
  push: ['wide', 'medium', 'close', 'close'],
};

const OggyCamera: React.FC<{
  frame: number;
  fps: number;
  beat: OggyBeat;
  secondsIntoBeat: number;
  heroX: number;
  heroZ: number;
  focusX: number;
  twoShot: boolean;
  secondsSinceTeleport: number | null;
  title: boolean;
}> = ({frame, fps, beat, secondsIntoBeat, heroZ, focusX, twoShot, secondsSinceTeleport, title}) => {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  useLayoutEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.24;
    gl.shadowMap.enabled = false;
    if (title) {
      const p = clamp01(frame / (fps * 2.5));
      camera.position.set(
        Math.sin(frame * 0.03) * 0.22,
        lerp(2.75, 2.3, easeInOut(p)),
        lerp(8.6, 7.15, easeInOut(p)),
      );
      camera.lookAt(0, 2.12, -0.3);
    } else {
      const shotLength = 2.6;
      const shotIndex = Math.floor(secondsIntoBeat / shotLength);
      const shotProgress = clamp01((secondsIntoBeat - shotIndex * shotLength) / shotLength);
      const pattern = SHOT_PATTERNS[beat.camera] ?? SHOT_PATTERNS.medium;
      const shot = pattern[shotIndex % pattern.length];
      const pushIn = lerp(1.06, 0.93, shotProgress);
      const angleX = [-0.6, 0.48, -0.28, 0.7][shotIndex % 4];
      // Hero ~2.55 units with ears, FOV 42: medium ~58% frame, close ~82%.
      let distance = twoShot ? 7.3 : 5.6;
      let camY = 1.85;
      let lookY = 1.42;
      if (shot === 'close') {
        distance = twoShot ? 6.1 : 4.05;
        camY = 1.95;
        lookY = 1.58;
      } else if (shot === 'wide') {
        distance = twoShot ? 9.1 : 8.3;
        camY = 2.35;
        lookY = 1.32;
      }
      if (beat.id === 'basketball' && shot !== 'wide') {
        camY = 1.15;
        lookY = 1.9;
      }
      if (beat.id === 'rooftop_edge' && shot === 'close') {
        camY = 1.25;
        lookY = 1.65;
      }
      if (
        secondsSinceTeleport !== null &&
        secondsSinceTeleport >= 0 &&
        secondsSinceTeleport < 0.45
      ) {
        const pt = secondsSinceTeleport;
        distance *=
          pt < 0.18 ? lerp(1.1, 0.92, pt / 0.18) : lerp(0.92, 1, (pt - 0.18) / 0.27);
      }
      const clampedFocus = Math.max(-1.3, Math.min(1.3, focusX));
      const driftX = Math.sin(frame * 0.02) * 0.025;
      const musicBounce = Math.abs(Math.sin((frame / 24) * Math.PI * 2)) * 0.035;
      const driftY = Math.cos(frame * 0.016) * 0.018 + musicBounce;
      camera.position.set(
        clampedFocus * 0.72 + angleX + driftX,
        camY + driftY,
        heroZ + distance * pushIn,
      );
      camera.lookAt(clampedFocus * 0.92 + driftX * 0.5, lookY + driftY * 0.5, heroZ - 0.4);
    }
    const perspective = camera as THREE.PerspectiveCamera;
    perspective.fov = 42;
    camera.updateProjectionMatrix();
  }, [camera, gl, frame, fps, beat, secondsIntoBeat, heroZ, focusX, twoShot, secondsSinceTeleport, title]);
  return null;
};

const LOCATION_BG: Record<string, string> = {
  street: '#2a4fd8',
  bedroom: '#5a2ea6',
  kitchen: '#0d7a8a',
  classroom: '#3a2a8e',
  basketball: '#160a38',
  park: '#2a6fd8',
  rooftop: '#2a1160',
  cinema: '#160a38',
};

// ---------------------------------------------------------------------------
// Main Oggy scene
// ---------------------------------------------------------------------------

const OggyScene: React.FC<Props & {title: boolean}> = ({
  frame,
  fps,
  beat,
  progress,
  secondsIntoBeat,
  title,
}) => {
  const beatDuration = Math.max(0.001, beat.end - beat.start);
  const teleportTime =
    beat.teleportAt !== null ? beat.start + beat.teleportAt * beatDuration : null;
  const teleportFrame = teleportTime !== null ? Math.round(teleportTime * fps) : null;
  const framesSinceTeleport = teleportFrame !== null ? frame - teleportFrame : null;
  const teleported = framesSinceTeleport !== null && framesSinceTeleport >= 0;
  const secondsSinceTeleport =
    teleported && framesSinceTeleport !== null ? framesSinceTeleport / fps : null;

  // Hero placement (mirrors Roblox logic, incl. z).
  let heroX: number;
  let heroZ: number;
  if (beat.teleportAt !== null) {
    const target = teleported ? beat.hussTo : beat.hussFrom;
    heroX = target[0];
    heroZ = target[1];
  } else if (beat.hussAction === 'walk' && Math.abs(beat.hussTo[0] - beat.hussFrom[0]) < 0.05) {
    heroX = lerp(-1.7, 1.7, progress); // chase across the frame
    heroZ = beat.hussFrom[1];
  } else {
    heroX = lerp(beat.hussFrom[0], beat.hussTo[0], easeInOut(progress));
    heroZ = lerp(beat.hussFrom[1], beat.hussTo[1], easeInOut(progress));
  }

  const showOther = beat.otherVariant !== null && beat.otherAction !== 'missing';
  const holding = beat.otherAction === 'hold' || beat.hussAction === 'hold';
  const isEnding = beat.id === 'ending_loop';
  let otherX = beat.otherSide === 0 ? 0 : beat.otherSide * (holding ? 1.5 : 1.65);
  const otherZ = beat.otherSide === 0 ? -1.5 : -0.55;
  let otherAction = beat.otherAction;
  let otherExpression = beat.otherExpression;
  if (showOther && beat.otherSide !== 0 && !isEnding) {
    heroX =
      beat.otherSide > 0
        ? Math.min(heroX, otherX - 1.7)
        : Math.max(heroX, otherX + 1.7);
  }

  let heroVisible = true;
  let endingFocus: number | null = null;
  if (isEnding) {
    otherX = -1.1;
    if (!teleported) {
      heroX = 0.85;
      heroZ = 0;
      endingFocus = -0.1;
    } else if (progress > 0.9) {
      heroX = 1.75;
      heroZ = 0.1;
      otherAction = 'laugh';
      otherExpression = 'happy';
      endingFocus = 0.25;
    } else {
      heroVisible = false;
      endingFocus = -0.75;
      const sincePop = secondsSinceTeleport ?? 0;
      otherAction = sincePop < 1.1 ? 'shock' : 'laugh';
      otherExpression = sincePop < 1.1 ? 'scared' : 'happy';
    }
  }

  // Action emphasis like the Roblox mode.
  const shotIndex = Math.floor(secondsIntoBeat / 2.6);
  let heroAction = beat.hussAction;
  if (beat.hussExpression === 'happy' && (heroAction === 'idle' || heroAction === 'point')) {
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

  // Teleport pop + spin + blink-sync.
  let heroScale = 1;
  if (teleported && framesSinceTeleport !== null && framesSinceTeleport < fps) {
    const pop = spring({
      frame: framesSinceTeleport,
      fps,
      config: {damping: 9, stiffness: 180, mass: 0.8},
    });
    heroScale = 0.45 + 0.55 * pop;
  }
  const spinY =
    secondsSinceTeleport !== null && secondsSinceTeleport < 0.4
      ? easeInOut(secondsSinceTeleport / 0.4) * Math.PI * 2
      : 0;
  const forceBlink =
    teleportFrame !== null && frame < teleportFrame && frame >= teleportFrame - 3;
  const lookSide = beat.otherVariant ? beat.otherSide : 0;
  const heroRotY = (beat.otherVariant ? beat.otherSide * 0.18 : 0) + spinY;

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
  const chase = heroAction === 'run' || beat.id === 'sneeze_chain' || slip > 0;
  const moveDir = beat.hussTo[0] >= beat.hussFrom[0] ? 1 : -1;
  const happyBeat =
    beat.hussExpression === 'happy' || heroAction === 'cheer' || heroAction === 'laugh';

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
  const hideBeat =
    beat.id === 'wardrobe' || beat.id === 'teachers_desk' || beat.location === 'rooftop';
  // Teacup ride on street / park orbit beats (reference montage prop).
  const teacupRide = slipZone && !happyBeat && !hideBeat && !isEnding && beat.id !== 'sneeze_chain';
  const teacupX = clampX(heroX + stackSide * 2.05);
  const roaches = ROACH_COLORS.map((color, i) => {
    let rx: number;
    let ry = 0.02;
    let rz = 0.55;
    let mode: RoachMode = 'scuttle';
    let scale = 0.72;
    if (isEnding) {
      mode = 'wave';
      rx = -2.15 + i * 0.82;
      rz = 0.6;
    } else if (happyBeat) {
      mode = i === 2 ? 'dance' : 'stack';
      const baseX = clampX(heroX + stackSide * 1.6);
      rx = baseX + (i === 0 ? -0.45 : i === 1 ? 0.45 : 0);
      ry = i === 2 ? 0.88 : 0.02;
      rz = 0.45;
    } else if (hideBeat) {
      mode = 'hide';
      rx = [-2.5, 2.5, -1.6][i];
      rz = 0.55;
    } else if (teacupRide && i === 2) {
      mode = 'ride';
      rx = teacupX;
      ry = 0.58;
      rz = 0.78;
      scale = 0.66;
    } else {
      const angle = frame * 0.021 * (i + 1) + i * 2.1;
      rx = clampX(heroX + Math.cos(angle) * 1.5);
      rz = 0.6 + Math.sin(angle) * 0.38;
      mode = beat.id === 'sneeze_chain' ? 'dance' : 'scuttle';
    }
    const twirl =
      secondsSinceTeleport !== null && secondsSinceTeleport < 0.45
        ? easeInOut(secondsSinceTeleport / 0.45) * Math.PI * 2
        : 0;
    return {color, rx, ry, rz, mode, scale, twirl, flip: rx < heroX ? 1 : -1};
  });

  const focusX =
    endingFocus !== null ? endingFocus : showOther ? heroX * 0.5 + otherX * 0.5 : heroX;
  const lightLevel = beat.lightsOn ? (beat.location === 'basketball' ? 1.25 : 1) : 0.4;
  const cheeseSide = showOther && beat.otherSide < 0 ? 1 : -1;

  return (
    <>
      <color attach="background" args={[title ? PURPLE_DEEP : LOCATION_BG[beat.location] ?? PURPLE_DEEP]} />
      <hemisphereLight args={['#cfe4ff', '#4a2a7a', title ? 1.05 : 0.55 + 0.5 * lightLevel]} />
      <ambientLight intensity={title ? 0.55 : 0.24 + 0.28 * lightLevel} />
      <directionalLight
        position={[4.5, 7.5, 5.5]}
        intensity={title ? 2.1 : 0.75 + 1.2 * lightLevel}
        color="#fff2dd"
      />
      {/* Single point light: gold title glow, or warm night-set light */}
      {title ? (
        <pointLight position={[0, 3.6, 3.2]} color="#ffd9a0" intensity={34} distance={17} decay={2} />
      ) : beat.location === 'basketball' || beat.location === 'cinema' ? (
        <pointLight position={[0, 3.8, 2.6]} color="#ffd9a0" intensity={30} distance={16} decay={2} />
      ) : null}

      <OggyCamera
        frame={frame}
        fps={fps}
        beat={beat}
        secondsIntoBeat={secondsIntoBeat}
        heroX={heroX}
        heroZ={heroZ}
        focusX={focusX}
        twoShot={showOther}
        secondsSinceTeleport={secondsSinceTeleport}
        title={title}
      />

      {title ? (
        <TitleScene frame={frame} fps={fps} />
      ) : (
        <group>
          <LocationSet location={beat.location} frame={frame} />
          <Sparkles frame={frame} />
          {beat.counter === 9 || beat.counter === 16 || isEnding ? (
            <Confetti secondsSince={secondsIntoBeat} />
          ) : null}

          {beat.crowd
            ? Array.from({length: 6}, (_, i) => (
                <group
                  key={i}
                  position={[-3.35 + i * 1.34 + Math.sin(frame * 0.06 + i * 1.7) * 0.14, 0, -2.7 + (i % 2) * 0.35]}
                  scale={[0.8, 0.8, 0.8]}
                >
                  <BlobShadow p={[0, 0.04, 0]} s={[1.1, 0.6]} opacity={0.26} />
                  <MiniKid frame={frame} i={i} />
                </group>
              ))
            : null}

          {showOther && beat.otherVariant ? (
            <group position={[otherX, 0.02, otherZ]} rotation={[0, -beat.otherSide * 0.22, 0]}>
              <BlobShadow p={[0, 0.03, 0]} s={[1.55, 0.85]} />
              <Partner frame={frame} variant={beat.otherVariant} action={otherAction} expression={otherExpression} phase={31} />
            </group>
          ) : null}

          {/* Slapstick props */}
          {slipZone ? <BananaPeel p={[clampX(heroX + 1.1), 0.03, 0.72]} /> : null}
          {beat.location === 'kitchen' || beat.location === 'park' || beat.location === 'street' ? (
            <group>
              <BlobShadow p={[cheeseSide * 2.55, 0.035, 0.6]} s={[1.15, 0.6]} opacity={0.28} />
              <CheeseWedge p={[cheeseSide * 2.55, 0.42, 0.6]} s={1.05} r={[0, cheeseSide * -0.5, 0]} />
            </group>
          ) : null}
          {teacupRide ? (
            <group position={[teacupX, 0.02, 0.78]} scale={[0.95, 0.95, 0.95]}>
              <BlobShadow p={[0, 0.03, 0]} s={[1.8, 0.95]} />
              <Teacup frame={frame} />
            </group>
          ) : null}

          {chase && heroVisible ? (
            <MotionLines x={heroX} z={heroZ} frame={frame} dir={moveDir} />
          ) : null}

          {heroVisible ? (
            <group position={[heroX, 0.02, heroZ]} rotation={[0, heroRotY, 0]} scale={[heroScale, heroScale, heroScale]}>
              <BlobShadow p={[0, 0.03, 0]} s={[1.85, 0.95]} />
              <CatHero
                frame={frame}
                action={heroAction}
                expression={beat.hussExpression}
                forceBlink={forceBlink}
                dizzy={dizzy}
                flattened={flattened}
                slip={slip}
                lookSide={lookSide}
              />
            </group>
          ) : null}

          <ImpactStars x={heroX} z={heroZ} frame={frame} amount={starAmount} />
          {secondsSinceTeleport !== null ? (
            <TeleportFx
              x={isEnding ? 0.85 : heroX}
              z={isEnding ? 0 : heroZ}
              secondsSince={secondsSinceTeleport}
              frame={frame}
            />
          ) : null}

          {roaches.map((r, i) => (
            <group
              key={i}
              position={[r.rx, r.ry, r.rz]}
              rotation={[0, r.twirl, 0]}
              scale={[r.scale * roachPop, r.scale * roachPop, r.scale * roachPop]}
            >
              {r.mode !== 'ride' && r.ry < 0.2 ? (
                <BlobShadow p={[0, 0.03, 0]} s={[0.95, 0.55]} opacity={0.3} />
              ) : null}
              <Cockroach frame={frame} color={r.color} phase={i * 1.7 + 0.6} mode={r.mode} flip={r.flip} />
            </group>
          ))}

          {slipZone ? <Petals frame={frame} /> : null}
        </group>
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Root: 3D canvas + split-screen colour panel transition flashes
// ---------------------------------------------------------------------------

const PANEL_COLORS = ['#3a1c8e', '#12b5a5', '#ff5e8a'];

export const OggyCartoon: React.FC<Props> = (props) => {
  const {frame, fps, beat, secondsIntoBeat} = props;
  const titleFrames = Math.round(fps * 2.5);
  const title = frame < titleFrames;

  // Fast-cut split-screen panels flash across some beat changes (and at the
  // end of the title card), montage-opening style.
  const panelAtTitleEnd = frame >= titleFrames && frame < titleFrames + Math.round(fps * 0.45);
  const panelBeat =
    !title && beat.start > 3 && Math.round(beat.start) % 2 === 0 && secondsIntoBeat < 0.45;
  const panelProgress = panelAtTitleEnd
    ? (frame - titleFrames) / (fps * 0.45)
    : panelBeat
      ? secondsIntoBeat / 0.45
      : null;

  return (
    <AbsoluteFill style={{backgroundColor: PURPLE_DEEP}}>
      <ThreeCanvas
        width={1080}
        height={1920}
        dpr={1}
        gl={{antialias: false, stencil: false, powerPreference: 'high-performance'}}
        camera={{fov: 42, position: [0, 2.4, 8.2], near: 0.1, far: 70}}
      >
        <OggyScene {...props} title={title} />
      </ThreeCanvas>

      {panelProgress !== null
        ? PANEL_COLORS.map((c, i) => {
            const local = clamp01(panelProgress * 1.25 - i * 0.09);
            const x =
              local < 0.5
                ? lerp(-115, 0, easeInOut(local * 2))
                : lerp(0, 115, easeInOut((local - 0.5) * 2));
            return (
              <div
                key={c}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${i * 33.4}%`,
                  width: '34%',
                  background: `linear-gradient(180deg, ${c} 0%, ${c} 72%, rgba(0,0,0,0.28) 130%)`,
                  transform: `translateX(${x}%)`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    fontSize: 190,
                    fontWeight: 900,
                    color: 'rgba(255,255,255,0.9)',
                    textShadow: '0 10px 0 rgba(0,0,0,0.25)',
                    transform: `rotate(${i % 2 ? 14 : -14}deg)`,
                  }}
                >
                  ★
                </div>
              </div>
            );
          })
        : null}
    </AbsoluteFill>
  );
};
