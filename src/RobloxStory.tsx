import React, {useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {
  AbsoluteFill,
  Audio,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {extend, useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import sceneJson from '../public/scene.json';
import {OggyCartoon} from './OggyCartoon';
import {
  DEVANAGARI_FONT_STACK,
  captionFontSize,
  cleanCaptionWord,
  graphemeLength,
  shapingSafeTextStyle,
} from './captionText';

extend({RoundedBoxGeometry});

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace React {
    namespace JSX {
      interface IntrinsicElements {
        roundedBoxGeometry: {
          args?: [number, number, number, number, number];
          attach?: string;
        };
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Scene data (new schema; cast through unknown so the JSON import's inferred
// type never couples the code to whatever scene.json currently contains)
// ---------------------------------------------------------------------------

type LocationName =
  | 'street'
  | 'bedroom'
  | 'kitchen'
  | 'classroom'
  | 'basketball'
  | 'park'
  | 'rooftop'
  | 'cinema';
type CameraName = 'wide' | 'medium' | 'close' | 'push';
type Expression =
  | 'normal'
  | 'scared'
  | 'sleeping'
  | 'happy'
  | 'dizzy'
  | 'determined';
type Variant = 'huss' | 'ben' | 'mom' | 'teacher' | 'bully' | 'girl' | 'crowd';

interface Beat {
  id: string;
  text: string;
  location: LocationName;
  camera: CameraName;
  hussAction: string;
  hussExpression: Expression;
  otherVariant: Exclude<Variant, 'huss' | 'crowd'> | null;
  otherAction: string;
  otherExpression: Expression;
  otherSide: -1 | 0 | 1;
  crowd: boolean;
  counter: number | null;
  teleportAt: number | null;
  hussFrom: [number, number];
  hussTo: [number, number];
  lightsOn: boolean;
  start: number;
  end: number;
}

interface Word {
  text: string;
  start: number;
  end: number;
}

interface SceneData {
  fps: number;
  durationInFrames: number;
  durationSeconds?: number;
  title?: string;
  description?: string;
  hashtags?: string[];
  topic?: string;
  videoStyle?: string;
  counterLabel?: string;
  beats: Beat[];
  words: Word[];
}

const rawScene = sceneJson as unknown as Partial<SceneData>;

// Defensive normalization: missing fields fall back to safe defaults so a
// stale/partial scene.json can never crash the render.
const FALLBACK_BEAT: Beat = {
  id: 'fallback',
  text: '',
  location: 'street',
  camera: 'medium',
  hussAction: 'idle',
  hussExpression: 'normal',
  otherVariant: null,
  otherAction: 'idle',
  otherExpression: 'normal',
  otherSide: 1,
  crowd: false,
  counter: null,
  teleportAt: null,
  hussFrom: [0, 0],
  hussTo: [0, 0],
  lightsOn: true,
  start: 0,
  end: 80,
};

function normalizeBeat(partial: Partial<Beat>, index: number): Beat {
  const beat: Beat = {...FALLBACK_BEAT, ...partial, id: partial.id ?? `beat-${index}`};
  if (!Array.isArray(beat.hussFrom) || beat.hussFrom.length !== 2) {
    beat.hussFrom = [0, 0];
  }
  if (!Array.isArray(beat.hussTo) || beat.hussTo.length !== 2) {
    beat.hussTo = beat.hussFrom;
  }
  return beat;
}

const sceneData: SceneData = {
  fps: rawScene.fps || 24,
  durationInFrames: rawScene.durationInFrames || 24 * 80,
  durationSeconds: rawScene.durationSeconds,
  title: rawScene.title,
  description: rawScene.description,
  hashtags: rawScene.hashtags,
  topic: rawScene.topic,
  videoStyle: rawScene.videoStyle === 'oggy_cartoon' ? 'oggy_cartoon' : 'roblox',
  counterLabel: rawScene.counterLabel || 'टेलीपोर्ट',
  beats:
    rawScene.beats && rawScene.beats.length > 0
      ? rawScene.beats.map(normalizeBeat)
      : [FALLBACK_BEAT],
  words: rawScene.words ?? [],
};

type Vec3 = [number, number, number];

// ---------------------------------------------------------------------------
// Procedural canvas textures
// ---------------------------------------------------------------------------

function makeCanvas(
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2d canvas context unavailable');
  }
  return [canvas, ctx];
}

function toTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 1;
  texture.needsUpdate = true;
  return texture;
}

// Fake soft contact shadow (shared radial-gradient texture, created once).
let blobShadowTexture: THREE.CanvasTexture | null = null;
function getBlobShadowTexture(): THREE.CanvasTexture {
  if (!blobShadowTexture) {
    const [canvas, ctx] = makeCanvas(128, 128);
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,0.82)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.46)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.18)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    blobShadowTexture = toTexture(canvas);
  }
  return blobShadowTexture;
}

const BlobShadow: React.FC<{
  p: Vec3;
  scale: [number, number];
  opacity?: number;
}> = ({p, scale, opacity = 0.35}) => {
  const tex = useMemo(getBlobShadowTexture, []);
  return (
    <mesh position={p} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
      <planeGeometry args={scale} />
      <meshBasicMaterial
        map={tex}
        color="#1e2a78"
        transparent
        opacity={opacity}
        depthWrite={false}
      />
    </mesh>
  );
};

/**
 * Bake cheap directional shading into vertex colors so set pieces can use
 * unlit meshBasicMaterial (huge SwiftShader win) while keeping 3D depth:
 * top faces brightest, front normal, sides/back progressively darker.
 */
function shadeGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = geo.attributes.normal;
  const colors = new Float32Array(normal.count * 3);
  for (let i = 0; i < normal.count; i++) {
    const nx = normal.getX(i);
    const ny = normal.getY(i);
    const nz = normal.getZ(i);
    let shade: number;
    if (Math.abs(ny) > 0.9) {
      shade = ny > 0 ? 1.1 : 0.55;
    } else if (Math.abs(nz) > 0.9) {
      shade = nz > 0 ? 1.0 : 0.7;
    } else if (Math.abs(nx) > 0.9) {
      shade = nx > 0 ? 0.84 : 0.68;
    } else {
      // Curved surfaces: smooth gradient toward the key light direction.
      shade = 0.74 + 0.42 * Math.max(0, nx * 0.45 + ny * 0.55 + nz * 0.7);
    }
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Procedural textures are cached process-wide: beats remount sets/avatars,
// and recreating canvases on every mount is pure overhead in software GL.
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

/** Lighten (f>1) / darken (f<1) a hex colour — v7 two-tone shading. */
function shadeHex(hex: string, f: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * f)))
      .toString(16)
      .padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** V7 rounded shading: warm top-light -> soft bottom shade overlay. */
function createTorsoShadeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,242,214,0.30)');
  grad.addColorStop(0.35, 'rgba(255,242,214,0.05)');
  grad.addColorStop(0.78, 'rgba(70,36,70,0.08)');
  grad.addColorStop(1, 'rgba(70,36,70,0.24)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  // Soft side falloff so the torso reads rounded, not flat.
  const side = ctx.createLinearGradient(0, 0, 64, 0);
  side.addColorStop(0, 'rgba(70,36,70,0.20)');
  side.addColorStop(0.22, 'rgba(70,36,70,0)');
  side.addColorStop(0.8, 'rgba(255,214,150,0)');
  side.addColorStop(1, 'rgba(255,214,150,0.26)');
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, 64, 128);
  return toTexture(canvas);
}

function createFaceTexture(
  expression: Expression,
  blink = false,
  variant: Variant = 'crowd',
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.strokeStyle = '#1a1a1a';
  ctx.fillStyle = '#1a1a1a';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';

  const blush = () => {
    // Light, small cheek blush like the reference faces.
    ctx.fillStyle = 'rgba(255,130,165,0.38)';
    ctx.beginPath();
    ctx.ellipse(48, 160, 22, 12, 0, 0, Math.PI * 2);
    ctx.ellipse(208, 160, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
  };
  const nose = () => {
    // Reference faces have no nose line; keep the hook as a no-op so
    // expression code stays simple.
  };
  const closedEyes = () => {
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(86, 100, 17, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(170, 100, 17, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.lineWidth = 9;
  };
  const dotEyes = () => {
    // Simple dark dot/oval eyes like the reference — no anime iris.
    ctx.beginPath();
    ctx.ellipse(86, 106, 11, 17, 0, 0, Math.PI * 2);
    ctx.ellipse(170, 106, 11, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(90, 99, 3, 0, Math.PI * 2);
    ctx.arc(174, 99, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
  };
  const brows = () => {
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(64, 74);
    ctx.quadraticCurveTo(86, 64, 108, 74);
    ctx.moveTo(148, 74);
    ctx.quadraticCurveTo(170, 64, 192, 74);
    ctx.stroke();
    ctx.lineWidth = 9;
  };

  // --- Variant signature faces (reference style) ---
  if (variant === 'huss' && (expression === 'normal' || expression === 'determined')) {
    // Simple reference face: dot eyes + small smile. Brows soft for
    // normal, angled only when determined.
    ctx.lineWidth = 8;
    ctx.beginPath();
    if (expression === 'determined') {
      ctx.moveTo(60, 66);
      ctx.lineTo(110, 82);
      ctx.moveTo(196, 66);
      ctx.lineTo(146, 82);
    } else {
      ctx.moveTo(64, 74);
      ctx.quadraticCurveTo(86, 64, 108, 74);
      ctx.moveTo(148, 74);
      ctx.quadraticCurveTo(170, 64, 192, 74);
    }
    ctx.stroke();
    if (blink) {
      closedEyes();
    } else {
      dotEyes();
    }
    blush();
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(128, 158, 30, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    return toTexture(canvas);
  }
  if (variant === 'ben' && expression === 'normal') {
    // Warm brows, dot eyes, freckles, open smile.
    brows();
    if (blink) {
      closedEyes();
    } else {
      dotEyes();
    }
    nose();
    blush();
    ctx.fillStyle = 'rgba(150,90,40,0.45)';
    for (const [fx, fy] of [
      [58, 142], [76, 150], [94, 142], [162, 142], [180, 150], [198, 142],
    ] as const) {
      ctx.beginPath();
      ctx.arc(fx, fy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(128, 158, 32, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(102, 158, 52, 12);
    ctx.fillStyle = '#ff7d9c';
    ctx.beginPath();
    ctx.ellipse(128, 184, 16, 8, 0, 0, Math.PI);
    ctx.fill();
    return toTexture(canvas);
  }
  if (variant === 'girl' && expression === 'normal' && !blink) {
    // Wink + toothy grin.
    brows();
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(86, 106, 16, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.ellipse(170, 106, 11, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(174, 99, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    blush();
    ctx.beginPath();
    ctx.arc(128, 154, 38, 0.05 * Math.PI, 0.95 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(97, 154, 62, 17);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 3;
    for (const x of [113, 128, 143]) {
      ctx.beginPath();
      ctx.moveTo(x, 154);
      ctx.lineTo(x, 171);
      ctx.stroke();
    }
    return toTexture(canvas);
  }
  if (variant === 'mom' && expression === 'happy') {
    // Heart eyes.
    brows();
    ctx.fillStyle = '#ff2e63';
    for (const cx of [80, 176]) {
      ctx.beginPath();
      ctx.moveTo(cx, 140);
      ctx.bezierCurveTo(cx - 40, 106, cx - 26, 66, cx, 86);
      ctx.bezierCurveTo(cx + 26, 66, cx + 40, 106, cx, 140);
      ctx.fill();
    }
    ctx.fillStyle = '#1a1a1a';
    blush();
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(128, 152, 46, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    return toTexture(canvas);
  }

  if (variant === 'mom' && expression === 'normal') {
    // Soft arched brows, lashes, red-lip smile.
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(50, 72);
    ctx.quadraticCurveTo(80, 56, 110, 70);
    ctx.moveTo(146, 70);
    ctx.quadraticCurveTo(176, 56, 206, 72);
    ctx.stroke();
    if (blink) {
      closedEyes();
    } else {
      dotEyes();
      ctx.lineWidth = 7;
      for (const cx of [62, 194]) {
        ctx.beginPath();
        ctx.moveTo(cx, 86);
        ctx.lineTo(cx + (cx < 128 ? -12 : 12), 76);
        ctx.stroke();
      }
    }
    blush();
    ctx.strokeStyle = '#e56b8c';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(128, 156, 32, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
    ctx.strokeStyle = '#1a1a1a';
    return toTexture(canvas);
  }
  if (expression === 'normal') {
    brows();
    if (blink) {
      closedEyes();
    } else {
      dotEyes();
    }
    blush();
    // Small cute smile
    ctx.beginPath();
    ctx.lineWidth = 8;
    ctx.arc(128, 160, 29, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
  } else if (expression === 'happy') {
    brows();
    // Closed happy ^ ^ eyes
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(86, 114, 18, 1.08 * Math.PI, 1.92 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(170, 114, 18, 1.08 * Math.PI, 1.92 * Math.PI);
    ctx.stroke();
    ctx.lineWidth = 9;
    nose();
    blush();
    // Big open grin: dark mouth, white teeth, pink tongue
    ctx.beginPath();
    ctx.arc(128, 154, 40, 0.05 * Math.PI, 0.95 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(95, 154, 66, 16);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(112, 154);
    ctx.lineTo(112, 170);
    ctx.moveTo(128, 154);
    ctx.lineTo(128, 170);
    ctx.moveTo(144, 154);
    ctx.lineTo(144, 170);
    ctx.stroke();
    ctx.fillStyle = '#ff7d9c';
    ctx.beginPath();
    ctx.ellipse(128, 188, 20, 10, 0, 0, Math.PI);
    ctx.fill();
  } else if (expression === 'dizzy') {
    // X eyes with a spiral swirl around each
    ctx.lineWidth = 12;
    for (const cx of [82, 174]) {
      ctx.beginPath();
      ctx.moveTo(cx - 20, 84);
      ctx.lineTo(cx + 20, 124);
      ctx.moveTo(cx + 20, 84);
      ctx.lineTo(cx - 20, 124);
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 4;
        const r = 4 + (i / 40) * 26;
        const x = cx + Math.cos(a) * r;
        const y = 104 + Math.sin(a) * r * 0.8;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.lineWidth = 12;
    }
    ctx.lineWidth = 9;
    nose();
    // Wavy mouth
    ctx.beginPath();
    ctx.moveTo(84, 192);
    for (let i = 0; i < 4; i++) {
      ctx.quadraticCurveTo(95 + i * 22, 176, 106 + i * 22, 192);
    }
    ctx.stroke();
    // Orbiting stars
    ctx.fillStyle = '#ffb703';
    for (const [sx, sy] of [
      [36, 52],
      [220, 44],
      [128, 30],
    ] as const) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? 15 : 6;
        const x = sx + Math.cos(a) * r;
        const y = sy + Math.sin(a) * r;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
      ctx.fill();
    }
  } else if (expression === 'determined') {
    // Angled brows slanting down toward the nose
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(52, 66);
    ctx.lineTo(110, 84);
    ctx.moveTo(204, 66);
    ctx.lineTo(146, 84);
    ctx.stroke();
    ctx.lineWidth = 9;
    if (blink) {
      closedEyes();
    } else {
      dotEyes();
    }
    nose();
    // Gritted-teeth grin
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(82, 168, 92, 40, 12);
    ctx.fill();
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(82, 188);
    ctx.lineTo(174, 188);
    for (const x of [105, 128, 151]) {
      ctx.moveTo(x, 168);
      ctx.lineTo(x, 208);
    }
    ctx.stroke();
  } else if (expression === 'scared') {
    // Proper shock: wide white eyes, tiny pupils, raised arc brows,
    // open O mouth, sweat drop. No outline rings around the eyes.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(80, 104, 28, 36, 0, 0, Math.PI * 2);
    ctx.ellipse(176, 104, 28, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(80, 110, 7, 0, Math.PI * 2);
    ctx.arc(176, 110, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(83, 106, 2.5, 0, Math.PI * 2);
    ctx.arc(179, 106, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(50, 58);
    ctx.quadraticCurveTo(80, 38, 110, 54);
    ctx.moveTo(146, 54);
    ctx.quadraticCurveTo(176, 38, 206, 58);
    ctx.stroke();
    blush();
    ctx.beginPath();
    ctx.ellipse(128, 194, 24, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff7d9c';
    ctx.beginPath();
    ctx.ellipse(128, 212, 14, 9, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#4db8ff';
    ctx.beginPath();
    ctx.moveTo(226, 56);
    ctx.quadraticCurveTo(247, 94, 226, 107);
    ctx.quadraticCurveTo(205, 94, 226, 56);
    ctx.fill();
  } else {
    // sleeping: closed curved eyes, small snoring mouth
    closedEyes();
    nose();
    ctx.beginPath();
    ctx.ellipse(128, 185, 17, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    blush();
  }
  return toTexture(canvas);
}

// ---------------------------------------------------------------------------
// V5 lip-sync: mouth overlay plane (skin patch + mouth shape) swapped at
// caption-word cadence. No audio analysis: state derives from words[] timing
// in scene data. Eyes/brows/blush of each expression stay untouched; only
// the mouth region is covered. Textures cached per expression/state/skin.
// ---------------------------------------------------------------------------
type MouthState = 0 | 1 | 2; // 0 closed, 1 small open, 2 wide open

function createMouthTexture(
  expression: Expression,
  state: MouthState,
  skin: string,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 166);
  ctx.clearRect(0, 0, 256, 166);
  // Skin patch covering the baked-in mouth of the face texture.
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 158, 40);
  ctx.fill();
  ctx.strokeStyle = '#1a1a1a';
  ctx.fillStyle = '#1a1a1a';
  ctx.lineCap = 'round';
  const openMouth = (rx: number, ry: number, cy = 78) => {
    ctx.beginPath();
    ctx.ellipse(128, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(128 - rx * 0.72, cy - ry, rx * 1.44, Math.min(26, ry * 0.55));
    ctx.fillStyle = '#ff7d9c';
    ctx.beginPath();
    ctx.ellipse(128, cy + ry * 0.62, rx * 0.5, ry * 0.34, 0, 0, Math.PI);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#1a1a1a';
  };
  if (expression === 'scared' || expression === 'dizzy') {
    // Shock O that grows/shrinks — never a smile, expression intact.
    const rx = [30, 46, 66][state];
    const ry = [34, 52, 70][state];
    openMouth(rx, ry, 86);
  } else if (expression === 'happy') {
    // Grin family: small toothy grin -> open grin -> wide grin.
    if (state === 0) {
      ctx.beginPath();
      ctx.arc(128, 48, 72, 0.08 * Math.PI, 0.92 * Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(70, 48, 116, 24);
    } else {
      openMouth(state === 1 ? 76 : 98, state === 1 ? 48 : 62, 80);
    }
  } else if (state === 0) {
    // Closed smile (normal / determined / sleeping family).
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.arc(128, 52, 68, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else {
    openMouth(state === 1 ? 52 : 82, state === 1 ? 38 : 58, 82);
  }
  // Feather the patch edge into the face (no visible muzzle rectangle).
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createRadialGradient(128, 83, 60, 128, 83, 132);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(0.85, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.translate(128, 83);
  ctx.scale(1, 0.66);
  ctx.translate(-128, -83);
  ctx.fillStyle = fade;
  ctx.fillRect(0, -60, 256, 290);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  return toTexture(canvas);
}

/**
 * Mouth state at time `time` for a word that started at `wordStart`:
 * pops wide open on the word onset (caption change), then flaps
 * wide -> small -> closed -> small at ~5Hz for the word's duration.
 */
function mouthStateForWord(time: number, wordStart: number): MouthState {
  const openness =
    0.5 + 0.5 * Math.cos(2 * Math.PI * Math.max(0, time - wordStart) * 5);
  return openness > 0.66 ? 2 : openness > 0.33 ? 1 : 0;
}

function createSignTexture(
  text: string,
  bg: string,
  fg: string,
  width = 512,
  height = 256,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(width, height);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, width - 28, height - 28);
  const lines = text.split('\n');
  let fontSize = Math.min(150, (height * 0.72) / lines.length);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const setFont = () => {
    ctx.font = `900 ${fontSize}px 'Noto Sans Devanagari', 'Noto Sans', sans-serif`;
  };
  setFont();
  const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
  if (widest > width - 70) {
    fontSize = Math.floor(fontSize * ((width - 70) / widest));
    setFont();
  }
  ctx.fillStyle = fg;
  lines.forEach((line, i) => {
    const y = height / 2 + (i - (lines.length - 1) / 2) * fontSize * 1.12;
    ctx.fillText(line, width / 2, y);
  });
  return toTexture(canvas);
}

// Character-detail upgrade (2026-12-19): clothing/hair detail concepts
// (plaid shirt, hoodie pocket+drawstrings, sculpted layered hair, clock
// tower backdrop) inspired by studying hackrloylord/roblox-shorts-skill-
// updated-v1.1 frames (MIT); all code/textures here are original.
type OutfitKind = 'plain' | 'plaid' | 'hoodie' | 'stripes';

function createOutfitTexture(
  kind: Exclude<OutfitKind, 'plain'>,
  base: string,
  accent: string,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  if (kind === 'plaid') {
    // Woven check: broad dark bands both ways + thin light pinstripes.
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = 'rgba(40,10,14,0.42)';
      ctx.fillRect(i * 64 + 8, 0, 34, 256);
      ctx.fillRect(0, i * 64 + 8, 256, 34);
      ctx.fillStyle = 'rgba(255,235,220,0.55)';
      ctx.fillRect(i * 64 + 52, 0, 4, 256);
      ctx.fillRect(0, i * 64 + 52, 256, 4);
    }
    // Button placket down the front centre.
    ctx.fillStyle = 'rgba(30,8,10,0.55)';
    ctx.fillRect(122, 0, 12, 256);
    ctx.fillStyle = '#f5e9d5';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(128, 34 + i * 50, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'hoodie') {
    // Soft side shading, kangaroo pocket, drawstrings, ribbed hem.
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    ctx.fillRect(0, 0, 26, 256);
    ctx.fillRect(230, 0, 26, 256);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(62, 168);
    ctx.lineTo(88, 146);
    ctx.lineTo(168, 146);
    ctx.lineTo(194, 168);
    ctx.lineTo(186, 228);
    ctx.lineTo(70, 228);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    for (const dx of [-20, 20]) {
      ctx.beginPath();
      ctx.moveTo(128 + dx, 18);
      ctx.quadraticCurveTo(128 + dx * 1.25, 58, 128 + dx, 92);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(128 + dx, 98, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 6; x < 256; x += 18) {
      ctx.fillRect(x, 236, 7, 20);
    }
  } else {
    // Horizontal stripes with a chest band.
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? accent : 'rgba(255,255,255,0.92)';
      ctx.fillRect(0, 28 + i * 46, 256, 24);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(0, 232, 256, 24);
  }
  return toTexture(canvas);
}

function createBlackboardTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 448);
  ctx.fillStyle = '#1f4d3a';
  ctx.fillRect(0, 0, 1024, 448);
  // Chalk smudges
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (const [x, y, w, h] of [
    [90, 300, 300, 60],
    [620, 70, 320, 54],
    [420, 350, 260, 44],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f4f7f2';
  ctx.textAlign = 'center';
  ctx.font = "700 104px 'Comic Sans MS', 'Segoe Print', cursive";
  ctx.fillText('2 + 2 = ?', 512, 150);
  ctx.font = "900 92px 'Noto Sans Devanagari', 'Noto Sans', sans-serif";
  ctx.fillStyle = '#ffd91a';
  ctx.fillText('पलक झपकाओ!', 512, 300);
  ctx.strokeStyle = '#f4f7f2';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(240, 345);
  ctx.lineTo(784, 345);
  ctx.stroke();
  ctx.font = "700 52px 'Noto Sans Devanagari', 'Comic Sans MS', cursive";
  ctx.fillStyle = '#bfe0ff';
  ctx.fillText('हस यहाँ था', 512, 410);
  return toTexture(canvas);
}

function createCityWindowsTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#b9c4e2';
  ctx.fillRect(0, 0, 256, 512);
  // Deterministic pseudo-random lit windows
  let seed = 42;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = rand() > 0.32 ? '#ffd76b' : rand() > 0.5 ? '#7ce7ff' : '#4a5a80';
      ctx.fillRect(22 + col * 46, 24 + row * 40, 28, 24);
    }
  }
  return toTexture(canvas);
}

function createZzzTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  ctx.font = '900 72px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#123a6d';
  ctx.strokeText('Zzz...', 128, 88);
  ctx.fillStyle = '#bfe0ff';
  ctx.fillText('Zzz...', 128, 88);
  return toTexture(canvas);
}

function createHeartTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#ff5d8f';
  ctx.beginPath();
  ctx.moveTo(64, 112);
  ctx.bezierCurveTo(6, 72, 22, 18, 64, 44);
  ctx.bezierCurveTo(106, 18, 122, 72, 64, 112);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(42, 48, 11, 7, -0.6, 0, Math.PI * 2);
  ctx.fill();
  return toTexture(canvas);
}

function createStarTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 56 : 25;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();
  ctx.fillStyle = '#ffd91a';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#ff9f1a';
  ctx.stroke();
  return toTexture(canvas);
}

// ---------------------------------------------------------------------------
// Pose system (deterministic, frame-driven; t is seconds at 24fps)
// ---------------------------------------------------------------------------

interface Pose {
  armLX: number;
  armLZ: number;
  armRX: number;
  armRZ: number;
  elbowL: number;
  elbowR: number;
  legLX: number;
  legRX: number;
  kneeL: number;
  kneeR: number;
  bobY: number;
  leanX: number;
  shakeX: number;
  headTiltZ: number;
  headYaw: number;
  headPitch: number;
  rollZ: number;
  squashY: number;
  crouchY: number;
  bodyYaw: number;
}

// Smoothstep-ish soft clip: keeps limb swings flowing instead of the
// hard kink Math.max(0, sin) gives at every zero crossing.
function softPositive(x: number): number {
  return Math.log1p(Math.exp(4 * x)) / 4;
}
function easedSwing(phase: number): number {
  // Fundamental + a little 3rd harmonic = foot lingers at the extremes,
  // passes quickly through centre, like a real stride.
  return Math.sin(phase) + 0.12 * Math.sin(3 * phase);
}

function getPose(action: string, frame: number, holdSide = 1): Pose {
  const t = frame / 24;
  const base: Pose = {
    armLX: 0,
    armLZ: 0.07,
    armRX: 0,
    armRZ: -0.07,
    elbowL: 0.18,
    elbowR: 0.18,
    legLX: 0,
    legRX: 0,
    kneeL: 0.06,
    kneeR: 0.06,
    bobY: 0,
    leanX: 0,
    shakeX: 0,
    headTiltZ: 0,
    headYaw: 0,
    headPitch: 0,
    rollZ: 0,
    squashY: 1,
    crouchY: 0,
    bodyYaw: 0,
  };
  switch (action) {
    case 'walk': {
      const phase = t * 8.2; // ~1.3 strides/sec, time-based (fps-proof)
      const swing = easedSwing(phase) * 0.72;
      const armSwing = easedSwing(phase - 0.35) * 0.62; // arms lag legs
      return {
        ...base,
        armLX: armSwing,
        armRX: -armSwing,
        armLZ: 0.14 + Math.sin(phase) * 0.05,
        armRZ: -0.14 + Math.sin(phase) * 0.05,
        elbowL: 0.42 + softPositive(-Math.sin(phase - 0.35)) * 0.5,
        elbowR: 0.42 + softPositive(Math.sin(phase - 0.35)) * 0.5,
        legLX: -swing,
        legRX: swing,
        kneeL: 0.1 + softPositive(Math.sin(phase - 0.7)) * 0.85,
        kneeR: 0.1 + softPositive(Math.sin(phase + Math.PI - 0.7)) * 0.85,
        // Two soft head/body bobs per stride, never a sharp V at contact.
        bobY: 0.045 + Math.sin(phase * 2 - 0.6) * 0.04,
        leanX: 0.08 + Math.sin(phase * 2) * 0.015,
        rollZ: Math.sin(phase) * 0.055,
        bodyYaw: Math.sin(phase) * 0.09,
        squashY: 1 - Math.abs(Math.cos(phase)) * 0.035,
        headPitch: Math.sin(phase * 2 - 0.9) * 0.055,
        headTiltZ: Math.sin(phase) * 0.035,
        headYaw: Math.sin(t * 0.9) * 0.1 - Math.sin(phase) * 0.04,
      };
    }
    case 'run': {
      const phase = t * 13.5;
      const swing = easedSwing(phase) * 0.95;
      const armSwing = easedSwing(phase - 0.3) * 0.9;
      return {
        ...base,
        armLX: armSwing,
        armRX: -armSwing,
        armLZ: -0.22,
        armRZ: 0.22,
        elbowL: 1.2 + Math.sin(phase - 0.3) * 0.25,
        elbowR: 1.2 - Math.sin(phase - 0.3) * 0.25,
        legLX: -swing,
        legRX: swing,
        kneeL: 0.22 + softPositive(Math.sin(phase - 0.6)) * 1.3,
        kneeR: 0.22 + softPositive(Math.sin(phase + Math.PI - 0.6)) * 1.3,
        bobY: 0.08 + Math.sin(phase * 2 - 0.6) * 0.065,
        leanX: 0.28 + Math.sin(phase * 2) * 0.02,
        rollZ: Math.sin(phase) * 0.06,
        bodyYaw: Math.sin(phase) * 0.11,
        squashY: 1 + Math.sin(phase * 2 - 0.6) * 0.04,
        headPitch: 0.13 + Math.sin(phase * 2 - 0.9) * 0.06,
        headTiltZ: Math.sin(phase) * 0.03,
      };
    }
    case 'scared': {
      const flap = Math.sin(t * 20) * 0.35;
      return {
        ...base,
        armLZ: -2.5 + Math.sin(t * 22) * 0.1,
        armRZ: 2.5 - Math.sin(t * 22) * 0.1,
        elbowL: 0.7 + flap,
        elbowR: 0.7 - flap,
        legLX: -0.22,
        legRX: 0.18,
        kneeL: 0.55,
        kneeR: 0.5,
        crouchY: -0.11,
        shakeX: Math.sin(frame * 1.7) * 0.022,
        bobY: Math.abs(Math.sin(t * 10)) * 0.035,
        headTiltZ: Math.sin(t * 15) * 0.07,
        headYaw: Math.sin(t * 11) * 0.22,
        headPitch: -0.12,
        squashY: 0.96 + Math.sin(t * 24) * 0.018,
        rollZ: Math.sin(t * 17) * 0.03,
      };
    }
    case 'shock': {
      // Arms flung out sideways, frozen gasp with a tremble
      return {
        ...base,
        armLZ: -1.55 + Math.sin(t * 26) * 0.05,
        armRZ: 1.55 - Math.sin(t * 26) * 0.05,
        elbowL: 0.25,
        elbowR: 0.25,
        legLX: -0.16,
        legRX: 0.16,
        kneeL: 0.3,
        kneeR: 0.3,
        crouchY: -0.06,
        shakeX: Math.sin(frame * 2.1) * 0.014,
        leanX: -0.1,
        headPitch: -0.2,
        headTiltZ: Math.sin(t * 18) * 0.04,
        squashY: 1.04 + Math.sin(t * 26) * 0.012,
      };
    }
    case 'point': {
      const bounce = Math.abs(Math.sin(t * 6.5));
      return {
        ...base,
        armRX: -Math.PI / 2 + Math.sin(t * 13) * 0.12,
        armRZ: -0.05,
        elbowR: 0.06,
        armLX: 0.1 - bounce * 0.35,
        armLZ: -0.85 - bounce * 0.3,
        elbowL: 1.55,
        kneeL: 0.18 + (1 - bounce) * 0.22,
        kneeR: 0.18 + (1 - bounce) * 0.22,
        bobY: bounce * 0.12,
        squashY: 0.9 + bounce * 0.16,
        leanX: 0.09,
        headYaw: 0.42,
        headPitch: -0.08,
        rollZ: Math.sin(t * 6.5) * 0.04,
      };
    }
    case 'cheer': {
      // Both arms up in a V, jumping
      const jump = Math.abs(Math.sin(t * 7));
      return {
        ...base,
        armLZ: -2.85 + Math.sin(t * 14) * 0.22,
        armRZ: 2.85 - Math.sin(t * 14) * 0.22,
        elbowL: 0.3 + Math.sin(t * 14) * 0.26,
        elbowR: 0.3 - Math.sin(t * 14) * 0.26,
        legLX: -0.34,
        legRX: 0.34,
        kneeL: 0.3 + (1 - jump) * 0.65,
        kneeR: 0.3 + (1 - jump) * 0.65,
        bobY: jump * 0.36,
        squashY: 0.87 + jump * 0.24,
        leanX: -0.06,
        headPitch: -0.16,
        headTiltZ: Math.sin(t * 7) * 0.08,
        rollZ: Math.sin(t * 7) * 0.05,
      };
    }
    case 'laugh': {
      // Doubled over, hands on belly, shaking
      const shake = Math.sin(t * 16);
      return {
        ...base,
        armLX: -0.55,
        armRX: -0.55,
        armLZ: -0.5,
        armRZ: 0.5,
        elbowL: 1.9 + shake * 0.12,
        elbowR: 1.9 - shake * 0.12,
        kneeL: 0.32,
        kneeR: 0.32,
        crouchY: -0.07,
        bobY: Math.abs(shake) * 0.045,
        leanX: 0.24 + shake * 0.05,
        headPitch: 0.3 + shake * 0.09,
        headTiltZ: Math.sin(t * 8) * 0.14,
        rollZ: shake * 0.045,
        squashY: 0.96 + Math.abs(shake) * 0.05,
      };
    }
    case 'think': {
      // One hand on chin, other arm crossed, foot tapping
      const tap = Math.max(0, Math.sin(t * 9));
      return {
        ...base,
        armRX: -0.45,
        armRZ: 0.28,
        elbowR: 2.45,
        armLX: -0.3,
        armLZ: -0.95,
        elbowL: 1.7,
        legLX: -0.08,
        legRX: 0.22 + tap * 0.1,
        kneeL: 0.14,
        kneeR: 0.3 + tap * 0.5,
        bobY: Math.sin(t * 2.2) * 0.015,
        leanX: 0.05,
        headTiltZ: 0.2,
        headYaw: -0.3 + Math.sin(t * 0.8) * 0.12,
        headPitch: -0.14,
        squashY: 1 + Math.sin(t * 2.2) * 0.012,
      };
    }
    case 'hold': {
      // Arm extended sideways-down toward the partner (holdSide: +1 right)
      const sway = Math.sin(t * 2.4);
      const reach = {
        armX: -0.3,
        armZ: holdSide >= 0 ? 1.02 : -1.02,
        elbow: 0.22 + sway * 0.05,
      };
      const relaxed = {armX: sway * 0.08, armZ: holdSide >= 0 ? 0.1 : -0.1, elbow: 0.3};
      const left = holdSide >= 0 ? relaxed : reach;
      const right = holdSide >= 0 ? reach : relaxed;
      return {
        ...base,
        armLX: left.armX,
        armLZ: left.armZ,
        elbowL: left.elbow,
        armRX: right.armX,
        armRZ: right.armZ,
        elbowR: right.elbow,
        kneeL: 0.1,
        kneeR: 0.1,
        bobY: Math.abs(Math.sin(t * 2.4)) * 0.03,
        squashY: 1 + Math.sin(t * 4.8) * 0.015,
        leanX: 0.04,
        rollZ: holdSide * 0.05,
        headYaw: holdSide * 0.38,
        headTiltZ: holdSide * 0.07,
      };
    }
    case 'dunk': {
      // Big jump, right arm slammed down over the rim, legs split
      const cycle = Math.sin(t * 2.6);
      const jump = Math.max(0, cycle);
      const slam = Math.max(0, Math.sin(t * 2.6 - 0.7));
      return {
        ...base,
        armRZ: 2.9 - slam * 0.55,
        armRX: -0.25 - slam * 0.5,
        elbowR: 0.15 + slam * 0.5,
        armLZ: -1.35,
        armLX: 0.35,
        elbowL: 0.7,
        legLX: -0.75,
        legRX: 0.55,
        kneeL: 0.9,
        kneeR: 1.25,
        bobY: jump * jump * 0.85,
        squashY: 1 + jump * 0.1 - (1 - jump) * 0.09,
        leanX: 0.16,
        rollZ: 0.09,
        headPitch: -0.22,
        headYaw: 0.25,
      };
    }
    case 'sleeping': {
      const breath = Math.sin(t * 1.55);
      return {
        ...base,
        armLX: 0.2,
        armRX: 0.12,
        armLZ: 0.22,
        armRZ: -0.2,
        elbowL: 0.5 + breath * 0.05,
        elbowR: 0.42 - breath * 0.04,
        legLX: -1.18,
        legRX: -1.05,
        kneeL: 1.25,
        kneeR: 1.12,
        leanX: -0.17,
        headTiltZ: 0.3 + Math.sin(t * 0.45) * 0.09,
        headPitch: 0.16 + breath * 0.07,
        headYaw: Math.sin(t * 0.3) * 0.08,
        bobY: breath * 0.016,
        squashY: 1 + breath * 0.02,
      };
    }
    case 'wave': {
      // One arm up waving, happy little hops (crowd dance)
      const hop = Math.abs(Math.sin(t * 6.2));
      return {
        ...base,
        armRZ: 2.85 + Math.sin(t * 12.4) * 0.38,
        elbowR: 0.25 + Math.sin(t * 12.4) * 0.2,
        armLZ: 0.55 + Math.sin(t * 6.2) * 0.25,
        elbowL: 0.7,
        legLX: -0.18,
        legRX: 0.18,
        kneeL: 0.3 + (1 - hop) * 0.3,
        kneeR: 0.3 + (1 - hop) * 0.3,
        bobY: hop * 0.24,
        squashY: 0.9 + hop * 0.18,
        headTiltZ: Math.sin(t * 6.2) * 0.12,
        rollZ: Math.sin(t * 6.2) * 0.06,
        headPitch: -0.1,
      };
    }
    case 'idle':
    default: {
      const breath = Math.sin(t * 2.1);
      const look = Math.sin(t * 0.55);
      return {
        ...base,
        armLX: Math.sin(t * 2.6) * 0.4,
        armRX: Math.sin(t * 2.6 + 0.7) * 0.4,
        armLZ: 0.22 + Math.sin(t * 2.6) * 0.16,
        armRZ: -0.22 - Math.sin(t * 2.6 + 0.7) * 0.16,
        elbowL: 0.35 + Math.sin(t * 2.6) * 0.22,
        elbowR: 0.35 + Math.sin(t * 2.6 + 0.7) * 0.22,
        kneeL: 0.1 + Math.max(0, breath) * 0.14,
        kneeR: 0.1 + Math.max(0, -breath) * 0.14,
        bobY: Math.abs(Math.sin(t * 3.4)) * 0.115,
        squashY: 1 + breath * 0.035,
        rollZ: Math.sin(t * 1.3) * 0.08,
        headYaw: look * look * look * 0.38,
        headPitch: Math.sin(t * 1.7) * 0.07,
        headTiltZ: Math.sin(t * 1.5) * 0.09,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Character configs + procedural R6 avatar (two-segment limbs)
// ---------------------------------------------------------------------------

interface CharacterConfig {
  skin: string;
  torso: string;
  legs: string;
  hair: string;
  sleeve: string;
  cuff: string;
  shoe: string;
  legCuff: string;
  scale: number;
  armWidth: number;
}

const CHARACTER_CONFIG: Record<Variant, CharacterConfig> = {
  huss: {
    skin: '#f6cfa5',
    torso: '#b03030',
    legs: '#22355e',
    hair: '#6b4423',
    sleeve: '#b03030',
    cuff: '#7a1f24',
    shoe: '#ffffff',
    legCuff: '#16264d',
    scale: 1,
    armWidth: 1,
  },
  ben: {
    skin: '#f2c79b',
    torso: '#e8a812',
    legs: '#22355e',
    hair: '#2a1c10',
    sleeve: '#e8a812',
    cuff: '#ffffff',
    shoe: '#191919',
    legCuff: '#7a4a26',
    scale: 1,
    armWidth: 1,
  },
  mom: {
    skin: '#ffd9b8',
    torso: '#ff7fb0',
    legs: '#ffd9b8',
    hair: '#6b3f1d',
    sleeve: '#ff7fb0',
    cuff: '#ffffff',
    shoe: '#d7261e',
    legCuff: '#ffd9b8',
    scale: 0.98,
    armWidth: 0.92,
  },
  teacher: {
    skin: '#eec39a',
    torso: '#5d6672',
    legs: '#454d58',
    hair: '#b8bcc2',
    sleeve: '#5d6672',
    cuff: '#ffffff',
    shoe: '#2b2b2b',
    legCuff: '#454d58',
    scale: 1.03,
    armWidth: 1,
  },
  bully: {
    skin: '#e8b98d',
    torso: '#1c1c22',
    legs: '#33333d',
    hair: '#0d0d0d',
    sleeve: '#1c1c22',
    cuff: '#d7261e',
    shoe: '#d7261e',
    legCuff: '#1c1c22',
    scale: 1.12,
    armWidth: 1.28,
  },
  girl: {
    skin: '#ffd9b8',
    torso: '#e63b4e',
    legs: '#ffd9b8',
    hair: '#17120e',
    sleeve: '#e63b4e',
    cuff: '#ffffff',
    shoe: '#ffffff',
    legCuff: '#ffd9b8',
    scale: 0.94,
    armWidth: 0.9,
  },
  crowd: {
    skin: '#f6cfa5',
    torso: '#3ec6e0',
    legs: '#22355e',
    hair: '#3a2a18',
    sleeve: '#3ec6e0',
    cuff: '#ffffff',
    shoe: '#ffffff',
    legCuff: '#1d338f',
    scale: 0.92,
    armWidth: 1,
  },
};

// ---------------------------------------------------------------------------
// V7 beat props: original low-poly, hand/back attached, follow the pose.
// Kept low/outward of the hand so they never cover the face or captions.
// ---------------------------------------------------------------------------

type HeldProp = 'basketball' | 'book' | 'pencil' | 'mug' | 'pillow' | 'phone';

const HeldPropMesh: React.FC<{kind: HeldProp; side: 'L' | 'R'; frame: number}> = ({
  kind,
  side,
  frame,
}) => {
  const out = side === 'L' ? -1 : 1;
  switch (kind) {
    case 'basketball':
      return (
        <group position={[out * 0.2, -0.24, 0.26]} rotation={[frame * 0.02, 0.4, 0]}>
          <mesh>
            <sphereGeometry args={[0.31, 14, 11]} />
            <meshBasicMaterial color="#f2762e" />
          </mesh>
          {[0, Math.PI / 2].map((ry) => (
            <mesh key={`seam-${ry}`} rotation={[0, ry, 0]}>
              <torusGeometry args={[0.312, 0.014, 6, 24]} />
              <meshBasicMaterial color="#7a3410" />
            </mesh>
          ))}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.312, 0.014, 6, 24]} />
            <meshBasicMaterial color="#7a3410" />
          </mesh>
        </group>
      );
    case 'book':
      return (
        <group position={[out * 0.3, -0.14, 0.3]} rotation={[-0.25, out * -0.2, out * 0.12]}>
          <mesh>
            <roundedBoxGeometry args={[0.54, 0.66, 0.1, 2, 0.03]} />
            <meshBasicMaterial color="#1f9e8a" />
          </mesh>
          <mesh position={[0.02, 0, 0.045]}>
            <boxGeometry args={[0.38, 0.5, 0.03]} />
            <meshBasicMaterial color="#fff7e0" />
          </mesh>
          <mesh position={[-0.19, 0, 0.05]}>
            <boxGeometry args={[0.07, 0.58, 0.04]} />
            <meshBasicMaterial color="#14705f" />
          </mesh>
          <mesh position={[0.03, 0.14, 0.065]}>
            <boxGeometry args={[0.26, 0.09, 0.015]} />
            <meshBasicMaterial color="#ffd91a" />
          </mesh>
        </group>
      );
    case 'pencil':
      return (
        <group position={[out * 0.1, -0.12, 0.24]} rotation={[0.5, 0, out * -0.55]}>
          <mesh>
            <cylinderGeometry args={[0.035, 0.035, 0.44, 6]} />
            <meshBasicMaterial color="#ffd91a" />
          </mesh>
          <mesh position={[0, 0.27, 0]}>
            <coneGeometry args={[0.035, 0.11, 6]} />
            <meshBasicMaterial color="#f2d5a7" />
          </mesh>
          <mesh position={[0, -0.25, 0]}>
            <cylinderGeometry args={[0.037, 0.037, 0.07, 6]} />
            <meshBasicMaterial color="#ff8fab" />
          </mesh>
        </group>
      );
    case 'mug':
      return (
        <group position={[out * 0.2, -0.18, 0.26]} rotation={[0, out * 0.3, 0]}>
          <mesh>
            <cylinderGeometry args={[0.17, 0.145, 0.32, 12]} />
            <meshBasicMaterial color="#ff5d8f" />
          </mesh>
          <mesh position={[0, 0.165, 0]}>
            <cylinderGeometry args={[0.15, 0.15, 0.02, 12]} />
            <meshBasicMaterial color="#6b3a1e" />
          </mesh>
          <mesh position={[out * 0.2, 0, 0]} rotation={[0, 0, out * 0.2]}>
            <torusGeometry args={[0.11, 0.032, 6, 14]} />
            <meshBasicMaterial color="#e63b6e" />
          </mesh>
          <mesh position={[0, -0.02, 0.155]}>
            <circleGeometry args={[0.07, 10]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
      );
    case 'pillow':
      return (
        <group position={[out * 0.34, -0.28, 0.24]} rotation={[0.15, out * -0.15, out * 0.2]}>
          <mesh>
            <roundedBoxGeometry args={[0.68, 0.54, 0.24, 3, 0.11]} />
            <meshBasicMaterial color="#fff1f6" />
          </mesh>
          <mesh position={[0, 0, 0.1]}>
            <roundedBoxGeometry args={[0.54, 0.4, 0.08, 2, 0.06]} />
            <meshBasicMaterial color="#ffd6e8" />
          </mesh>
          {[-0.3, 0.3].map((cx) => (
            <mesh key={`pillow-corner-${cx}`} position={[cx, 0.24, 0.05]}>
              <sphereGeometry args={[0.07, 8, 6]} />
              <meshBasicMaterial color="#ff9ec7" />
            </mesh>
          ))}
        </group>
      );
    case 'phone':
    default:
      return (
        <group position={[out * 0.12, -0.14, 0.26]} rotation={[-0.35, out * -0.15, 0]}>
          <mesh>
            <roundedBoxGeometry args={[0.28, 0.5, 0.05, 2, 0.03]} />
            <meshBasicMaterial color="#1c1c22" />
          </mesh>
          <mesh position={[0, 0.01, 0.03]}>
            <planeGeometry args={[0.23, 0.42]} />
            <meshBasicMaterial color="#57e6ff" />
          </mesh>
        </group>
      );
  }
};

/** V7 school bag: behind the torso, wider than it so sides/pockets/handle
 *  read from the front; straps cross the chest. Original low-poly. */
const SchoolBag: React.FC = () => (
  <group>
    <mesh position={[0, 1.0, -0.47]}>
      <roundedBoxGeometry args={[1.26, 0.98, 0.36, 3, 0.12]} />
      <meshBasicMaterial color="#2470c9" />
    </mesh>
    <mesh position={[0, 1.38, -0.47]}>
      <roundedBoxGeometry args={[1.28, 0.3, 0.38, 2, 0.1]} />
      <meshBasicMaterial color="#f2762e" />
    </mesh>
    {[-1, 1].map((dir) => (
      <mesh key={`bag-pocket-${dir}`} position={[dir * 0.68, 0.8, -0.44]}>
        <roundedBoxGeometry args={[0.24, 0.44, 0.3, 2, 0.07]} />
        <meshBasicMaterial color="#ffd91a" />
      </mesh>
    ))}
    {/* Top handle peeking beside the neck + a rolled chart sticking out */}
    <mesh position={[0, 1.56, -0.45]} rotation={[0.25, 0, 0]}>
      <torusGeometry args={[0.17, 0.04, 6, 14, Math.PI]} />
      <meshBasicMaterial color="#173f73" />
    </mesh>
    <group position={[0.64, 1.66, -0.5]} rotation={[0, 0, -0.28]}>
      <mesh>
        <cylinderGeometry args={[0.07, 0.07, 0.52, 8]} />
        <meshBasicMaterial color="#fff7e0" />
      </mesh>
      <mesh position={[0, 0.27, 0]}>
        <cylinderGeometry args={[0.072, 0.072, 0.04, 8]} />
        <meshBasicMaterial color="#e63b4e" />
      </mesh>
    </group>
    {/* Chest straps + buckles (front, clear of the face) */}
    {[-1, 1].map((dir) => (
      <group key={`bag-strap-${dir}`}>
        <mesh position={[dir * 0.34, 1.05, 0.285]} rotation={[0, 0, dir * 0.16]}>
          <boxGeometry args={[0.15, 0.72, 0.035]} />
          <meshBasicMaterial color="#173f73" />
        </mesh>
        <mesh position={[dir * 0.4, 0.82, 0.3]}>
          <boxGeometry args={[0.17, 0.12, 0.04]} />
          <meshBasicMaterial color="#ffd91a" />
        </mesh>
      </group>
    ))}
  </group>
);

interface AvatarProps {
  position: Vec3;
  rotationY: number;
  action: string;
  expression: Expression;
  frame: number;
  variant: Variant;
  /** Skips small accessories (crowd) to keep mesh count sane. */
  simple?: boolean;
  scaleOverride?: number;
  torsoColorOverride?: string;
  hairColorOverride?: string;
  /** Force the blink face (teleport blink-sync). */
  forceBlink?: boolean;
  /** Which side the partner is on, for the hold pose. */
  holdSide?: number;
  phaseOffset?: number;
  outfit?: OutfitKind;
  hairStyle?: number;
  /** Extra head yaw toward a partner. */
  lookYaw?: number;
  /** Blob-shadow height (raised sidewalk on street). */
  groundY?: number;
  /** V5 lip-sync mouth state; null keeps the baked-in expression mouth. */
  mouth?: MouthState | null;
  /** V5 squash-stretch factor (teleport pop / landing), 1 = neutral. */
  stretchY?: number;
  /** V7 beat props attached to the hands / back (Huss only in practice). */
  heldLeft?: HeldProp | null;
  heldRight?: HeldProp | null;
  backpack?: boolean;
}

const Avatar: React.FC<AvatarProps> = ({
  position,
  rotationY,
  action,
  expression,
  frame,
  variant,
  simple = false,
  scaleOverride,
  torsoColorOverride,
  hairColorOverride,
  forceBlink = false,
  holdSide = 1,
  phaseOffset = 0,
  outfit,
  hairStyle = 0,
  lookYaw = 0,
  groundY = 0.02,
  mouth = null,
  stretchY = 1,
  heldLeft = null,
  heldRight = null,
  backpack = false,
}) => {
  const faceTextures = useMemo(
    () => ({
      open: cachedTexture(`face-${variant}-${expression}`, () =>
        createFaceTexture(expression, false, variant),
      ),
      blink: cachedTexture(`face-${variant}-${expression}-blink`, () =>
        createFaceTexture(expression, true, variant),
      ),
    }),
    [expression, variant],
  );
  const mouthTexture = useMemo(
    () =>
      mouth === null
        ? null
        : cachedTexture(
            `mouth-${expression}-${mouth}-${CHARACTER_CONFIG[variant].skin}`,
            () =>
              createMouthTexture(
                expression,
                mouth,
                CHARACTER_CONFIG[variant].skin,
              ),
          ),
    [expression, mouth, variant],
  );
  const zzzTexture = useMemo(
    () => cachedTexture('zzz', createZzzTexture),
    [],
  );
  const outfitKind: OutfitKind =
    outfit ?? (variant === 'ben' ? 'hoodie' : variant === 'huss' ? 'plaid' : 'plain');
  const outfitTexture = useMemo(
    () =>
      outfitKind === 'plain'
        ? null
        : cachedTexture(`outfit-${outfitKind}-${torsoColorOverride ?? variant}`, () =>
            createOutfitTexture(
              outfitKind,
              torsoColorOverride ?? CHARACTER_CONFIG[variant].torso,
              '#ffffff',
            ),
          ),
    [outfitKind, torsoColorOverride, variant],
  );

  const torsoShade = useMemo(
    () => cachedTexture('torso-shade-v7', createTorsoShadeTexture),
    [],
  );

  if (action === 'missing') {
    return null;
  }

  const config = CHARACTER_CONFIG[variant];
  const skinColor = config.skin;
  const torsoColor = torsoColorOverride ?? config.torso;
  const legColor = config.legs;
  const hairColor = hairColorOverride ?? config.hair;
  const sleeveColor = torsoColorOverride ?? config.sleeve;
  const scale = scaleOverride ?? config.scale;

  const localFrame = frame + phaseOffset;
  const pose = getPose(action, localFrame, holdSide);
  const t = localFrame / 24;
  const zzzProgress = (localFrame % 72) / 72;
  const blinkPhase = variant === 'ben' ? 40 : phaseOffset;
  const canBlink = expression !== 'sleeping' && expression !== 'dizzy';
  const blinkCycle = 84 + ((blinkPhase * 7) % 37); // varied per character
  const blinking =
    canBlink && (forceBlink || (localFrame + blinkPhase) % blinkCycle < 3);
  const faceTexture = blinking ? faceTextures.blink : faceTextures.open;
  const sweatProgress = (localFrame % 30) / 30;
  const bubbleScale = 0.075 + (Math.sin(t * 1.55) * 0.5 + 0.5) * 0.075;
  const upperArmLen = 0.60; // proper proportions: longer arms
  const forearmLen = 0.54;
  const armW = 0.38 * config.armWidth;

  const renderLeg = (side: 'L' | 'R') => {
    const hipX = side === 'L' ? -0.24 : 0.24;
    const legX = side === 'L' ? pose.legLX : pose.legRX;
    const knee = side === 'L' ? pose.kneeL : pose.kneeR;
    return (
      <group position={[hipX, 0.86, 0]} rotation={[legX, 0, 0]}> // proper long legs (was dwarf 0.56)
        <mesh position={[0, -0.22, 0]}>
          <roundedBoxGeometry args={[0.44, 0.44, 0.44, 2, 0.050]} />
          <meshLambertMaterial color={legColor} />
        </mesh>
        {!simple && variant !== 'mom' && variant !== 'girl' ? (
          <mesh position={[0, -0.16, 0.225]}>
            <boxGeometry args={[0.26, 0.16, 0.02]} />
            <meshLambertMaterial color="#101d38" transparent opacity={0.35} />
          </mesh>
        ) : null}
        <group position={[0, -0.44, 0]} rotation={[knee, 0, 0]}>
          <mesh position={[0, -0.20, 0]}>
            <roundedBoxGeometry args={[0.42, 0.40, 0.42, 2, 0.050]} />
            <meshLambertMaterial color={legColor} />
          </mesh>
          {!simple ? (
            <mesh position={[0, -0.35, 0]}>
              <boxGeometry args={[0.48, 0.08, 0.48]} />
              <meshLambertMaterial color={config.legCuff} />
            </mesh>
          ) : null}
          <mesh position={[0, -0.47, 0.13]}>
            <roundedBoxGeometry args={[0.56, 0.2, 0.8, 2, 0.050]} />
            <meshLambertMaterial color={config.shoe} />
          </mesh>
          {!simple ? (
            <mesh position={[0, -0.57, 0.13]}>
              <boxGeometry args={[0.58, 0.05, 0.82]} />
              <meshLambertMaterial color="#c9ced6" />
            </mesh>
          ) : null}
        </group>
      </group>
    );
  };

  const renderArm = (side: 'L' | 'R') => {
    // Shoulder pivot sits at the torso surface (torso is 1.0 wide, so
    // its side is at |x|=0.5), NOT out at the arm slab centre. The old
    // pivot at |x|=0.7 floated outside the body: rotating the arm swung
    // the slab around a point in empty air and a visible gap opened
    // between arm and torso (detached/floating arms). The slab is
    // offset outward from the pivot by the same 0.18, so the rest-pose
    // silhouette is unchanged (slab centre still at |x|=0.7), and a
    // shoulder cap bridges torso and slab through every pose.
    const sideSign = side === 'L' ? -1 : 1;
    const shoulderX = sideSign * 0.52;
    const slabOffsetX = sideSign * 0.18;
    const armX = side === 'L' ? pose.armLX : pose.armRX;
    const armZ = side === 'L' ? pose.armLZ : pose.armRZ;
    const elbow = side === 'L' ? pose.elbowL : pose.elbowR;
    return (
      <group position={[shoulderX, 1.3, 0]} rotation={[armX, 0, armZ]}>
        {/* Shoulder cap: fills the joint so the arm can never detach */}
        <mesh position={[slabOffsetX * 0.45, -0.04, 0]}>
          <sphereGeometry args={[0.27, 12, 10]} />
          <meshLambertMaterial
            color={outfitKind === 'plaid' ? '#ffffff' : sleeveColor}
            map={outfitKind === 'plaid' ? outfitTexture ?? undefined : undefined}
          />
        </mesh>
        <mesh position={[slabOffsetX, -upperArmLen / 2, 0]}>
          <roundedBoxGeometry args={[armW, upperArmLen, 0.46, 2, 0.06]} />
          <meshLambertMaterial
            color={outfitKind === 'plaid' ? '#ffffff' : sleeveColor}
            map={outfitKind === 'plaid' ? outfitTexture ?? undefined : undefined}
          />
        </mesh>
        <group position={[slabOffsetX, -upperArmLen, 0]} rotation={[-elbow, 0, 0]}>
          {!simple ? (
            <mesh position={[0, -0.03, 0]}>
              <boxGeometry args={[armW + 0.04, 0.11, 0.49]} />
              <meshLambertMaterial color={config.cuff} />
            </mesh>
          ) : null}
          <mesh position={[0, -forearmLen / 2, 0]}>
            <roundedBoxGeometry args={[armW - 0.02, forearmLen, 0.44, 2, 0.06]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
          {variant === 'ben' && side === 'L' && !simple ? (
            <group position={[0, -forearmLen + 0.08, 0]}>
              <mesh>
                <boxGeometry args={[0.37, 0.11, 0.43]} />
                <meshLambertMaterial color="#22262c" />
              </mesh>
              <mesh position={[0, 0, 0.225]}>
                <boxGeometry args={[0.19, 0.15, 0.03]} />
                <meshBasicMaterial color="#57e6ff" />
              </mesh>
            </group>
          ) : null}
          <mesh position={[0, -forearmLen - 0.05, 0]}>
            <roundedBoxGeometry args={[0.38, 0.18, 0.4, 2, 0.050]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
          {/* V7 held prop rides the hand through every pose */}
          {!simple && (side === 'L' ? heldLeft : heldRight) ? (
            <group position={[0, -forearmLen - 0.08, 0]}>
              <HeldPropMesh
                kind={(side === 'L' ? heldLeft : heldRight) as HeldProp}
                side={side}
                frame={localFrame}
              />
            </group>
          ) : null}
        </group>
      </group>
    );
  };

  const torsoDetails = () => {
    switch (variant) {
      case 'huss':
        // Red plaid shirt texture wraps the torso (button placket front).
        return null;
      case 'ben': {
        const scarfSway = Math.sin(t * 3.4 - 0.6) * 0.16;
        return (
          <group>
            {/* Hoodie front: kangaroo pocket + drawstrings (canvas) */}
            <mesh position={[0, 0.95, 0.278]}>
              <planeGeometry args={[1.0, 0.72]} />
              <meshLambertMaterial map={outfitTexture ?? undefined} />
            </mesh>
            <mesh position={[0, 1.37, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.27, 0.07, 8, 16]} />
              <meshLambertMaterial color="#1e9e57" />
            </mesh>
            {!simple ? (
              <group position={[0.25, 1.33, 0.29]} rotation={[scarfSway * 0.6, 0, scarfSway]}>
                <mesh position={[0, -0.19, 0]}>
                  <boxGeometry args={[0.18, 0.38, 0.06]} />
                  <meshLambertMaterial color="#1e9e57" />
                </mesh>
                <mesh position={[0, -0.36, 0.005]}>
                  <boxGeometry args={[0.18, 0.08, 0.065]} />
                  <meshLambertMaterial color="#ffd23e" />
                </mesh>
              </group>
            ) : null}
          </group>
        );
      }
      case 'mom':
        return (
          <group>
            {/* Dress skirt */}
            <mesh position={[0, 0.54, 0]}>
              <coneGeometry args={[0.68, 0.72, 12, 1, true]} />
              <meshLambertMaterial color="#ff7fb0" side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 0.88, 0]}>
              <boxGeometry args={[1.02, 0.1, 0.52]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
            {/* White collar */}
            {[-1, 1].map((dir) => (
              <mesh
                key={`collar-${dir}`}
                position={[dir * 0.14, 1.3, 0.262]}
                rotation={[0, 0, dir * 0.6]}
              >
                <boxGeometry args={[0.3, 0.09, 0.03]} />
                <meshLambertMaterial color="#ffffff" />
              </mesh>
            ))}
            {!simple ? (
              <mesh position={[0, 1.18, 0.27]}>
                <torusGeometry args={[0.13, 0.028, 6, 14]} />
                <meshLambertMaterial color="#ffd91a" emissive="#7a5c00" emissiveIntensity={0.4} />
              </mesh>
            ) : null}
          </group>
        );
      case 'teacher':
        return (
          <group>
            <mesh position={[0, 0.98, 0.262]}>
              <boxGeometry args={[0.36, 0.72, 0.03]} />
              <meshLambertMaterial color="#f4f4f4" />
            </mesh>
            {/* Red tie + knot */}
            <mesh position={[0, 1.02, 0.285]}>
              <boxGeometry args={[0.13, 0.62, 0.035]} />
              <meshLambertMaterial color="#c81e1e" />
            </mesh>
            <mesh position={[0, 1.36, 0.285]} rotation={[0, 0, Math.PI / 4]}>
              <boxGeometry args={[0.15, 0.15, 0.04]} />
              <meshLambertMaterial color="#a31616" />
            </mesh>
            {/* Lapels */}
            {[-1, 1].map((dir) => (
              <mesh
                key={`lapel-${dir}`}
                position={[dir * 0.3, 1.16, 0.262]}
                rotation={[0, 0, dir * 0.35]}
              >
                <boxGeometry args={[0.16, 0.42, 0.03]} />
                <meshLambertMaterial color="#454d58" />
              </mesh>
            ))}
            {!simple ? (
              <mesh position={[-0.38, 1.14, 0.27]}>
                <boxGeometry args={[0.14, 0.1, 0.03]} />
                <meshLambertMaterial color="#ffd91a" />
              </mesh>
            ) : null}
          </group>
        );
      case 'bully':
        return (
          <group>
            <mesh position={[0, 0.75, 0.262]}>
              <boxGeometry args={[0.98, 0.2, 0.03]} />
              <meshLambertMaterial color="#d7261e" />
            </mesh>
            {/* Gold chain + pendant */}
            <mesh position={[0, 1.22, 0.24]} rotation={[0.5, 0, 0]}>
              <torusGeometry args={[0.27, 0.045, 8, 18]} />
              <meshLambertMaterial color="#f2c531" emissive="#7a5200" emissiveIntensity={0.45} />
            </mesh>
            {!simple ? (
              <mesh position={[0, 0.96, 0.3]} rotation={[0, 0, Math.PI / 4]}>
                <boxGeometry args={[0.17, 0.17, 0.05]} />
                <meshLambertMaterial color="#ffd91a" emissive="#7a5200" emissiveIntensity={0.5} />
              </mesh>
            ) : null}
          </group>
        );
      case 'girl':
        return (
          <group>
            <mesh position={[0, 0.54, 0]}>
              <coneGeometry args={[0.66, 0.72, 12, 1, true]} />
              <meshLambertMaterial color="#e63b4e" side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 0.88, 0]}>
              <boxGeometry args={[1.02, 0.1, 0.52]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
            {!simple ? (
              <mesh position={[0, 1.18, 0.27]} rotation={[0, 0, Math.PI / 4]}>
                <boxGeometry args={[0.18, 0.18, 0.04]} />
                <meshLambertMaterial color="#ff8fab" />
              </mesh>
            ) : null}
          </group>
        );
      case 'crowd':
      default:
        return outfitKind === 'hoodie' || outfitKind === 'stripes' ? (
          <mesh position={[0, 0.95, 0.278]}>
            <planeGeometry args={[1.0, 0.72]} />
            <meshLambertMaterial map={outfitTexture ?? undefined} />
          </mesh>
        ) : (
          <mesh position={[0, 1.20, 0.262]}>
            <boxGeometry args={[0.98, 0.14, 0.03]} />
            <meshLambertMaterial color="#ffffff" />
          </mesh>
        );
    }
  };

  const glasses = (square: boolean) => (
    <group>
      {[-0.135, 0.135].map((lensX) =>
        square ? (
          <mesh key={`lens-${lensX}`} position={[lensX, 0.4, 0.345]}>
            <boxGeometry args={[0.26, 0.2, 0.03]} />
            <meshLambertMaterial color="#22262c" transparent opacity={0.28} />
          </mesh>
        ) : (
          <mesh key={`lens-${lensX}`} position={[lensX, 0.38, 0.355]}>
            <torusGeometry args={[0.17, 0.032, 8, 20]} />
            <meshLambertMaterial color="#8a4b2a" />
          </mesh>
        ),
      )}
      <mesh position={[0, 0.42, 0.35]}>
        <boxGeometry args={[0.12, 0.04, 0.03]} />
        <meshLambertMaterial color="#22262c" />
      </mesh>
    </group>
  );

  // Layered sculpted hair: crown slab + side-swept fringe + side/back
  // panels, three styles across the cast (character-detail upgrade).
  const sculptedHair = (style: number) => {
    const sweep = style === 1 ? -1 : 1;
    const fringeY = style === 2 ? 0.66 : 0.6;
    return (
      <group>
        <mesh position={[0, 0.65, -0.04]}>
          <roundedBoxGeometry args={[0.7, 0.2, 0.66, 2, 0.06]} />
          <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
        </mesh>
        <mesh
          position={[sweep * 0.08, fringeY, 0.29]}
          rotation={[0.32, 0, sweep * -0.14]}
        >
          <boxGeometry args={[0.62, 0.17, 0.14]} />
          <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
        </mesh>
        {[-0.34, 0.34].map((hairX) => (
          <mesh
            key={`sculpt-side-${hairX}`}
            position={[hairX, style === 2 ? 0.42 : 0.48, -0.04]}
          >
            <boxGeometry args={[0.1, style === 2 ? 0.44 : 0.32, 0.56]} />
            <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
          </mesh>
        ))}
        <mesh position={[0, 0.5, -0.32]}>
          <boxGeometry args={[0.66, 0.36, 0.1]} />
          <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
        </mesh>
      </group>
    );
  };

  const spikyHair = (spikeHeight: number) => (
    <group>
      <mesh position={[0, 0.63, -0.02]}>
        <roundedBoxGeometry args={[0.68, 0.17, 0.64, 2, 0.050]} />
        <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
      </mesh>
      {/* Side-swept fringe + side panels under the spikes */}
      <mesh position={[0.07, 0.58, 0.29]} rotation={[0.3, 0, -0.13]}>
        <boxGeometry args={[0.6, 0.16, 0.14]} />
        <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
      </mesh>
      {[-0.34, 0.34].map((hairX) => (
        <mesh key={`spike-side-${hairX}`} position={[hairX, 0.46, -0.04]}>
          <boxGeometry args={[0.1, 0.34, 0.56]} />
          <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
        </mesh>
      ))}
      {[
        {x: -0.25, z: 0.1, rz: 0.42, rx: -0.15},
        {x: -0.12, z: -0.08, rz: 0.18, rx: 0.22},
        {x: 0.02, z: 0.14, rz: -0.05, rx: -0.3},
        {x: 0.15, z: -0.1, rz: -0.24, rx: 0.18},
        {x: 0.27, z: 0.08, rz: -0.45, rx: -0.12},
      ].map((spike, i) => (
        <mesh
          key={`hair-spike-${i}`}
          position={[spike.x, 0.63 + spikeHeight / 2, spike.z]}
          rotation={[spike.rx, 0, spike.rz]}
        >
          <boxGeometry args={[0.15, spikeHeight, 0.15]} />
          <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
        </mesh>
      ))}
    </group>
  );

  const headDetails = () => {
    switch (variant) {
      case 'huss':
        // Sculpted brown hair, no cap (reference look).
        return sculptedHair(0);
      case 'ben':
        return (
          <group>
            {spikyHair(0.36)}
            {!simple ? glasses(false) : null}
          </group>
        );
      case 'mom':
        return (
          <group>
            <mesh position={[0, 0.62, -0.03]}>
              <roundedBoxGeometry args={[0.68, 0.2, 0.64, 2, 0.050]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            {[-0.33, 0.33].map((hairX) => (
              <mesh key={`mom-hair-${hairX}`} position={[hairX, 0.38, -0.05]}>
                <boxGeometry args={[0.09, 0.42, 0.52]} />
                <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
              </mesh>
            ))}
            <mesh position={[-0.07, 0.6, 0.29]} rotation={[0.3, 0, 0.14]}>
              <boxGeometry args={[0.6, 0.16, 0.14]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            {/* Bun */}
            <mesh position={[0, 0.86, -0.16]}>
              <sphereGeometry args={[0.23, 10, 8]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            {/* Big pink bow on the bun */}
            {!simple ? (
              <group position={[0.22, 0.98, -0.05]}>
                {[-1, 1].map((dir) => (
                  <mesh
                    key={`mom-bow-${dir}`}
                    position={[dir * 0.15, 0, 0]}
                    rotation={[0, 0, dir * 0.5]}
                  >
                    <coneGeometry args={[0.14, 0.3, 8]} />
                    <meshLambertMaterial color="#ff5d8f" />
                  </mesh>
                ))}
                <mesh>
                  <sphereGeometry args={[0.085, 8, 6]} />
                  <meshLambertMaterial color="#ffd91a" />
                </mesh>
              </group>
            ) : null}
            {!simple
              ? [-0.34, 0.34].map((earX) => (
                  <mesh key={`earring-${earX}`} position={[earX, 0.16, 0.05]}>
                    <sphereGeometry args={[0.045, 8, 6]} />
                    <meshLambertMaterial
                      color="#ffd91a"
                      emissive="#7a5c00"
                      emissiveIntensity={0.4}
                    />
                  </mesh>
                ))
              : null}
          </group>
        );
      case 'teacher':
        return (
          <group>
            {/* Bald top, grey sides + back */}
            {[-0.33, 0.33].map((hairX) => (
              <mesh key={`teacher-hair-${hairX}`} position={[hairX, 0.46, -0.05]}>
                <boxGeometry args={[0.09, 0.34, 0.52]} />
                <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
              </mesh>
            ))}
            <mesh position={[0, 0.52, -0.3]}>
              <boxGeometry args={[0.64, 0.42, 0.08]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            {!simple ? glasses(true) : null}
            {/* Stern moustache */}
            <mesh position={[0, 0.265, 0.33]}>
              <boxGeometry args={[0.3, 0.06, 0.03]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
          </group>
        );
      case 'bully':
        return (
          <group>
            {spikyHair(0.46)}
            {/* Sunglasses */}
            {[-0.15, 0.15].map((lensX) => (
              <mesh key={`shades-${lensX}`} position={[lensX, 0.4, 0.345]}>
                <boxGeometry args={[0.27, 0.17, 0.045]} />
                <meshLambertMaterial color="#0a0a0f" />
              </mesh>
            ))}
            <mesh position={[0, 0.44, 0.345]}>
              <boxGeometry args={[0.1, 0.045, 0.04]} />
              <meshLambertMaterial color="#0a0a0f" />
            </mesh>
            {!simple ? (
              <mesh position={[-0.18, 0.44, 0.375]} rotation={[0, 0, -0.5]}>
                <boxGeometry args={[0.16, 0.035, 0.01]} />
                <meshBasicMaterial color="#bfe6ff" />
              </mesh>
            ) : null}
          </group>
        );
      case 'girl':
        return (
          <group>
            <mesh position={[0, 0.62, -0.03]}>
              <roundedBoxGeometry args={[0.68, 0.2, 0.64, 2, 0.050]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            <mesh position={[0.07, 0.6, 0.29]} rotation={[0.3, 0, -0.14]}>
              <boxGeometry args={[0.6, 0.16, 0.14]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            {/* Long hair: back panel + sides */}
            <mesh position={[0, -0.05, -0.32]}>
              <roundedBoxGeometry args={[0.66, 1.05, 0.14, 2, 0.045]} />
              <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
            </mesh>
            {[-0.34, 0.34].map((hairX) => (
              <mesh key={`girl-hair-${hairX}`} position={[hairX, 0.12, 0.02]}>
                <boxGeometry args={[0.1, 0.85, 0.5]} />
                <meshLambertMaterial color={hairColor} emissive="#2a2a2a" />
              </mesh>
            ))}
            {/* Bow */}
            {!simple ? (
              <group position={[0.26, 0.78, 0.14]}>
                {[-1, 1].map((dir) => (
                  <mesh
                    key={`bow-${dir}`}
                    position={[dir * 0.17, 0, 0]}
                    rotation={[0, 0, dir * 0.5]}
                  >
                    <coneGeometry args={[0.16, 0.34, 8]} />
                    <meshLambertMaterial color="#ff8fab" />
                  </mesh>
                ))}
                <mesh>
                  <sphereGeometry args={[0.095, 8, 6]} />
                  <meshLambertMaterial color="#e63b4e" />
                </mesh>
              </group>
            ) : null}
          </group>
        );
      case 'crowd':
      default:
        return sculptedHair(hairStyle);
    }
  };

  const squashXZ = 1 / Math.sqrt(pose.squashY);
  const airHeight = Math.max(0, pose.bobY);

  return (
    <>
      <BlobShadow
        p={[position[0] + pose.shakeX, groundY, position[2] + 0.06]}
        scale={[
          (1.9 * scale) / (1 + airHeight * 0.9),
          (0.8 * scale) / (1 + airHeight * 0.9),
        ]}
        opacity={0.34 / (1 + airHeight * 1.4)}
      />
    <group
      position={[
        position[0] + pose.shakeX,
        position[1] + pose.bobY + pose.crouchY,
        position[2],
      ]}
      rotation={[0, rotationY, 0]}
      scale={[
        scale / Math.sqrt(stretchY),
        scale * stretchY,
        scale / Math.sqrt(stretchY),
      ]}
    >
      <group
        rotation={[pose.leanX, pose.bodyYaw, pose.rollZ]}
        scale={[squashXZ, pose.squashY, squashXZ]}
      >
        {renderLeg('L')}
        {renderLeg('R')}
        {/* Proper proportions: upper body raised on long legs */}
        <group position={[0, 0.30, 0]}>

        <mesh position={[0, 0.95, 0]}>
          <roundedBoxGeometry args={[1.0, 0.72, 0.54, 2, 0.060]} />
          <meshLambertMaterial
            color={outfitKind === 'plaid' ? '#ffffff' : torsoColor}
            map={outfitKind === 'plaid' ? outfitTexture ?? undefined : undefined}
          />
        </mesh>
        {/* Clothing layers: ribbed hem + waistband/belt (town-look) */}
        {!simple ? (
          <>
            <mesh position={[0, 0.62, 0]}>
              <boxGeometry args={[1.02, 0.09, 0.56]} />
              <meshLambertMaterial color={config.cuff} />
            </mesh>
            {variant !== 'mom' && variant !== 'girl' ? (
              <mesh position={[0, 0.55, 0]}>
                <boxGeometry args={[0.96, 0.07, 0.52]} />
                <meshLambertMaterial color="#14181f" />
              </mesh>
            ) : null}
            {variant !== 'mom' && variant !== 'girl' ? (
              <mesh position={[0, 0.55, 0.27]}>
                <boxGeometry args={[0.16, 0.09, 0.03]} />
                <meshLambertMaterial color="#f2c531" />
              </mesh>
            ) : null}
          </>
        ) : null}
        {backpack && !simple ? <SchoolBag /> : null}
        {torsoDetails()}
        {/* V7 rounded shading: gradient overlay + warm rim side panels +
            top-edge highlight (basic materials, no new lights) */}
        {!simple ? (
          <>
            <mesh position={[0, 0.95, 0.283]} renderOrder={1}>
              <planeGeometry args={[0.98, 0.7]} />
              <meshBasicMaterial
                map={torsoShade}
                transparent
                depthWrite={false}
              />
            </mesh>
            <mesh position={[0.505, 0.95, 0]} renderOrder={1}>
              <boxGeometry args={[0.035, 0.64, 0.46]} />
              <meshBasicMaterial
                color="#ffd9a0"
                transparent
                opacity={0.34}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[-0.505, 0.95, 0]} renderOrder={1}>
              <boxGeometry args={[0.035, 0.64, 0.46]} />
              <meshBasicMaterial
                color="#ffb37a"
                transparent
                opacity={0.16}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[0, 1.315, 0.1]} renderOrder={1}>
              <boxGeometry args={[0.92, 0.045, 0.4]} />
              <meshBasicMaterial
                color="#fff2d6"
                transparent
                opacity={0.4}
                depthWrite={false}
              />
            </mesh>
          </>
        ) : null}

        {renderArm('L')}
        {renderArm('R')}

        <group
          position={[0, 1.34, 0]}
          rotation={[pose.headPitch, pose.headYaw + lookYaw, pose.headTiltZ]}
          scale={[1.06, 1.0, 1.0]} // proper head ratio (was oversized)
        >
          <mesh position={[0, 0.34, 0]}>
            <roundedBoxGeometry args={[0.72, 0.68, 0.64, 2, 0.085]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
          <mesh position={[0, 0.34, 0.326]}>
            <planeGeometry args={[0.76, 0.64]} />
            <meshLambertMaterial map={faceTexture} transparent />
          </mesh>
          {mouth !== null && mouthTexture ? (
            <mesh position={[0, 0.205, 0.332]}>
              <planeGeometry args={[0.34, 0.22]} />
              <meshLambertMaterial map={mouthTexture} transparent />
            </mesh>
          ) : null}
          {[-0.42, 0.42].map((earX) => (
            <mesh key={`ear-${earX}`} position={[earX, 0.32, 0]}>
              <roundedBoxGeometry args={[0.09, 0.2, 0.22, 2, 0.04]} />
              <meshLambertMaterial color={skinColor} />
            </mesh>
          ))}
          {/* V7 warm rim panels on the head sides (face plane untouched) */}
          {!simple ? (
            <>
              <mesh position={[0.375, 0.34, 0]} renderOrder={1}>
                <boxGeometry args={[0.03, 0.52, 0.5]} />
                <meshBasicMaterial
                  color="#ffd9a0"
                  transparent
                  opacity={0.3}
                  depthWrite={false}
                />
              </mesh>
              <mesh position={[-0.375, 0.34, 0]} renderOrder={1}>
                <boxGeometry args={[0.03, 0.52, 0.5]} />
                <meshBasicMaterial
                  color="#ffb37a"
                  transparent
                  opacity={0.14}
                  depthWrite={false}
                />
              </mesh>
            </>
          ) : null}
          {headDetails()}
          {expression === 'scared' ? (
            <mesh
              position={[0.44, 0.62 - sweatProgress * 0.55, 0.22]}
              scale={[1, 1.45, 1]}
            >
              <sphereGeometry args={[0.065, 10, 8]} />
              <meshBasicMaterial
                color="#4db8ff"
                transparent
                opacity={0.95 - sweatProgress * 0.8}
                depthWrite={false}
              />
            </mesh>
          ) : null}
          {action === 'sleeping' ? (
            <mesh position={[0.14, 0.14, 0.4]} scale={bubbleScale / 0.075}>
              <sphereGeometry args={[0.075, 12, 10]} />
              <meshBasicMaterial
                color="#bfe6ff"
                transparent
                opacity={0.35}
                depthWrite={false}
              />
            </mesh>
          ) : null}
        </group>

        </group>
        {action === 'sleeping' ? (
          <sprite
            position={[0.55 + zzzProgress * 0.35, 2.35 + zzzProgress * 0.85, 0.25]}
            scale={[1.15, 0.58, 1]}
          >
            <spriteMaterial
              map={zzzTexture}
              transparent
              opacity={1 - zzzProgress * 0.85}
              depthWrite={false}
            />
          </sprite>
        ) : null}
      </group>
    </group>
    </>
  );
};

// ---------------------------------------------------------------------------
// Town-look upgrade (2026-12-19): look concepts (saturated sky, brick
// school, pavement/road staging, lantern lamps, clothing layers) inspired
// by studying Town Story Engine frames; all code/assets here are original.
// Location sets — saturated low-poly 3D with depth: unlit vertex-shaded
// materials + blob shadows (SwiftShader perf), gradient skies, >=3 layers.
// ---------------------------------------------------------------------------

interface BoxProps {
  p: Vec3;
  s: Vec3;
  c: string;
  r?: Vec3;
  map?: THREE.Texture;
  e?: string;
  ei?: number;
  noShadow?: boolean;
}

/** Set box: plain geometry + unlit vertex-shaded material (perf). */
const B: React.FC<BoxProps> = ({p, s, c, r, map}) => {
  const geo = useMemo(
    () => shadeGeometry(new THREE.BoxGeometry(s[0], s[1], s[2])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s[0], s[1], s[2]],
  );
  const grounded =
    !r && p[1] - s[1] / 2 < 0.18 && s[0] >= 0.55 && s[2] >= 0.35 && s[1] > 0.12;
  return (
    <>
      {grounded ? (
        <BlobShadow
          p={[p[0], 0.025, p[2] + 0.05]}
          scale={[s[0] * 1.3, Math.max(0.5, s[2] * 1.6)]}
          opacity={0.2}
        />
      ) : null}
      <mesh position={p} rotation={r} geometry={geo}>
        <meshBasicMaterial color={c} map={map} vertexColors />
      </mesh>
    </>
  );
};

interface PlaneProps {
  p: Vec3;
  s: [number, number];
  c: string;
  r?: Vec3;
  map?: THREE.Texture;
  opacity?: number;
  e?: string;
  ei?: number;
}

const P: React.FC<PlaneProps> = ({p, s, c, r, map, opacity}) => (
  <mesh position={p} rotation={r}>
    <planeGeometry args={s} />
    <meshBasicMaterial
      color={c}
      map={map}
      transparent={opacity !== undefined}
      opacity={opacity}
      depthWrite={opacity === undefined}
    />
  </mesh>
);

interface CylProps {
  p: Vec3;
  args: [number, number, number, number];
  c: string;
  r?: Vec3;
  opacity?: number;
  e?: string;
  ei?: number;
}

const Cyl: React.FC<CylProps> = ({p, args, c, r, opacity}) => {
  const geo = useMemo(
    () =>
      shadeGeometry(
        new THREE.CylinderGeometry(
          args[0],
          args[1],
          args[2],
          Math.min(12, args[3]),
        ),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [args[0], args[1], args[2], args[3]],
  );
  return (
    <mesh position={p} rotation={r} geometry={geo}>
      <meshBasicMaterial
        color={c}
        vertexColors
        transparent={opacity !== undefined}
        opacity={opacity}
        depthWrite={opacity === undefined}
      />
    </mesh>
  );
};

interface SphProps {
  p: Vec3;
  radius: number;
  c: string;
  scale?: Vec3;
  e?: string;
  ei?: number;
  flat?: boolean;
}

const Sph: React.FC<SphProps> = ({p, radius, c, scale, flat}) => {
  const geo = useMemo(
    () => shadeGeometry(new THREE.SphereGeometry(radius, 12, 9)),
    [radius],
  );
  const grounded =
    !flat &&
    ((radius >= 0.75 && p[1] > 0.8 && p[1] < 3.2) ||
      (radius >= 0.5 && radius < 1.2 && p[1] > 0 && p[1] <= 0.8));
  return (
    <>
      {grounded ? (
        <BlobShadow
          p={[p[0], 0.028, p[2] + 0.08]}
          scale={[radius * 2.5, radius * 1.1]}
          opacity={0.2}
        />
      ) : null}
      {flat ? (
        <mesh position={p} scale={scale}>
          <sphereGeometry args={[radius, 12, 9]} />
          <meshBasicMaterial color={c} />
        </mesh>
      ) : (
        <mesh position={p} scale={scale} geometry={geo}>
          <meshBasicMaterial color={c} vertexColors />
        </mesh>
      )}
    </>
  );
};

/** Fake glow halo (cheap bloom substitute). */
const Glow: React.FC<{p: Vec3; radius: number; c?: string; opacity?: number}> = ({
  p,
  radius,
  c = '#ffd91a',
  opacity = 0.28,
}) => (
  <mesh position={p} renderOrder={3}>
    <circleGeometry args={[radius * 0.72, 12]} />
    <meshBasicMaterial color={c} transparent opacity={opacity} depthWrite={false} />
  </mesh>
);

function createGradientTexture(top: string, bottom: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, top);
  grad.addColorStop(0.55, bottom);
  grad.addColorStop(0.85, bottom);
  grad.addColorStop(1, '#dff3ff'); // v4 pale horizon glow band
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  // Wispy streak clouds baked into the sky (town-look, zero extra meshes).
  let seed = 41;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 46; i++) {
    const cx = rand() * 512;
    const cy = 30 + rand() * 300;
    const w = 40 + rand() * 130;
    const h = 4 + rand() * 9;
    ctx.fillStyle = `rgba(255,255,255,${0.1 + rand() * 0.22})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + w * 0.35, cy + h * 0.8, w * 0.6, h * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(canvas);
}

const Sky: React.FC<{top: string; bottom: string}> = ({top, bottom}) => {
  const tex = useMemo(
    () => cachedTexture(`sky-${top}-${bottom}`, () => createGradientTexture(top, bottom)),
    [top, bottom],
  );
  return (
    <mesh position={[0, 6, -16]}>
      <planeGeometry args={[64, 26]} />
      <meshBasicMaterial map={tex} />
    </mesh>
  );
};

/** Indoor wall (v5): saturated pastel gradient + faint dots + wainscot. */
function createWallTexture(top: string, bottom: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, top);
  grad.addColorStop(0.72, bottom);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let y = 36; y < 360; y += 64) {
    for (let x = 36; x < 512; x += 64) {
      ctx.beginPath();
      ctx.arc(x + ((y / 64) % 2) * 32, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Wainscot band + chair rail along the bottom.
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  ctx.fillRect(0, 384, 512, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(0, 376, 512, 10);
  return toTexture(canvas);
}

function createGroundTexture(
  kind:
    | 'wood'
    | 'tile'
    | 'grass'
    | 'court'
    | 'concrete'
    | 'carpet'
    | 'pavement'
    | 'sandpath',
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  if (kind === 'wood') {
    ctx.fillStyle = '#c98d54';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#bd8148' : '#d69a5e';
      ctx.fillRect(0, i * 86, 512, 84);
      ctx.fillStyle = 'rgba(90,55,25,0.5)';
      ctx.fillRect(0, i * 86, 512, 4);
      ctx.fillRect(((i * 197) % 512), i * 86, 4, 86);
    }
  } else if (kind === 'tile') {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#f2e4c8' : '#e3d0ac';
        ctx.fillRect(x * 128, y * 128, 128, 128);
        ctx.strokeStyle = 'rgba(150,125,85,0.6)';
        ctx.lineWidth = 5;
        ctx.strokeRect(x * 128 + 3, y * 128 + 3, 122, 122);
      }
    }
  } else if (kind === 'grass') {
    ctx.fillStyle = '#5ed94f';
    ctx.fillRect(0, 0, 512, 512);
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#74e85e' : '#4cc243';
      ctx.fillRect(rand() * 512, rand() * 512, 5, 11);
    }
  } else if (kind === 'court') {
    ctx.fillStyle = '#c46a2b';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(i * 64, 0, 64, 512);
    }
    ctx.strokeStyle = 'rgba(120,60,20,0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 64, 0);
      ctx.lineTo(i * 64, 512);
      ctx.stroke();
    }
  } else if (kind === 'carpet') {
    ctx.fillStyle = '#b81f2e';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#a01828';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(0, i * 86, 512, 40);
    }
  } else if (kind === 'pavement') {
    // Street slabs (v3, darkened v5): grey 2x2 slabs with dark grooves so
    // the foreground reads as pavement, not flat white. One cached texture.
    let seed = 29;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let sy = 0; sy < 2; sy++) {
      for (let sx = 0; sx < 2; sx++) {
        ctx.fillStyle = ['#8b98a8', '#7e8da0', '#95a3b4', '#8593a5'][(sx + sy * 2) % 4];
        ctx.fillRect(sx * 256, sy * 256, 256, 256);
        for (let i = 0; i < 260; i++) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(52,64,80,0.2)';
          ctx.fillRect(sx * 256 + rand() * 248, sy * 256 + rand() * 248, 7, 5);
        }
      }
    }
    ctx.strokeStyle = 'rgba(58,70,86,0.95)';
    ctx.lineWidth = 12;
    ctx.strokeRect(2, 2, 508, 508);
    ctx.beginPath();
    ctx.moveTo(256, 0);
    ctx.lineTo(256, 512);
    ctx.moveTo(0, 256);
    ctx.lineTo(512, 256);
    ctx.stroke();
  } else if (kind === 'sandpath') {
    // Park path (v5): warm sand slabs with grooves + speckle, cached.
    let seed = 53;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let sy = 0; sy < 2; sy++) {
      for (let sx = 0; sx < 2; sx++) {
        ctx.fillStyle = ['#e6cf9a', '#dec28c', '#ecd7a6', '#d8ba82'][(sx + sy * 2) % 4];
        ctx.fillRect(sx * 256, sy * 256, 256, 256);
        for (let i = 0; i < 320; i++) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,220,0.25)' : 'rgba(150,116,64,0.2)';
          ctx.fillRect(sx * 256 + rand() * 248, sy * 256 + rand() * 248, 7, 5);
        }
      }
    }
    ctx.strokeStyle = 'rgba(146,114,66,0.9)';
    ctx.lineWidth = 11;
    ctx.strokeRect(2, 2, 508, 508);
    ctx.beginPath();
    ctx.moveTo(256, 0);
    ctx.lineTo(256, 512);
    ctx.moveTo(0, 256);
    ctx.lineTo(512, 256);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#cfd3d8';
    ctx.fillRect(0, 0, 512, 512);
    let seed = 13;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(90,98,110,0.13)';
      ctx.fillRect(rand() * 512, rand() * 512, 7, 5);
    }
    ctx.strokeStyle = 'rgba(105,112,124,0.34)';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, 504, 504);
    ctx.beginPath();
    ctx.moveTo(256, 0);
    ctx.lineTo(256, 512);
    ctx.moveTo(0, 256);
    ctx.lineTo(512, 256);
    ctx.stroke();
  }
  const texture = toTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function useGroundTexture(kind: Parameters<typeof createGroundTexture>[0], rx: number, ry: number) {
  return useMemo(
    () =>
      cachedTexture(`ground-${kind}-${rx}-${ry}`, () => {
        const tex = createGroundTexture(kind);
        tex.repeat.set(rx, ry);
        return tex;
      }),
    [kind, rx, ry],
  );
}

/** Lollipop tree: green sphere canopy on a brown cylinder trunk, gentle sway. */
const Tree: React.FC<{x: number; z: number; s?: number; leaf?: string; frame?: number}> = ({
  x,
  z,
  s = 1,
  leaf = '#35b84a',
  frame = 0,
}) => (
  <group position={[x, 0, z]} scale={s} rotation={[0, 0, Math.sin(frame * 0.03 + x) * 0.018]}>
    <Cyl p={[0, 0.75, 0]} args={[0.15, 0.2, 1.5, 8]} c="#7a4a26" />
    {/* V7 two-tone canopy: sunlit top-left, shaded lower-right */}
    <Sph p={[0, 2.25, 0]} radius={1.02} c={leaf} />
    <Sph p={[0.62, 1.72, 0.18]} radius={0.58} c={shadeHex(leaf, 0.78)} />
    <Sph p={[-0.58, 1.8, -0.1]} radius={0.52} c={shadeHex(leaf, 1.14)} />
    <Sph p={[-0.42, 2.72, 0.42]} radius={0.52} c={shadeHex(leaf, 1.28)} flat />
    <Sph p={[0.55, 2.0, 0.55]} radius={0.4} c={shadeHex(leaf, 0.68)} flat />
    {[
      [0.45, 2.5, 0.75],
      [-0.55, 2.2, 0.7],
      [0.1, 1.75, 0.85],
    ].map(([ax, ay, az], i) => (
      <Sph key={`apple-${i}`} p={[ax, ay, az]} radius={0.1} c="#e63b4e" />
    ))}
  </group>
);

const Cloud: React.FC<{x: number; y: number; z: number; s?: number; frame?: number}> = ({
  x,
  y,
  z,
  s = 1,
  frame = 0,
}) => {
  const drift = ((frame * 0.006 + x + 14) % 28) - 14;
  return (
    <group position={[drift, y, z]} scale={s}>
      <Sph p={[0, 0, 0]} radius={0.62} c="#ffffff" scale={[1.9, 0.42, 0.7]} flat />
      <Sph p={[0.85, 0.1, 0]} radius={0.46} c="#f4faff" scale={[1.6, 0.45, 0.7]} flat />
      <Sph p={[-0.85, 0.06, 0]} radius={0.44} c="#ffffff" scale={[1.6, 0.42, 0.7]} flat />
    </group>
  );
};

const WindowFrame: React.FC<{x: number; y: number; z: number; w?: number; h?: number}> = ({
  x,
  y,
  z,
  w = 1.5,
  h = 1.6,
}) => {
  // V7: some windows glow warm, others stay sky-blue (position-seeded).
  const warm = Math.abs(Math.sin(x * 12.9898 + y * 4.7)) > 0.55;
  return (
  <group position={[x, y, z]}>
    <B p={[0, 0, 0]} s={[w + 0.18, h + 0.18, 0.1]} c="#ffffff" />
    <P
      p={[0, 0, 0.06]}
      s={[w, h]}
      c={warm ? '#ffe3a3' : '#aee7ff'}
      e={warm ? '#e8a83e' : '#5fb8dd'}
      ei={0.55}
    />
    <B p={[0, 0, 0.08]} s={[0.07, h, 0.04]} c="#ffffff" />
    <B p={[0, 0, 0.08]} s={[w, 0.07, 0.04]} c="#ffffff" />
    <Sph p={[-w / 4, h / 4, 0.07]} radius={0.17} c="#ffd91a" scale={[1, 1, 0.3]} e="#c9a100" ei={0.7} />
  </group>
  );
};

/** White house, red roof, shutters, porch, number plate. */
const House: React.FC<{
  x: number;
  z: number;
  body?: string;
  roof?: string;
  s?: number;
  ry?: number;
  num?: string;
}> = ({x, z, body = '#ffffff', roof = '#e63b4e', s = 1, ry = 0, num}) => {
  const numTex = useMemo(
    () => (num ? cachedTexture(`sign-num-${num}`, () => createSignTexture(num, '#ffffff', '#20304a', 128, 128)) : null),
    [num],
  );
  return (
    <group position={[x, 0, z]} scale={s} rotation={[0, ry, 0]}>
      <B p={[0, 1.2, 0]} s={[2.8, 2.4, 1.9]} c={body} />
      <mesh position={[0, 3.0, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, 0.72]}>
        <coneGeometry args={[2.25, 1.25, 4]} />
        <meshBasicMaterial color={roof} />
      </mesh>
      <B p={[0.75, 3.15, -0.35]} s={[0.34, 0.8, 0.34]} c="#b5651d" />
      {/* Porch */}
      <B p={[0, 0.14, 1.25]} s={[1.7, 0.28, 0.75]} c="#d9c8a8" />
      <B p={[0, 1.78, 1.28]} s={[1.8, 0.12, 0.85]} c={roof} />
      {s >= 0.8
        ? [-0.78, 0.78].map((px) => (
            <Cyl key={`porch-${px}`} p={[px, 0.95, 1.6]} args={[0.06, 0.06, 1.55, 7]} c="#ffffff" />
          ))
        : null}
      <B p={[0, 0.82, 0.97]} s={[0.66, 1.64, 0.09]} c="#7a4a26" />
      <Sph p={[0.22, 0.85, 1.05]} radius={0.055} c="#ffd91a" />
      {numTex ? <P p={[0.55, 1.62, 0.98]} s={[0.3, 0.3]} c="#ffffff" map={numTex} /> : null}
      {[-0.92, 0.92].map((wx) => (
        <group key={`win-${wx}`} position={[wx, 1.62, 0.96]}>
          <B p={[0, 0, 0]} s={[0.66, 0.78, 0.07]} c="#ffffff" />
          <P p={[0, 0, 0.045]} s={[0.52, 0.64]} c="#bfe9ff" e="#5fb8dd" ei={0.5} />
          {s >= 0.8 ? (
            <>
              <B p={[-0.46, 0, 0.02]} s={[0.2, 0.78, 0.05]} c="#2a9db8" />
              <B p={[0.46, 0, 0.02]} s={[0.2, 0.78, 0.05]} c="#2a9db8" />
              <B p={[0, -0.48, 0.1]} s={[0.8, 0.14, 0.22]} c="#ffffff" />
              {[-0.24, 0, 0.24].map((fx) => (
                <Sph key={`fl-${fx}`} p={[fx, -0.34, 0.14]} radius={0.115} c="#ff5d8f" />
              ))}
            </>
          ) : null}
        </group>
      ))}
    </group>
  );
};

const Clock: React.FC<{x: number; y: number; z: number}> = ({x, y, z}) => (
  <group position={[x, y, z]}>
    <mesh>
      <circleGeometry args={[0.42, 18]} />
      <meshBasicMaterial color="#ffffff" />
    </mesh>
    <mesh position={[0, 0, -0.01]}>
      <ringGeometry args={[0.42, 0.5, 18]} />
      <meshBasicMaterial color="#333333" />
    </mesh>
    <B p={[0, 0.14, 0.02]} s={[0.05, 0.3, 0.02]} c="#333333" noShadow />
    <B p={[0.11, -0.02, 0.02]} s={[0.26, 0.05, 0.02]} c="#333333" r={[0, 0, -0.5]} noShadow />
  </group>
);

const LampPost: React.FC<{x: number; z: number; lit?: boolean; frame?: number}> = ({
  x,
  z,
  lit = false,
  frame = 0,
}) => {
  const dir = x > 0 ? -1 : 1;
  const flicker = lit ? 0.32 + Math.sin(frame * 0.35 + x) * 0.05 : 0.22;
  return (
    <group position={[x, 0, z]}>
      <Cyl p={[0, 0.16, 0]} args={[0.17, 0.22, 0.32, 8]} c="#1d2126" />
      <Cyl p={[0, 1.75, 0]} args={[0.055, 0.085, 3.5, 8]} c="#1d2126" />
      <B p={[dir * 0.34, 3.52, 0]} s={[0.76, 0.07, 0.07]} c="#1d2126" />
      {/* Lantern head: warm glass box + cap + finial */}
      <group position={[dir * 0.68, 3.28, 0]}>
        <B p={[0, 0, 0]} s={[0.3, 0.42, 0.3]} c="#ffd98a" e="#ffbe4a" ei={lit ? 1.5 : 0.8} />
        <mesh position={[0, 0.3, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[0.3, 0.24, 4]} />
          <meshBasicMaterial color="#1d2126" />
        </mesh>
        <B p={[0, -0.26, 0]} s={[0.34, 0.06, 0.34]} c="#1d2126" />
        <Glow p={[0, 0, 0.18]} radius={0.62} opacity={flicker} />
      </group>
    </group>
  );
};

/** Original brick texture for the school building (canvas, cached). */
function createBrickTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#c9b8a6';
  ctx.fillRect(0, 0, 512, 512);
  const bh = 32;
  const bw = 104;
  for (let row = 0; row < 512 / bh; row++) {
    const off = row % 2 ? -bw / 2 : 0;
    for (let col = -1; col < 6; col++) {
      const tone = ['#a34a38', '#9c4232', '#ad5240', '#96402f'][(row * 7 + col + 12) % 4];
      ctx.fillStyle = tone;
      ctx.fillRect(off + col * bw + 3, row * bh + 3, bw - 6, bh - 6);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(off + col * bw + 3, row * bh + 3, bw - 6, 5);
    }
  }
  const texture = toTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 3);
  return texture;
}

/** Brick school: white cornice/trim, window grid, hedge line (town-look). */
const BrickSchool: React.FC<{x: number; z: number; ry?: number}> = ({x, z, ry = 0}) => {
  const brick = useMemo(() => cachedTexture('brick-school', createBrickTexture), []);
  const sign = useMemo(
    () => cachedTexture('sign-school', () => createSignTexture('SCHOOL', '#ffffff', '#8c3a2c', 512, 128)),
    [],
  );
  return (
    <group position={[x, 0, z]} rotation={[0, ry, 0]}>
      <B p={[0, 2.1, 0]} s={[7.6, 4.2, 2.2]} c="#ffffff" map={brick} />
      <B p={[0, 4.32, 0]} s={[7.9, 0.26, 2.45]} c="#f4f6f8" />
      <B p={[0, 2.28, 1.12]} s={[7.65, 0.14, 0.06]} c="#f4f6f8" />
      <B p={[0, 0.18, 1.12]} s={[7.65, 0.36, 0.06]} c="#e8ecef" />
      {[-2.7, -1.35, 0, 1.35, 2.7].map((wx) =>
        [3.25, 1.45].map((wy) => (
          <group key={`school-win-${wx}-${wy}`} position={[wx, wy, 1.12]}>
            <B p={[0, 0, 0]} s={[0.86, 1.06, 0.07]} c="#ffffff" />
            <P p={[0, 0, 0.045]} s={[0.7, 0.9]} c="#8fcdf2" />
            <B p={[0, 0, 0.06]} s={[0.06, 0.9, 0.03]} c="#ffffff" />
          </group>
        )),
      )}
      <P p={[0, 3.95, 1.14]} s={[2.2, 0.5]} c="#ffffff" map={sign} />
      <B p={[0, 0.75, 1.13]} s={[1.0, 1.5, 0.08]} c="#5a3423" />
    </group>
  );
};

/** Dark slatted litter bin, pavement dressing. */
const TrashBin: React.FC<{x: number; z: number}> = ({x, z}) => (
  <group position={[x, 0, z]}>
    <Cyl p={[0, 0.42, 0]} args={[0.3, 0.26, 0.84, 10]} c="#23272d" />
    <Cyl p={[0, 0.87, 0]} args={[0.33, 0.33, 0.08, 10]} c="#14171b" />
    {[-0.18, 0, 0.18].map((sx) => (
      <B key={`bin-slat-${sx}`} p={[sx, 0.42, 0.27]} s={[0.05, 0.7, 0.03]} c="#3a4048" />
    ))}
  </group>
);

const LOCATION_BG: Record<LocationName, string> = {
  street: '#6fc2ff',
  bedroom: '#ffe3ec',
  kitchen: '#fff3d6',
  classroom: '#e8f6ff',
  basketball: '#4a6aa8',
  park: '#6fc2ff',
  rooftop: '#ffb37a',
  cinema: '#2b1b4a',
};

/** Rainbow arc: 5 flat torus bands in the sky. */
const Rainbow: React.FC<{x?: number; y?: number; z?: number; r?: number}> = ({
  x = 0,
  y = 0.1,
  z = -11.5,
  r = 4.9,
}) => (
  <group position={[x, y, z]}>
    {['#ff5d5d', '#ff9f1a', '#ffd91a', '#5ed94f', '#4db8ff'].map((c, i) => (
      <mesh key={`rainbow-${i}`}>
        <torusGeometry args={[r - i * 0.34, 0.17, 6, 28, Math.PI]} />
        <meshBasicMaterial color={c} transparent opacity={0.85} depthWrite={false} />
      </mesh>
    ))}
  </group>
);

/** Smiling sun with rosy cheeks and triangle rays. */
const SmilingSun: React.FC<{x: number; y: number; z: number; frame?: number}> = ({
  x,
  y,
  z,
  frame = 0,
}) => {
  const spin = frame * 0.005; // rays rotate slowly, continuously
  return (
    <group position={[x, y, z]}>
      <group rotation={[0, 0, spin]}>
        {Array.from({length: 8}, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return (
            <mesh
              key={`ray-${i}`}
              position={[Math.cos(a) * 1.12, Math.sin(a) * 1.12, -0.05]}
              rotation={[0, 0, a - Math.PI / 2]}
            >
              <coneGeometry args={[0.17, 0.5, 6]} />
              <meshBasicMaterial color="#ffb703" />
            </mesh>
          );
        })}
      </group>
      <Sph p={[0, 0, 0]} radius={0.85} c="#ffd91a" flat />
      {[-0.3, 0.3].map((ex) => (
        <mesh key={`sun-eye-${ex}`} position={[ex, 0.14, 0.8]}>
          <circleGeometry args={[0.09, 10]} />
          <meshBasicMaterial color="#7a4a00" />
        </mesh>
      ))}
      {[-0.48, 0.48].map((cx) => (
        <mesh key={`sun-cheek-${cx}`} position={[cx, -0.16, 0.78]} scale={[1.4, 0.7, 1]}>
          <circleGeometry args={[0.13, 10]} />
          <meshBasicMaterial color="#ff9ec7" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      ))}
      <mesh position={[0, -0.08, 0.82]} rotation={[0, 0, Math.PI]}>
        <torusGeometry args={[0.3, 0.045, 6, 14, Math.PI]} />
        <meshBasicMaterial color="#7a4a00" />
      </mesh>
      <Glow p={[0, 0, 0.3]} radius={1.9} opacity={0.2} />
    </group>
  );
};

/** Pastel balloon on a string, bobbing. */
const Balloon: React.FC<{
  x: number;
  y: number;
  z: number;
  c: string;
  frame?: number;
  phase?: number;
}> = ({x, y, z, c, frame = 0, phase = 0}) => {
  const bob = Math.sin(frame * 0.07 + phase) * 0.13;
  const sway = Math.sin(frame * 0.05 + phase * 1.7) * 0.09;
  return (
    <group position={[x + sway, y + bob, z]} rotation={[0, 0, sway * 0.8]}>
      <Sph p={[0, 0.46, 0]} radius={0.4} c={c} scale={[0.92, 1.12, 0.92]} />
      <Sph p={[-0.13, 0.58, 0.27]} radius={0.09} c="#ffffff" scale={[0.7, 1.1, 0.4]} flat />
      <mesh position={[0, 0.02, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.07, 0.13, 7]} />
        <meshBasicMaterial color={c} />
      </mesh>
      <Cyl p={[0, -0.42, 0]} args={[0.012, 0.012, 0.78, 4]} c="#ffffff" />
    </group>
  );
};

/** Bunting: sagging string of pastel triangle flags. */
const Bunting: React.FC<{y: number; z: number; w?: number; frame?: number}> = ({
  y,
  z,
  w = 8.4,
  frame = 0,
}) => (
  <group>
    {Array.from({length: 9}, (_, i) => {
      const fx = -w / 2 + (i / 8) * w;
      const fy = y - Math.sin((i / 8) * Math.PI) * 0.55;
      const flutter = Math.sin(frame * 0.11 + i * 1.3) * 0.14;
      return (
        <mesh
          key={`bunting-${i}`}
          position={[fx, fy - 0.3, z]}
          rotation={[flutter, 0, Math.PI]}
          scale={[1, 1, 0.25]}
        >
          <coneGeometry args={[0.34, 0.62, 3]} />
          <meshBasicMaterial
            color={['#ff5d8f', '#ffd91a', '#4db8ff', '#5ed94f', '#c77dff'][i % 5]}
          />
        </mesh>
      );
    })}
  </group>
);

/** Cupcake: wrapper + frosting swirl + cherry. */
const Cupcake: React.FC<{x: number; y: number; z: number; s?: number; frosting?: string}> = ({
  x,
  y,
  z,
  s = 1,
  frosting = '#ff8fab',
}) => (
  <group position={[x, y, z]} scale={s}>
    <Cyl p={[0, 0.16, 0]} args={[0.3, 0.22, 0.32, 10]} c="#c77dff" />
    <Sph p={[0, 0.42, 0]} radius={0.3} c={frosting} scale={[1.1, 0.75, 1.1]} />
    <Sph p={[0, 0.6, 0]} radius={0.19} c={frosting} scale={[1, 0.8, 1]} />
    <Sph p={[0, 0.78, 0]} radius={0.09} c="#e63b4e" />
  </group>
);

/** Ice-cream cone with two scoops. */
const IceCream: React.FC<{x: number; y: number; z: number; s?: number}> = ({
  x,
  y,
  z,
  s = 1,
}) => (
  <group position={[x, y, z]} scale={s}>
    <mesh position={[0, 0.3, 0]} rotation={[Math.PI, 0, 0]}>
      <coneGeometry args={[0.24, 0.62, 10]} />
      <meshBasicMaterial color="#d99a4e" />
    </mesh>
    <Sph p={[0, 0.72, 0]} radius={0.3} c="#ff8fab" />
    <Sph p={[0, 1.02, 0]} radius={0.23} c="#aee7ff" />
    <Sph p={[0.08, 1.24, 0.1]} radius={0.08} c="#e63b4e" />
  </group>
);

/** Slowly floating hearts + stars (textured planes, always face camera). */
const FloatingCute: React.FC<{frame: number}> = ({frame}) => {
  const heart = useMemo(() => cachedTexture('cute-heart', createHeartTexture), []);
  const star = useMemo(() => cachedTexture('cute-star', createStarTexture), []);
  const items = [
    {x: -3.1, y: 3.1, z: -2.9, tex: 'heart', s: 0.42},
    {x: 3.2, y: 3.5, z: -3.0, tex: 'star', s: 0.46},
    {x: -2.5, y: 4.3, z: -3.3, tex: 'star', s: 0.36},
    {x: 2.6, y: 2.6, z: -2.7, tex: 'heart', s: 0.34},
    {x: -3.6, y: 2.2, z: -2.6, tex: 'star', s: 0.32},
    {x: 3.7, y: 4.5, z: -3.4, tex: 'heart', s: 0.38},
    {x: -1.7, y: 4.9, z: -3.5, tex: 'star', s: 0.3},
    {x: 1.8, y: 4.7, z: -3.6, tex: 'heart', s: 0.3},
    {x: -4.0, y: 3.8, z: -3.2, tex: 'heart', s: 0.3},
    {x: 4.1, y: 3.1, z: -3.1, tex: 'star', s: 0.34},
    {x: 0.2, y: 5.3, z: -3.8, tex: 'star', s: 0.36},
  ] as const;
  return (
    <group>
      {items.map((item, i) => {
        const bobY = Math.sin(frame * 0.045 + i * 1.9) * 0.22;
        const swayX = Math.sin(frame * 0.03 + i * 2.6) * 0.14;
        const pulse = 1 + Math.sin(frame * 0.09 + i * 1.4) * 0.12;
        return (
          <mesh
            key={`float-${i}`}
            position={[item.x + swayX, item.y + bobY, item.z]}
            rotation={[0, 0, Math.sin(frame * 0.04 + i) * 0.18]}
            scale={pulse}
            renderOrder={2}
          >
            <planeGeometry args={[item.s, item.s]} />
            <meshBasicMaterial
              map={item.tex === 'heart' ? heart : star}
              transparent
              opacity={0.92}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
};

/** Low-poly clock tower backdrop for the street (character-detail). */
const ClockTower: React.FC<{x: number; z: number}> = ({x, z}) => (
  <group position={[x, 0, z]}>
    <B p={[0, 2.6, 0]} s={[1.5, 5.2, 1.5]} c="#e8dcc4" />
    <B p={[0, 5.35, 0]} s={[1.75, 0.3, 1.75]} c="#f4f6f8" />
    <mesh position={[0, 6.25, 0]} rotation={[0, Math.PI / 4, 0]}>
      <coneGeometry args={[1.35, 1.7, 4]} />
      <meshBasicMaterial color="#a83a32" />
    </mesh>
    <mesh position={[0, 4.45, 0.78]}>
      <circleGeometry args={[0.52, 20]} />
      <meshBasicMaterial color="#ffffff" />
    </mesh>
    <B p={[0, 4.58, 0.8]} s={[0.06, 0.34, 0.02]} c="#22262c" noShadow />
    <B p={[0.13, 4.45, 0.8]} s={[0.3, 0.06, 0.02]} c="#22262c" noShadow />
    <B p={[0, 3.1, 0.76]} s={[0.55, 0.95, 0.05]} c="#8fcdf2" noShadow />
    <B p={[0, 1.15, 0.76]} s={[0.7, 1.5, 0.05]} c="#5a3423" noShadow />
  </group>
);

/**
 * Original shopfront facade texture (v3 street): sign band, upper windows,
 * striped awning, shop window + door all painted on one cached canvas, so
 * a whole shop building costs ~4 meshes (SwiftShader perf).
 */
function createShopfrontTexture(
  name: string,
  body: string,
  accent: string,
  signSide: number = 0,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(448, 640);
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, 448, 640);
  // Subtle brick-ish courses on the body.
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let y = 24; y < 640; y += 32) {
    ctx.fillRect(0, y, 448, 3);
  }
  // Sign band with the shop name.
  ctx.fillStyle = accent;
  ctx.fillRect(18, 26, 412, 92);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 36, 392, 72);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fontSize = 64;
  const setFont = () => {
    ctx.font = `900 ${fontSize}px 'Arial Black', sans-serif`;
  };
  setFont();
  const widest = ctx.measureText(name).width;
  if (widest > 252) {
    fontSize = Math.floor(fontSize * (252 / widest));
    setFont();
  }
  // Text shifted toward the street-centre edge so the name stays readable
  // when the building's outer half is cropped by the closer camera.
  ctx.fillText(name, 224 + signSide * 82, 74);
  // Upper windows (v7: warm-lit / sky-blue mix, seeded by shop name).
  const seed = name.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  [78, 224, 370].forEach((wx, wi) => {
    const warm = (seed + wi * 7) % 3 !== 0;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(wx - 46, 146, 92, 116);
    const pane = ctx.createLinearGradient(0, 156, 0, 252);
    if (warm) {
      pane.addColorStop(0, '#ffe9b8');
      pane.addColorStop(1, '#ffb85c');
    } else {
      pane.addColorStop(0, '#c4ecff');
      pane.addColorStop(1, '#7ec3ea');
    }
    ctx.fillStyle = pane;
    ctx.fillRect(wx - 36, 156, 72, 96);
    ctx.fillStyle = `rgba(255,255,255,${0.35 + ((seed + wi) % 3) * 0.14})`;
    ctx.beginPath();
    ctx.moveTo(wx - 36, 252);
    ctx.lineTo(wx + 6, 156);
    ctx.lineTo(wx + 30, 156);
    ctx.lineTo(wx - 12, 252);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(wx - 4, 156, 8, 96);
    ctx.fillRect(wx - 52, 262, 104, 12);
  });
  // Striped awning over the shopfront.
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : accent;
    ctx.fillRect(24 + i * 50, 306, 50, 54);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(24, 348, 400, 12);
  // Big shop window with mullions + warm interior glow.
  ctx.fillStyle = '#5a3a26';
  ctx.fillRect(34, 378, 252, 238);
  const interior = ctx.createLinearGradient(0, 392, 0, 602);
  interior.addColorStop(0, '#fff0c4');
  interior.addColorStop(0.45, '#ffe3a3');
  interior.addColorStop(1, '#f5a94b');
  ctx.fillStyle = interior;
  ctx.fillRect(48, 392, 224, 210);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.moveTo(48, 602);
  ctx.lineTo(150, 392);
  ctx.lineTo(196, 392);
  ctx.lineTo(94, 602);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a3a26';
  ctx.fillRect(116, 392, 10, 210);
  ctx.fillRect(194, 392, 10, 210);
  ctx.fillRect(48, 488, 224, 10);
  // Door with glass panel + knob.
  ctx.fillStyle = accent;
  ctx.fillRect(308, 378, 106, 238);
  ctx.fillStyle = '#bfe9ff';
  ctx.fillRect(326, 398, 70, 108);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(326, 526, 70, 10);
  ctx.beginPath();
  ctx.arc(398, 512, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd91a';
  ctx.fill();
  // Plinth.
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 616, 448, 24);
  return toTexture(canvas);
}

/** Low-poly shop building flanking the street (v3): body + facade + awning. */
const ShopBuilding: React.FC<{
  x: number;
  z: number;
  w: number;
  h: number;
  ry: number;
  name: string;
  body: string;
  accent: string;
  signSide?: number;
}> = ({x, z, w, h, ry, name, body, accent, signSide = 0}) => {
  const facade = useMemo(
    () =>
      cachedTexture(`shop-${name}`, () =>
        createShopfrontTexture(name, body, accent, signSide),
      ),
    [name, body, accent, signSide],
  );
  return (
    <group position={[x, 0, z]} rotation={[0, ry, 0]}>
      <B p={[0, h / 2, 0]} s={[w, h, 1.7]} c={body} />
      <B p={[0, h + 0.09, 0]} s={[w + 0.24, 0.18, 1.92]} c="#f4f6f8" />
      <P p={[0, h / 2, 0.86]} s={[w, h]} c="#ffffff" map={facade} />
      {/* Slanted awning lip over the painted shopfront */}
      <B
        p={[0, h * 0.47, 1.02]}
        s={[w * 0.92, 0.07, 0.5]}
        c={accent}
        r={[0.42, 0, 0]}
        noShadow
      />
    </group>
  );
};

/** Flat trapezoid quad on the ground (receding gali road / sidewalks). */
const GroundQuad: React.FC<{
  pts: [number, number][];
  c: string;
  y?: number;
}> = ({pts, c, y = 0.02}) => {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const verts = new Float32Array([
      pts[0][0], y, pts[0][1],
      pts[1][0], y, pts[1][1],
      pts[2][0], y, pts[2][1],
      pts[0][0], y, pts[0][1],
      pts[2][0], y, pts[2][1],
      pts[3][0], y, pts[3][1],
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(pts), y]);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial color={c} side={THREE.DoubleSide} />
    </mesh>
  );
};

/** Warm string-light swag across the gali (v4): sagging wire segments +
 *  glowing bulbs (basic materials, no new lights). Deterministic. */
const StringLights: React.FC<{z: number; y: number; half: number; frame: number}> = ({
  z,
  y,
  half,
  frame,
}) => {
  const bulbs = 9;
  const pts = Array.from({length: bulbs}, (_, i) => {
    const t = i / (bulbs - 1);
    const x = -half + t * half * 2;
    const sag = Math.sin(t * Math.PI) * 0.42;
    return {x, y: y - sag};
  });
  const colors = ['#ffd91a', '#ffb347', '#ff8fab', '#7ce7ff'];
  return (
    <group>
      {pts.slice(0, -1).map((pt, i) => {
        const next = pts[i + 1];
        const dx = next.x - pt.x;
        const dy = next.y - pt.y;
        const len = Math.hypot(dx, dy);
        return (
          <mesh
            key={`wire-${i}`}
            position={[(pt.x + next.x) / 2, (pt.y + next.y) / 2 + 0.09, z]}
            rotation={[0, 0, Math.atan2(dy, dx)]}
          >
            <boxGeometry args={[len, 0.022, 0.022]} />
            <meshBasicMaterial color="#2b2f36" />
          </mesh>
        );
      })}
      {pts.map((pt, i) => {
        const lit = (i + Math.floor(frame / 16)) % 3 !== 0;
        const c = colors[i % colors.length];
        return (
          <group key={`bulb-${i}`} position={[pt.x, pt.y, z]}>
            <mesh position={[0, 0.05, 0]}>
              <boxGeometry args={[0.035, 0.09, 0.035]} />
              <meshBasicMaterial color="#2b2f36" />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.075, 8, 6]} />
              <meshBasicMaterial color={lit ? c : '#8a8f98'} />
            </mesh>
            {lit ? <Glow p={[0, 0, 0.04]} radius={0.34} c={c} opacity={0.3} /> : null}
          </group>
        );
      })}
    </group>
  );
};

const Street: React.FC<{frame: number}> = ({frame}) => {
  const grass = useGroundTexture('grass', 10, 6);
  const pavement = useGroundTexture('pavement', 11, 4); // v5 smaller slabs
  return (
    <group>
      <Sky top="#075fc0" bottom="#63b8f7" />
      {/* Distant hills + pyramid mountain + tiny houses (layer 3) */}
      <Sph p={[-8.5, -0.6, -13]} radius={4.6} c="#7ed957" scale={[1.5, 0.55, 0.7]} />
      <Sph p={[8.8, -0.8, -13.5]} radius={5.2} c="#63c74d" scale={[1.5, 0.5, 0.7]} />
      <mesh position={[4.8, 2.1, -13.8]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[2.9, 4.4, 4]} />
        <meshBasicMaterial color="#a8b8d8" />
      </mesh>
      <mesh position={[4.8, 3.85, -13.8]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[0.95, 1.5, 4]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <House x={-6.4} z={-10.5} s={0.62} body="#fff6e8" roof="#e63b4e" />
      <House x={-2.2} z={-11.2} s={0.55} body="#ffffff" roof="#1b5bd7" />
      <House x={8.6} z={-10.8} s={0.6} body="#fff0f6" roof="#e63b4e" />
      <Cloud x={3.4} y={5.6} z={-11} frame={frame} />
      <Cloud x={-1.4} y={6.4} z={-12} s={0.85} frame={frame + 300} />
      <Cloud x={7.6} y={6.1} z={-11.5} s={0.7} frame={frame + 600} />
      {/* Ground (v3 street): slab pavement foreground, asphalt road with
          crosswalk behind the characters, then a gali receding between
          shop buildings on BOTH sides to the clock tower. */}
      <P p={[0, -0.02, -6]} s={[36, 14]} c="#ffffff" map={grass} r={[-Math.PI / 2, 0, 0]} />
      <B p={[0, 0.05, 1.15]} s={[24, 0.1, 5.9]} c="#c9d2de" map={pavement} />
      <B p={[0, 0.07, -1.85]} s={[24, 0.14, 0.22]} c="#77859a" />
      <P p={[0, 0.015, -2.95]} s={[30, 2.0]} c="#33383f" r={[-Math.PI / 2, 0, 0]} />
      {[-8, -5.5, 4.5, 7].map((x) => (
        <B key={`dash-${x}`} p={[x, 0.035, -2.95]} s={[1.6, 0.02, 0.14]} c="#f2c531" noShadow />
      ))}
      {/* Crosswalk stripes across the road, centre frame */}
      {[-1.7, -0.85, 0, 0.85, 1.7].map((x) => (
        <B key={`cross-${x}`} p={[x, 0.032, -2.95]} s={[0.48, 0.02, 1.72]} c="#eef2f6" noShadow />
      ))}
      <B p={[0, 0.03, -2.02]} s={[30, 0.025, 0.1]} c="#e8ecef" noShadow />
      <B p={[0, 0.03, -3.88]} s={[30, 0.025, 0.1]} c="#e8ecef" noShadow />
      {/* Receding gali: asphalt trapezoid + flanking sidewalks + dashes,
          vanishing toward the clock tower (depth layer). */}
      <GroundQuad pts={[[-1.95, -3.95], [2.05, -3.95], [1.35, -10.4], [-0.75, -10.4]]} c="#3a4048" y={0.018} />
      <GroundQuad pts={[[-2.85, -3.95], [-1.95, -3.95], [-0.75, -10.4], [-1.45, -10.4]]} c="#8d9aab" y={0.022} />
      <GroundQuad pts={[[2.05, -3.95], [2.95, -3.95], [2.05, -10.4], [1.35, -10.4]]} c="#8d9aab" y={0.022} />
      {[-5.1, -6.6, -8.1, -9.5].map((z, i) => (
        <B
          key={`gali-dash-${z}`}
          p={[0.3, 0.035, z]}
          s={[0.15 - i * 0.02, 0.02, 0.72 - i * 0.1]}
          c="#f2c531"
          noShadow
        />
      ))}
      {/* Backdrop: clock tower at the end of the gali, brick school
          peeking over the left shops. */}
      <ClockTower x={0.35} z={-11.0} />
      <BrickSchool x={-6.6} z={-8.9} ry={0.14} />
      {/* Shop buildings both sides, varied heights/colors, signs facing
          camera and angled slightly toward the street centre. */}
      <ShopBuilding x={-2.6} z={-5.6} w={2.3} h={3.45} ry={0.13} name="DINER" body="#f6e3c8" accent="#c81e1e" signSide={1} />
      <ShopBuilding x={2.7} z={-5.6} w={2.3} h={3.75} ry={-0.13} name="CAFE" body="#dceef7" accent="#1b7f8c" signSide={-1} />
      <ShopBuilding x={-4.9} z={-6.8} w={2.7} h={4.35} ry={0.18} name="BOOKS" body="#e8ddf2" accent="#5b3a9e" signSide={1} />
      <ShopBuilding x={5.0} z={-6.8} w={2.7} h={4.55} ry={-0.18} name="TOYS" body="#fde8ee" accent="#d7266e" signSide={-1} />
      <ShopBuilding x={-1.85} z={-8.6} w={1.7} h={3.05} ry={0.1} name="MART" body="#e2f2df" accent="#2e7d3a" signSide={1} />
      <ShopBuilding x={2.35} z={-8.6} w={1.7} h={3.3} ry={-0.1} name="NEWS" body="#fff3d6" accent="#e07b1f" signSide={-1} />
      {/* Side houses for foreground depth (layer 1, frame edges) */}
      <House x={-7.4} z={-2.6} body="#fff0f6" roof="#d7261e" ry={0.55} s={1.05} />
      <House x={7.5} z={-2.8} body="#eef6ff" roof="#c81e1e" ry={-0.55} s={1.05} />
      <Tree x={-4.35} z={-3.55} s={0.85} frame={frame} />
      <Tree x={4.45} z={-3.65} s={0.85} leaf="#2f9e57" frame={frame + 90} />
      {/* v4: lollipop trees flanking the gali + warm string lights */}
      <Tree x={-3.35} z={-4.95} s={0.68} leaf="#46c25e" frame={frame + 40} />
      <Tree x={3.45} z={-5.05} s={0.68} frame={frame + 130} />
      <StringLights z={-4.55} y={3.85} half={2.9} frame={frame} />
      <StringLights z={-6.35} y={4.15} half={3.4} frame={frame + 24} />
      <LampPost x={3.1} z={-1.55} frame={frame} />
      <LampPost x={-3.2} z={-1.55} frame={frame} />
      <TrashBin x={2.35} z={-1.35} />
      <TrashBin x={-2.5} z={-1.3} />
      {[-1.85, 2.15].map((x) => (
        <Sph key={`bush-${x}`} p={[x, 0.3, -4.15]} radius={0.46} c="#2e7d3a" scale={[1.45, 0.65, 0.85]} />
      ))}
      {/* Foreground corner bushes (depth layer 0, out of center) */}
      <Sph p={[-3.5, 0.3, 1.9]} radius={0.62} c="#2f9e57" scale={[1.4, 0.7, 0.9]} />
      <Sph p={[3.6, 0.3, 2.0]} radius={0.58} c="#35b84a" scale={[1.4, 0.7, 0.9]} />
    </group>
  );
};

/** Indoor shell: back + left wall, baseboards, textured floor. */
const RoomShell: React.FC<{
  wall: string;
  wallTop?: string;
  floorKind: 'wood' | 'tile' | 'concrete';
  floorTint?: string;
}> = ({wall, wallTop, floorKind, floorTint = '#ffffff'}) => {
  const floor = useGroundTexture(floorKind, 5, 4);
  const wallTex = useMemo(
    () =>
      cachedTexture(`wall-${wallTop ?? wall}-${wall}`, () =>
        createWallTexture(wallTop ?? wall, wall),
      ),
    [wall, wallTop],
  );
  return (
    <group>
      <P p={[0, 3.1, -3.45]} s={[20, 7.5]} c="#ffffff" map={wallTex} />
      <P p={[-4.9, 3.1, -0.4]} s={[7.5, 7.5]} c="#ffffff" map={wallTex} r={[0, Math.PI / 2.6, 0]} />
      <P p={[0, 0, -0.3]} s={[20, 11]} c={floorTint} map={floor} r={[-Math.PI / 2, 0, 0]} />
      <B p={[0, 0.14, -3.38]} s={[20, 0.28, 0.08]} c="#ffffff" noShadow />
      <B p={[0, 5.55, -3.4]} s={[20, 0.3, 0.1]} c="#ffffff" noShadow />
    </group>
  );
};

const Bedroom: React.FC<{frame: number}> = ({frame}) => {
  const poster = useMemo(
    () => cachedTexture('sign-poster-huss', () => createSignTexture('HUSS\n★', '#1b5bd7', '#ffd91a', 384, 512)),
    [],
  );
  return (
    <group>
      <RoomShell wall="#ffe0ec" wallTop="#ff9ec4" floorKind="wood" floorTint="#f0c9a0" />
      <StringLights z={-3.15} y={4.72} half={3.7} frame={frame} />
      <mesh position={[0, 0.02, 0.35]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.75, 20]} />
        <meshBasicMaterial color="#ff8fab" />
      </mesh>
      <mesh position={[0, 0.035, 0.35]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.28, 1.48, 20]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {/* Bed with depth, left */}
      <group position={[-3.05, 0, -2.35]} rotation={[0, 0.16, 0]}>
        <B p={[0, 0.32, 0]} s={[2.4, 0.5, 1.35]} c="#8a5a33" />
        <B p={[0, 0.68, 0]} s={[2.3, 0.28, 1.25]} c="#ffffff" />
        <B p={[0.38, 0.79, 0]} s={[1.5, 0.2, 1.28]} c="#1b5bd7" />
        <B p={[0.38, 0.9, 0]} s={[1.5, 0.05, 0.3]} c="#ffd91a" noShadow />
        <B p={[-0.85, 0.9, 0]} s={[0.58, 0.22, 0.85]} c="#fff3f8" />
        <B p={[-1.22, 0.9, 0]} s={[0.16, 1.65, 1.35]} c="#7a4a26" />
        <B p={[1.22, 0.55, 0]} s={[0.14, 0.95, 1.35]} c="#7a4a26" />
      </group>
      {/* Wardrobe, right */}
      <group position={[3.3, 0, -2.9]}>
        <B p={[0, 1.6, 0]} s={[1.6, 3.2, 0.75]} c="#a9743f" />
        <B p={[-0.4, 1.6, 0.39]} s={[0.7, 2.95, 0.05]} c="#bd8449" />
        <B p={[0.4, 1.6, 0.39]} s={[0.7, 2.95, 0.05]} c="#bd8449" />
        <B p={[0, 3.28, 0]} s={[1.75, 0.16, 0.85]} c="#8a5a33" />
        <Sph p={[-0.11, 1.6, 0.46]} radius={0.06} c="#ffd91a" e="#c9a100" ei={0.5} />
        <Sph p={[0.11, 1.6, 0.46]} radius={0.06} c="#ffd91a" e="#c9a100" ei={0.5} />
      </group>
      <WindowFrame x={1.0} y={3.3} z={-3.36} w={1.8} h={2.0} />
      <B p={[0.02, 3.3, -3.24]} s={[0.36, 2.25, 0.09]} c="#ff5d8f" />
      <B p={[1.98, 3.3, -3.24]} s={[0.36, 2.25, 0.09]} c="#ff5d8f" />
      {/* Sun shaft from window */}
      <P p={[0.55, 1.7, -2.2]} s={[1.9, 3.6]} c="#fff3b0" opacity={0.13} r={[0.5, 0.15, 0.25]} />
      <P p={[-2.8, 3.45, -3.36]} s={[1.2, 1.6]} c="#ffffff" map={poster} />
      <group position={[-1.35, 0, -2.8]}>
        <B p={[0, 0.42, 0]} s={[0.74, 0.84, 0.64]} c="#bd8449" />
        <B p={[0, 0.62, 0.34]} s={[0.5, 0.07, 0.04]} c="#8a5a33" noShadow />
        <Cyl p={[0, 1.06, 0]} args={[0.05, 0.07, 0.45, 7]} c="#333333" />
        <mesh position={[0, 1.44, 0]}>
          <coneGeometry args={[0.32, 0.4, 12, 1, true]} />
          <meshBasicMaterial color="#ffd91a" side={THREE.DoubleSide} />
        </mesh>
        <Glow p={[0, 1.4, 0.2]} radius={0.5} opacity={0.2} />
      </group>
      {/* Desk + chair right-mid, toy blocks foreground */}
      <group position={[2.35, 0, -1.65]} rotation={[0, -0.2, 0]}>
        <B p={[0, 0.82, 0]} s={[1.35, 0.09, 0.72]} c="#d9a066" />
        {[-0.58, 0.58].map((lx) => (
          <B key={`deskleg-${lx}`} p={[lx, 0.4, 0]} s={[0.1, 0.8, 0.6]} c="#b9c6cc" />
        ))}
        <B p={[-0.25, 0.92, 0]} s={[0.55, 0.08, 0.4]} c="#e63b4e" r={[0, 0.3, 0]} />
        <Cyl p={[0.42, 0.98, -0.1]} args={[0.09, 0.11, 0.24, 10]} c="#3ec6e0" />
      </group>
      <B p={[2.5, 0.19, 0.9]} s={[0.38, 0.38, 0.38]} c="#e63b4e" r={[0, 0.4, 0]} />
      <B p={[2.92, 0.19, 1.05]} s={[0.38, 0.38, 0.38]} c="#1b5bd7" r={[0, -0.3, 0]} />
      <Sph p={[-2.55, 0.26, 1.0]} radius={0.26} c="#ffd91a" />
      <Sph p={[-2.55, 0.26, 1.0]} radius={0.27} c="#e63b4e" scale={[1, 0.35, 1]} />
    </group>
  );
};

const Kitchen: React.FC<{frame: number}> = ({frame}) => (
  <group>
    <RoomShell wall="#ffe9bd" wallTop="#ffc46b" floorKind="tile" floorTint="#f2d8a8" />
    <StringLights z={-3.15} y={4.72} half={3.7} frame={frame + 30} />
    {/* Saturated teal backsplash behind the counter (v5) */}
    <P p={[-1.7, 1.92, -3.42]} s={[5.3, 1.15]} c="#2a9db8" />
    {[1.62, 1.92, 2.22].map((y) => (
      <B key={`splash-${y}`} p={[-1.7, y, -3.4]} s={[5.3, 0.035, 0.02]} c="#bfeef5" noShadow />
    ))}
    <group position={[-1.7, 0, -2.9]}>
      <B p={[0, 0.57, 0]} s={[4.9, 1.14, 0.9]} c="#5fbfae" />
      <B p={[0, 1.2, 0]} s={[5.05, 0.12, 1.0]} c="#ffffff" />
      {[-1.85, -0.62, 0.62].map((x) => (
        <group key={`cab-${x}`}>
          <B p={[x, 0.57, 0.47]} s={[1.02, 0.9, 0.05]} c="#4da894" />
          <Sph p={[x + 0.36, 0.57, 0.53]} radius={0.045} c="#ffd91a" />
        </group>
      ))}
      <B p={[1.85, 1.29, 0]} s={[1.0, 0.05, 0.85]} c="#2f3a45" />
      <Cyl p={[1.6, 1.33, -0.19]} args={[0.18, 0.18, 0.03, 14]} c="#111111" />
      <Cyl p={[2.1, 1.33, 0.19]} args={[0.14, 0.14, 0.03, 14]} c="#111111" />
      <Cyl p={[1.6, 1.52, -0.19]} args={[0.24, 0.27, 0.34, 12]} c="#c9ced6" />
      <Cyl p={[-1.95, 1.46, 0]} args={[0.18, 0.22, 0.4, 12]} c="#e63b4e" />
      <Cyl p={[-0.6, 1.35, 0.12]} args={[0.36, 0.21, 0.17, 12]} c="#e63b4e" />
      <Sph p={[-0.74, 1.52, 0.12]} radius={0.12} c="#ff8a3d" />
      <Sph p={[-0.45, 1.52, 0.18]} radius={0.12} c="#7ed957" />
      <Sph p={[-0.6, 1.63, 0.06]} radius={0.12} c="#ffd91a" />
      <B p={[-1.7, 3.5, -0.18]} s={[1.8, 1.1, 0.58]} c="#5fbfae" />
      <B p={[1.95, 3.5, -0.18]} s={[1.4, 1.1, 0.58]} c="#5fbfae" />
      <B p={[-1.7, 2.92, -0.05]} s={[1.8, 0.07, 0.5]} c="#fff3b0" e="#ffca3a" ei={0.8} noShadow />
    </group>
    <WindowFrame x={-1.65} y={3.35} z={-3.36} w={1.7} h={1.6} />
    <P p={[-1.15, 1.8, -2.3]} s={[2.0, 3.4]} c="#fff3b0" opacity={0.11} r={[0.5, -0.12, 0.22]} />
    {/* Fridge */}
    <group position={[3.25, 0, -2.85]}>
      <B p={[0, 1.5, 0]} s={[1.25, 3.0, 0.92]} c="#f2f5f7" />
      <B p={[0, 2.12, 0.48]} s={[1.25, 0.05, 0.03]} c="#c9ced6" noShadow />
      <B p={[-0.46, 1.78, 0.51]} s={[0.07, 0.62, 0.05]} c="#9aa4ae" />
      <B p={[-0.46, 2.5, 0.51]} s={[0.07, 0.45, 0.05]} c="#9aa4ae" />
      {[
        [-0.27, 2.58, '#e63b4e'],
        [0.16, 2.7, '#ffd91a'],
        [0.35, 2.42, '#1b5bd7'],
        [-0.05, 2.36, '#3fae4a'],
        [0.28, 1.7, '#ff8fab'],
      ].map(([x, y, c], i) => (
        <B key={`magnet-${i}`} p={[x as number, y as number, 0.49]} s={[0.14, 0.14, 0.03]} c={c as string} r={[0, 0, 0.4]} noShadow />
      ))}
      <P p={[0.05, 1.55, 0.48]} s={[0.55, 0.7]} c="#ffffff" />
      <B p={[0.05, 1.72, 0.5]} s={[0.42, 0.06, 0.02]} c="#e63b4e" noShadow />
      <B p={[0.05, 1.55, 0.5]} s={[0.42, 0.06, 0.02]} c="#1b5bd7" noShadow />
      <B p={[0.05, 1.38, 0.5]} s={[0.42, 0.06, 0.02]} c="#3fae4a" noShadow />
    </group>
    {/* Island counter foreground-left with stools */}
    <group position={[-3.15, 0, -0.55]} rotation={[0, 0.14, 0]}>
      <B p={[0, 0.55, 0]} s={[2.0, 1.1, 0.95]} c="#ffffff" />
      <B p={[0, 1.16, 0]} s={[2.2, 0.12, 1.1]} c="#bd8449" />
      <Sph p={[-0.45, 1.34, 0.1]} radius={0.17} c="#ffffff" scale={[1.3, 0.55, 1.3]} />
      <Cyl p={[0.45, 1.36, -0.12]} args={[0.11, 0.13, 0.28, 10]} c="#3ec6e0" />
      <Cupcake x={0.02} y={1.22} z={0.28} s={0.8} />
    </group>
    {[-3.85, -2.5].map((x) => (
      <group key={`stool-${x}`} position={[x, 0, 0.55]}>
        <Cyl p={[0, 0.78, 0]} args={[0.34, 0.34, 0.1, 14]} c="#e63b4e" />
        <Cyl p={[0, 0.38, 0]} args={[0.06, 0.09, 0.76, 8]} c="#2f3a45" />
      </group>
    ))}
    <Cyl p={[0.7, 4.85, -1.5]} args={[0.03, 0.03, 1.2, 6]} c="#333333" />
    <mesh position={[0.7, 4.12, -1.5]}>
      <coneGeometry args={[0.52, 0.54, 12, 1, true]} />
      <meshBasicMaterial color="#ff8a3d" side={THREE.DoubleSide} />
    </mesh>
    <Sph p={[0.7, 3.94, -1.5]} radius={0.15} c="#fff3b0" e="#ffca3a" ei={1.3} />
    <Glow p={[0.7, 3.94, -1.32]} radius={0.62} opacity={0.24} />
    <Clock x={2.25} y={3.9} z={-3.34} />
    <Cupcake x={-3.55} y={1.26} z={-2.75} s={0.95} frosting="#aee7ff" />
    <IceCream x={1.15} y={1.26} z={-2.8} s={0.8} />
  </group>
);

const Desk: React.FC<{x: number; z: number; book: string; ry?: number}> = ({x, z, book, ry = 0}) => (
  <group position={[x, 0, z]} rotation={[0, ry, 0]}>
    <B p={[0, 0.8, 0]} s={[1.1, 0.09, 0.72]} c="#d9a066" />
    <B p={[0, 0.4, 0]} s={[0.94, 0.74, 0.58]} c="#b9c6cc" />
    <B p={[0.16, 0.89, 0.05]} s={[0.44, 0.07, 0.34]} c={book} r={[0, 0.25, 0]} />
    <B p={[-0.32, 0.88, -0.08]} s={[0.3, 0.05, 0.4]} c="#ffffff" r={[0, -0.15, 0]} />
    {/* Chair behind */}
    <B p={[0, 0.52, 0.62]} s={[0.62, 0.08, 0.55]} c="#3ec6e0" />
    <B p={[0, 0.98, 0.88]} s={[0.62, 0.72, 0.08]} c="#3ec6e0" />
  </group>
);

const Classroom: React.FC<{frame: number}> = ({frame}) => {
  const board = useMemo(() => cachedTexture('blackboard', createBlackboardTexture), []);
  return (
    <group>
      <RoomShell wall="#dff2ff" wallTop="#7fc4f5" floorKind="wood" floorTint="#e8c9a0" />
      <StringLights z={-3.1} y={4.18} half={2.9} frame={frame + 60} />
      <B p={[0, 2.62, -3.36]} s={[5.4, 2.5, 0.12]} c="#8a5a33" />
      <P p={[0, 2.62, -3.28]} s={[5.05, 2.18]} c="#ffffff" map={board} />
      <B p={[0, 1.32, -3.22]} s={[5.4, 0.09, 0.24]} c="#a9743f" />
      {['#e63b4e', '#ff8a3d', '#ffd91a', '#3fae4a', '#1b5bd7', '#7b3fd4', '#ff5d8f'].map(
        (c, i) => (
          <mesh
            key={`flag-${i}`}
            position={[-3 + i, 4.62 - Math.sin((i / 6) * Math.PI) * 0.2, -3.3]}
            rotation={[Math.PI, 0, 0]}
          >
            <coneGeometry args={[0.32, 0.58, 3]} />
            <meshBasicMaterial color={c} />
          </mesh>
        ),
      )}
      <Clock x={3.85} y={4.0} z={-3.34} />
      <WindowFrame x={-4.05} y={3.05} z={-3.36} w={1.35} h={2.0} />
      <WindowFrame x={4.05} y={3.35} z={-3.36} w={1.15} h={1.7} />
      <P p={[-3.3, 1.8, -2.2]} s={[1.8, 3.4]} c="#fff3b0" opacity={0.1} r={[0.5, 0.3, 0.2]} />
      {/* Teacher desk */}
      <group position={[2.75, 0, -2.4]} rotation={[0, -0.14, 0]}>
        <B p={[0, 0.46, 0]} s={[1.8, 0.92, 0.85]} c="#8a5a33" />
        <B p={[0, 0.97, 0]} s={[1.95, 0.1, 0.98]} c="#a9743f" />
        <Sph p={[-0.58, 1.16, 0.1]} radius={0.14} c="#e63b4e" />
        <Cyl p={[-0.58, 1.32, 0.1]} args={[0.02, 0.03, 0.12, 6]} c="#5d3d1e" />
        <B p={[0.48, 1.08, 0]} s={[0.54, 0.1, 0.38]} c="#1b5bd7" r={[0, -0.2, 0]} />
        <B p={[0.48, 1.17, 0]} s={[0.48, 0.08, 0.34]} c="#e63b4e" r={[0, 0.12, 0]} />
      </group>
      <group position={[-3.7, 0, -2.35]}>
        <Cyl p={[0, 0.58, 0]} args={[0.07, 0.17, 1.16, 8]} c="#8a5a33" />
        <Sph p={[0, 1.58, 0]} radius={0.44} c="#3ec6e0" />
        <Sph p={[-0.15, 1.7, 0.36]} radius={0.17} c="#3fae4a" scale={[1.2, 0.8, 0.4]} />
        <Sph p={[0.2, 1.42, 0.34]} radius={0.13} c="#7ed957" scale={[1.1, 0.8, 0.4]} />
      </group>
      {/* Bookshelf right wall */}
      <group position={[4.45, 0, -2.2]} rotation={[0, -0.5, 0]}>
        <B p={[0, 1.25, 0]} s={[1.15, 2.5, 0.42]} c="#a9743f" />
        {[0.55, 1.25, 1.95].map((sy) => (
          <group key={`shelf-${sy}`}>
            <B p={[0, sy, 0.24]} s={[1.02, 0.07, 0.34]} c="#8a5a33" />
            {['#e63b4e', '#ffd91a', '#1b5bd7', '#3fae4a', '#c77dff'].map((bc, i) => (
              <B key={`book-${sy}-${i}`} p={[-0.38 + i * 0.19, sy + 0.26, 0.24]} s={[0.15, 0.44, 0.26]} c={bc} />
            ))}
          </group>
        ))}
      </group>
      <Desk x={-3.0} z={-1.25} book="#e63b4e" ry={0.12} />
      <Desk x={3.05} z={-1.15} book="#ffd91a" ry={-0.12} />
      <Desk x={-3.55} z={0.45} book="#1b5bd7" ry={0.22} />
      <Desk x={3.6} z={0.55} book="#3fae4a" ry={-0.22} />
      {/* Chalk sticks on the board tray */}
      {[-1.6, -1.35, 1.5].map((x, i) => (
        <B key={`chalk-${x}`} p={[x, 1.4, -3.2]} s={[0.22, 0.045, 0.045]} c={i === 2 ? '#ffd91a' : '#ffffff'} r={[0, 0.4, 0]} noShadow />
      ))}
      {/* Rug */}
      <mesh position={[0, 0.02, 0.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.9, 20]} />
        <meshBasicMaterial color="#35b84a" />
      </mesh>
      <mesh position={[0, 0.035, 0.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.35, 1.58, 20]} />
        <meshBasicMaterial color="#fff3b0" />
      </mesh>
    </group>
  );
};

const Basketball: React.FC<{frame: number}> = ({frame}) => {
  const court = useGroundTexture('court', 6, 4);
  const windows = useMemo(() => cachedTexture('city-windows', createCityWindowsTexture), []);
  const bulbPhase = Math.floor(frame / 12) % 2;
  return (
    <group>
      <Sky top="#2b4a8f" bottom="#b18fd8" />
      {[
        [-6.5, 7.2],
        [-3.8, 8.0],
        [-0.6, 7.5],
        [2.8, 8.2],
        [5.9, 7.4],
        [8.2, 8.4],
      ].map(([x, y], i) => (
        <Sph key={`star-${i}`} p={[x, y, -13]} radius={0.09} c="#ffffff" flat />
      ))}
      <Sph p={[-5.4, 6.3, -12.5]} radius={0.62} c="#fff6d8" flat />
      <Glow p={[-5.4, 6.3, -12.3]} radius={1.35} c="#fff3b0" opacity={0.2} />
      {/* Skyline towers with lit windows (layer 3) */}
      {[
        [-7.2, 5.6, '#4a639e'],
        [-4.2, 7.4, '#3d5790'],
        [-0.8, 6.2, '#4a639e'],
        [2.8, 8.0, '#35507f'],
        [6.2, 6.6, '#4a639e'],
        [9.0, 5.2, '#3d5790'],
      ].map(([x, h, c], i) => (
        <B key={`tower-${i}`} p={[x as number, (h as number) / 2 - 0.4, -9.5]} s={[2.5, h as number, 0.9]} c={c as string} map={windows} noShadow />
      ))}
      {/* Court */}
      <P p={[0, 0, -0.4]} s={[24, 15]} c="#ffe0b8" map={court} r={[-Math.PI / 2, 0, 0]} />
      <mesh position={[0, 0.02, -0.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.4, 1.58, 20]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <B p={[0, 0.02, -0.5]} s={[16, 0.02, 0.15]} c="#ffffff" noShadow />
      <B p={[0, 0.02, 2.9]} s={[16, 0.02, 0.17]} c="#ffd91a" noShadow />
      <mesh position={[2.5, 0.02, -1.9]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.05, 1.2, 20]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {/* Hoop right, closer + bigger */}
      <group position={[3.15, 0, -2.55]}>
        <Cyl p={[0, 2.0, 0]} args={[0.1, 0.13, 4.0, 8]} c="#2f3a45" />
        <B p={[0, 0.3, 0.25]} s={[0.85, 0.6, 1.0]} c="#2f3a45" />
        <B p={[-0.48, 3.92, 0]} s={[1.0, 0.11, 0.11]} c="#2f3a45" />
        <B p={[-1.0, 3.58, 0]} s={[0.09, 1.15, 1.65]} c="#ffffff" />
        <B p={[-1.06, 3.44, 0]} s={[0.04, 0.6, 0.78]} c="#ff8a3d" noShadow />
        <mesh position={[-1.45, 3.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.32, 0.038, 6, 16]} />
          <meshBasicMaterial color="#ff6b1a" />
        </mesh>
        <mesh position={[-1.45, 2.9, 0]}>
          <coneGeometry args={[0.3, 0.52, 8, 3, true]} />
          <meshBasicMaterial color="#ffffff" wireframe transparent opacity={0.8} />
        </mesh>
      </group>
      <group position={[-2.65, 0.36, -0.9]}>
        <Sph p={[0, 0, 0]} radius={0.36} c="#ff8a3d" />
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.36, 0.022, 5, 16]} />
          <meshBasicMaterial color="#7a3a10" />
        </mesh>
        <mesh>
          <torusGeometry args={[0.36, 0.022, 5, 16]} />
          <meshBasicMaterial color="#7a3a10" />
        </mesh>
      </group>
      {/* Bleachers left */}
      <group position={[-4.7, 0, -3.4]} rotation={[0, 0.35, 0]}>
        {[0, 1, 2].map((row) => (
          <B key={`bleach-${row}`} p={[0, 0.45 + row * 0.52, -row * 0.55]} s={[3.4, 0.16, 0.62]} c={row % 2 ? '#3ec6e0' : '#1b5bd7'} />
        ))}
        {[-1.4, 0, 1.4].map((lx) => (
          <B key={`bleachleg-${lx}`} p={[lx, 0.5, -0.5]} s={[0.14, 1.5, 0.14]} c="#2f3a45" />
        ))}
      </group>
      {/* Fence with grid */}
      {[-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map((x) => (
        <Cyl key={`post-${x}`} p={[x, 1.6, -5.1]} args={[0.05, 0.05, 3.2, 6]} c="#8fa3b5" />
      ))}
      <B p={[0, 3.2, -5.1]} s={[15.5, 0.07, 0.07]} c="#8fa3b5" />
      <B p={[0, 1.6, -5.1]} s={[15.5, 0.05, 0.05]} c="#8fa3b5" noShadow />
      {Array.from({length: 11}, (_, i) => (
        <B key={`fencebar-${i}`} p={[-7.5 + i * 1.5, 1.6, -5.12]} s={[0.025, 3.2, 0.025]} c="#aebfcf" noShadow />
      ))}
      {/* String lights with glow, two swags */}
      {[0, 1].map((swag) =>
        Array.from({length: 7}, (_, i) => {
          const x = -5.6 + swag * 5.6 + i * 0.93;
          const y = 4.9 - Math.sin((i / 6) * Math.PI) * 0.6;
          const lit = (i + swag + bulbPhase) % 2 === 0;
          return (
            <group key={`bulb-${swag}-${i}`}>
              <Sph p={[x, y, -4.2]} radius={0.12} c={lit ? '#ffd91a' : '#ff8a3d'} e="#ffca3a" ei={lit ? 1.6 : 0.7} />
              {lit ? <Glow p={[x, y, -4.05]} radius={0.58} opacity={0.38} /> : null}
            </group>
          );
        }),
      )}
      <group position={[-3.45, 0, -3.3]}>
        <B p={[0, 0.55, 0]} s={[2.0, 0.1, 0.52]} c="#8a5a33" />
        <B p={[0, 1.02, -0.27]} s={[2.0, 0.55, 0.09]} c="#8a5a33" />
        <B p={[-0.8, 0.26, 0]} s={[0.12, 0.52, 0.46]} c="#5d3d1e" />
        <B p={[0.8, 0.26, 0]} s={[0.12, 0.52, 0.46]} c="#5d3d1e" />
      </group>
      <LampPost x={4.6} z={-1.4} lit frame={frame} />
    </group>
  );
};

const Park: React.FC<{frame: number}> = ({frame}) => {
  const grass = useGroundTexture('grass', 10, 6);
  const path = useGroundTexture('sandpath', 1, 5);
  return (
    <group>
      <Sky top="#075fc0" bottom="#63b8f7" />
      <Sph p={[-8.8, -0.7, -13]} radius={4.8} c="#7ed957" scale={[1.5, 0.55, 0.7]} />
      <Sph p={[9.0, -0.9, -13.5]} radius={5.4} c="#63c74d" scale={[1.5, 0.5, 0.7]} />
      <mesh position={[-5.2, 2.0, -13.6]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[2.7, 4.1, 4]} />
        <meshBasicMaterial color="#a8b8d8" />
      </mesh>
      <SmilingSun x={5.8} y={5.9} z={-12} frame={frame} />
      <Cloud x={-3.6} y={5.9} z={-11} frame={frame} />
      <Cloud x={1.2} y={6.6} z={-12} s={0.85} frame={frame + 400} />
      <P p={[0, -0.02, -3.5]} s={[36, 20]} c="#ffffff" map={grass} r={[-Math.PI / 2, 0, 0]} />
      {/* Receding path */}
      <mesh position={[0, 0.015, -1.2]} rotation={[-Math.PI / 2, 0, 0.06]}>
        <planeGeometry args={[2.6, 13]} />
        <meshBasicMaterial color="#ffffff" map={path} />
      </mesh>
      {/* Warm string lights between the park trees (v5) */}
      <StringLights z={-3.7} y={3.95} half={3.4} frame={frame} />
      <StringLights z={-5.9} y={4.45} half={4.1} frame={frame + 24} />
      {[-4.6, -3.2, -1.8, -0.4, 1.0].map((z) => (
        <B key={`pathstone-${z}`} p={[Math.sin(z * 2) * 0.18, 0.03, z]} s={[1.5, 0.025, 0.55]} c="#dcc48e" noShadow />
      ))}
      {/* Layered trees */}
      <Tree x={-4.4} z={-6.4} s={1.45} frame={frame + 20} />
      <Tree x={4.6} z={-6.6} s={1.5} leaf="#2f9e57" frame={frame + 70} />
      <Tree x={0.6} z={-7.6} s={1.65} leaf="#46c25e" frame={frame + 110} />
      <Tree x={-3.7} z={-3.4} s={1.2} frame={frame} />
      <Tree x={3.85} z={-3.5} s={1.15} leaf="#2f9e57" frame={frame + 90} />
      <Tree x={-6.3} z={-1.2} s={1.05} leaf="#46c25e" frame={frame + 50} />
      <Tree x={6.5} z={-1.4} s={1.0} frame={frame + 130} />
      {/* Fountain left */}
      <group position={[-3.3, 0, -1.5]}>
        <Cyl p={[0, 0.34, 0]} args={[1.0, 1.12, 0.68, 16]} c="#b9c6cc" />
        <Cyl p={[0, 0.66, 0]} args={[0.9, 0.9, 0.09, 16]} c="#57c8ff" e="#1b7fb8" ei={0.35} />
        <Cyl p={[0, 1.0, 0]} args={[0.15, 0.22, 0.8, 10]} c="#9fb2bc" />
        <Cyl p={[0, 1.46, 0]} args={[0.52, 0.32, 0.2, 14]} c="#b9c6cc" />
        <mesh position={[0, 1.85, 0]}>
          <coneGeometry args={[0.34, 0.62, 12, 1, true]} />
          <meshBasicMaterial color="#aee7ff" transparent opacity={0.6} side={THREE.DoubleSide} />
        </mesh>
        {Array.from({length: 8}, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          const drop = ((frame * 0.045 + i * 0.37) % 1 + 1) % 1;
          return (
            <Sph
              key={`drop-${i}`}
              p={[Math.cos(a) * (0.3 + drop * 0.55), 1.95 - drop * drop * 1.15, Math.sin(a) * (0.3 + drop * 0.55)]}
              radius={0.05}
              c="#aee7ff"
              flat
            />
          );
        })}
      </group>
      <group position={[3.3, 0, -1.65]} rotation={[0, -0.18, 0]}>
        {/* Slatted bench (v5): seat/back slats + armrests */}
        {[-0.17, 0, 0.17].map((z) => (
          <B key={`bench-seat-${z}`} p={[0, 0.56, z]} s={[2.0, 0.09, 0.14]} c="#b97f45" />
        ))}
        {[0.88, 1.12, 1.36].map((y) => (
          <B key={`bench-back-${y}`} p={[0, y, -0.3]} s={[2.0, 0.16, 0.08]} c="#a9743f" />
        ))}
        {[-0.92, 0.92].map((x) => (
          <B key={`bench-arm-${x}`} p={[x, 0.82, 0]} s={[0.1, 0.08, 0.58]} c="#2f3a45" />
        ))}
        <B p={[-0.8, 0.26, 0]} s={[0.12, 0.52, 0.46]} c="#2f3a45" />
        <B p={[0.8, 0.26, 0]} s={[0.12, 0.52, 0.46]} c="#2f3a45" />
      </group>
      <LampPost x={2.35} z={-2.6} frame={frame} />
      <LampPost x={-2.45} z={-3.0} frame={frame} />
      <Balloon x={-2.05} y={2.0} z={-2.85} c="#c77dff" frame={frame} phase={1.1} />
      <Balloon x={2.75} y={2.2} z={-2.45} c="#ff8fab" frame={frame} phase={3.3} />
      <IceCream x={3.0} y={0.62} z={-1.45} s={0.85} />
      {[-2.0, 2.1].map((x) => (
        <Sph key={`bush-${x}`} p={[x, 0.34, -3.8]} radius={0.58} c="#2f9e57" scale={[1.5, 0.62, 0.85]} />
      ))}
      {[
        [-2.4, -0.6, '#ff5d8f'],
        [-1.7, -2.5, '#ffd91a'],
        [1.9, -2.3, '#ff8a3d'],
        [2.6, -0.5, '#c77dff'],
        [-4.4, -0.2, '#ffd91a'],
        [4.5, -0.3, '#ff5d8f'],
        [-1.0, -3.4, '#ffffff'],
        [1.2, -3.5, '#ff5d8f'],
        [-3.1, 1.1, '#c77dff'],
        [3.2, 1.2, '#ffd91a'],
      ].map(([x, z, c], i) => (
        <group key={`flower-${i}`} position={[x as number, 0, z as number]}>
          <Cyl p={[0, 0.16, 0]} args={[0.03, 0.03, 0.32, 5]} c="#2f9e57" />
          <Sph p={[0, 0.42, 0]} radius={0.18} c={c as string} />
          <Sph p={[0, 0.46, 0.13]} radius={0.08} c="#fff3b0" />
        </group>
      ))}
      {/* Foreground bushes */}
      <Sph p={[-3.6, 0.3, 1.9]} radius={0.64} c="#2f9e57" scale={[1.4, 0.7, 0.9]} />
      <Sph p={[3.7, 0.3, 2.0]} radius={0.6} c="#35b84a" scale={[1.4, 0.7, 0.9]} />
    </group>
  );
};

const Rooftop: React.FC<{frame: number}> = ({frame}) => {
  const windows = useMemo(() => cachedTexture('city-windows', createCityWindowsTexture), []);
  const roof = useGroundTexture('concrete', 9, 6);
  const layers: Array<{z: number; tint: string; towers: Array<[number, number]>}> = [
    {z: -12.5, tint: '#7b6fd0', towers: [[-8.5, 6.5], [-5, 8.5], [-1.5, 7], [2.5, 9], [6, 7.5], [9.5, 6]]},
    {z: -9.5, tint: '#5d7fd6', towers: [[-7, 5.2], [-3.4, 7], [0.4, 5.8], [4.2, 7.6], [7.8, 5.6]]},
    {z: -7, tint: '#d67ba8', towers: [[-6.4, 4.2], [6.6, 4.6]]},
  ];
  return (
    <group>
      <Sky top="#4a369e" bottom="#ff9e5e" />
      <Sph p={[0, 3.1, -13.5]} radius={1.5} c="#ffdf6b" flat />
      <Glow p={[0, 3.1, -13.2]} radius={2.6} c="#ffb37a" opacity={0.3} />
      <Cloud x={-4.5} y={6.2} z={-12} s={0.9} frame={frame} />
      <Cloud x={4.8} y={6.8} z={-12.5} s={0.75} frame={frame + 500} />
      {layers.map((layer, li) =>
        layer.towers.map(([x, h], i) => (
          <B
            key={`city-${li}-${i}`}
            p={[x, h / 2 - 0.8, layer.z]}
            s={[2.5, h, 0.9]}
            c={layer.tint}
            map={windows}
            noShadow
          />
        )),
      )}
      <P p={[0, 0, -0.4]} s={[22, 13]} c="#8f99ad" map={roof} r={[-Math.PI / 2, 0, 0]} />
      {/* Overhead warm string lights (v5) */}
      <StringLights z={-3.25} y={3.72} half={3.8} frame={frame} />
      <B p={[0, 0.5, -3.7]} s={[15, 1.0, 0.42]} c="#6e6480" />
      <B p={[0, 1.06, -3.7]} s={[15, 0.13, 0.58]} c="#c9b8c8" />
      <B p={[-4.9, 0.5, -1.5]} s={[0.42, 1.0, 4.8]} c="#7c828c" />
      <B p={[4.9, 0.5, -1.5]} s={[0.42, 1.0, 4.8]} c="#7c828c" />
      <B p={[-4.9, 1.06, -1.5]} s={[0.58, 0.13, 4.8]} c="#a8aeb8" />
      <B p={[4.9, 1.06, -1.5]} s={[0.58, 0.13, 4.8]} c="#a8aeb8" />
      {/* String lights along parapet */}
      {Array.from({length: 11}, (_, i) => {
        const x = -4.5 + i * 0.9;
        const y = 1.75 - Math.sin((i / 10) * Math.PI) * 0.3;
        const lit = (i + Math.floor(frame / 14)) % 2 === 0;
        return (
          <group key={`roofbulb-${i}`}>
            <Sph p={[x, y, -3.55]} radius={0.09} c={lit ? '#ffd91a' : '#ff8a3d'} e="#ffca3a" ei={lit ? 1.5 : 0.7} />
            {lit ? <Glow p={[x, y, -3.42]} radius={0.34} opacity={0.28} /> : null}
          </group>
        );
      })}
      {/* Water tower right */}
      <group position={[3.7, 0, -2.8]}>
        <Cyl p={[0, 2.45, 0]} args={[0.76, 0.82, 1.3, 12]} c="#c06a24" />
        <mesh position={[0, 3.45, 0]}>
          <coneGeometry args={[0.92, 0.68, 12]} />
          <meshBasicMaterial color="#7a4a26" />
        </mesh>
        {[-0.52, 0.52].map((x) => (
          <B key={`leg-${x}`} p={[x, 0.9, 0]} s={[0.14, 1.85, 0.14]} c="#5d3d1e" r={[0, 0, x > 0 ? 0.14 : -0.14]} />
        ))}
        <B p={[0, 0.85, 0.45]} s={[1.15, 0.1, 0.08]} c="#5d3d1e" r={[0, 0, 0.5]} />
      </group>
      {/* AC unit + vent left */}
      <group position={[-3.55, 0, -2.55]}>
        <B p={[0, 0.58, 0]} s={[1.6, 1.16, 1.05]} c="#c9ced6" />
        <mesh position={[0, 0.64, 0.55]}>
          <circleGeometry args={[0.38, 16]} />
          <meshBasicMaterial color="#6e747c" />
        </mesh>
        <mesh position={[0, 0.64, 0.57]}>
          <ringGeometry args={[0.14, 0.34, 16]} />
          <meshBasicMaterial color="#454d58" />
        </mesh>
        <Cyl p={[1.25, 0.8, -0.2]} args={[0.25, 0.32, 1.6, 10]} c="#9aa0a8" />
        <mesh position={[1.25, 1.72, -0.2]}>
          <coneGeometry args={[0.42, 0.34, 10]} />
          <meshBasicMaterial color="#7c828c" />
        </mesh>
      </group>
      <B p={[-2.3, 0.36, -3.0]} s={[0.72, 0.72, 0.72]} c="#a9743f" r={[0, 0.3, 0]} />
      <B p={[-2.25, 1.05, -3.0]} s={[0.56, 0.56, 0.56]} c="#bd8449" r={[0, -0.2, 0]} />
      <B p={[2.35, 0.32, -3.05]} s={[0.64, 0.64, 0.64]} c="#bd8449" r={[0, -0.35, 0]} />
      <Cyl p={[2.3, 1.8, -3.25]} args={[0.035, 0.05, 3.6, 6]} c="#454d58" />
      <Sph
        p={[2.3, 3.66, -3.25]}
        radius={0.1}
        c="#e63b4e"
        e="#ff2222"
        ei={1 + Math.sin(frame * 0.22) * 0.8}
      />
      <Glow p={[2.3, 3.66, -3.12]} radius={0.4} c="#ff5d5d" opacity={0.22 + Math.sin(frame * 0.22) * 0.1} />
      {/* Pigeons */}
      {[-1.6, 1.75].map((x, i) => (
        <group key={`pigeon-${i}`} position={[x, 1.16, -3.62]} rotation={[0, i ? -0.6 : 0.7, 0]}>
          <Sph p={[0, 0.14, 0]} radius={0.17} c="#9fb2c8" scale={[1.25, 0.9, 0.9]} />
          <Sph p={[0.18, 0.3, 0]} radius={0.1} c="#7a90ad" />
          <mesh position={[0.3, 0.28, 0]} rotation={[0, 0, -Math.PI / 2]}>
            <coneGeometry args={[0.045, 0.14, 7]} />
            <meshBasicMaterial color="#ff8a3d" />
          </mesh>
        </group>
      ))}
    </group>
  );
};

const Cinema: React.FC<{frame: number}> = ({frame}) => {
  const sign = useMemo(
    () => cachedTexture('sign-cinema', () => createSignTexture('सिनेमा', '#fff3c4', '#c81e1e', 1024, 256)),
    [],
  );
  const posterA = useMemo(
    () => cachedTexture('sign-poster-blinks', () => createSignTexture('हस\nपलक!', '#1b5bd7', '#ffd91a', 384, 512)),
    [],
  );
  const posterB = useMemo(
    () => cachedTexture('sign-poster-teleport', () => createSignTexture('TELE-\nPORT!', '#e63b4e', '#ffffff', 384, 512)),
    [],
  );
  const bulbPhase = Math.floor(frame / 10) % 2;
  return (
    <group>
      <Sky top="#160f38" bottom="#4a2a7a" />
      {[
        [-6.5, 7.4],
        [-4.2, 8.2],
        [-1.2, 7.7],
        [2.2, 8.4],
        [5.2, 7.6],
        [7.8, 8.5],
      ].map(([x, y], i) => (
        <Sph key={`star-${i}`} p={[x, y, -13]} radius={0.09} c="#ffffff" flat />
      ))}
      <Sph p={[6.2, 6.6, -12.5]} radius={0.58} c="#fff6d8" flat />
      <Glow p={[6.2, 6.6, -12.3]} radius={1.25} c="#fff3b0" opacity={0.18} />
      {/* Neighbor buildings */}
      <B p={[-7.6, 2.4, -4.6]} s={[3.2, 4.8, 1.2]} c="#3d2a66" noShadow />
      <B p={[7.6, 2.7, -4.6]} s={[3.2, 5.4, 1.2]} c="#34245c" noShadow />
      {[-8.4, -7.6, -6.8, 6.8, 7.6, 8.4].map((x, i) => (
        <P key={`nbwin-${i}`} p={[x, 3.4 - (i % 2) * 1.3, -3.97]} s={[0.5, 0.7]} c="#ffd91a" e="#c9a100" ei={0.9} />
      ))}
      <P p={[0, 0, 0.6]} s={[26, 13]} c="#33334a" r={[-Math.PI / 2, 0, 0]} />
      {/* Trapezoid red carpet widening toward camera */}
      <mesh position={[0, 0.025, 0.7]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.4, 6.4]} />
        <meshBasicMaterial color="#c81e1e" />
      </mesh>
      <B p={[-1.32, 0.03, 0.7]} s={[0.12, 0.03, 6.4]} c="#ffd91a" noShadow />
      <B p={[1.32, 0.03, 0.7]} s={[0.12, 0.03, 6.4]} c="#ffd91a" noShadow />
      {/* Facade with side depth */}
      <B p={[0, 3.0, -3.55]} s={[11.8, 6.0, 0.6]} c="#7a35a8" />
      <B p={[-6.1, 3.0, -2.6]} s={[0.5, 6.0, 2.4]} c="#5d2785" />
      <B p={[6.1, 3.0, -2.6]} s={[0.5, 6.0, 2.4]} c="#5d2785" />
      <B p={[0, 6.15, -3.5]} s={[12.2, 0.36, 0.7]} c="#ffd91a" e="#c9a100" ei={0.35} />
      <B p={[0, 0.26, -3.5]} s={[12.2, 0.52, 0.7]} c="#4a1e66" />
      {/* Vertical neon blade sign */}
      <group position={[-4.85, 4.3, -2.9]}>
        <B p={[0, 0, 0]} s={[0.75, 3.4, 0.32]} c="#c81e1e" e="#7a0d1a" ei={0.5} />
        {'MOVIES'.split('').map((letter, i) => (
          <Sph
            key={`blade-${i}`}
            p={[0, 1.35 - i * 0.54, 0.2]}
            radius={0.13}
            c={(i + bulbPhase) % 2 === 0 ? '#ffd91a' : '#fff3b0'}
            e="#ffca3a"
            ei={1.4}
          />
        ))}
        <Glow p={[0, 0, 0.35]} radius={1.5} c="#ff5d5d" opacity={0.14} />
      </group>
      {/* Marquee with underside bulbs */}
      <B p={[0, 4.3, -2.95]} s={[5.9, 1.45, 1.0]} c="#c81e1e" e="#5e0812" ei={0.35} />
      <P p={[0, 4.3, -2.43]} s={[5.55, 1.22]} c="#ffffff" map={sign} e="#ffffff" ei={0.25} />
      {Array.from({length: 11}, (_, i) => {
        const lit = (i + bulbPhase) % 2 === 0;
        return (
          <group key={`marquee-bulb-${i}`}>
            <Sph p={[-2.8 + i * 0.56, 5.12, -2.7]} radius={0.095} c={lit ? '#ffd91a' : '#fff3b0'} e="#ffca3a" ei={lit ? 1.7 : 0.7} />
            {lit ? <Glow p={[-2.8 + i * 0.56, 5.12, -2.55]} radius={0.36} opacity={0.3} /> : null}
            <Sph p={[-2.8 + i * 0.56, 3.52, -2.55]} radius={0.08} c={lit ? '#fff3b0' : '#ffd91a'} e="#ffca3a" ei={lit ? 0.7 : 1.5} />
          </group>
        );
      })}
      {[-0.78, 0.78].map((x) => (
        <group key={`door-${x}`} position={[x, 0, -3.2]}>
          <B p={[0, 1.35, 0]} s={[1.42, 2.7, 0.14]} c="#2b1b4a" />
          <P p={[0, 1.82, 0.09]} s={[1.0, 1.32]} c="#ffe9a8" e="#ffca3a" ei={0.75} />
          <B p={[x > 0 ? -0.52 : 0.52, 1.18, 0.11]} s={[0.07, 0.58, 0.06]} c="#ffd91a" />
        </group>
      ))}
      <B p={[-3.3, 2.25, -3.2]} s={[1.55, 2.2, 0.12]} c="#ffd91a" e="#c9a100" ei={0.3} />
      <P p={[-3.3, 2.25, -3.12]} s={[1.36, 2.0]} c="#ffffff" map={posterA} />
      <B p={[3.3, 2.25, -3.2]} s={[1.55, 2.2, 0.12]} c="#ffd91a" e="#c9a100" ei={0.3} />
      <P p={[3.3, 2.25, -3.12]} s={[1.36, 2.0]} c="#ffffff" map={posterB} />
      {/* Ticket booth right */}
      <group position={[4.85, 0, -1.9]} rotation={[0, -0.3, 0]}>
        <B p={[0, 1.05, 0]} s={[1.25, 2.1, 1.0]} c="#c81e1e" />
        <P p={[0, 1.45, 0.52]} s={[0.9, 0.95]} c="#aee7ff" e="#5fb8dd" ei={0.5} />
        <mesh position={[0, 2.38, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[1.05, 0.6, 4]} />
          <meshBasicMaterial color="#ffd91a" />
        </mesh>
      </group>
      {/* Queue rope */}
      {[-2.45, -0.85, 0.85, 2.45].map((x) => (
        <group key={`post-${x}`} position={[x, 0, -1.25]}>
          <Cyl p={[0, 0.47, 0]} args={[0.045, 0.045, 0.94, 8]} c="#c9a227" />
          <Sph p={[0, 0.99, 0]} radius={0.09} c="#ffd91a" e="#c9a100" ei={0.6} />
          <Cyl p={[0, 0.04, 0]} args={[0.2, 0.24, 0.08, 12]} c="#8a6d14" />
        </group>
      ))}
      {[-1.65, 0, 1.65].map((x) => (
        <B key={`rope-${x}`} p={[x, 0.82, -1.25]} s={[1.55, 0.1, 0.1]} c="#c81e1e" />
      ))}
      <LampPost x={-4.4} z={-0.7} lit frame={frame} />
      <LampPost x={4.4} z={-0.7} lit frame={frame + 60} />
      <Bunting y={6.35} z={-3.05} w={9.6} frame={frame} />
      <Balloon x={-2.6} y={1.35} z={-1.1} c="#ff5d8f" frame={frame} phase={0.6} />
      <Balloon x={2.65} y={1.5} z={-1.15} c="#5ed94f" frame={frame} phase={2.8} />
      <Cupcake x={4.15} y={0} z={-1.15} s={1.15} />
      <IceCream x={-4.25} y={0} z={-1.2} s={1.05} />
    </group>
  );
};

const LocationSet: React.FC<{location: LocationName; frame: number}> = ({
  location,
  frame,
}) => {
  switch (location) {
    case 'bedroom':
      return <Bedroom frame={frame} />;
    case 'kitchen':
      return <Kitchen frame={frame} />;
    case 'classroom':
      return <Classroom frame={frame} />;
    case 'basketball':
      return <Basketball frame={frame} />;
    case 'park':
      return <Park frame={frame} />;
    case 'rooftop':
      return <Rooftop frame={frame} />;
    case 'cinema':
      return <Cinema frame={frame} />;
    case 'street':
    default:
      return <Street frame={frame} />;
  }
};

// ---------------------------------------------------------------------------
// Camera: frontal eye-level, FOV 42, shot cuts every ~2.6s (close/medium/
// wide), slow push-in per shot, tracks Huss. V3: ~15% closer than v2 so the
// hero fills ~47-70% of frame height (reference) with little empty
// foreground below the feet; two-shots stay wider so neither character is
// clipped at the edges.
// ---------------------------------------------------------------------------

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

interface CameraPose {
  position: Vec3;
  lookAt: Vec3;
}

type ShotKind = 'wide' | 'medium' | 'close';

const SHOT_PATTERNS: Record<CameraName, ShotKind[]> = {
  wide: ['wide', 'medium', 'close', 'medium'],
  medium: ['medium', 'close', 'medium', 'wide'],
  close: ['close', 'medium', 'close', 'medium'],
  push: ['wide', 'medium', 'close', 'close'],
};

interface CameraRigProps {
  frame: number;
  beat: Beat;
  secondsIntoBeat: number;
  hussX: number;
  hussZ: number;
  focusX: number;
  secondsSinceTeleport: number | null;
}

const CameraRig: React.FC<CameraRigProps> = ({
  frame,
  beat,
  secondsIntoBeat,
  hussX,
  hussZ,
  focusX,
  secondsSinceTeleport,
}) => {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);

  useLayoutEffect(() => {
    // Reference post look: ACES tone mapping, slightly hot exposure.
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.2; // v4 pushed saturation
    gl.shadowMap.enabled = false; // blob shadows only (SwiftShader perf)

    // Shot subdivision: hard cut every ~2.6s, slow push-in within the shot.
    const shotLength = 2.6;
    const shotIndex = Math.floor(secondsIntoBeat / shotLength);
    const shotProgress = clamp01(
      (secondsIntoBeat - shotIndex * shotLength) / shotLength,
    );
    const pattern = SHOT_PATTERNS[beat.camera];
    const shot = pattern[shotIndex % pattern.length];
    const pushIn = lerp(1.05, 0.94, shotProgress); // v6 push-in
    // Smaller angle offsets than v2: closer camera + big offsets clipped
    // the partner at the frame edge in two-shots.
    const angleOffsets = [-0.45, 0.38, -0.25, 0.5];
    let angleX = angleOffsets[shotIndex % angleOffsets.length];
    if (beat.otherVariant !== null) {
      angleX *= 0.5; // two-shot: keep both characters inside the edges
    }

    // Character is ~2.0 units tall after v4 squat proportions; FOV 42.
    // Hero height fraction = 2.0 / (2*0.384*distance):
    // medium single 4.45 -> ~59%; close single 3.45 -> ~76% (headroom kept
    // via lookY 1.32, feet just inside the bottom at full push-in);
    // wide single 6.9 -> ~40% (establishing, occasional).
    // Two-shots: medium 6.6 -> ~42%, close 5.85 -> ~47%, wide 7.6 -> ~36%.
    // lookY raised vs v2 so empty foreground below the feet shrinks
    // (medium single: ~21% of frame -> ~13%).
    let distance = 4.85; // closer hero, full body still in frame
    const twoShot = beat.otherVariant !== null;
    let camY = 1.70;
    let lookY = 1.52;
    if (shot === 'close') {
      distance = twoShot ? 6.3 : 3.85;
      camY = 1.76;
      lookY = 1.50;
    } else if (shot === 'wide') {
      distance = twoShot ? 8.3 : 7.4;
      camY = 2.15;
      lookY = 1.50;
    }
    // Drama angles: low for dunk/rooftop edge, high for sneeze chain.
    if (beat.id === 'basketball' && shot !== 'wide') {
      camY = 1.05;
      lookY = 1.75;
    }
    if (beat.id === 'rooftop_edge' && shot === 'close') {
      camY = 1.15;
      lookY = 1.55;
    }
    if (beat.id === 'sneeze_chain' && shot === 'wide') {
      camY = 2.9;
      lookY = 1.1;
    }

    if (shot === 'medium' && twoShot) {
      distance = 7.0;
    }
    // Punch-zoom on teleport arrival: quick in, settle back.
    if (secondsSinceTeleport !== null && secondsSinceTeleport >= 0 && secondsSinceTeleport < 0.45) {
      const pt = secondsSinceTeleport;
      distance *= pt < 0.18 ? lerp(1.1, 0.92, pt / 0.18) : lerp(0.92, 1, (pt - 0.18) / 0.27);
    }
    // V6 punch-zoom on every hard cut (beat start = shot 0): start ~8%
    // wider, settle in over ~6 frames. Subtle, no motion sickness.
    const secondsIntoShot = shotProgress * shotLength;
    if (secondsIntoShot < 0.25) {
      distance *= lerp(1.08, 1, easeInOutCubic(secondsIntoShot / 0.25));
    }
    const clampedFocus = Math.max(-1.25, Math.min(1.25, focusX));
    const driftX = Math.sin(frame * 0.02) * 0.025;
    // Gentle bounce synced to the 120bpm background music (2Hz, subtle).
    const musicBounce = Math.abs(Math.sin((frame / 24) * Math.PI * 2)) * 0.035;
    const driftY = Math.cos(frame * 0.016) * 0.018 + musicBounce;
    const camX = clampedFocus * 0.72 + angleX + driftX;
    camera.position.set(
      camX,
      camY + driftY,
      hussZ + distance * pushIn,
    );
    camera.lookAt(clampedFocus * 0.92 + driftX * 0.5, lookY + driftY * 0.5, hussZ - 0.4);
    const perspective = camera as THREE.PerspectiveCamera;
    perspective.fov = 42;
    camera.updateProjectionMatrix();
    void hussX;
  }, [camera, gl, frame, beat, secondsIntoBeat, hussX, hussZ, focusX, secondsSinceTeleport]);

  return null;
};

// ---------------------------------------------------------------------------
// Teleport effect: expanding yellow ground ring + flash disc at destination
// ---------------------------------------------------------------------------

const TeleportRing: React.FC<{x: number; z: number; secondsSince: number}> = ({
  x,
  z,
  secondsSince,
}) => {
  const heartTexture = useMemo(
    () => cachedTexture('cute-heart', createHeartTexture),
    [],
  );
  if (secondsSince < 0 || secondsSince >= 0.55) {
    return null;
  }
  const ringScale = interpolate(secondsSince, [0, 0.45], [0.3, 2.2], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ringOpacity = interpolate(secondsSince, [0, 0.45], [0.9, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const flashOpacity =
    secondsSince < 0.16
      ? interpolate(secondsSince, [0, 0.16], [0.55, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;
  return (
    <group position={[x, 0.03, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} scale={ringScale}>
        <ringGeometry args={[0.42, 0.56, 36]} />
        <meshBasicMaterial
          color="#FFD91A"
          transparent
          opacity={ringOpacity}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {Array.from({length: 6}, (_, i) => {
        const a = (i / 6) * Math.PI * 2 + 0.6;
        const dist = 0.35 + secondsSince * 2.1;
        const py = 0.55 + secondsSince * 2.5 - secondsSince * secondsSince * 2.6;
        return (
          <mesh
            key={`heart-${i}`}
            position={[Math.cos(a) * dist, Math.max(0.15, py), Math.sin(a) * dist * 0.6 + 0.25]}
            rotation={[0, 0, Math.sin(secondsSince * 8 + i * 2) * 0.4]}
            scale={Math.max(0.01, (1 - secondsSince / 0.55) * 0.9)}
            renderOrder={3}
          >
            <planeGeometry args={[0.34, 0.34]} />
            <meshBasicMaterial
              map={heartTexture}
              transparent
              opacity={ringOpacity}
              depthWrite={false}
            />
          </mesh>
        );
      })}
      {Array.from({length: 10}, (_, i) => {
        const a = (i / 10) * Math.PI * 2 + 0.35;
        const dist = 0.25 + secondsSince * 2.6;
        const py = 0.25 + secondsSince * 2.2 - secondsSince * secondsSince * 3.2;
        return (
          <mesh
            key={`spark-${i}`}
            position={[Math.cos(a) * dist, Math.max(0.06, py), Math.sin(a) * dist * 0.7]}
            rotation={[secondsSince * 9 + i, secondsSince * 7, 0]}
            scale={Math.max(0.01, 1 - secondsSince / 0.45)}
          >
            <octahedronGeometry args={[0.09]} />
            <meshBasicMaterial
              color={i % 2 ? '#ffd91a' : '#7ee6ff'}
              transparent
              opacity={ringOpacity}
              depthWrite={false}
            />
          </mesh>
        );
      })}
      {flashOpacity > 0 ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <circleGeometry args={[0.62, 28]} />
          <meshBasicMaterial
            color="#fff6c4"
            transparent
            opacity={flashOpacity}
            depthWrite={false}
          />
        </mesh>
      ) : null}
    </group>
  );
};

/** Confetti burst at counter milestones: coloured planes raining down. */
const ConfettiBurst: React.FC<{secondsSince: number}> = ({secondsSince}) => {
  if (secondsSince < 0 || secondsSince > 1.7) {
    return null;
  }
  const colors = ['#ff5d8f', '#ffd91a', '#4db8ff', '#5ed94f', '#c77dff', '#ff8a3d'];
  return (
    <group>
      {Array.from({length: 30}, (_, i) => {
        const seed = Math.sin(i * 127.1) * 43758.5453;
        const rand = seed - Math.floor(seed);
        const seed2 = Math.sin(i * 311.7) * 12543.123;
        const rand2 = seed2 - Math.floor(seed2);
        const x = (rand - 0.5) * 5.6 + Math.sin(secondsSince * 3 + i) * 0.25;
        const fall = (secondsSince * (0.85 + rand2 * 0.5)) % 1.7;
        const y = 4.7 - fall * 2.9;
        const z = -1.6 + rand2 * 1.6;
        return (
          <mesh
            key={`confetti-${i}`}
            position={[x, y, z]}
            rotation={[
              secondsSince * (4 + rand * 5) + i,
              secondsSince * 3 + i * 1.7,
              secondsSince * 2.4,
            ]}
            renderOrder={3}
          >
            <planeGeometry args={[0.15, 0.22]} />
            <meshBasicMaterial
              color={colors[i % colors.length]}
              transparent
              opacity={Math.min(1, (1.7 - secondsSince) * 1.6)}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        );
      })}
    </group>
  );
};

// ---------------------------------------------------------------------------
// Crowd: 4 simplified background avatars
// ---------------------------------------------------------------------------

const CROWD_MEMBERS: Array<{
  x: number;
  zOffset: number;
  torso: string;
  hair: string;
  action: string;
  outfit: OutfitKind;
  hairStyle: number;
}> = [
  {x: -2.0, zOffset: 0, torso: '#2e7d6b', hair: '#4a2c14', action: 'cheer', outfit: 'plaid', hairStyle: 0},
  {x: -1.05, zOffset: -0.45, torso: '#1f9e9a', hair: '#141414', action: 'laugh', outfit: 'hoodie', hairStyle: 1},
  {x: 1.05, zOffset: -0.45, torso: '#35b84a', hair: '#6b3f1d', action: 'cheer', outfit: 'stripes', hairStyle: 2},
  {x: 2.0, zOffset: 0, torso: '#7a4fd0', hair: '#0d0d0d', action: 'cheer', outfit: 'hoodie', hairStyle: 1},
];

const INDOOR: ReadonlySet<LocationName> = new Set(['bedroom', 'kitchen', 'classroom']);

/** Three simple birds crossing the sky, wings flapping (outdoor life). */
const Birds: React.FC<{frame: number}> = ({frame}) => (
  <group>
    {[0, 1, 2].map((i) => {
      const x = (((frame * 0.035 + i * 4.2) % 24) + 24) % 24 - 12;
      const y = 5.1 + i * 0.55 + Math.sin(frame * 0.06 + i * 2) * 0.18;
      const flap = Math.sin(frame * 0.55 + i * 1.8) * 0.75;
      return (
        <group key={`bird-${i}`} position={[x, y, -8.5 - i * 0.8]}>
          <mesh rotation={[0, 0, flap]} position={[-0.22, 0, 0]}>
            <boxGeometry args={[0.5, 0.05, 0.14]} />
            <meshBasicMaterial color="#20304a" />
          </mesh>
          <mesh rotation={[0, 0, -flap]} position={[0.22, 0, 0]}>
            <boxGeometry args={[0.5, 0.05, 0.14]} />
            <meshBasicMaterial color="#20304a" />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.11, 8, 6]} />
            <meshBasicMaterial color="#20304a" />
          </mesh>
        </group>
      );
    })}
  </group>
);

/** Subtle floating dust sparkles for indoor sets. */
const DustSparkles: React.FC<{frame: number}> = ({frame}) => (
  <group>
    {Array.from({length: 14}, (_, i) => {
      const x = Math.sin(i * 12.9898) * 3.4;
      const y = 0.7 + ((i * 0.37 + frame * 0.004) % 2.6);
      const z = -2.4 + (i % 5) * 0.55;
      const tw = 0.5 + Math.sin(frame * 0.12 + i * 2.4) * 0.5;
      return (
        <mesh key={`dust-${i}`} position={[x + Math.sin(frame * 0.02 + i) * 0.15, y, z]}>
          <octahedronGeometry args={[0.035 + tw * 0.03]} />
          <meshBasicMaterial color="#fff3b0" transparent opacity={0.25 + tw * 0.45} depthWrite={false} />
        </mesh>
      );
    })}
  </group>
);


// ---------------------------------------------------------------------------
// V6 effects + background life (capped particles, basic materials only)
// ---------------------------------------------------------------------------

interface EmotionFxProps {
  x: number;
  z: number;
  groundY: number;
  expression: Expression;
  action: string;
  frame: number;
  secondsIntoBeat: number;
  secondsSinceTeleport: number | null;
}

/** Hearts/sparkles on happy, sweat on scared, dust puff on landing. */
const EmotionFx: React.FC<EmotionFxProps> = ({
  x,
  z,
  groundY,
  expression,
  action,
  frame,
  secondsIntoBeat,
  secondsSinceTeleport,
}) => {
  const heart = useMemo(() => cachedTexture('cute-heart', createHeartTexture), []);
  const star = useMemo(() => cachedTexture('cute-star', createStarTexture), []);
  const happy =
    expression === 'happy' || action === 'cheer' || action === 'laugh';
  const scared = expression === 'scared';
  const dustAge =
    secondsSinceTeleport !== null && secondsSinceTeleport < 0.5
      ? secondsSinceTeleport
      : (action === 'cheer' || action === 'dunk') && secondsIntoBeat < 0.5
        ? secondsIntoBeat
        : null;
  if (!happy && !scared && dustAge === null) {
    return null;
  }
  return (
    <group position={[x, 0, z]}>
      {happy
        ? Array.from({length: 8}, (_, i) => {
            const cycle = (frame * 0.014 + i / 8) % 1;
            const a = (i / 8) * Math.PI * 2;
            return (
              <mesh
                key={`fx-happy-${i}`}
                position={[
                  Math.cos(a) * (0.75 + cycle * 0.35),
                  1.55 + cycle * 1.15,
                  0.35 + Math.sin(a) * 0.25,
                ]}
                rotation={[0, 0, Math.sin(frame * 0.08 + i * 2) * 0.35]}
                scale={0.55 + cycle * 0.5}
                renderOrder={4}
              >
                <planeGeometry args={[0.3, 0.3]} />
                <meshBasicMaterial
                  map={i % 2 ? star : heart}
                  transparent
                  opacity={Math.sin(cycle * Math.PI) * 0.95}
                  depthWrite={false}
                />
              </mesh>
            );
          })
        : null}
      {scared
        ? Array.from({length: 6}, (_, i) => {
            const cycle = (frame * 0.045 + i / 6) % 1;
            const side = i % 2 ? 1 : -1;
            return (
              <mesh
                key={`fx-sweat-${i}`}
                position={[
                  side * (0.55 + cycle * 0.75),
                  2.05 - cycle * cycle * 0.9 + (i % 3) * 0.14,
                  0.42,
                ]}
                scale={[0.55, 1.15, 0.55]}
                renderOrder={4}
              >
                <sphereGeometry args={[0.09, 8, 6]} />
                <meshBasicMaterial
                  color="#54c8ff"
                  transparent
                  opacity={(1 - cycle) * 0.95}
                  depthWrite={false}
                />
              </mesh>
            );
          })
        : null}
      {dustAge !== null
        ? Array.from({length: 8}, (_, i) => {
            const a = (i / 8) * Math.PI * 2 + 0.4;
            const dist = 0.35 + dustAge * 2.4;
            return (
              <mesh
                key={`fx-dust-${i}`}
                position={[
                  Math.cos(a) * dist,
                  groundY + 0.07 + dustAge * 0.22,
                  Math.sin(a) * dist * 0.55 + 0.15,
                ]}
                scale={[1.5, 0.55, 1]}
                renderOrder={3}
              >
                <sphereGeometry args={[0.16 + dustAge * 0.3, 8, 6]} />
                <meshBasicMaterial
                  color="#e8ddc8"
                  transparent
                  opacity={Math.max(0, 0.55 - dustAge * 1.1)}
                  depthWrite={false}
                />
              </mesh>
            );
          })
        : null}
    </group>
  );
};

/** Distant extras crossing the background on a loop (street/park life). */
const BackgroundExtras: React.FC<{frame: number; groundY: number}> = ({
  frame,
  groundY,
}) => {
  const extras = [
    {speed: 0.028, offset: 0, z: -4.7, torso: '#ff8a3d', hair: '#2b1a10', outfit: 'stripes' as OutfitKind, hairStyle: 1},
    {speed: -0.022, offset: 7, z: -5.4, torso: '#4db8ff', hair: '#0d0d0d', outfit: 'hoodie' as OutfitKind, hairStyle: 2},
    {speed: 0.02, offset: 13, z: -6.1, torso: '#ff5d8f', hair: '#5a3423', outfit: 'plain' as OutfitKind, hairStyle: 0},
  ];
  return (
    <>
      {extras.map((e, i) => {
        const span = 19;
        const raw = frame * e.speed + e.offset;
        const x = ((raw % span) + span) % span - span / 2;
        return (
          <Avatar
            key={`extra-${i}`}
            position={[x, 0, e.z]}
            rotationY={e.speed > 0 ? 0.55 : -0.55}
            action="walk"
            expression="normal"
            frame={frame}
            variant="crowd"
            simple
            scaleOverride={0.78}
            groundY={groundY}
            torsoColorOverride={e.torso}
            hairColorOverride={e.hair}
            outfit={e.outfit}
            hairStyle={e.hairStyle}
            phaseOffset={i * 23 + 7}
          />
        );
      })}
    </>
  );
};

/** Slow drifting puffy clouds (flattened spheres, outdoor sets). */
const Clouds: React.FC<{frame: number}> = ({frame}) => (
  <group>
    {[0, 1, 2, 3].map((i) => {
      const span = 26;
      const raw = frame * (0.008 + i * 0.002) + i * 6.5;
      const x = ((raw % span) + span) % span - span / 2;
      const y = 5.6 + (i % 3) * 0.75;
      const z = -9.5 - i * 0.7;
      const s = 0.85 + (i % 3) * 0.28;
      return (
        <group key={`cloud-${i}`} position={[x, y, z]} scale={s}>
          {[-0.75, 0, 0.75].map((dx, j) => (
            <mesh key={`puff-${j}`} position={[dx, j === 1 ? 0.16 : 0, 0]} scale={[1.35, 0.55, 0.7]}>
              <sphereGeometry args={[0.62, 10, 8]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.92} depthWrite={false} />
            </mesh>
          ))}
        </group>
      );
    })}
  </group>
);

// ---------------------------------------------------------------------------
// 3D scene (all animation driven by the frame prop — no clock dependence)
// ---------------------------------------------------------------------------

interface SceneProps {
  frame: number;
  fps: number;
  beat: Beat;
  previousBeat: Beat | null;
  progress: number;
  secondsIntoBeat: number;
}


// ---------------------------------------------------------------------------
// Cute animal companions: chibi cat + dog following Huss through the story.
// Procedural low-poly, basic materials, blob shadows (perf invariants kept).
// ---------------------------------------------------------------------------

type AnimalMode = 'follow' | 'dance' | 'sleep' | 'chase' | 'wave' | 'sit';

interface AnimalProps {
  kind: 'cat' | 'dog';
  x: number;
  z: number;
  groundY: number;
  frame: number;
  mode: AnimalMode;
  phase?: number;
  popScale?: number;
  secondsSinceTeleport?: number | null;
}

const Animal: React.FC<AnimalProps> = ({
  kind,
  x,
  z,
  groundY,
  frame,
  mode,
  phase = 0,
  popScale = 1,
  secondsSinceTeleport = null,
}) => {
  const isCat = kind === 'cat';
  const fur = isCat ? '#ff9f43' : '#f7e3c3';
  const furDark = isCat ? '#e87f2e' : '#b07a45';
  const cream = '#fff7ec';
  const t = frame * 0.11 + phase;
  const sleeping = mode === 'sleep';
  const dancing = mode === 'dance' || mode === 'wave';
  const hopping = dancing || mode === 'chase';
  // V7: happy-beat hops share one phase so cat+dog bounce in sync.
  const hopPhase = dancing ? frame * 0.11 : t;
  const hopY = sleeping
    ? 0
    : hopping
      ? Math.abs(Math.sin(hopPhase * 1.6)) * 0.22
      : Math.abs(Math.sin(t)) * 0.045;
  const bodySquash = sleeping ? 0.62 : 1 + Math.sin(t * 1.6) * (hopping ? 0.06 : 0.02);
  const headTilt = sleeping
    ? 0.35
    : Math.sin(frame * 0.05 + phase) * 0.14;
  const earWiggle =
    Math.sin(frame * 0.16 + phase * 2) * 0.16 +
    (hopping ? Math.sin(hopPhase * 1.6 - 0.7) * 0.22 : 0);
  const tailWag = Math.sin(frame * (dancing ? 0.55 : 0.34) + phase) * 0.7;
  const trot = mode === 'follow' || mode === 'chase' ? Math.sin(t * 2.2) * 0.55 : 0;
  // Teleport twirl-pop with Huss on teleport beats.
  const twirl =
    secondsSinceTeleport !== null && secondsSinceTeleport < 0.45
      ? easeInOutCubic(secondsSinceTeleport / 0.45) * Math.PI * 2
      : 0;
  const chaseSpin = mode === 'chase' ? frame * 0.14 + phase : 0;
  const zzz = useMemo(createZzzTexture, []);
  const heart = useMemo(() => cachedTexture('cute-heart', createHeartTexture), []);
  const showHearts =
    secondsSinceTeleport !== null && secondsSinceTeleport < 0.6;

  const leg = (lx: number, lz: number, swing: number, raised = false) => (
    <group
      position={[lx, 0.24, lz]}
      rotation={[raised ? -2.2 + Math.sin(frame * 0.3 + phase) * 0.35 : swing, 0, raised ? -0.5 : 0]}
    >
      <Cyl p={[0, -0.11, 0]} args={[0.075, 0.085, 0.24, 8]} c={fur} />
      <Sph p={[0, -0.23, 0.03]} radius={0.085} c={cream} scale={[1, 0.7, 1.25]} flat />
    </group>
  );

  return (
    <group position={[x, groundY, z]}>
      <BlobShadow
        p={[0, 0.012, 0.05]}
        scale={[0.95 - hopY * 0.8, 0.55 - hopY * 0.4]}
        opacity={0.34 - hopY * 0.5}
      />
      {showHearts
        ? [-0.35, 0, 0.35].map((hx, i) => (
            <mesh
              key={`aheart-${i}`}
              position={[
                hx,
                0.95 + (secondsSinceTeleport as number) * 0.8 + i * 0.12,
                0.25,
              ]}
              renderOrder={3}
            >
              <planeGeometry args={[0.26, 0.26]} />
              <meshBasicMaterial
                map={heart}
                transparent
                opacity={1 - (secondsSinceTeleport as number) / 0.6}
                depthWrite={false}
              />
            </mesh>
          ))
        : null}
      <group
        position={[0, hopY, 0]}
        rotation={[0, twirl + chaseSpin, 0]}
        scale={[popScale * 0.94, popScale * 0.94 * bodySquash, popScale * 0.94]}
      >
        {/* Tail: two wagging segments */}
        <group position={[isCat ? -0.34 : 0.34, 0.42, -0.18]} rotation={[0, 0, (isCat ? 1 : -1) * (0.7 + tailWag * 0.5)]}>
          <Cyl p={[0, 0.16, 0]} args={[0.055, 0.07, 0.36, 7]} c={furDark} />
          <Sph p={[0, 0.38, 0]} radius={0.09} c={cream} flat />
        </group>
        {/* Body */}
        <Sph p={[0, 0.4, 0]} radius={0.36} c={fur} scale={[1.05, 0.88, 0.92]} />
        <Sph p={[0, 0.34, 0.24]} radius={0.24} c={cream} scale={[0.95, 0.85, 0.6]} flat />
        {isCat ? (
          <>
            {/* Orange tabby stripes */}
            {[-0.16, 0, 0.16].map((sx) => (
              <B key={`stripe-${sx}`} p={[sx, 0.68, 0.1]} s={[0.07, 0.05, 0.3]} c={furDark} noShadow />
            ))}
          </>
        ) : (
          <>
            {/* Brown spots */}
            <Sph p={[-0.26, 0.52, 0.18]} radius={0.14} c={furDark} scale={[1, 0.8, 0.5]} flat />
            <Sph p={[0.28, 0.36, 0.2]} radius={0.11} c={furDark} scale={[1, 0.8, 0.5]} flat />
          </>
        )}
        {/* Legs */}
        {leg(-0.2, 0.16, trot)}
        {leg(0.2, 0.16, -trot, mode === 'wave')}
        {leg(-0.2, -0.18, -trot)}
        {leg(0.2, -0.18, trot)}
        {/* Collar + bell (cat) / bandana (dog) */}
        <mesh position={[0, 0.62, 0.1]} rotation={[Math.PI / 2.4, 0, 0]}>
          <torusGeometry args={[0.24, 0.045, 7, 16]} />
          <meshBasicMaterial color={isCat ? '#ff5d8f' : '#e63b4e'} />
        </mesh>
        {isCat ? (
          <Sph p={[0, 0.5, 0.36]} radius={0.075} c="#ffd91a" flat />
        ) : (
          <mesh position={[0, 0.44, 0.34]} rotation={[0.25, 0, Math.PI]} scale={[1, 1, 0.3]}>
            <coneGeometry args={[0.17, 0.3, 3]} />
            <meshBasicMaterial color="#e63b4e" />
          </mesh>
        )}
        {/* Head */}
        <group
          position={[0, sleeping ? 0.52 : 0.78, 0.14]}
          rotation={[sleeping ? 0.3 : Math.sin(frame * 0.06 + phase) * 0.06, 0, headTilt]}
        >
          <Sph p={[0, 0, 0]} radius={0.37} c={fur} scale={[1.08, 0.97, 0.95]} />
          {isCat ? (
            <>
              {/* Triangle ears with pink inners */}
              {[-1, 1].map((side) => (
                <group
                  key={`ear-${side}`}
                  position={[side * 0.22, 0.3, 0]}
                  rotation={[0, 0, side * (-0.25 + earWiggle * side)]}
                >
                  <mesh scale={[1, 1, 0.45]}>
                    <coneGeometry args={[0.15, 0.32, 4]} />
                    <meshBasicMaterial color={fur} />
                  </mesh>
                  <mesh position={[0, -0.03, 0.055]} scale={[1, 1, 0.3]}>
                    <coneGeometry args={[0.085, 0.2, 4]} />
                    <meshBasicMaterial color="#ffb3c8" />
                  </mesh>
                </group>
              ))}
              {/* Forehead stripes */}
              {[-0.1, 0, 0.1].map((sx) => (
                <B key={`fstripe-${sx}`} p={[sx, 0.29, 0.24]} s={[0.045, 0.1, 0.04]} c={furDark} noShadow />
              ))}
            </>
          ) : (
            <>
              {/* Floppy ears */}
              {[-1, 1].map((side) => (
                <group
                  key={`ear-${side}`}
                  position={[side * 0.32, 0.14, 0]}
                  rotation={[earWiggle * 0.7, 0, side * (0.35 + earWiggle)]}
                >
                  <Sph p={[0, -0.16, 0]} radius={0.16} c={furDark} scale={[0.62, 1.5, 0.8]} />
                </group>
              ))}
              {/* Head spot */}
              <Sph p={[0.18, 0.2, 0.2]} radius={0.15} c={furDark} scale={[1, 0.8, 0.55]} flat />
            </>
          )}
          {/* Muzzle + nose + mouth */}
          <Sph p={[0, -0.13, 0.27]} radius={0.17} c={cream} scale={[1.15, 0.75, 0.7]} flat />
          <Sph
            p={[0, -0.06, 0.42]}
            radius={0.055}
            c={isCat ? '#ff7aa2' : '#333333'}
            scale={[1.25, 0.8, 0.7]}
            flat
          />
          <mesh position={[0, -0.16, 0.4]} rotation={[0, 0, Math.PI]}>
            <torusGeometry args={[0.07, 0.016, 6, 12, Math.PI]} />
            <meshBasicMaterial color="#8a4a3a" />
          </mesh>
          {isCat && !sleeping ? (
            <>
              {/* Tongue blep */}
              <Sph p={[0.05, -0.22, 0.38]} radius={0.05} c="#ff9ec7" scale={[0.9, 1.2, 0.5]} flat />
            </>
          ) : null}
          {/* Eyes: big + highlights, or closed arcs when sleeping */}
          {sleeping ? (
            [-0.15, 0.15].map((ex) => (
              <mesh key={`eye-${ex}`} position={[ex, 0.05, 0.31]} rotation={[0, 0, Math.PI]}>
                <torusGeometry args={[0.07, 0.018, 6, 12, Math.PI]} />
                <meshBasicMaterial color="#333333" />
              </mesh>
            ))
          ) : (
            [-0.15, 0.15].map((ex) => (
              <group key={`eye-${ex}`} position={[ex * 1.08, 0.08, 0.33]}>
                <mesh scale={[0.88, 1.3, 1]}>
                  <circleGeometry args={[0.098, 14]} />
                  <meshBasicMaterial color="#26221f" />
                </mesh>
                <mesh position={[0.036, 0.052, 0.012]}>
                  <circleGeometry args={[0.038, 8]} />
                  <meshBasicMaterial color="#ffffff" />
                </mesh>
                <mesh position={[-0.032, -0.045, 0.012]}>
                  <circleGeometry args={[0.02, 8]} />
                  <meshBasicMaterial color="#ffffff" />
                </mesh>
              </group>
            ))
          )}
          {/* Blush */}
          {[-0.26, 0.26].map((cx) => (
            <mesh key={`blush-${cx}`} position={[cx * 1.08, -0.11, 0.3]} scale={[1.4, 0.75, 1]}>
              <circleGeometry args={[0.085, 10]} />
              <meshBasicMaterial color="#ff9ec7" transparent opacity={0.85} depthWrite={false} />
            </mesh>
          ))}
          {/* Cat whiskers */}
          {isCat
            ? [-1, 1].map((side) =>
                [-0.06, 0.02].map((wy, wi) => (
                  <mesh
                    key={`whisker-${side}-${wi}`}
                    position={[side * 0.34, -0.1 + wy, 0.34]}
                    rotation={[0, 0, Math.PI / 2 + side * (wi === 0 ? -0.18 : 0.12)]}
                  >
                    <cylinderGeometry args={[0.008, 0.008, 0.34, 4]} />
                    <meshBasicMaterial color="#ffffff" />
                  </mesh>
                )),
              )
            : null}
        </group>
        {sleeping ? (
          <sprite
            position={[0.42, 1.05 + Math.sin(frame * 0.05) * 0.08, 0.3]}
            scale={[0.62, 0.32, 1]}
          >
            <spriteMaterial map={zzz} transparent opacity={0.9} depthWrite={false} />
          </sprite>
        ) : null}
      </group>
    </group>
  );
};

/** Falling pink petals for street / park. */
const Petals: React.FC<{frame: number}> = ({frame}) => (
  <group>
    {Array.from({length: 16}, (_, i) => {
      const fall = ((frame * 0.008 + i * 0.173) % 1 + 1) % 1;
      const x = -4.2 + ((i * 1.37) % 8.4) + Math.sin(frame * 0.04 + i * 2.1) * 0.35;
      const y = 4.6 - fall * 4.4;
      return (
        <mesh
          key={`petal-${i}`}
          position={[x, y, -1.4 - (i % 4) * 0.55]}
          rotation={[frame * 0.03 + i, i * 1.3, frame * 0.021 + i * 2]}
          renderOrder={2}
        >
          <circleGeometry args={[0.075, 8]} />
          <meshBasicMaterial
            color={i % 3 === 0 ? '#ffd6f2' : '#ff9ec7'}
            transparent
            opacity={0.9}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      );
    })}
  </group>
);


// Foreground/background dressing that sits behind/beside the cast:
// floor sparkle dots, side pillars of colour and hanging bunting.
// Pure geometry, deterministic, never occludes full-body characters.
const SetDetail: React.FC<{frame: number; indoor: boolean}> = ({frame, indoor}) => {
  const sway = Math.sin(frame * 0.03) * 0.04;
  const colors = ['#ffd91a', '#ff6b9d', '#4ecdc4', '#ff9f1a', '#7c5cff'];
  return (
    <group>
      {[-3.4, 3.4].map((x) => (
        <group key={x} position={[x, 0, -2.2]}>
          <mesh position={[0, 1.5, 0]}>
            <boxGeometry args={[0.34, 3.0, 0.34]} />
            <meshLambertMaterial color={indoor ? '#8a6fd6' : '#2e9e6b'} />
          </mesh>
          <mesh position={[0, 3.12, 0]}>
            <sphereGeometry args={[0.3, 12, 10]} />
            <meshLambertMaterial color="#ffd91a" />
          </mesh>
        </group>
      ))}
      {Array.from({length: 9}, (_, i) => {
        const x = -3.2 + i * 0.8;
        const y = 3.55 - Math.abs(i - 4) * 0.07 + sway * (i % 2 ? 1 : -1);
        return (
          <mesh key={i} position={[x, y, -2.6]} rotation={[0, 0, Math.PI]}>
            <coneGeometry args={[0.22, 0.42, 3]} />
            <meshLambertMaterial color={colors[i % colors.length]} />
          </mesh>
        );
      })}
      {Array.from({length: 14}, (_, i) => (
        <mesh
          key={`dot-${i}`}
          position={[-3.3 + (i % 7) * 1.1, 0.025, -1.9 + Math.floor(i / 7) * 0.75]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <circleGeometry args={[0.09, 16]} />
          <meshBasicMaterial color={colors[i % colors.length]} transparent opacity={0.5} />
        </mesh>
      ))}
    </group>
  );
};

const Scene: React.FC<SceneProps> = ({
  frame,
  fps,
  beat,
  previousBeat,
  progress,
  secondsIntoBeat,
}) => {
  const beatDuration = Math.max(0.001, beat.end - beat.start);
  void previousBeat;

  // --- Huss placement + teleport -------------------------------------------
  const hasTeleport = beat.teleportAt !== null;
  const teleportTime = hasTeleport
    ? beat.start + (beat.teleportAt as number) * beatDuration
    : null;
  const teleportFrame =
    teleportTime !== null ? Math.round(teleportTime * fps) : null;
  const framesSinceTeleport =
    teleportFrame !== null ? frame - teleportFrame : null;
  const teleported = framesSinceTeleport !== null && framesSinceTeleport >= 0;

  let hussX: number;
  let hussZ: number;
  if (hasTeleport) {
    const target = teleported ? beat.hussTo : beat.hussFrom;
    hussX = target[0];
    hussZ = target[1];
  } else if (
    beat.hussAction === 'walk' &&
    Math.abs(beat.hussTo[0] - beat.hussFrom[0]) < 0.05
  ) {
    // Walk beats with no scripted travel cross the frame left -> right.
    hussX = lerp(-1.7, 1.7, progress);
    hussZ = beat.hussFrom[1];
  } else {
    const eased = easeInOutCubic(progress);
    hussX = lerp(beat.hussFrom[0], beat.hussTo[0], eased);
    hussZ = lerp(beat.hussFrom[1], beat.hussTo[1], eased);
  }

  // Pop scale on arrival: 0.5 -> ~1.15 overshoot -> 1 (spring).
  let hussScale = CHARACTER_CONFIG.huss.scale;
  if (teleported && framesSinceTeleport !== null && framesSinceTeleport < fps) {
    const pop = spring({
      frame: framesSinceTeleport,
      fps,
      config: {damping: 9, stiffness: 180, mass: 0.8},
    });
    hussScale = CHARACTER_CONFIG.huss.scale * (0.5 + 0.5 * pop);
  }

  // Blink-sync: force the blink face for the ~3 frames before teleporting.
  const forceBlink =
    teleportFrame !== null &&
    frame < teleportFrame &&
    frame >= teleportFrame - 3;

  // Quick happy 360 spin in the 0.4s after teleport arrival.
  const spinY =
    teleported && framesSinceTeleport !== null && framesSinceTeleport / fps < 0.4
      ? easeInOutCubic(framesSinceTeleport / fps / 0.4) * Math.PI * 2
      : 0;

  const moving =
    !hasTeleport &&
    (beat.hussAction === 'walk' || beat.hussAction === 'run') &&
    Math.abs(beat.hussTo[0] - beat.hussFrom[0]) > 0.05;
  const hussRotationY = beat.otherVariant
    ? beat.otherSide * 0.2
    : moving
      ? Math.sign(beat.hussTo[0] - beat.hussFrom[0]) * 0.3
      : beat.hussAction === 'dunk'
        ? 0.3
        : 0;

  // --- Other character ------------------------------------------------------
  const showOther =
    beat.otherVariant !== null && beat.otherAction !== 'missing';
  const holding = beat.otherAction === 'hold' || beat.hussAction === 'hold';
  const isEnding = beat.id === 'ending_loop';
  // Wide partner separation + z stagger so heads/bodies never merge.
  let otherX =
    beat.otherSide === 0 ? 0 : beat.otherSide * (holding ? 1.4 : 1.55);
  const otherZ = beat.otherSide === 0 ? -1.4 : -0.5;
  const otherRotationY = -beat.otherSide * 0.3;
  let otherAction = beat.otherAction;
  let otherExpression = beat.otherExpression;

  if (showOther && beat.otherSide !== 0 && !isEnding) {
    // Enforce >=1.6 units between Huss and partner regardless of scripted
    // teleport destinations (which often land right on the partner).
    hussX =
      beat.otherSide > 0
        ? Math.min(hussX, otherX - 1.6)
        : Math.max(hussX, otherX + 1.6);
  }

  // Ending: Mom stays in frame reacting; Huss pops out, then peeks back.
  let hussVisible = true;
  let endingFocus: number | null = null;
  if (isEnding) {
    otherX = -1.05;
    if (!teleported) {
      hussX = 0.8;
      hussZ = 0;
      endingFocus = -0.1;
    } else if (progress > 0.9) {
      // Peek back in from the right edge for the loop point.
      hussX = 1.7;
      hussZ = 0.1;
      endingFocus = 0.25;
      otherAction = 'laugh';
      otherExpression = 'happy';
    } else {
      hussVisible = false;
      endingFocus = -0.75;
      const sincePop = framesSinceTeleport !== null ? framesSinceTeleport / fps : 0;
      if (sincePop < 1.1) {
        otherAction = 'shock';
        otherExpression = 'scared';
      } else {
        otherAction = 'laugh';
        otherExpression = 'happy';
      }
    }
  }

  const crowdBaseZ = INDOOR.has(beat.location) ? -2.5 : -3.1;
  const lightLevel = beat.lightsOn
    ? beat.location === 'basketball'
      ? 1.3
      : 1
    : 0.35;
  const focusX =
    endingFocus !== null
      ? endingFocus
      : showOther
        ? hussX * 0.5 + otherX * 0.5
        : hussX;
  // Emphasis gestures during idle narration beats.
  const shotIndex = Math.floor(secondsIntoBeat / 2.6);
  let hussAction = beat.hussAction;
  if (beat.hussExpression === 'happy' && (hussAction === 'idle' || hussAction === 'point')) {
    hussAction = 'cheer'; // hop in place on happy beats
  } else if (hussAction === 'idle') {
    if (beat.id === 'ending_loop' && progress > 0.45) {
      hussAction = 'cheer';
    } else if (shotIndex === 1) {
      hussAction = 'point';
    } else if (shotIndex === 2) {
      hussAction = 'laugh';
    } else if (shotIndex === 3) {
      hussAction = 'cheer';
    }
  }


  // --- V5 lip-sync + squash-stretch ---------------------------------------
  // Huss narrates: mouth flaps synced to caption word onsets (words[]).
  // Sleeping gag keeps its snoring mouth; blink-sync closes the mouth.
  const timeNow = frame / fps;
  const activeWord = currentWord(sceneData.words, timeNow);
  const hussMouth: MouthState | null =
    beat.hussExpression === 'sleeping'
      ? null
      : forceBlink || !activeWord
        ? 0
        : mouthStateForWord(timeNow, activeWord.start);
  // Partner mouth moves only on dialogue/reaction beats: pointing (Ben's
  // plan = dialogue) for the beat, laugh/shock reactions for ~1.1s.
  const otherMouth: MouthState | null = !showOther
    ? null
    : otherAction === 'point'
      ? mouthStateForWord(timeNow, beat.start + 0.15)
      : (otherAction === 'laugh' || otherAction === 'shock') &&
          secondsIntoBeat < 1.1
        ? mouthStateForWord(timeNow, beat.start + 0.1)
        : null;
  // Teleport pop stretch -> landing squash (damped oscillation), plus a
  // smaller pop on each beat cut so arrivals feel springy.
  const framesIntoBeat = Math.max(0, frame - Math.round(beat.start * fps));
  const popStretch = (f: number, amp: number) =>
    f < 18 ? 1 + amp * Math.exp(-f / 5) * Math.cos(f * 0.85) : 1;
  const hussStretch =
    teleported && framesSinceTeleport !== null
      ? popStretch(framesSinceTeleport, 0.2)
      : popStretch(framesIntoBeat, 0.1);
  const otherStretch = popStretch(framesIntoBeat, 0.08);

  // --- Animal companions (cat left, dog right of Huss) ---------------------
  const animalGroundY =
    beat.location === 'street' ? 0.115 : beat.location === 'park' ? 0.03 : 0.02;
  const clampX = (v: number) => Math.max(-2.7, Math.min(2.7, v));
  let catX = clampX(hussX - 1.2);
  let dogX = clampX(hussX + 1.2);
  let catZ = hussZ + 0.55;
  let dogZ = hussZ + 0.4;
  // Front-row stagger keeps animals clear of the partner (z=-0.5) and Huss.
  if (showOther && beat.otherSide > 0) {
    dogZ = 0.8;
    dogX = clampX(hussX + 1.05);
  } else if (showOther && beat.otherSide < 0) {
    catZ = 0.8;
    catX = clampX(hussX - 1.05);
  }
  let catMode: AnimalMode = 'follow';
  let dogMode: AnimalMode = 'follow';
  const happyBeat =
    beat.hussExpression === 'happy' ||
    hussAction === 'cheer' ||
    hussAction === 'laugh';
  if (happyBeat) {
    catMode = 'dance';
    dogMode = 'dance';
  }
  if (beat.id === 'wardrobe') {
    catMode = 'sleep';
    catX = -1.95;
    catZ = 0.65;
    dogMode = 'sit';
    dogX = 1.95;
    dogZ = 0.7;
  } else if (beat.id === 'teachers_desk') {
    catMode = 'sit';
    catX = -2.5;
    catZ = 0.5;
    dogMode = 'sit';
    dogX = 2.5;
    dogZ = 0.5;
  } else if (beat.location === 'rooftop') {
    // Sit safely mid-roof, away from the parapet edge.
    catMode = beat.id === 'ben_plan' ? 'dance' : 'sit';
    catX = -2.25;
    catZ = 0.55;
    dogMode = beat.id === 'ben_plan' ? 'dance' : 'sit';
    dogX = 2.25;
    dogZ = 0.55;
  } else if (beat.id === 'sneeze_chain') {
    dogMode = 'chase';
    catMode = 'dance';
  } else if (beat.id === 'basketball') {
    catMode = 'sit';
    catX = clampX(hussX - 1.5);
    dogMode = 'dance';
  } else if (isEnding) {
    catMode = 'wave';
    catX = -2.1;
    catZ = 0.5;
    dogMode = 'wave';
    dogX = 0.15;
    dogZ = 0.6;
  }
  const animalPop =
    secondsIntoBeat < 0.4
      ? 0.55 +
        0.45 *
          spring({
            frame: Math.round(secondsIntoBeat * fps),
            fps,
            config: {damping: 10, stiffness: 200, mass: 0.7},
          })
      : 1;
  const animalTeleport =
    teleported && framesSinceTeleport !== null
      ? framesSinceTeleport / fps
      : null;

  // --- V7 ending hero freeze: last ~1s, Huss peeks back into a held cheer
  // pose (frame nearly frozen, tiny sway) with a confetti burst. No CTA.
  const totalSeconds = sceneData.durationInFrames / fps;
  const heroAge = timeNow - (totalSeconds - 1.05);
  const heroActive = isEnding && heroAge >= 0;
  let hussFrame = frame;
  if (heroActive) {
    hussVisible = true;
    const settle = Math.min(1, heroAge / 0.35);
    hussX = lerp(1.7, 1.12, easeInOutCubic(settle));
    hussZ = 0.1;
    hussAction = 'cheer';
    const heroStartFrame = Math.round((totalSeconds - 1.05) * fps);
    hussFrame =
      heroStartFrame + 9 + Math.round(Math.sin(heroAge * 5.2) * 1.6);
    catMode = 'dance';
    dogMode = 'dance';
  }

  // --- V7 beat props for Huss (location/beat data only, no script change).
  // Phone only when the beat text itself hints at one.
  const phoneHint = /phone|mobile|call|फ़ोन|मोबाइल/i.test(beat.text);
  let heldLeft: HeldProp | null = null;
  let heldRight: HeldProp | null = null;
  let backpack = false;
  if (!heroActive) {
    if (beat.location === 'street' || beat.location === 'classroom') {
      backpack = true;
    }
    if (beat.location === 'basketball' || beat.location === 'park') {
      heldRight = 'basketball';
    } else if (beat.location === 'classroom') {
      heldLeft = 'book';
      heldRight = 'pencil';
    } else if (beat.location === 'kitchen' && !isEnding) {
      heldRight = 'mug';
    } else if (beat.location === 'bedroom') {
      heldLeft = 'pillow';
    }
    if (phoneHint) {
      heldRight = 'phone';
    }
  }

  return (
    <>
      <color attach="background" args={[LOCATION_BG[beat.location]]} />
      <hemisphereLight
        args={['#d8ecff', '#9a8a68', 0.55 + 0.5 * lightLevel]}
      />
      <ambientLight intensity={0.22 + 0.28 * lightLevel} />
      <directionalLight
        position={[4.5, 7.5, 5.5]}
        intensity={0.7 + 1.15 * lightLevel}
        color="#fff0d6"
       
      />
      {/* Single soft point light for evening/night sets */}
      {beat.location === 'basketball' || beat.location === 'cinema' ? (
        <pointLight
          position={[0, 3.6, 2.5]}
          color="#ffd9a0"
          intensity={30}
          distance={16}
          decay={2}
        />
      ) : null}

      <CameraRig
        frame={frame}
        beat={beat}
        secondsIntoBeat={secondsIntoBeat}
        hussX={hussX}
        hussZ={hussZ}
        focusX={focusX}
        secondsSinceTeleport={
          teleported && framesSinceTeleport !== null
            ? framesSinceTeleport / fps
            : null
        }
      />
      <LocationSet location={beat.location} frame={frame} />
      <SetDetail frame={frame} indoor={INDOOR.has(beat.location)} />
      <FloatingCute frame={frame} />
      {beat.counter === 9 || beat.counter === 16 || beat.id === 'ending_loop' ? (
        <ConfettiBurst secondsSince={secondsIntoBeat} />
      ) : null}
      {heroActive ? <ConfettiBurst secondsSince={heroAge} /> : null}
      {INDOOR.has(beat.location) ? (
        <DustSparkles frame={frame} />
      ) : (
        <>
          <Birds frame={frame} />
          <Clouds frame={frame} />
        </>
      )}
      {beat.location === 'street' || beat.location === 'park' ? (
        <BackgroundExtras
          frame={frame}
          groundY={beat.location === 'park' ? 0.03 : 0.02}
        />
      ) : null}

      {beat.crowd
        ? CROWD_MEMBERS.map((member, i) => (
            <Avatar
              key={`crowd-${i}`}
              position={[
                member.x + Math.sin(frame * 0.07 + i * 1.7) * 0.3,
                0,
                crowdBaseZ + member.zOffset,
              ]}
              rotationY={member.x > 0 ? -0.18 : 0.18}
              action={
                ['wave', 'cheer', 'laugh', 'wave'][
                  (Math.floor(frame / 56) + i) % 4
                ]
              }
              expression="happy"
              frame={frame}
              variant="crowd"
              simple
              scaleOverride={0.95}
              groundY={beat.location === 'park' ? 0.03 : 0.02}
              torsoColorOverride={member.torso}
              hairColorOverride={member.hair}
              outfit={member.outfit}
              hairStyle={member.hairStyle}
              phaseOffset={i * 17}
            />
          ))
        : null}

      {showOther && beat.otherVariant ? (
        <Avatar
          position={[otherX, 0, otherZ]}
          rotationY={otherRotationY}
          action={otherAction}
          expression={otherExpression}
          frame={frame}
          variant={beat.otherVariant}
          groundY={beat.location === 'street' ? 0.115 : beat.location === 'park' ? 0.03 : 0.02}
          holdSide={beat.otherSide === 0 ? -1 : -beat.otherSide}
          mouth={otherMouth}
          stretchY={otherStretch}
          phaseOffset={31}
          lookYaw={beat.otherSide === 0 ? 0 : -beat.otherSide * 0.32}
        />
      ) : null}

      {hussVisible ? (
      <Avatar
        position={[hussX, 0, hussZ]}
        rotationY={hussRotationY + spinY}
        action={hussAction}
        expression={beat.hussExpression}
        frame={hussFrame}
        variant="huss"
        heldLeft={heldLeft}
        heldRight={heldRight}
        backpack={backpack}
        scaleOverride={hussScale}
        mouth={hussMouth}
        stretchY={hussStretch}
        forceBlink={forceBlink}
        groundY={beat.location === 'street' ? 0.115 : beat.location === 'park' ? 0.03 : 0.02}
        holdSide={beat.otherSide === 0 ? 1 : beat.otherSide}
        lookYaw={beat.otherVariant ? beat.otherSide * 0.3 : 0}
      />
      ) : null}


      {hussVisible ? (
        <EmotionFx
          x={hussX}
          z={hussZ}
          groundY={beat.location === 'street' ? 0.115 : beat.location === 'park' ? 0.03 : 0.02}
          expression={beat.hussExpression}
          action={hussAction}
          frame={frame}
          secondsIntoBeat={secondsIntoBeat}
          secondsSinceTeleport={
            teleported && framesSinceTeleport !== null
              ? framesSinceTeleport / fps
              : null
          }
        />
      ) : null}
      {beat.location === 'street' || beat.location === 'park' ? (
        <Petals frame={frame} />
      ) : null}
      <Animal
        kind="cat"
        x={catX}
        z={catZ}
        groundY={animalGroundY}
        frame={frame}
        mode={catMode}
        phase={0.7}
        popScale={animalPop}
        secondsSinceTeleport={animalTeleport}
      />
      <Animal
        kind="dog"
        x={dogX}
        z={dogZ}
        groundY={animalGroundY}
        frame={frame}
        mode={dogMode}
        phase={2.9}
        popScale={animalPop}
        secondsSinceTeleport={animalTeleport}
      />

      {teleported && framesSinceTeleport !== null ? (
        <TeleportRing
          x={isEnding ? 0.8 : beat.hussTo[0]}
          z={isEnding ? 0 : beat.hussTo[1]}
          secondsSince={framesSinceTeleport / fps}
        />
      ) : null}
    </>
  );
};

// ---------------------------------------------------------------------------
// Captions: one big word at a time, synced to words[]
// ---------------------------------------------------------------------------

function currentWord(words: Word[], time: number): Word | null {
  // Binary search for the last word that started at or before `time`.
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (words[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found === -1) {
    return null;
  }
  const word = words[found];
  if (time < word.end) {
    return word;
  }
  // Short gaps keep the last word; longer gaps show nothing.
  return time - word.end <= 0.15 ? word : null;
}

// ---------------------------------------------------------------------------
// Root composition component
// ---------------------------------------------------------------------------

export const RobloxStory: React.FC = () => {
  // Font gate with a hard fallback: wait briefly for the caption fonts so
  // the first captured frame never uses a fallback face, but ALWAYS clear
  // the delayRender within 5s. Run #31 shard 11 died on a 28s
  // "Waiting for fonts to load" delayRender timeout; a missing/slow font
  // must degrade to the fallback font, never stall the shard.
  const [fontHandle] = useState(() =>
    delayRender('Waiting for fonts to load'),
  );
  useEffect(() => {
    let cleared = false;
    const clear = () => {
      if (!cleared) {
        cleared = true;
        continueRender(fontHandle);
      }
    };
    const fallbackTimer = setTimeout(clear, 5000);
    if (typeof document !== 'undefined' && document.fonts?.load) {
      Promise.all([
        document.fonts.load("900 128px 'Noto Sans Devanagari'", 'शहर टेलीपोर्ट'),
        document.fonts.load("700 128px 'Noto Sans Devanagari'", 'शहर टेलीपोर्ट'),
      ])
        .then(clear)
        .catch(clear);
    } else {
      clear();
    }
    return () => clearTimeout(fallbackTimer);
  }, [fontHandle]);

  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const time = frame / fps;

  const beats = sceneData.beats;
  // Gap-safe: during inter-beat gaps keep showing the previous beat (never
  // flash the final beat); before the first beat show beat 0, after the
  // last beat's end keep the last beat.
  let beatIndex = 0;
  for (let i = 0; i < beats.length; i++) {
    if (time >= beats[i].start) {
      beatIndex = i;
    }
  }
  const beat = beats[beatIndex];
  const previousBeat = beatIndex > 0 ? beats[beatIndex - 1] : null;
  const beatDuration = Math.max(0.001, beat.end - beat.start);
  const secondsIntoBeat = Math.min(
    Math.max(0, time - beat.start),
    beatDuration + 0.3,
  );
  const progress = clamp01(secondsIntoBeat / beatDuration);
  const framesSinceBeatStart = Math.max(0, frame - Math.round(beat.start * fps));

  // Lights-off beats dim the whole frame (sets are unlit basic materials).
  const dimOpacity = beat.lightsOn
    ? 0
    : interpolate(secondsIntoBeat, [0, 0.25], [0, 0.42], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

  const word = currentWord(sceneData.words, time);
  // Hindi captions: strip trailing punctuation only (incl. danda ।);
  // never transform the word itself so Devanagari marks stay intact.
  const rawWord = word ? cleanCaptionWord(word.text) : '';
  // ★ (not emoji) so it renders in Noto Sans on the runner.
  const wordText = ['पॉप', 'धड़ाम', 'वाह'].includes(rawWord)
    ? `${rawWord} ★`
    : rawWord;
  const wordAge = word ? Math.max(0, time - word.start) : 0;
  const wordPop = word
    ? spring({
        frame: Math.round(wordAge * fps),
        fps,
        config: {damping: 13, stiffness: 260, mass: 0.55},
      })
    : 1;
  const wordScale = word ? 0.72 + 0.28 * wordPop : 1;
  const wordLift = word ? (1 - wordPop) * 26 : 0;
  const wordTilt = word ? (1 - wordPop) * -2.2 : 0;

  const counterSpring =
    beat.counter !== null
      ? spring({
          frame: framesSinceBeatStart,
          fps,
          config: {damping: 11, stiffness: 190, mass: 0.7},
        })
      : 0;
  const counterScale = 0.6 + 0.4 * counterSpring;

  // V6 hook title card: rule title pops in for the first ~2s (roblox style
  // only; Oggy untouched). Title text comes from existing scene data;
  // emoji stripped so the runner font never shows boxes, Devanagari kept.
  const hookTitle = (sceneData.title ?? sceneData.topic ?? '')
    .replace(/[^\p{L}\p{N}\s.,!?।'\u2019-]/gu, '')
    .trim();
  const showHook =
    sceneData.videoStyle !== 'oggy_cartoon' && hookTitle.length > 0 && time < 2;
  const hookSpring = spring({
    frame,
    fps,
    config: {damping: 12, stiffness: 170, mass: 0.8},
  });
  const hookOpacity = interpolate(time, [1.55, 2], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // V7 ending recap chip: title + final teleport counter in the last ~1s.
  const totalSeconds = sceneData.durationInFrames / fps;
  const recapAge = time - (totalSeconds - 1.05);
  const showRecap =
    sceneData.videoStyle !== 'oggy_cartoon' &&
    beat.id === 'ending_loop' &&
    recapAge >= 0 &&
    hookTitle.length > 0;
  const recapSpring = spring({
    frame: Math.max(0, Math.round(recapAge * fps)),
    fps,
    config: {damping: 11, stiffness: 180, mass: 0.75},
  });

  return (
    <AbsoluteFill style={{backgroundColor: LOCATION_BG[beat.location]}}>
      {sceneData.videoStyle === 'oggy_cartoon' ? (
        <OggyCartoon
          frame={frame}
          fps={fps}
          beat={beat}
          progress={progress}
          secondsIntoBeat={secondsIntoBeat}
        />
      ) : (
      <ThreeCanvas
        width={1080}
        height={1920}
        dpr={1}
        gl={{antialias: false, stencil: false, powerPreference: 'high-performance'}}
        camera={{fov: 42, position: [0, 1.62, 5.2], near: 0.1, far: 70}}
      >
        <Scene
          frame={frame}
          fps={fps}
          beat={beat}
          previousBeat={previousBeat}
          progress={progress}
          secondsIntoBeat={secondsIntoBeat}
        />
      </ThreeCanvas>
      )}

      <Audio src={staticFile('voiceover.mp3')} />

      {dimOpacity > 0 ? (
        <AbsoluteFill
          style={{backgroundColor: '#060a1c', opacity: dimOpacity, pointerEvents: 'none'}}
        />
      ) : null}

      {/* Teleport counter chip */}
      {beat.counter !== null ? (
        <div
          style={{
            position: 'absolute',
            top: '4.5%',
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              backgroundColor: 'rgba(0,0,0,0.55)',
              borderRadius: 999,
              padding: '13px 34px',
              fontFamily: DEVANAGARI_FONT_STACK,
              fontWeight: 900,
              fontSize: 45,
              letterSpacing: 0,
              color: '#FFD91A',
              transform: `scale(${counterScale})`,
            }}
          >
            {`★ ${sceneData.counterLabel}: ${beat.counter} ★`}
          </div>
        </div>
      ) : null}

      {/* V6 hook title card (first ~2s, above the face, below counter chip) */}
      {showHook ? (
        <div
          style={{
            position: 'absolute',
            top: '11%',
            left: '7%',
            right: '7%',
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            opacity: hookOpacity,
          }}
        >
          <div
            style={{
              backgroundColor: 'rgba(10,16,38,0.62)',
              border: '5px solid #FFD91A',
              borderRadius: 36,
              padding: '26px 38px',
              textAlign: 'center',
              ...shapingSafeTextStyle(hookTitle),
              fontWeight: 900,
              fontSize: graphemeLength(hookTitle) > 42 ? 58 : 72,
              lineHeight: 1.14,
              color: '#ffffff',
              textShadow: '0 4px 0 rgba(0,0,0,.55)',
              transform: `scale(${0.7 + 0.3 * hookSpring}) rotate(${-1.5 + 1.5 * hookSpring}deg)`,
            }}
          >
            {hookTitle}
          </div>
        </div>
      ) : null}

      {/* V7 ending recap chip (title + counter recap, no CTA text) */}
      {showRecap ? (
        <div
          style={{
            position: 'absolute',
            top: '11%',
            left: '7%',
            right: '7%',
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              backgroundColor: 'rgba(10,16,38,0.66)',
              border: '5px solid #FFD91A',
              borderRadius: 36,
              padding: '24px 38px',
              textAlign: 'center',
              fontFamily: DEVANAGARI_FONT_STACK,
              fontWeight: 900,
              lineHeight: 1.16,
              color: '#ffffff',
              textShadow: '0 4px 0 rgba(0,0,0,.55)',
              transform: `scale(${0.7 + 0.3 * recapSpring}) rotate(${-1.5 + 1.5 * recapSpring}deg)`,
            }}
          >
            <div
              style={{
                ...shapingSafeTextStyle(hookTitle),
                fontSize: graphemeLength(hookTitle) > 42 ? 52 : 64,
              }}
            >
              {hookTitle}
            </div>
            {beat.counter !== null ? (
              <div style={{fontSize: 58, color: '#FFD91A', marginTop: 8}}>
                {`★ ${sceneData.counterLabel}: ${beat.counter} ★`}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* One-word caption */}
      {word && wordText ? (
        <div
          style={{
            position: 'absolute',
            top: '68%',
            left: 24,
            right: 24,
            textAlign: 'center',
            // Grapheme-safe: letterSpacing 0 + no uppercase transform
            // for Devanagari, or Chromium breaks matra/conjunct shaping
            // and vowel signs disappear. paintOrder keeps the thick
            // stroke behind the fill so it cannot eat thin matras.
            ...shapingSafeTextStyle(wordText),
            fontWeight: 900,
            fontSize: captionFontSize(wordText),
            lineHeight: 1.08,
            color: '#FFD91A',
            WebkitTextStroke: '8px #000',
            paintOrder: 'stroke fill',
            textShadow:
              '0 6px 0 #000, 6px 0 0 #000, -6px 0 0 #000, 0 -6px 0 #000, 0 10px 22px rgba(0,0,0,.4)',
            transform: `translateY(calc(-50% + ${wordLift}px)) scale(${wordScale}) rotate(${wordTilt}deg)`,
            pointerEvents: 'none',
          }}
        >
          {wordText}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
