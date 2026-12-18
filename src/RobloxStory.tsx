import React, {useLayoutEffect, useMemo} from 'react';
import {
  AbsoluteFill,
  Audio,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import sceneJson from '../public/scene.json';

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
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createFaceTexture(expression: Expression, blink = false): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.strokeStyle = '#1a1a1a';
  ctx.fillStyle = '#1a1a1a';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';

  const blush = () => {
    ctx.fillStyle = 'rgba(255,120,120,0.45)';
    ctx.beginPath();
    ctx.ellipse(48, 155, 21, 12, 0, 0, Math.PI * 2);
    ctx.ellipse(208, 155, 21, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
  };
  const nose = () => {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(132, 128);
    ctx.quadraticCurveTo(140, 142, 128, 146);
    ctx.stroke();
    ctx.lineWidth = 9;
  };
  const closedEyes = () => {
    ctx.beginPath();
    ctx.arc(82, 98, 22, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(174, 98, 22, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  };
  const dotEyes = () => {
    ctx.beginPath();
    ctx.arc(82, 105, 11, 0, Math.PI * 2);
    ctx.arc(174, 105, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(86, 101, 3.5, 0, Math.PI * 2);
    ctx.arc(178, 101, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
  };
  const brows = () => {
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(58, 72);
    ctx.quadraticCurveTo(82, 62, 106, 72);
    ctx.moveTo(150, 72);
    ctx.quadraticCurveTo(174, 62, 198, 72);
    ctx.stroke();
    ctx.lineWidth = 9;
  };

  if (expression === 'normal') {
    brows();
    if (blink) {
      closedEyes();
    } else {
      dotEyes();
    }
    nose();
    blush();
    // Smile with a teeth hint
    ctx.beginPath();
    ctx.arc(128, 148, 44, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(104, 178, 48, 12);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 4;
    ctx.strokeRect(104, 178, 48, 12);
    ctx.beginPath();
    ctx.moveTo(128, 178);
    ctx.lineTo(128, 190);
    ctx.stroke();
  } else if (expression === 'happy') {
    brows();
    // Closed happy ^ ^ eyes
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(82, 116, 24, 1.08 * Math.PI, 1.92 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(174, 116, 24, 1.08 * Math.PI, 1.92 * Math.PI);
    ctx.stroke();
    ctx.lineWidth = 9;
    nose();
    blush();
    // Big open grin: dark mouth, white teeth, pink tongue
    ctx.beginPath();
    ctx.arc(128, 152, 52, 0.05 * Math.PI, 0.95 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(84, 152, 88, 20);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(106, 152);
    ctx.lineTo(106, 172);
    ctx.moveTo(128, 152);
    ctx.lineTo(128, 172);
    ctx.moveTo(150, 152);
    ctx.lineTo(150, 172);
    ctx.stroke();
    ctx.fillStyle = '#ff7d9c';
    ctx.beginPath();
    ctx.ellipse(128, 196, 26, 12, 0, 0, Math.PI);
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
    ctx.moveTo(52, 58);
    ctx.lineTo(110, 86);
    ctx.moveTo(204, 58);
    ctx.lineTo(146, 86);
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
    // Wide eyes with small pupils
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(80, 100, 26, 32, 0, 0, Math.PI * 2);
    ctx.ellipse(176, 100, 26, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(80, 108, 8, 0, Math.PI * 2);
    ctx.arc(176, 108, 8, 0, Math.PI * 2);
    ctx.fill();
    // Raised brows
    ctx.beginPath();
    ctx.moveTo(52, 52);
    ctx.lineTo(108, 40);
    ctx.moveTo(204, 52);
    ctx.lineTo(148, 40);
    ctx.stroke();
    nose();
    // Open screaming mouth with teeth
    ctx.beginPath();
    ctx.ellipse(128, 192, 30, 40, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(106, 158, 44, 14);
    ctx.fillRect(112, 214, 32, 12);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(121, 158);
    ctx.lineTo(121, 172);
    ctx.moveTo(136, 158);
    ctx.lineTo(136, 172);
    ctx.stroke();
    // Sweat drop
    ctx.fillStyle = '#4db8ff';
    ctx.beginPath();
    ctx.moveTo(224, 60);
    ctx.quadraticCurveTo(244, 96, 224, 108);
    ctx.quadraticCurveTo(204, 96, 224, 60);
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
    ctx.font = `900 ${fontSize}px 'Arial Black', Arial, sans-serif`;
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

function createCapTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 160);
  ctx.fillStyle = '#1b5bd7';
  ctx.fillRect(0, 0, 256, 160);
  ctx.font = "900 118px 'Arial Black', Arial, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText('H', 128, 86);
  ctx.fillStyle = '#ffd91a';
  ctx.fillText('H', 128, 86);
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
  ctx.font = "900 92px 'Arial Black', Arial, sans-serif";
  ctx.fillStyle = '#ffd91a';
  ctx.fillText('NO BLINKING!', 512, 300);
  ctx.strokeStyle = '#f4f7f2';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(240, 345);
  ctx.lineTo(784, 345);
  ctx.stroke();
  ctx.font = "700 52px 'Comic Sans MS', cursive";
  ctx.fillStyle = '#bfe0ff';
  ctx.fillText('Huss was here', 512, 410);
  return toTexture(canvas);
}

function createCityWindowsTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#cfd6e4';
  ctx.fillRect(0, 0, 256, 512);
  // Deterministic pseudo-random lit windows
  let seed = 42;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = rand() > 0.45 ? '#ffd91a' : '#5d6b8a';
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
      const phase = frame * 0.34;
      const swing = Math.sin(phase) * 0.68;
      return {
        ...base,
        armLX: swing * 0.85,
        armRX: -swing * 0.85,
        elbowL: 0.55 + Math.max(0, -Math.sin(phase)) * 0.45,
        elbowR: 0.55 + Math.max(0, Math.sin(phase)) * 0.45,
        legLX: -swing,
        legRX: swing,
        kneeL: 0.12 + Math.max(0, Math.sin(phase - 0.6)) * 0.95,
        kneeR: 0.12 + Math.max(0, Math.sin(phase + Math.PI - 0.6)) * 0.95,
        bobY: Math.abs(Math.sin(phase)) * 0.055,
        leanX: 0.07,
        rollZ: Math.sin(phase) * 0.05,
        squashY: 1 - Math.abs(Math.cos(phase)) * 0.035,
        headPitch: Math.sin(phase * 2) * 0.045,
        headYaw: Math.sin(t * 0.9) * 0.12,
      };
    }
    case 'run': {
      const phase = frame * 0.65;
      const swing = Math.sin(phase) * 1.05;
      return {
        ...base,
        armLX: swing,
        armRX: -swing,
        armLZ: -0.28,
        armRZ: 0.28,
        elbowL: 1.25 + Math.sin(phase) * 0.22,
        elbowR: 1.25 - Math.sin(phase) * 0.22,
        legLX: -swing,
        legRX: swing,
        kneeL: 0.25 + Math.max(0, Math.sin(phase - 0.5)) * 1.45,
        kneeR: 0.25 + Math.max(0, Math.sin(phase + Math.PI - 0.5)) * 1.45,
        bobY: Math.abs(Math.sin(phase)) * 0.14,
        leanX: 0.3,
        rollZ: Math.sin(phase) * 0.07,
        squashY: 1 + Math.sin(phase * 2) * 0.055,
        headPitch: 0.14 + Math.sin(phase * 2) * 0.05,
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
        armRX: -Math.PI / 2 + Math.sin(t * 13) * 0.07,
        armRZ: -0.05,
        elbowR: 0.06,
        armLX: 0.1,
        armLZ: -0.62,
        elbowL: 1.55,
        kneeL: 0.18,
        kneeR: 0.18,
        bobY: bounce * 0.075,
        squashY: 0.95 + bounce * 0.09,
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
        armLZ: -2.75 + Math.sin(t * 14) * 0.14,
        armRZ: 2.75 - Math.sin(t * 14) * 0.14,
        elbowL: 0.3 + Math.sin(t * 14) * 0.18,
        elbowR: 0.3 - Math.sin(t * 14) * 0.18,
        legLX: -0.28,
        legRX: 0.28,
        kneeL: 0.35 + (1 - jump) * 0.4,
        kneeR: 0.35 + (1 - jump) * 0.4,
        bobY: jump * 0.24,
        squashY: 0.93 + jump * 0.14,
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
        kneeR: 0.3 + tap * 0.35,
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
        squashY: 1 + jump * 0.07 - (1 - jump) * 0.05,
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
    case 'idle':
    default: {
      const breath = Math.sin(t * 2.1);
      const look = Math.sin(t * 0.55);
      return {
        ...base,
        armLX: Math.sin(t * 2) * 0.1,
        armRX: Math.sin(t * 2 + 0.7) * 0.1,
        elbowL: 0.24 + Math.sin(t * 2) * 0.07,
        elbowR: 0.24 + Math.sin(t * 2 + 0.7) * 0.07,
        kneeL: 0.08,
        kneeR: 0.08,
        bobY: breath * 0.022,
        squashY: 1 + breath * 0.013,
        rollZ: Math.sin(t * 0.8) * 0.035,
        headYaw: look * look * look * 0.38,
        headPitch: Math.sin(t * 1.3) * 0.05,
        headTiltZ: Math.sin(t * 1.1) * 0.045,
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
    skin: '#f5cd30',
    torso: '#1b5bd7',
    legs: '#1b5bd7',
    hair: '#5a3a1a',
    sleeve: '#1b5bd7',
    cuff: '#ffffff',
    shoe: '#ffffff',
    legCuff: '#ffffff',
    scale: 1,
    armWidth: 1,
  },
  ben: {
    skin: '#f5cd30',
    torso: '#d7261e',
    legs: '#2743c7',
    hair: '#141414',
    sleeve: '#d7261e',
    cuff: '#ffffff',
    shoe: '#191919',
    legCuff: '#7a4a26',
    scale: 1,
    armWidth: 1,
  },
  mom: {
    skin: '#f5cd30',
    torso: '#ff7fb0',
    legs: '#f5cd30',
    hair: '#6b3f1d',
    sleeve: '#ff7fb0',
    cuff: '#ffffff',
    shoe: '#d7261e',
    legCuff: '#f5cd30',
    scale: 0.98,
    armWidth: 0.92,
  },
  teacher: {
    skin: '#f5cd30',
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
    skin: '#f5cd30',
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
    skin: '#f5cd30',
    torso: '#e63b4e',
    legs: '#f5cd30',
    hair: '#17120e',
    sleeve: '#e63b4e',
    cuff: '#ffffff',
    shoe: '#ffffff',
    legCuff: '#f5cd30',
    scale: 0.94,
    armWidth: 0.9,
  },
  crowd: {
    skin: '#f5cd30',
    torso: '#3ec6e0',
    legs: '#2743c7',
    hair: '#3a2a18',
    sleeve: '#3ec6e0',
    cuff: '#ffffff',
    shoe: '#ffffff',
    legCuff: '#1d338f',
    scale: 0.92,
    armWidth: 1,
  },
};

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
}) => {
  const faceTextures = useMemo(
    () => ({
      open: createFaceTexture(expression, false),
      blink: createFaceTexture(expression, true),
    }),
    [expression],
  );
  const zzzTexture = useMemo(createZzzTexture, []);
  const capTexture = useMemo(createCapTexture, []);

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
  const canBlink = expression === 'normal' || expression === 'determined';
  const blinking =
    canBlink && (forceBlink || (localFrame + blinkPhase) % 96 < 4);
  const faceTexture = blinking ? faceTextures.blink : faceTextures.open;
  const sweatProgress = (localFrame % 30) / 30;
  const bubbleScale = 0.075 + (Math.sin(t * 1.55) * 0.5 + 0.5) * 0.075;
  const upperArmLen = 0.44;
  const forearmLen = 0.38;
  const armW = 0.34 * config.armWidth;

  const renderLeg = (side: 'L' | 'R') => {
    const hipX = side === 'L' ? -0.24 : 0.24;
    const legX = side === 'L' ? pose.legLX : pose.legRX;
    const knee = side === 'L' ? pose.kneeL : pose.kneeR;
    const outerX = (side === 'L' ? -1 : 1) * 0.215;
    return (
      <group position={[hipX, 0.86, 0]} rotation={[legX, 0, 0]}>
        <mesh position={[0, -0.2, 0]}>
          <boxGeometry args={[0.42, 0.4, 0.45]} />
          <meshLambertMaterial color={legColor} />
        </mesh>
        {/* Huss tracksuit white side stripe */}
        {variant === 'huss' && !simple ? (
          <mesh position={[outerX, -0.2, 0]}>
            <boxGeometry args={[0.03, 0.4, 0.11]} />
            <meshLambertMaterial color="#ffffff" />
          </mesh>
        ) : null}
        <group position={[0, -0.4, 0]} rotation={[knee, 0, 0]}>
          <mesh position={[0, -0.16, 0]}>
            <boxGeometry args={[0.4, 0.32, 0.43]} />
            <meshLambertMaterial color={legColor} />
          </mesh>
          {variant === 'huss' && !simple ? (
            <mesh position={[outerX, -0.16, 0]}>
              <boxGeometry args={[0.03, 0.32, 0.11]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
          ) : null}
          {!simple ? (
            <mesh position={[0, -0.3, 0]}>
              <boxGeometry args={[0.44, 0.09, 0.47]} />
              <meshLambertMaterial color={config.legCuff} />
            </mesh>
          ) : null}
          <mesh position={[0, -0.38, 0.07]}>
            <boxGeometry args={[0.44, 0.12, 0.62]} />
            <meshLambertMaterial color={config.shoe} />
          </mesh>
          {!simple ? (
            <mesh position={[0, -0.435, 0.07]}>
              <boxGeometry args={[0.46, 0.035, 0.64]} />
              <meshLambertMaterial color="#c9ced6" />
            </mesh>
          ) : null}
          {variant === 'huss' && !simple ? (
            <mesh position={[0, -0.36, 0.1]}>
              <boxGeometry args={[0.455, 0.045, 0.3]} />
              <meshLambertMaterial color="#ffd91a" />
            </mesh>
          ) : null}
        </group>
      </group>
    );
  };

  const renderArm = (side: 'L' | 'R') => {
    const shoulderX = side === 'L' ? -0.68 : 0.68;
    const armX = side === 'L' ? pose.armLX : pose.armRX;
    const armZ = side === 'L' ? pose.armLZ : pose.armRZ;
    const elbow = side === 'L' ? pose.elbowL : pose.elbowR;
    return (
      <group position={[shoulderX, 1.64, 0]} rotation={[armX, 0, armZ]}>
        <mesh position={[0, -upperArmLen / 2, 0]}>
          <boxGeometry args={[armW, upperArmLen, 0.4]} />
          <meshLambertMaterial color={sleeveColor} />
        </mesh>
        <group position={[0, -upperArmLen, 0]} rotation={[-elbow, 0, 0]}>
          {!simple ? (
            <mesh position={[0, -0.03, 0]}>
              <boxGeometry args={[armW + 0.03, 0.1, 0.43]} />
              <meshLambertMaterial color={config.cuff} />
            </mesh>
          ) : null}
          <mesh position={[0, -forearmLen / 2, 0]}>
            <boxGeometry args={[armW - 0.02, forearmLen, 0.38]} />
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
            <boxGeometry args={[0.3, 0.16, 0.34]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
        </group>
      </group>
    );
  };

  const torsoDetails = () => {
    switch (variant) {
      case 'huss':
        return (
          <group>
            {/* White zipper + chest stripe */}
            <mesh position={[0, 1.28, 0.262]}>
              <boxGeometry args={[0.07, 0.86, 0.03]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
            <mesh position={[0, 1.56, 0.262]}>
              <boxGeometry args={[0.98, 0.11, 0.03]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
            {/* White side stripes */}
            {[-0.505, 0.505].map((stripeX) => (
              <mesh key={`side-stripe-${stripeX}`} position={[stripeX, 1.27, 0]}>
                <boxGeometry args={[0.03, 0.88, 0.12]} />
                <meshLambertMaterial color="#ffffff" />
              </mesh>
            ))}
            {!simple ? (
              <mesh position={[0.27, 1.38, 0.27]}>
                <boxGeometry args={[0.2, 0.16, 0.035]} />
                <meshLambertMaterial color="#ffd91a" />
              </mesh>
            ) : null}
          </group>
        );
      case 'ben': {
        const scarfSway = Math.sin(t * 3.4 - 0.6) * 0.16;
        return (
          <group>
            <mesh position={[0, 1.27, 0.262]}>
              <boxGeometry args={[0.34, 0.82, 0.03]} />
              <meshLambertMaterial color="#f4f4f4" />
            </mesh>
            {[-0.34, 0.34].map((stripeX) => (
              <mesh key={`jacket-stripe-${stripeX}`} position={[stripeX, 1.27, 0.265]}>
                <boxGeometry args={[0.11, 0.86, 0.035]} />
                <meshLambertMaterial color="#ffffff" />
              </mesh>
            ))}
            <mesh position={[0, 1.71, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.33, 0.11, 8, 16]} />
              <meshLambertMaterial color="#1e9e57" />
            </mesh>
            {!simple ? (
              <group position={[0.27, 1.66, 0.3]} rotation={[scarfSway * 0.6, 0, scarfSway]}>
                <mesh position={[0, -0.27, 0]}>
                  <boxGeometry args={[0.22, 0.54, 0.06]} />
                  <meshLambertMaterial color="#1e9e57" />
                </mesh>
                <mesh position={[0, -0.5, 0.005]}>
                  <boxGeometry args={[0.22, 0.09, 0.065]} />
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
            <mesh position={[0, 0.84, 0]}>
              <coneGeometry args={[0.68, 0.72, 12, 1, true]} />
              <meshLambertMaterial color="#ff7fb0" side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 1.18, 0]}>
              <boxGeometry args={[1.02, 0.1, 0.52]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
            {/* White collar */}
            {[-1, 1].map((dir) => (
              <mesh
                key={`collar-${dir}`}
                position={[dir * 0.14, 1.64, 0.262]}
                rotation={[0, 0, dir * 0.6]}
              >
                <boxGeometry args={[0.3, 0.09, 0.03]} />
                <meshLambertMaterial color="#ffffff" />
              </mesh>
            ))}
            {!simple ? (
              <mesh position={[0, 1.48, 0.27]}>
                <torusGeometry args={[0.13, 0.028, 6, 14]} />
                <meshLambertMaterial color="#ffd91a" emissive="#7a5c00" emissiveIntensity={0.4} />
              </mesh>
            ) : null}
          </group>
        );
      case 'teacher':
        return (
          <group>
            <mesh position={[0, 1.28, 0.262]}>
              <boxGeometry args={[0.36, 0.86, 0.03]} />
              <meshLambertMaterial color="#f4f4f4" />
            </mesh>
            {/* Red tie + knot */}
            <mesh position={[0, 1.32, 0.285]}>
              <boxGeometry args={[0.13, 0.62, 0.035]} />
              <meshLambertMaterial color="#c81e1e" />
            </mesh>
            <mesh position={[0, 1.66, 0.285]} rotation={[0, 0, Math.PI / 4]}>
              <boxGeometry args={[0.15, 0.15, 0.04]} />
              <meshLambertMaterial color="#a31616" />
            </mesh>
            {/* Lapels */}
            {[-1, 1].map((dir) => (
              <mesh
                key={`lapel-${dir}`}
                position={[dir * 0.3, 1.52, 0.262]}
                rotation={[0, 0, dir * 0.35]}
              >
                <boxGeometry args={[0.16, 0.42, 0.03]} />
                <meshLambertMaterial color="#454d58" />
              </mesh>
            ))}
            {!simple ? (
              <mesh position={[-0.38, 1.44, 0.27]}>
                <boxGeometry args={[0.14, 0.1, 0.03]} />
                <meshLambertMaterial color="#ffd91a" />
              </mesh>
            ) : null}
          </group>
        );
      case 'bully':
        return (
          <group>
            <mesh position={[0, 1.05, 0.262]}>
              <boxGeometry args={[0.98, 0.2, 0.03]} />
              <meshLambertMaterial color="#d7261e" />
            </mesh>
            {/* Gold chain + pendant */}
            <mesh position={[0, 1.52, 0.24]} rotation={[0.5, 0, 0]}>
              <torusGeometry args={[0.27, 0.045, 8, 18]} />
              <meshLambertMaterial color="#f2c531" emissive="#7a5200" emissiveIntensity={0.45} />
            </mesh>
            {!simple ? (
              <mesh position={[0, 1.26, 0.3]} rotation={[0, 0, Math.PI / 4]}>
                <boxGeometry args={[0.17, 0.17, 0.05]} />
                <meshLambertMaterial color="#ffd91a" emissive="#7a5200" emissiveIntensity={0.5} />
              </mesh>
            ) : null}
          </group>
        );
      case 'girl':
        return (
          <group>
            <mesh position={[0, 0.84, 0]}>
              <coneGeometry args={[0.66, 0.72, 12, 1, true]} />
              <meshLambertMaterial color="#e63b4e" side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 1.18, 0]}>
              <boxGeometry args={[1.02, 0.1, 0.52]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
            {!simple ? (
              <mesh position={[0, 1.48, 0.27]} rotation={[0, 0, Math.PI / 4]}>
                <boxGeometry args={[0.18, 0.18, 0.04]} />
                <meshLambertMaterial color="#ff8fab" />
              </mesh>
            ) : null}
          </group>
        );
      case 'crowd':
      default:
        return (
          <mesh position={[0, 1.5, 0.262]}>
            <boxGeometry args={[0.98, 0.14, 0.03]} />
            <meshLambertMaterial color="#ffffff" />
          </mesh>
        );
    }
  };

  const glasses = (square: boolean) => (
    <group>
      {[-0.13, 0.13].map((lensX) =>
        square ? (
          <mesh key={`lens-${lensX}`} position={[lensX, 0.38, 0.315]}>
            <boxGeometry args={[0.26, 0.2, 0.03]} />
            <meshLambertMaterial color="#22262c" transparent opacity={0.28} />
          </mesh>
        ) : (
          <mesh key={`lens-${lensX}`} position={[lensX, 0.36, 0.335]}>
            <torusGeometry args={[0.13, 0.022, 8, 20]} />
            <meshLambertMaterial color="#22262c" />
          </mesh>
        ),
      )}
      <mesh position={[0, 0.4, 0.33]}>
        <boxGeometry args={[0.12, 0.04, 0.03]} />
        <meshLambertMaterial color="#22262c" />
      </mesh>
    </group>
  );

  const spikyHair = (spikeHeight: number) => (
    <group>
      <mesh position={[0, 0.63, -0.02]}>
        <boxGeometry args={[0.68, 0.17, 0.64]} />
        <meshLambertMaterial color={hairColor} />
      </mesh>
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
          <meshLambertMaterial color={hairColor} />
        </mesh>
      ))}
    </group>
  );

  const headDetails = () => {
    switch (variant) {
      case 'huss':
        return (
          <group>
            {[-0.33, 0.33].map((hairX) => (
              <mesh key={`huss-hair-${hairX}`} position={[hairX, 0.42, 0]}>
                <boxGeometry args={[0.09, 0.36, 0.56]} />
                <meshLambertMaterial color={hairColor} />
              </mesh>
            ))}
            {/* Forward blue cap with yellow H */}
            <group
              rotation={[
                Math.sin(t * 4.4 - 1.1) * 0.03,
                0,
                Math.sin(t * 3.1 - 0.9) * 0.03,
              ]}
            >
              <mesh position={[0, 0.68, -0.02]}>
                <boxGeometry args={[0.72, 0.2, 0.68]} />
                <meshLambertMaterial color="#1b5bd7" />
              </mesh>
              <mesh position={[0, 0.68, 0.325]}>
                <planeGeometry args={[0.4, 0.19]} />
                <meshLambertMaterial map={capTexture} />
              </mesh>
              <mesh position={[0, 0.6, 0.5]}>
                <boxGeometry args={[0.58, 0.06, 0.4]} />
                <meshLambertMaterial color="#14449e" />
              </mesh>
              {!simple ? (
                <mesh position={[0, 0.8, -0.02]}>
                  <boxGeometry args={[0.16, 0.07, 0.16]} />
                  <meshLambertMaterial color="#ffd91a" />
                </mesh>
              ) : null}
            </group>
          </group>
        );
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
              <boxGeometry args={[0.68, 0.2, 0.64]} />
              <meshLambertMaterial color={hairColor} />
            </mesh>
            {[-0.33, 0.33].map((hairX) => (
              <mesh key={`mom-hair-${hairX}`} position={[hairX, 0.38, -0.05]}>
                <boxGeometry args={[0.09, 0.42, 0.52]} />
                <meshLambertMaterial color={hairColor} />
              </mesh>
            ))}
            {/* Bun */}
            <mesh position={[0, 0.8, -0.3]}>
              <sphereGeometry args={[0.21, 10, 8]} />
              <meshLambertMaterial color={hairColor} />
            </mesh>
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
                <meshLambertMaterial color={hairColor} />
              </mesh>
            ))}
            <mesh position={[0, 0.52, -0.3]}>
              <boxGeometry args={[0.64, 0.42, 0.08]} />
              <meshLambertMaterial color={hairColor} />
            </mesh>
            {!simple ? glasses(true) : null}
            {/* Stern moustache */}
            <mesh position={[0, 0.17, 0.3]}>
              <boxGeometry args={[0.32, 0.07, 0.03]} />
              <meshLambertMaterial color={hairColor} />
            </mesh>
          </group>
        );
      case 'bully':
        return (
          <group>
            {spikyHair(0.46)}
            {/* Sunglasses */}
            {[-0.15, 0.15].map((lensX) => (
              <mesh key={`shades-${lensX}`} position={[lensX, 0.38, 0.315]}>
                <boxGeometry args={[0.27, 0.17, 0.045]} />
                <meshLambertMaterial color="#0a0a0f" />
              </mesh>
            ))}
            <mesh position={[0, 0.42, 0.315]}>
              <boxGeometry args={[0.1, 0.045, 0.04]} />
              <meshLambertMaterial color="#0a0a0f" />
            </mesh>
            {!simple ? (
              <mesh position={[-0.18, 0.42, 0.345]} rotation={[0, 0, -0.5]}>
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
              <boxGeometry args={[0.68, 0.2, 0.64]} />
              <meshLambertMaterial color={hairColor} />
            </mesh>
            {/* Long hair: back panel + sides */}
            <mesh position={[0, -0.05, -0.32]}>
              <boxGeometry args={[0.66, 1.05, 0.14]} />
              <meshLambertMaterial color={hairColor} />
            </mesh>
            {[-0.34, 0.34].map((hairX) => (
              <mesh key={`girl-hair-${hairX}`} position={[hairX, 0.12, 0.02]}>
                <boxGeometry args={[0.1, 0.85, 0.5]} />
                <meshLambertMaterial color={hairColor} />
              </mesh>
            ))}
            {/* Bow */}
            {!simple ? (
              <group position={[0.26, 0.78, 0.14]}>
                {[-1, 1].map((dir) => (
                  <mesh
                    key={`bow-${dir}`}
                    position={[dir * 0.13, 0, 0]}
                    rotation={[0, 0, dir * 0.5]}
                  >
                    <coneGeometry args={[0.11, 0.24, 8]} />
                    <meshLambertMaterial color="#ff8fab" />
                  </mesh>
                ))}
                <mesh>
                  <sphereGeometry args={[0.07, 8, 6]} />
                  <meshLambertMaterial color="#e63b4e" />
                </mesh>
              </group>
            ) : null}
          </group>
        );
      case 'crowd':
      default:
        return (
          <mesh position={[0, 0.62, -0.03]}>
            <boxGeometry args={[0.68, 0.2, 0.64]} />
            <meshLambertMaterial color={hairColor} />
          </mesh>
        );
    }
  };

  const squashXZ = 1 / Math.sqrt(pose.squashY);

  return (
    <group
      position={[
        position[0] + pose.shakeX,
        position[1] + pose.bobY + pose.crouchY,
        position[2],
      ]}
      rotation={[0, rotationY, 0]}
      scale={scale}
    >
      <group
        rotation={[pose.leanX, pose.bodyYaw, pose.rollZ]}
        scale={[squashXZ, pose.squashY, squashXZ]}
      >
        {renderLeg('L')}
        {renderLeg('R')}

        <mesh position={[0, 1.27, 0]}>
          <boxGeometry args={[1.0, 0.9, 0.5]} />
          <meshLambertMaterial color={torsoColor} />
        </mesh>
        {torsoDetails()}

        {renderArm('L')}
        {renderArm('R')}

        <group
          position={[0, 1.74, 0]}
          rotation={[pose.headPitch, pose.headYaw, pose.headTiltZ]}
        >
          <mesh position={[0, 0.31, 0]}>
            <boxGeometry args={[0.62, 0.62, 0.58]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
          <mesh position={[0, 0.31, 0.296]}>
            <planeGeometry args={[0.58, 0.58]} />
            <meshLambertMaterial map={faceTexture} transparent />
          </mesh>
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

        {action === 'sleeping' ? (
          <sprite
            position={[0.55 + zzzProgress * 0.35, 2.75 + zzzProgress * 0.85, 0.25]}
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
  );
};

// ---------------------------------------------------------------------------
// Location sets — bright pastel, meshBasicMaterial only (flat, no lighting
// cost); characters are the only Lambert-shaded things in frame.
// Each set is kept to roughly <= 45 meshes, mostly behind z <= -2.
// ---------------------------------------------------------------------------

interface BoxProps {
  p: Vec3;
  s: Vec3;
  c: string;
  r?: Vec3;
  map?: THREE.Texture;
}

const B: React.FC<BoxProps> = ({p, s, c, r, map}) => (
  <mesh position={p} rotation={r}>
    <boxGeometry args={s} />
    <meshBasicMaterial color={c} map={map} />
  </mesh>
);

interface PlaneProps {
  p: Vec3;
  s: [number, number];
  c: string;
  r?: Vec3;
  map?: THREE.Texture;
  opacity?: number;
}

const P: React.FC<PlaneProps> = ({p, s, c, r, map, opacity}) => (
  <mesh position={p} rotation={r}>
    <planeGeometry args={s} />
    <meshBasicMaterial
      color={c}
      map={map}
      transparent={opacity !== undefined}
      opacity={opacity}
    />
  </mesh>
);

interface CylProps {
  p: Vec3;
  args: [number, number, number, number];
  c: string;
  r?: Vec3;
  opacity?: number;
}

const Cyl: React.FC<CylProps> = ({p, args, c, r, opacity}) => (
  <mesh position={p} rotation={r}>
    <cylinderGeometry args={args} />
    <meshBasicMaterial
      color={c}
      transparent={opacity !== undefined}
      opacity={opacity}
    />
  </mesh>
);

interface SphProps {
  p: Vec3;
  radius: number;
  c: string;
  scale?: Vec3;
}

const Sph: React.FC<SphProps> = ({p, radius, c, scale}) => (
  <mesh position={p} scale={scale}>
    <sphereGeometry args={[radius, 10, 8]} />
    <meshBasicMaterial color={c} />
  </mesh>
);

const Tree: React.FC<{x: number; z: number; s?: number; leaf?: string}> = ({
  x,
  z,
  s = 1,
  leaf = '#3fae4a',
}) => (
  <group position={[x, 0, z]} scale={s}>
    <Cyl p={[0, 0.65, 0]} args={[0.14, 0.18, 1.3, 7]} c="#7a4a26" />
    <mesh position={[0, 1.95, 0]}>
      <icosahedronGeometry args={[0.92, 0]} />
      <meshBasicMaterial color={leaf} />
    </mesh>
    <mesh position={[0.55, 1.45, 0.15]}>
      <icosahedronGeometry args={[0.55, 0]} />
      <meshBasicMaterial color={leaf} />
    </mesh>
  </group>
);

const Cloud: React.FC<{x: number; y: number; z: number; s?: number}> = ({
  x,
  y,
  z,
  s = 1,
}) => (
  <group position={[x, y, z]} scale={s}>
    <Sph p={[0, 0, 0]} radius={0.55} c="#ffffff" scale={[1.5, 0.62, 0.7]} />
    <Sph p={[0.65, 0.12, 0]} radius={0.42} c="#ffffff" scale={[1.3, 0.65, 0.7]} />
    <Sph p={[-0.65, 0.08, 0]} radius={0.4} c="#ffffff" scale={[1.3, 0.6, 0.7]} />
  </group>
);

const WindowFrame: React.FC<{x: number; y: number; z: number; w?: number; h?: number}> = ({
  x,
  y,
  z,
  w = 1.5,
  h = 1.6,
}) => (
  <group position={[x, y, z]}>
    <B p={[0, 0, 0]} s={[w + 0.16, h + 0.16, 0.08]} c="#ffffff" />
    <P p={[0, 0, 0.05]} s={[w, h]} c="#aee7ff" />
    <B p={[0, 0, 0.07]} s={[0.07, h, 0.03]} c="#ffffff" />
    <B p={[0, 0, 0.07]} s={[w, 0.07, 0.03]} c="#ffffff" />
    <Sph p={[-w / 4, h / 4, 0.06]} radius={0.16} c="#ffd91a" scale={[1, 1, 0.3]} />
  </group>
);

const House: React.FC<{x: number; z: number; body: string; roof: string}> = ({
  x,
  z,
  body,
  roof,
}) => (
  <group position={[x, 0, z]}>
    <B p={[0, 1.15, 0]} s={[2.7, 2.3, 0.7]} c={body} />
    <mesh position={[0, 2.85, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, 0.42]}>
      <coneGeometry args={[2.15, 1.15, 4]} />
      <meshBasicMaterial color={roof} />
    </mesh>
    <B p={[0, 0.75, 0.38]} s={[0.62, 1.5, 0.08]} c="#7a4a26" />
    {[-0.85, 0.85].map((wx) => (
      <group key={`win-${wx}`} position={[wx, 1.55, 0.37]}>
        <B p={[0, 0, 0]} s={[0.62, 0.72, 0.06]} c="#ffffff" />
        <P p={[0, 0, 0.04]} s={[0.5, 0.6]} c="#bfe9ff" />
      </group>
    ))}
  </group>
);

const Clock: React.FC<{x: number; y: number; z: number}> = ({x, y, z}) => (
  <group position={[x, y, z]}>
    <mesh>
      <circleGeometry args={[0.42, 24]} />
      <meshBasicMaterial color="#ffffff" />
    </mesh>
    <mesh position={[0, 0, -0.01]}>
      <ringGeometry args={[0.42, 0.5, 24]} />
      <meshBasicMaterial color="#333333" />
    </mesh>
    <B p={[0, 0.14, 0.02]} s={[0.05, 0.3, 0.02]} c="#333333" />
    <B p={[0.11, -0.02, 0.02]} s={[0.26, 0.05, 0.02]} c="#333333" r={[0, 0, -0.5]} />
  </group>
);

const LOCATION_BG: Record<LocationName, string> = {
  street: '#8fd8ff',
  bedroom: '#ffe3ec',
  kitchen: '#fff3d6',
  classroom: '#e8f6ff',
  basketball: '#35507a',
  park: '#aee7ff',
  rooftop: '#ffb37a',
  cinema: '#2b1b4a',
};

const Street: React.FC = () => (
  <group>
    <P p={[0, 0, -1]} s={[30, 16]} c="#b9c6cc" r={[-Math.PI / 2, 0, 0]} />
    {/* Grass strip behind the sidewalk */}
    <P p={[0, 0.01, -4.2]} s={[30, 2.6]} c="#6fce62" r={[-Math.PI / 2, 0, 0]} />
    {/* Road in the foreground with dashes */}
    <P p={[0, 0.01, 2.9]} s={[30, 2.8]} c="#3a4452" r={[-Math.PI / 2, 0, 0]} />
    {[-6, -3, 0, 3, 6].map((x) => (
      <B key={`dash-${x}`} p={[x, 0.03, 2.9]} s={[1.3, 0.02, 0.18]} c="#ffffff" />
    ))}
    <B p={[0, 0.04, 1.55]} s={[30, 0.09, 0.22]} c="#e8e8e8" />
    {/* Sun + clouds */}
    <mesh position={[-4.8, 5.0, -7]}>
      <circleGeometry args={[0.62, 24]} />
      <meshBasicMaterial color="#ffd91a" />
    </mesh>
    <Cloud x={3.4} y={4.9} z={-7} />
    <Cloud x={-1.2} y={5.6} z={-7.5} s={0.8} />
    <House x={-4.4} z={-5.6} body="#ffd9a0" roof="#e63b4e" />
    <House x={0} z={-5.9} body="#c8ecff" roof="#1b5bd7" />
    <House x={4.4} z={-5.6} body="#ffd6ec" roof="#7b3fd4" />
    <Tree x={-3.1} z={-2.9} />
    <Tree x={3.2} z={-2.9} leaf="#2f9e57" />
    {/* Lamp post */}
    <group position={[2.35, 0, -1.9]}>
      <Cyl p={[0, 1.4, 0]} args={[0.06, 0.08, 2.8, 7]} c="#2f3a45" />
      <B p={[-0.3, 2.82, 0]} s={[0.66, 0.08, 0.08]} c="#2f3a45" />
      <Sph p={[-0.6, 2.68, 0]} radius={0.15} c="#fff3b0" />
    </group>
    {/* Bushes */}
    {[-2.2, 2.1].map((x) => (
      <Sph key={`bush-${x}`} p={[x, 0.32, -3.6]} radius={0.5} c="#3fae4a" scale={[1.4, 0.65, 0.8]} />
    ))}
  </group>
);

const Bedroom: React.FC = () => {
  const poster = useMemo(
    () => createSignTexture('HUSS\n★', '#1b5bd7', '#ffd91a', 384, 512),
    [],
  );
  return (
    <group>
      <P p={[0, 3, -3.3]} s={[18, 7]} c="#ffe3ec" />
      <P p={[0, 0, -0.5]} s={[18, 10]} c="#d9a066" r={[-Math.PI / 2, 0, 0]} />
      {[-2.4, -0.8, 0.8, 2.4].map((x) => (
        <B key={`plank-${x}`} p={[x, 0.012, -0.5]} s={[0.05, 0.02, 10]} c="#bd8449" />
      ))}
      {/* Rug */}
      <mesh position={[0, 0.02, 0.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.7, 28]} />
        <meshBasicMaterial color="#ff8fab" />
      </mesh>
      <mesh position={[0, 0.03, 0.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.25, 1.45, 28]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {/* Bed, left */}
      <group position={[-2.9, 0, -2.3]}>
        <B p={[0, 0.32, 0]} s={[2.3, 0.5, 1.25]} c="#8a5a33" />
        <B p={[0, 0.68, 0]} s={[2.2, 0.28, 1.15]} c="#ffffff" />
        <B p={[0.35, 0.78, 0]} s={[1.45, 0.18, 1.18]} c="#1b5bd7" />
        <B p={[-0.82, 0.88, 0]} s={[0.55, 0.2, 0.8]} c="#fff3f8" />
        <B p={[-1.18, 0.85, 0]} s={[0.14, 1.5, 1.25]} c="#7a4a26" />
      </group>
      {/* Wardrobe, right */}
      <group position={[3.15, 0, -2.85]}>
        <B p={[0, 1.55, 0]} s={[1.5, 3.1, 0.65]} c="#a9743f" />
        <B p={[-0.38, 1.55, 0.34]} s={[0.66, 2.85, 0.04]} c="#bd8449" />
        <B p={[0.38, 1.55, 0.34]} s={[0.66, 2.85, 0.04]} c="#bd8449" />
        <Sph p={[-0.1, 1.55, 0.4]} radius={0.06} c="#ffd91a" />
        <Sph p={[0.1, 1.55, 0.4]} radius={0.06} c="#ffd91a" />
      </group>
      {/* Window with curtains */}
      <WindowFrame x={0.95} y={3.15} z={-3.22} w={1.7} h={1.9} />
      <B p={[0.02, 3.15, -3.12]} s={[0.34, 2.1, 0.08]} c="#ff5d8f" />
      <B p={[1.88, 3.15, -3.12]} s={[0.34, 2.1, 0.08]} c="#ff5d8f" />
      {/* Poster */}
      <P p={[-2.75, 3.25, -3.22]} s={[1.15, 1.55]} c="#ffffff" map={poster} />
      {/* Nightstand + lamp */}
      <group position={[-1.35, 0, -2.75]}>
        <B p={[0, 0.4, 0]} s={[0.7, 0.8, 0.6]} c="#bd8449" />
        <Cyl p={[0, 1.02, 0]} args={[0.05, 0.07, 0.45, 7]} c="#333333" />
        <mesh position={[0, 1.38, 0]}>
          <coneGeometry args={[0.3, 0.38, 12, 1, true]} />
          <meshBasicMaterial color="#ffd91a" side={THREE.DoubleSide} />
        </mesh>
      </group>
      {/* Toy blocks */}
      <B p={[2.15, 0.18, -1.5]} s={[0.36, 0.36, 0.36]} c="#e63b4e" r={[0, 0.4, 0]} />
      <B p={[2.55, 0.18, -1.35]} s={[0.36, 0.36, 0.36]} c="#1b5bd7" r={[0, -0.3, 0]} />
      <Sph p={[-2.0, 0.24, -1.2]} radius={0.24} c="#ffd91a" />
    </group>
  );
};

const Kitchen: React.FC = () => (
  <group>
    <P p={[0, 3, -3.3]} s={[18, 7]} c="#fff3d6" />
    <P p={[0, 0, -0.5]} s={[18, 10]} c="#e8dcc8" r={[-Math.PI / 2, 0, 0]} />
    {/* Counter run */}
    <group position={[-1.55, 0, -2.85]}>
      <B p={[0, 0.55, 0]} s={[4.7, 1.1, 0.85]} c="#7fc8bc" />
      <B p={[0, 1.16, 0]} s={[4.85, 0.12, 0.95]} c="#ffffff" />
      {[-1.7, -0.55, 0.6].map((x) => (
        <B key={`cab-${x}`} p={[x, 0.55, 0.45]} s={[0.95, 0.85, 0.04]} c="#68b3a4" />
      ))}
      {/* Stove */}
      <B p={[1.75, 1.24, 0]} s={[0.95, 0.05, 0.8]} c="#2f3a45" />
      <Cyl p={[1.52, 1.28, -0.18]} args={[0.17, 0.17, 0.03, 14]} c="#111111" />
      <Cyl p={[1.98, 1.28, 0.18]} args={[0.13, 0.13, 0.03, 14]} c="#111111" />
      {/* Kettle + fruit bowl */}
      <Cyl p={[-1.85, 1.42, 0]} args={[0.17, 0.21, 0.38, 12]} c="#c9ced6" />
      <Cyl p={[-0.55, 1.3, 0.1]} args={[0.34, 0.2, 0.16, 12]} c="#e63b4e" />
      <Sph p={[-0.68, 1.46, 0.1]} radius={0.11} c="#ff8a3d" />
      <Sph p={[-0.42, 1.46, 0.16]} radius={0.11} c="#7ed957" />
      <Sph p={[-0.55, 1.56, 0.05]} radius={0.11} c="#ffd91a" />
      {/* Upper cabinets */}
      <B p={[-1.55, 3.35, -0.15]} s={[1.7, 1.05, 0.55]} c="#7fc8bc" />
      <B p={[1.85, 3.35, -0.15]} s={[1.3, 1.05, 0.55]} c="#7fc8bc" />
    </group>
    <WindowFrame x={-1.5} y={3.15} z={-3.22} w={1.6} h={1.5} />
    {/* Fridge */}
    <group position={[3.05, 0, -2.8]}>
      <B p={[0, 1.45, 0]} s={[1.15, 2.9, 0.85]} c="#f2f5f7" />
      <B p={[0, 2.05, 0.44]} s={[1.15, 0.05, 0.03]} c="#c9ced6" />
      <B p={[-0.42, 1.72, 0.47]} s={[0.07, 0.6, 0.05]} c="#9aa4ae" />
      {[
        [-0.25, 2.5, '#e63b4e'],
        [0.15, 2.62, '#ffd91a'],
        [0.32, 2.35, '#1b5bd7'],
        [-0.05, 2.28, '#3fae4a'],
      ].map(([x, y, c], i) => (
        <B
          key={`magnet-${i}`}
          p={[x as number, y as number, 0.45]}
          s={[0.13, 0.13, 0.03]}
          c={c as string}
          r={[0, 0, 0.4]}
        />
      ))}
    </group>
    {/* Table + chairs, left foreground */}
    <group position={[-3.0, 0, -0.85]}>
      <Cyl p={[0, 1.02, 0]} args={[0.85, 0.85, 0.09, 18]} c="#bd8449" />
      <Cyl p={[0, 0.5, 0]} args={[0.09, 0.12, 1.0, 8]} c="#8a5a33" />
      <Sph p={[0.2, 1.22, 0.1]} radius={0.16} c="#ffffff" scale={[1.3, 0.55, 1.3]} />
    </group>
    {[-3.95, -2.05].map((x) => (
      <group key={`chair-${x}`} position={[x, 0, -0.85]}>
        <B p={[0, 0.58, 0]} s={[0.55, 0.08, 0.55]} c="#e63b4e" />
        <B p={[0, 1.02, -0.26]} s={[0.55, 0.85, 0.08]} c="#e63b4e" />
        <B p={[0, 0.28, 0]} s={[0.45, 0.56, 0.45]} c="#c22f42" />
      </group>
    ))}
    {/* Hanging lamp */}
    <Cyl p={[0.6, 4.6, -1.6]} args={[0.03, 0.03, 1.1, 6]} c="#333333" />
    <mesh position={[0.6, 3.95, -1.6]}>
      <coneGeometry args={[0.48, 0.5, 14, 1, true]} />
      <meshBasicMaterial color="#ff8a3d" side={THREE.DoubleSide} />
    </mesh>
    <Sph p={[0.6, 3.78, -1.6]} radius={0.14} c="#fff3b0" />
    <Clock x={2.1} y={3.7} z={-3.2} />
  </group>
);

const Desk: React.FC<{x: number; z: number; book: string}> = ({x, z, book}) => (
  <group position={[x, 0, z]}>
    <B p={[0, 0.78, 0]} s={[1.05, 0.09, 0.68]} c="#d9a066" />
    <B p={[0, 0.38, 0]} s={[0.9, 0.72, 0.55]} c="#b9c6cc" />
    <B p={[0.15, 0.87, 0.05]} s={[0.42, 0.07, 0.32]} c={book} r={[0, 0.25, 0]} />
  </group>
);

const Classroom: React.FC = () => {
  const board = useMemo(createBlackboardTexture, []);
  return (
    <group>
      <P p={[0, 3, -3.4]} s={[18, 7]} c="#e8f6ff" />
      <P p={[0, 0, -0.5]} s={[18, 10]} c="#c9b18c" r={[-Math.PI / 2, 0, 0]} />
      {/* Blackboard */}
      <B p={[0, 2.75, -3.32]} s={[5.1, 2.35, 0.1]} c="#8a5a33" />
      <P p={[0, 2.75, -3.25]} s={[4.8, 2.05]} c="#ffffff" map={board} />
      <B p={[0, 1.52, -3.2]} s={[5.1, 0.09, 0.22]} c="#a9743f" />
      {/* Alphabet banner */}
      {['#e63b4e', '#ff8a3d', '#ffd91a', '#3fae4a', '#1b5bd7', '#7b3fd4'].map(
        (c, i) => (
          <mesh
            key={`flag-${i}`}
            position={[-2.5 + i, 4.35 - Math.sin((i / 5) * Math.PI) * 0.18, -3.28]}
            rotation={[Math.PI, 0, 0]}
          >
            <coneGeometry args={[0.3, 0.55, 3]} />
            <meshBasicMaterial color={c} />
          </mesh>
        ),
      )}
      <Clock x={3.55} y={3.85} z={-3.3} />
      <WindowFrame x={-3.85} y={2.9} z={-3.32} w={1.3} h={1.9} />
      {/* Teacher desk */}
      <group position={[2.55, 0, -2.35]}>
        <B p={[0, 0.45, 0]} s={[1.7, 0.9, 0.8]} c="#8a5a33" />
        <B p={[0, 0.95, 0]} s={[1.85, 0.1, 0.92]} c="#a9743f" />
        <Sph p={[-0.55, 1.13, 0.1]} radius={0.13} c="#e63b4e" />
        <B p={[0.45, 1.05, 0]} s={[0.5, 0.1, 0.36]} c="#1b5bd7" r={[0, -0.2, 0]} />
      </group>
      {/* Globe */}
      <group position={[-3.5, 0, -2.3]}>
        <Cyl p={[0, 0.55, 0]} args={[0.07, 0.16, 1.1, 8]} c="#8a5a33" />
        <Sph p={[0, 1.5, 0]} radius={0.42} c="#3ec6e0" />
        <Sph p={[-0.14, 1.62, 0.34]} radius={0.16} c="#3fae4a" scale={[1.2, 0.8, 0.4]} />
      </group>
      {/* Student desks at the sides */}
      <Desk x={-2.85} z={-1.35} book="#e63b4e" />
      <Desk x={2.9} z={-1.3} book="#ffd91a" />
      <Desk x={-3.35} z={0.15} book="#1b5bd7" />
      <Desk x={3.4} z={0.2} book="#3fae4a" />
    </group>
  );
};

const Basketball: React.FC<{frame: number}> = ({frame}) => {
  const bulbPhase = Math.floor(frame / 12) % 2;
  return (
    <group>
      {/* Court */}
      <P p={[0, 0, -0.5]} s={[20, 13]} c="#c46a2b" r={[-Math.PI / 2, 0, 0]} />
      <mesh position={[0, 0.02, -0.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.35, 1.52, 36]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <B p={[0, 0.02, -0.6]} s={[14, 0.02, 0.14]} c="#ffffff" />
      <B p={[0, 0.02, 2.6]} s={[14, 0.02, 0.16]} c="#ffd91a" />
      {/* Hoop, right */}
      <group position={[3.05, 0, -2.7]}>
        <Cyl p={[0, 1.9, 0]} args={[0.09, 0.11, 3.8, 8]} c="#2f3a45" />
        <B p={[-0.42, 3.72, 0]} s={[0.9, 0.1, 0.1]} c="#2f3a45" />
        <B p={[-0.88, 3.42, 0]} s={[0.08, 1.05, 1.5]} c="#ffffff" />
        <B p={[-0.93, 3.3, 0]} s={[0.04, 0.55, 0.7]} c="#ff8a3d" />
        <mesh position={[-1.28, 3.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.3, 0.035, 8, 20]} />
          <meshBasicMaterial color="#ff6b1a" />
        </mesh>
        <mesh position={[-1.28, 2.78, 0]}>
          <coneGeometry args={[0.28, 0.48, 8, 3, true]} />
          <meshBasicMaterial color="#ffffff" wireframe transparent opacity={0.75} />
        </mesh>
      </group>
      {/* Ball */}
      <group position={[-2.5, 0.34, -1.1]}>
        <Sph p={[0, 0, 0]} radius={0.34} c="#ff8a3d" />
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.34, 0.02, 6, 24]} />
          <meshBasicMaterial color="#7a3a10" />
        </mesh>
        <mesh>
          <torusGeometry args={[0.34, 0.02, 6, 24]} />
          <meshBasicMaterial color="#7a3a10" />
        </mesh>
      </group>
      {/* Fence + skyline + moon */}
      {[-6, -3, 0, 3, 6].map((x) => (
        <Cyl key={`post-${x}`} p={[x, 1.5, -4.6]} args={[0.05, 0.05, 3.0, 6]} c="#8fa3b5" />
      ))}
      <B p={[0, 3.0, -4.6]} s={[13, 0.07, 0.07]} c="#8fa3b5" />
      <P p={[0, 1.5, -4.65]} s={[13, 3]} c="#bfe0ff" opacity={0.1} />
      {[
        [-5.2, 2.2, '#26395c'],
        [-2.4, 3.1, '#1e2f4d'],
        [1.8, 2.6, '#26395c'],
        [5.4, 3.4, '#1e2f4d'],
      ].map(([x, h, c], i) => (
        <B
          key={`tower-${i}`}
          p={[x as number, (h as number) / 2, -6.4]}
          s={[2.1, h as number, 0.6]}
          c={c as string}
        />
      ))}
      <mesh position={[-4.6, 5.2, -7]}>
        <circleGeometry args={[0.5, 24]} />
        <meshBasicMaterial color="#fff6d8" />
      </mesh>
      {/* String lights */}
      {Array.from({length: 11}, (_, i) => {
        const x = -5 + i;
        const y = 4.55 - Math.sin((i / 10) * Math.PI) * 0.55;
        const lit = (i + bulbPhase) % 2 === 0;
        return (
          <Sph
            key={`bulb-${i}`}
            p={[x, y, -3.9]}
            radius={0.11}
            c={lit ? '#ffd91a' : '#ff8a3d'}
          />
        );
      })}
      {/* Bench */}
      <group position={[-3.3, 0, -3.1]}>
        <B p={[0, 0.55, 0]} s={[1.9, 0.1, 0.5]} c="#8a5a33" />
        <B p={[0, 1.0, -0.26]} s={[1.9, 0.5, 0.09]} c="#8a5a33" />
        <B p={[-0.75, 0.26, 0]} s={[0.12, 0.52, 0.45]} c="#5d3d1e" />
        <B p={[0.75, 0.26, 0]} s={[0.12, 0.52, 0.45]} c="#5d3d1e" />
      </group>
    </group>
  );
};

const Park: React.FC = () => (
  <group>
    <P p={[0, 0, -1]} s={[30, 16]} c="#57b84c" r={[-Math.PI / 2, 0, 0]} />
    <P p={[0, 0.015, 1.15]} s={[30, 1.7]} c="#e8d8a8" r={[-Math.PI / 2, 0, 0]} />
    <mesh position={[-4.8, 5.1, -7]}>
      <circleGeometry args={[0.6, 24]} />
      <meshBasicMaterial color="#ffd91a" />
    </mesh>
    <Cloud x={3.6} y={5.0} z={-7} />
    <Cloud x={-0.8} y={5.7} z={-7.5} s={0.75} />
    <Tree x={-3.6} z={-3.2} s={1.25} />
    <Tree x={3.7} z={-3.3} s={1.15} leaf="#2f9e57" />
    <Tree x={0.4} z={-4.6} s={1.4} leaf="#46c25e" />
    {/* Fountain, left */}
    <group position={[-3.15, 0, -1.55]}>
      <Cyl p={[0, 0.32, 0]} args={[0.95, 1.05, 0.64, 16]} c="#b9c6cc" />
      <Cyl p={[0, 0.62, 0]} args={[0.85, 0.85, 0.08, 16]} c="#57c8ff" />
      <Cyl p={[0, 0.95, 0]} args={[0.14, 0.2, 0.75, 10]} c="#9fb2bc" />
      <Cyl p={[0, 1.38, 0]} args={[0.48, 0.3, 0.18, 14]} c="#b9c6cc" />
      <mesh position={[0, 1.72, 0]}>
        <coneGeometry args={[0.3, 0.55, 12, 1, true]} />
        <meshBasicMaterial color="#aee7ff" transparent opacity={0.65} side={THREE.DoubleSide} />
      </mesh>
    </group>
    {/* Bench, right */}
    <group position={[3.15, 0, -1.7]}>
      <B p={[0, 0.55, 0]} s={[1.9, 0.1, 0.5]} c="#a9743f" />
      <B p={[0, 1.02, -0.26]} s={[1.9, 0.55, 0.09]} c="#a9743f" />
      <B p={[-0.75, 0.26, 0]} s={[0.12, 0.52, 0.45]} c="#2f3a45" />
      <B p={[0.75, 0.26, 0]} s={[0.12, 0.52, 0.45]} c="#2f3a45" />
    </group>
    {/* Bushes + flowers */}
    {[-1.9, 2.0].map((x) => (
      <Sph key={`bush-${x}`} p={[x, 0.3, -3.4]} radius={0.55} c="#2f9e57" scale={[1.5, 0.6, 0.8]} />
    ))}
    {[
      [-2.3, -0.7, '#ff5d8f'],
      [-1.6, -2.4, '#ffd91a'],
      [1.8, -2.2, '#ff8a3d'],
      [2.5, -0.6, '#c77dff'],
      [-4.2, -0.4, '#ffd91a'],
      [4.3, -0.5, '#ff5d8f'],
      [-0.9, -3.1, '#ffffff'],
      [1.1, -3.2, '#ff5d8f'],
    ].map(([x, z, c], i) => (
      <Sph key={`flower-${i}`} p={[x as number, 0.14, z as number]} radius={0.11} c={c as string} />
    ))}
  </group>
);

const Rooftop: React.FC = () => {
  const windows = useMemo(createCityWindowsTexture, []);
  const towers: Array<[number, number, number, string]> = [
    [-6.2, 4.6, -7.5, '#8a7bb8'],
    [-3.6, 6.2, -8.2, '#6b7bb8'],
    [-0.9, 5.0, -7.8, '#b87b9e'],
    [1.9, 6.8, -8.4, '#5d6ba8'],
    [4.7, 5.4, -7.6, '#9e7bb8'],
    [7.0, 4.2, -8.0, '#7b8ab8'],
  ];
  return (
    <group>
      <P p={[0, 0, -0.5]} s={[20, 12]} c="#8d9299" r={[-Math.PI / 2, 0, 0]} />
      <B p={[0, 0.45, -3.55]} s={[14, 0.9, 0.4]} c="#6e747c" />
      <B p={[0, 0.95, -3.55]} s={[14, 0.12, 0.55]} c="#9aa0a8" />
      <B p={[-4.6, 0.45, -1.6]} s={[0.4, 0.9, 4.2]} c="#6e747c" />
      <B p={[4.6, 0.45, -1.6]} s={[0.4, 0.9, 4.2]} c="#6e747c" />
      {/* Sunset sun + skyline */}
      <mesh position={[0, 3.4, -9]}>
        <circleGeometry args={[1.15, 28]} />
        <meshBasicMaterial color="#ffdf6b" />
      </mesh>
      {towers.map(([x, h, z, c], i) => (
        <B key={`city-${i}`} p={[x, h / 2 - 0.6, z]} s={[2.2, h, 0.8]} c={c} map={windows} />
      ))}
      {/* Water tower, right */}
      <group position={[3.55, 0, -2.75]}>
        <Cyl p={[0, 2.35, 0]} args={[0.72, 0.78, 1.25, 12]} c="#b5651d" />
        <mesh position={[0, 3.3, 0]}>
          <coneGeometry args={[0.88, 0.65, 12]} />
          <meshBasicMaterial color="#7a4a26" />
        </mesh>
        {[-0.5, 0.5].map((x) => (
          <B key={`leg-${x}`} p={[x, 0.85, 0]} s={[0.13, 1.75, 0.13]} c="#5d3d1e" r={[0, 0, x > 0 ? 0.14 : -0.14]} />
        ))}
      </group>
      {/* AC unit + vent, left */}
      <group position={[-3.4, 0, -2.5]}>
        <B p={[0, 0.55, 0]} s={[1.5, 1.1, 1.0]} c="#c9ced6" />
        <mesh position={[0, 0.6, 0.52]}>
          <circleGeometry args={[0.36, 20]} />
          <meshBasicMaterial color="#6e747c" />
        </mesh>
        <Cyl p={[1.15, 0.75, -0.2]} args={[0.24, 0.3, 1.5, 10]} c="#9aa0a8" />
      </group>
      {/* Crates + antenna */}
      <B p={[-2.2, 0.35, -2.9]} s={[0.7, 0.7, 0.7]} c="#a9743f" r={[0, 0.3, 0]} />
      <B p={[-2.15, 1.02, -2.9]} s={[0.55, 0.55, 0.55]} c="#bd8449" r={[0, -0.2, 0]} />
      <Cyl p={[2.2, 1.7, -3.1]} args={[0.035, 0.05, 3.4, 6]} c="#454d58" />
      <Sph p={[2.2, 3.45, -3.1]} radius={0.09} c="#e63b4e" />
    </group>
  );
};

const Cinema: React.FC<{frame: number}> = ({frame}) => {
  const sign = useMemo(
    () => createSignTexture('CINEMA', '#fff3c4', '#c81e1e', 1024, 256),
    [],
  );
  const posterA = useMemo(
    () => createSignTexture('HUSS\nBLINKS!', '#1b5bd7', '#ffd91a', 384, 512),
    [],
  );
  const posterB = useMemo(
    () => createSignTexture('TELE-\nPORT!', '#e63b4e', '#ffffff', 384, 512),
    [],
  );
  const bulbPhase = Math.floor(frame / 10) % 2;
  return (
    <group>
      <P p={[0, 0, 0.4]} s={[24, 12]} c="#3a3a48" r={[-Math.PI / 2, 0, 0]} />
      {/* Red carpet */}
      <P p={[0, 0.02, 0.9]} s={[2.3, 5.2]} c="#c81e1e" r={[-Math.PI / 2, 0, 0]} />
      {/* Facade */}
      <B p={[0, 2.9, -3.35]} s={[11.5, 5.8, 0.5]} c="#6b2d8f" />
      <B p={[0, 5.95, -3.3]} s={[11.9, 0.35, 0.6]} c="#ffd91a" />
      <B p={[0, 0.25, -3.3]} s={[11.9, 0.5, 0.6]} c="#4a1e66" />
      {/* Marquee */}
      <B p={[0, 4.15, -2.85]} s={[5.6, 1.35, 0.85]} c="#c81e1e" />
      <P p={[0, 4.15, -2.41]} s={[5.3, 1.15]} c="#ffffff" map={sign} />
      {Array.from({length: 10}, (_, i) => (
        <Sph
          key={`marquee-bulb-${i}`}
          p={[-2.55 + i * 0.57, 4.92, -2.6]}
          radius={0.09}
          c={(i + bulbPhase) % 2 === 0 ? '#ffd91a' : '#fff3b0'}
        />
      ))}
      {/* Doors */}
      {[-0.75, 0.75].map((x) => (
        <group key={`door-${x}`} position={[x, 0, -3.05]}>
          <B p={[0, 1.3, 0]} s={[1.35, 2.6, 0.12]} c="#2b1b4a" />
          <P p={[0, 1.75, 0.08]} s={[0.95, 1.25]} c="#aee7ff" />
          <B p={[x > 0 ? -0.5 : 0.5, 1.15, 0.1]} s={[0.07, 0.55, 0.06]} c="#ffd91a" />
        </group>
      ))}
      {/* Posters */}
      <B p={[-3.15, 2.15, -3.06]} s={[1.45, 2.05, 0.1]} c="#ffd91a" />
      <P p={[-3.15, 2.15, -2.99]} s={[1.28, 1.88]} c="#ffffff" map={posterA} />
      <B p={[3.15, 2.15, -3.06]} s={[1.45, 2.05, 0.1]} c="#ffd91a" />
      <P p={[3.15, 2.15, -2.99]} s={[1.28, 1.88]} c="#ffffff" map={posterB} />
      {/* Queue rope */}
      {[-2.3, -0.8, 0.8, 2.3].map((x) => (
        <group key={`post-${x}`} position={[x, 0, -1.15]}>
          <Cyl p={[0, 0.45, 0]} args={[0.045, 0.045, 0.9, 8]} c="#c9a227" />
          <Sph p={[0, 0.95, 0]} radius={0.085} c="#ffd91a" />
        </group>
      ))}
      {[-1.55, 0, 1.55].map((x) => (
        <B key={`rope-${x}`} p={[x, 0.78, -1.15]} s={[1.45, 0.09, 0.09]} c="#c81e1e" />
      ))}
      {/* Stars */}
      {[
        [-5.2, 6.6],
        [-3.4, 7.3],
        [3.8, 7.1],
        [5.4, 6.4],
        [0.6, 7.6],
      ].map(([x, y], i) => (
        <Sph key={`star-${i}`} p={[x, y, -6]} radius={0.07} c="#ffffff" />
      ))}
    </group>
  );
};

const LocationSet: React.FC<{location: LocationName; frame: number}> = ({
  location,
  frame,
}) => {
  switch (location) {
    case 'bedroom':
      return <Bedroom />;
    case 'kitchen':
      return <Kitchen />;
    case 'classroom':
      return <Classroom />;
    case 'basketball':
      return <Basketball frame={frame} />;
    case 'park':
      return <Park />;
    case 'rooftop':
      return <Rooftop />;
    case 'cinema':
      return <Cinema frame={frame} />;
    case 'street':
    default:
      return <Street />;
  }
};

// ---------------------------------------------------------------------------
// Camera: frontal eye-level, FOV 55. Hard cut on location change; a short
// 0.4s blend only when the location stays the same.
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

function cameraPose(
  cameraType: CameraName,
  progress: number,
  hussX: number,
): CameraPose {
  switch (cameraType) {
    case 'wide':
      return {position: [0, 2.4, 10], lookAt: [0, 1.5, -0.5]};
    case 'close':
      return {
        position: [hussX * 0.55, 1.8, 5.2],
        lookAt: [hussX * 0.8, 1.5, 0],
      };
    case 'push':
      return {
        position: [0, lerp(2.3, 2.0, progress), lerp(9, 6.5, progress)],
        lookAt: [0, 1.4, -0.3],
      };
    case 'medium':
    default:
      return {position: [0, 2.0, 7.5], lookAt: [0, 1.35, 0]};
  }
}

interface CameraRigProps {
  frame: number;
  beat: Beat;
  previousBeat: Beat | null;
  progress: number;
  secondsIntoBeat: number;
  hussX: number;
}

const CameraRig: React.FC<CameraRigProps> = ({
  frame,
  beat,
  previousBeat,
  progress,
  secondsIntoBeat,
  hussX,
}) => {
  const camera = useThree((state) => state.camera);

  useLayoutEffect(() => {
    const current = cameraPose(beat.camera, progress, hussX);
    let {position, lookAt} = current;

    // Blend only within the same location; a location change is a hard cut.
    if (
      previousBeat &&
      previousBeat.location === beat.location &&
      secondsIntoBeat < 0.4
    ) {
      const previous = cameraPose(previousBeat.camera, 1, hussX);
      const blend = clamp01(secondsIntoBeat / 0.4);
      const eased = blend * blend * (3 - 2 * blend);
      position = [
        lerp(previous.position[0], current.position[0], eased),
        lerp(previous.position[1], current.position[1], eased),
        lerp(previous.position[2], current.position[2], eased),
      ];
      lookAt = [
        lerp(previous.lookAt[0], current.lookAt[0], eased),
        lerp(previous.lookAt[1], current.lookAt[1], eased),
        lerp(previous.lookAt[2], current.lookAt[2], eased),
      ];
    }

    // Slight deterministic handheld drift.
    const driftX = Math.sin(frame * 0.021) * 0.03 + Math.sin(frame * 0.047) * 0.014;
    const driftY = Math.cos(frame * 0.017) * 0.022 + Math.sin(frame * 0.039) * 0.011;
    position = [position[0] + driftX, position[1] + driftY, position[2]];
    lookAt = [lookAt[0] + driftX * 0.6, lookAt[1] + driftY * 0.6, lookAt[2]];

    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    const perspective = camera as THREE.PerspectiveCamera;
    perspective.fov = 55;
    camera.updateProjectionMatrix();
  }, [camera, frame, beat, previousBeat, progress, secondsIntoBeat, hussX]);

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
  if (secondsSince < 0 || secondsSince >= 0.45) {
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

// ---------------------------------------------------------------------------
// Crowd: 4 simplified background avatars
// ---------------------------------------------------------------------------

const CROWD_MEMBERS: Array<{
  x: number;
  zOffset: number;
  torso: string;
  hair: string;
  action: string;
}> = [
  {x: -3.15, zOffset: 0, torso: '#ff8a3d', hair: '#141414', action: 'cheer'},
  {x: -1.65, zOffset: -0.45, torso: '#3ec6e0', hair: '#6b3f1d', action: 'laugh'},
  {x: 1.7, zOffset: -0.45, torso: '#7ed957', hair: '#3a2a18', action: 'cheer'},
  {x: 3.15, zOffset: 0, torso: '#c77dff', hair: '#0d0d0d', action: 'idle'},
];

const INDOOR: ReadonlySet<LocationName> = new Set(['bedroom', 'kitchen', 'classroom']);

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

const Scene: React.FC<SceneProps> = ({
  frame,
  fps,
  beat,
  previousBeat,
  progress,
  secondsIntoBeat,
}) => {
  const beatDuration = Math.max(0.001, beat.end - beat.start);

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
  const otherX =
    beat.otherSide === 0 ? 0 : beat.otherSide * (holding ? 1.15 : 1.9);
  const otherZ = beat.otherSide === 0 ? -1.4 : -0.3;
  const otherRotationY = -beat.otherSide * 0.35;

  const crowdBaseZ = INDOOR.has(beat.location) ? -2.25 : -2.95;
  const lightLevel = beat.lightsOn ? 1 : 0.3;

  return (
    <>
      <color attach="background" args={[LOCATION_BG[beat.location]]} />
      <ambientLight intensity={0.45 + 0.55 * lightLevel} />
      <directionalLight
        position={[2.5, 5, 7]}
        intensity={0.35 + 1.25 * lightLevel}
        color="#fff4e0"
      />
      {/* Single soft point light for evening/night sets */}
      {beat.location === 'basketball' || beat.location === 'cinema' ? (
        <pointLight
          position={[0, 3.6, 2.5]}
          color="#ffd9a0"
          intensity={18}
          distance={16}
          decay={2}
        />
      ) : null}

      <CameraRig
        frame={frame}
        beat={beat}
        previousBeat={previousBeat}
        progress={progress}
        secondsIntoBeat={secondsIntoBeat}
        hussX={hussX}
      />
      <LocationSet location={beat.location} frame={frame} />

      {beat.crowd
        ? CROWD_MEMBERS.map((member, i) => (
            <Avatar
              key={`crowd-${i}`}
              position={[member.x, 0, crowdBaseZ + member.zOffset]}
              rotationY={member.x > 0 ? -0.18 : 0.18}
              action={member.action}
              expression={member.action === 'idle' ? 'normal' : 'happy'}
              frame={frame}
              variant="crowd"
              simple
              scaleOverride={0.92}
              torsoColorOverride={member.torso}
              hairColorOverride={member.hair}
              phaseOffset={i * 17}
            />
          ))
        : null}

      {showOther && beat.otherVariant ? (
        <Avatar
          position={[otherX, 0, otherZ]}
          rotationY={otherRotationY}
          action={beat.otherAction}
          expression={beat.otherExpression}
          frame={frame}
          variant={beat.otherVariant}
          holdSide={beat.otherSide === 0 ? -1 : -beat.otherSide}
          phaseOffset={31}
        />
      ) : null}

      <Avatar
        position={[hussX, 0, hussZ]}
        rotationY={hussRotationY}
        action={beat.hussAction}
        expression={beat.hussExpression}
        frame={frame}
        variant="huss"
        scaleOverride={hussScale}
        forceBlink={forceBlink}
        holdSide={beat.otherSide === 0 ? 1 : beat.otherSide}
      />

      {teleported && framesSinceTeleport !== null ? (
        <TeleportRing
          x={beat.hussTo[0]}
          z={beat.hussTo[1]}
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
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const time = frame / fps;

  const beats = sceneData.beats;
  let beatIndex = beats.findIndex((b) => time >= b.start && time < b.end);
  if (beatIndex === -1) {
    beatIndex = time < beats[0].start ? 0 : beats.length - 1;
  }
  const beat = beats[beatIndex];
  const previousBeat = beatIndex > 0 ? beats[beatIndex - 1] : null;
  const beatDuration = Math.max(0.001, beat.end - beat.start);
  const secondsIntoBeat = Math.max(0, time - beat.start);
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
  const wordText = word ? word.text.replace(/[.,!?…]+$/, '').toUpperCase() : '';
  const wordScale = word
    ? interpolate(time - word.start, [0, 0.12], [1.28, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 1;

  const counterSpring =
    beat.counter !== null
      ? spring({
          frame: framesSinceBeatStart,
          fps,
          config: {damping: 11, stiffness: 190, mass: 0.7},
        })
      : 0;
  const counterScale = 0.6 + 0.4 * counterSpring;

  return (
    <AbsoluteFill style={{backgroundColor: LOCATION_BG[beat.location]}}>
      <ThreeCanvas
        width={1080}
        height={1920}
        dpr={1}
        gl={{antialias: false, stencil: false, powerPreference: 'high-performance'}}
        camera={{fov: 55, position: [0, 2.0, 7.5], near: 0.1, far: 60}}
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
            top: '6%',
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
              padding: '18px 44px',
              fontFamily: "'Arial Black', Arial, sans-serif",
              fontWeight: 900,
              fontSize: 54,
              letterSpacing: 2,
              color: '#FFD91A',
              transform: `scale(${counterScale})`,
            }}
          >
            {`TELEPORTS: ${beat.counter}`}
          </div>
        </div>
      ) : null}

      {/* One-word caption */}
      {word && wordText ? (
        <div
          style={{
            position: 'absolute',
            top: '62%',
            left: 0,
            right: 0,
            textAlign: 'center',
            fontFamily: "'Arial Black', Arial, sans-serif",
            fontWeight: 900,
            fontSize: 96,
            lineHeight: 1.1,
            color: '#FFD91A',
            WebkitTextStroke: '3px #000',
            textShadow:
              '0 4px 0 #000, 4px 0 0 #000, -4px 0 0 #000, 0 -4px 0 #000, 0 8px 18px rgba(0,0,0,.35)',
            transform: `translateY(-50%) scale(${wordScale})`,
            pointerEvents: 'none',
          }}
        >
          {wordText}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
