import React, {useLayoutEffect, useMemo} from 'react';
import {
  AbsoluteFill,
  Audio,
  Easing,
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
// Scene data types
// ---------------------------------------------------------------------------

interface Beat {
  id: string;
  text: string;
  start: number;
  end: number;
  lightsOn: boolean;
  camera: string;
  samAction: string;
  benAction: string;
  monsterVisible: boolean;
  lockerOpen: boolean;
}

interface SceneData {
  fps: number;
  durationInFrames: number;
  durationSeconds?: number;
  topic?: string;
  beats: Beat[];
}

const sceneData = sceneJson as unknown as SceneData;

type Vec3 = [number, number, number];
type Expression = 'normal' | 'scared' | 'sleeping' | 'monster';

const HERO_LOCKER_Z = -3;
const HERO_LOCKER_WIDTH = 0.95;

// ---------------------------------------------------------------------------
// Procedural canvas textures
// ---------------------------------------------------------------------------

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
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

  if (expression === 'monster') {
    ctx.fillStyle = '#101014';
    ctx.fillRect(0, 0, 256, 256);
    // Brow ridges
    ctx.strokeStyle = '#2c2c34';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(44, 66);
    ctx.lineTo(112, 84);
    ctx.moveTo(212, 66);
    ctx.lineTo(144, 84);
    ctx.stroke();
    // Glowing red eyes
    ctx.save();
    ctx.shadowColor = '#ff1a1a';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#ff2222';
    ctx.beginPath();
    ctx.ellipse(78, 108, 20, 26, 0, 0, Math.PI * 2);
    ctx.ellipse(178, 108, 20, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Nostril slits
    ctx.strokeStyle = '#3a3a44';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(112, 152);
    ctx.lineTo(120, 140);
    ctx.moveTo(144, 152);
    ctx.lineTo(136, 140);
    ctx.stroke();
    // Jagged mouth
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath();
    const mouthY = 188;
    ctx.moveTo(58, mouthY);
    for (let i = 0; i < 7; i++) {
      const x = 58 + i * 20;
      ctx.lineTo(x + 10, mouthY + (i % 2 === 0 ? 26 : 4));
      ctx.lineTo(x + 20, mouthY);
    }
    ctx.lineTo(198, mouthY + 34);
    ctx.lineTo(58, mouthY + 34);
    ctx.closePath();
    ctx.fill();
    return toTexture(canvas);
  }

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

  if (expression === 'normal') {
    // Eyebrows
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(58, 72);
    ctx.quadraticCurveTo(82, 62, 106, 72);
    ctx.moveTo(150, 72);
    ctx.quadraticCurveTo(174, 62, 198, 72);
    ctx.stroke();
    ctx.lineWidth = 9;
    if (blink) {
      // Closed curved eyes
      ctx.beginPath();
      ctx.arc(82, 98, 22, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(174, 98, 22, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(82, 105, 11, 0, Math.PI * 2);
      ctx.arc(174, 105, 11, 0, Math.PI * 2);
      ctx.fill();
      // Eye highlights
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(86, 101, 3.5, 0, Math.PI * 2);
      ctx.arc(178, 101, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a1a1a';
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
    ctx.beginPath();
    ctx.arc(82, 100, 24, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(174, 100, 24, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    nose();
    ctx.beginPath();
    ctx.ellipse(128, 185, 17, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    blush();
  }
  return toTexture(canvas);
}

function createFloorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const tiles = 4;
  const size = 512 / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#cfd6dd' : '#5d6b7a';
      ctx.fillRect(x * size, y * size, size, size);
      ctx.strokeStyle = 'rgba(30,35,45,0.55)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x * size + 2, y * size + 2, size - 4, size - 4);
    }
  }
  const texture = toTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 12);
  return texture;
}

function createPosterTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 704);
  ctx.fillStyle = '#c81e1e';
  ctx.fillRect(0, 0, 512, 704);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 18;
  ctx.strokeRect(24, 24, 464, 656);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '900 92px Arial, sans-serif';
  ctx.fillText('NO', 256, 190);
  ctx.fillText('RUNNING', 256, 310);
  ctx.font = '900 64px Arial, sans-serif';
  ctx.fillText('IN THE', 256, 450);
  ctx.fillText('HALLWAY!', 256, 545);
  ctx.font = '700 40px Arial, sans-serif';
  ctx.fillText('- THE PRINCIPAL', 256, 635);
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
// Hallway
// ---------------------------------------------------------------------------

const Hallway: React.FC<{lightLevel: number}> = ({lightLevel}) => {
  const floorTexture = useMemo(createFloorTexture, []);
  const posterTexture = useMemo(createPosterTexture, []);
  const lightZ = [3, 0, -3, -6, -9, -12, -15];
  // Unlit materials for the big surfaces (fast on software GL); dim the
  // colors manually to fake the blackout instead of per-pixel lighting.
  const dim = 0.14 + 0.86 * lightLevel;
  const shade = (hex: string): string =>
    `#${new THREE.Color(hex).multiplyScalar(dim).getHexString()}`;
  const panelColor = `#${new THREE.Color('#232a32')
    .lerp(new THREE.Color('#ffffff'), lightLevel)
    .getHexString()}`;
  const windowColor = `#${new THREE.Color('#274b5e')
    .lerp(new THREE.Color('#bfe6ff'), 0.25 + 0.75 * lightLevel)
    .getHexString()}`;
  const doorZ = [1.8, -1.6, -5.2, -8.8, -12.4];

  return (
    <group>
      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -6]}>
        <planeGeometry args={[6, 24]} />
        <meshBasicMaterial map={floorTexture} color={shade('#ffffff')} />
      </mesh>
      {/* Ceiling */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 4.2, -6]}>
        <planeGeometry args={[6, 24]} />
        <meshBasicMaterial color={shade('#e8e4da')} />
      </mesh>
      {/* Left wall */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-3, 2.1, -6]}>
        <planeGeometry args={[24, 4.2]} />
        <meshBasicMaterial color={shade('#dfe6d8')} />
      </mesh>
      {/* Right wall */}
      <mesh rotation={[0, -Math.PI / 2, 0]} position={[3, 2.1, -6]}>
        <planeGeometry args={[24, 4.2]} />
        <meshBasicMaterial color={shade('#d8e2ea')} />
      </mesh>
      {/* Back wall */}
      <mesh position={[0, 2.1, -18]}>
        <planeGeometry args={[6, 4.2]} />
        <meshBasicMaterial color={shade('#cfd8cf')} />
      </mesh>
      {/* Baseboards */}
      <mesh position={[-2.96, 0.14, -6]}>
        <boxGeometry args={[0.08, 0.28, 24]} />
        <meshBasicMaterial color={shade('#3c4a57')} />
      </mesh>
      <mesh position={[2.96, 0.14, -6]}>
        <boxGeometry args={[0.08, 0.28, 24]} />
        <meshBasicMaterial color={shade('#3c4a57')} />
      </mesh>
      {/* Wall stripe */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-2.99, 3.35, -6]}>
        <planeGeometry args={[24, 0.35]} />
        <meshBasicMaterial color={shade('#2e6fb7')} />
      </mesh>
      <mesh rotation={[0, -Math.PI / 2, 0]} position={[2.99, 3.35, -6]}>
        <planeGeometry args={[24, 0.35]} />
        <meshBasicMaterial color={shade('#2e6fb7')} />
      </mesh>

      {/* Ceiling light panels */}
      {lightZ.map((z) => (
        <group key={`light-${z}`} position={[0, 4.14, z]}>
          <mesh>
            <boxGeometry args={[2.4, 0.1, 1.05]} />
            <meshBasicMaterial color={shade('#39424d')} />
          </mesh>
          <mesh position={[0, -0.06, 0]}>
            <boxGeometry args={[2.2, 0.05, 0.88]} />
            <meshBasicMaterial
              color={panelColor}
            />
          </mesh>
        </group>
      ))}

      {/* Classroom doors on the left wall */}
      {doorZ.map((z) => (
        <group key={`door-${z}`} position={[0, 0, z]}>
          <mesh position={[-2.95, 1.32, 0]}>
            <boxGeometry args={[0.1, 2.64, 1.16]} />
            <meshBasicMaterial color={shade('#8a5a33')} />
          </mesh>
          <mesh position={[-2.88, 1.82, 0]}>
            <boxGeometry args={[0.05, 0.78, 0.46]} />
            <meshBasicMaterial
              color={windowColor}
            />
          </mesh>
          <mesh position={[-2.86, 1.28, 0.42]}>
            <boxGeometry args={[0.09, 0.07, 0.2]} />
            <meshBasicMaterial color={shade('#c9ced6')} />
          </mesh>
        </group>
      ))}

      {/* Red poster on the left wall */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-2.97, 2.05, -3.4]}>
        <planeGeometry args={[1.15, 1.58]} />
        <meshBasicMaterial map={posterTexture} color={shade('#ffffff')} />
      </mesh>

      {/* Back double doors with glowing windows + exit sign */}
      <group position={[0, 0, -17.92]}>
        {[-0.62, 0.62].map((x) => (
          <group key={`back-door-${x}`} position={[x, 0, 0]}>
            <mesh position={[0, 1.35, 0]}>
              <boxGeometry args={[1.16, 2.7, 0.1]} />
              <meshBasicMaterial color={shade('#4a5a68')} />
            </mesh>
            <mesh position={[0, 1.9, 0.07]}>
              <boxGeometry args={[0.5, 0.85, 0.04]} />
              <meshBasicMaterial
                color={windowColor}
              />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 3.05, 0.08]}>
          <boxGeometry args={[0.95, 0.34, 0.08]} />
          <meshBasicMaterial
            color="#d81f1f"
          />
        </mesh>
      </group>
    </group>
  );
};

// ---------------------------------------------------------------------------
// Lockers
// ---------------------------------------------------------------------------

interface LockersProps {
  frame: number;
  fps: number;
  beat: Beat;
  framesSinceBeatStart: number;
  lightLevel: number;
}

const Lockers: React.FC<LockersProps> = ({fps, beat, framesSinceBeatStart, lightLevel}) => {
  const lockerZ = [-0.6, -1.28, -1.96, -4.05, -4.73, -5.41, -6.09];
  const doorOpen = beat.lockerOpen
    ? spring({
        frame: framesSinceBeatStart,
        fps,
        config: {damping: 11, stiffness: 90, mass: 0.9},
      })
    : 0;
  const glowIntensity =
    beat.id === 'one_spot' ? (1 - lightLevel) * 14 : beat.lockerOpen ? 2.5 : 0;

  const vents = (width: number, keyPrefix: string) =>
    [0, 1, 2].map((i) => (
      <mesh key={`${keyPrefix}-vent-${i}`} position={[0, 0.78 - i * 0.14, 0]}>
        <boxGeometry args={[0.03, 0.055, width - 0.28]} />
        <meshLambertMaterial color="#173a5e" />
      </mesh>
    ));

  return (
    <group>
      {lockerZ.map((z) => (
        <group key={`locker-${z}`} position={[2.72, 1.22, z]}>
          <mesh>
            <boxGeometry args={[0.52, 2.44, 0.62]} />
            <meshLambertMaterial color="#1f5fa8" />
          </mesh>
          <group position={[-0.28, 0, 0]}>
            <mesh>
              <boxGeometry args={[0.05, 2.32, 0.54]} />
              <meshLambertMaterial color="#2a72c4" />
            </mesh>
            {vents(0.62, `locker-${z}`)}
            <mesh position={[-0.05, -0.05, 0.19]}>
              <boxGeometry args={[0.05, 0.22, 0.06]} />
              <meshLambertMaterial color="#d5dbe3" />
            </mesh>
          </group>
        </group>
      ))}

      {/* Hero locker with hinged door */}
      <group position={[2.72, 1.22, HERO_LOCKER_Z]}>
        {/* Shell: top, bottom, sides, back */}
        <mesh position={[0, 1.22, 0]}>
          <boxGeometry args={[0.52, 0.07, HERO_LOCKER_WIDTH]} />
          <meshLambertMaterial color="#1f5fa8" />
        </mesh>
        <mesh position={[0, -1.22, 0]}>
          <boxGeometry args={[0.52, 0.07, HERO_LOCKER_WIDTH]} />
          <meshLambertMaterial color="#1f5fa8" />
        </mesh>
        {[-HERO_LOCKER_WIDTH / 2, HERO_LOCKER_WIDTH / 2].map((z) => (
          <mesh key={`hero-side-${z}`} position={[0, 0, z]}>
            <boxGeometry args={[0.52, 2.44, 0.07]} />
            <meshLambertMaterial color="#1f5fa8" />
          </mesh>
        ))}
        <mesh position={[0.24, 0, 0]}>
          <boxGeometry args={[0.06, 2.44, HERO_LOCKER_WIDTH]} />
          <meshLambertMaterial color="#0b1522" />
        </mesh>
        {/* Dark interior volume */}
        <mesh position={[0.05, 0, 0]}>
          <boxGeometry args={[0.34, 2.3, HERO_LOCKER_WIDTH - 0.14]} />
          <meshLambertMaterial
            color="#060b12"
            emissive="#1d5c2e"
            emissiveIntensity={beat.id === 'one_spot' ? 0.55 * (1 - lightLevel) : 0}
          />
        </mesh>
        {/* Glowing seam while closed during one_spot */}
        {beat.id === 'one_spot' ? (
          <mesh position={[-0.29, 0, 0]}>
            <boxGeometry args={[0.02, 2.3, 0.045]} />
            <meshLambertMaterial
              color="#0c2b16"
              emissive="#39ff7a"
              emissiveIntensity={2.2 * (1 - lightLevel)}
            />
          </mesh>
        ) : null}
        {/* Hinged door: group at the hinge edge, door offset from it */}
        <group
          position={[-0.28, 0, -HERO_LOCKER_WIDTH / 2]}
          rotation={[0, -doorOpen * 1.95, 0]}
        >
          <mesh position={[0, 0, HERO_LOCKER_WIDTH / 2]}>
            <boxGeometry args={[0.05, 2.32, HERO_LOCKER_WIDTH - 0.08]} />
            <meshLambertMaterial color="#2a72c4" />
          </mesh>
          <group position={[-0.04, 0, HERO_LOCKER_WIDTH / 2]}>
            {vents(HERO_LOCKER_WIDTH, 'hero')}
            <mesh position={[-0.02, -0.05, HERO_LOCKER_WIDTH / 2 - 0.16]}>
              <boxGeometry args={[0.05, 0.22, 0.06]} />
              <meshLambertMaterial color="#d5dbe3" />
            </mesh>
          </group>
        </group>
      </group>

      {/* Locker glow light */}
      <pointLight
        position={[2.15, 1.45, HERO_LOCKER_Z]}
        color="#46ff82"
        intensity={glowIntensity}
        distance={7}
        decay={2}
      />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Procedural R6 avatar
// ---------------------------------------------------------------------------

type Variant = 'sam' | 'ben' | 'monster';

interface AvatarProps {
  position: Vec3;
  rotationY: number;
  action: string;
  expression: Expression;
  frame: number;
  lightLevel: number;
  skinColor: string;
  torsoColor: string;
  legColor: string;
  hairColor: string | null;
  scale?: number;
  isMonster?: boolean;
  variant: Variant;
}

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

function getPose(action: string, frame: number): Pose {
  const t = frame / 30;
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
      const phase = frame * 0.28;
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
      const phase = frame * 0.55;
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
    case 'flashlight': {
      const sweep = Math.sin(t * 1.15);
      return {
        ...base,
        armRX: -Math.PI / 2 + sweep * 0.16,
        armRZ: -0.1 - sweep * 0.12,
        elbowR: 0.14,
        armLX: 0.42,
        armLZ: -0.45,
        elbowL: 0.65,
        legLX: -0.3,
        legRX: 0.24,
        kneeL: 0.42,
        kneeR: 0.36,
        crouchY: -0.07,
        shakeX: Math.sin(frame * 1.3) * 0.01,
        leanX: 0.13,
        headYaw: sweep * 0.34,
        headPitch: 0.06,
        bodyYaw: sweep * 0.22,
        squashY: 0.985 + Math.sin(t * 3.2) * 0.012,
        bobY: Math.sin(t * 3.2) * 0.012,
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
    case 'monster': {
      const phase = frame * 0.16;
      const lurch = Math.sin(phase);
      const snap = Math.pow(Math.max(0, Math.sin(t * 0.85)), 6);
      return {
        ...base,
        armLX: -0.85 + Math.sin(t * 1.7) * 0.16,
        armRX: -0.72 - Math.sin(t * 1.45 + 1.2) * 0.2,
        armLZ: 0.34,
        armRZ: -0.3,
        elbowL: 0.55 + Math.sin(t * 3.4) * 0.3,
        elbowR: 0.5 + Math.sin(t * 3.1 + 2) * 0.32,
        legLX: lurch * 0.5,
        legRX: -lurch * 0.34,
        kneeL: 0.3 + Math.max(0, Math.sin(phase - 0.7)) * 0.7,
        kneeR: 0.42 + Math.max(0, Math.sin(phase + Math.PI - 0.7)) * 0.45,
        bobY: Math.abs(Math.sin(phase)) * 0.05,
        leanX: 0.2,
        headTiltZ: Math.sin(t * 0.9) * 0.17,
        headYaw: Math.sin(t * 0.6) * 0.2,
        headPitch: 0.1 + snap * 0.34,
        rollZ: Math.sin(phase) * 0.1,
        squashY: 1 - Math.abs(Math.cos(phase)) * 0.045,
        crouchY: -0.04,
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

const Avatar: React.FC<AvatarProps> = ({
  position,
  rotationY,
  action,
  expression,
  frame,
  lightLevel,
  skinColor,
  torsoColor,
  legColor,
  hairColor,
  scale = 1,
  isMonster = false,
  variant,
}) => {
  const faceTextures = useMemo(
    () => ({
      open: createFaceTexture(expression, false),
      blink: createFaceTexture(expression, true),
    }),
    [expression],
  );
  const zzzTexture = useMemo(createZzzTexture, []);

  if (action === 'missing') {
    return null;
  }

  const pose = getPose(action, frame);
  const t = frame / 30;
  const hasFlashlight = action === 'flashlight';
  const flashlightIntensity = hasFlashlight ? (1 - lightLevel) * 30 + 2 : 0;
  const zzzProgress = (frame % 90) / 90;
  const blinkPhase = variant === 'ben' ? 40 : 0;
  const blinking = expression === 'normal' && (frame + blinkPhase) % 110 < 4;
  const faceTexture = blinking ? faceTextures.blink : faceTextures.open;
  const sweatProgress = (frame % 36) / 36;
  const bubbleScale = 0.075 + (Math.sin(t * 1.55) * 0.5 + 0.5) * 0.075;

  const upperArmLen = variant === 'monster' ? 0.4 : 0.44;
  const forearmLen = variant === 'monster' ? 0.54 : 0.38;
  const sleeveColor = variant === 'monster' ? skinColor : torsoColor;
  const cuffColor = variant === 'sam' ? '#14449e' : variant === 'ben' ? '#ffffff' : skinColor;
  const legCuffColor = variant === 'sam' ? '#7fd08f' : variant === 'ben' ? '#7a4a26' : legColor;
  const shoeColor = variant === 'sam' ? '#ffffff' : variant === 'ben' ? '#191919' : skinColor;

  const renderLeg = (side: 'L' | 'R') => {
    const hipX = side === 'L' ? -0.24 : 0.24;
    const legX = side === 'L' ? pose.legLX : pose.legRX;
    const knee = side === 'L' ? pose.kneeL : pose.kneeR;
    return (
      <group position={[hipX, 0.86, 0]} rotation={[legX, 0, 0]}>
        {/* Thigh */}
        <mesh position={[0, -0.2, 0]}>
          <boxGeometry args={[0.42, 0.4, 0.45]} />
          <meshLambertMaterial color={legColor} />
        </mesh>
        {/* Shin, pivoted at the knee */}
        <group position={[0, -0.4, 0]} rotation={[knee, 0, 0]}>
          <mesh position={[0, -0.16, 0]}>
            <boxGeometry args={[0.4, 0.32, 0.43]} />
            <meshLambertMaterial color={legColor} />
          </mesh>
          {/* Pants cuff */}
          {variant !== 'monster' ? (
            <mesh position={[0, -0.3, 0]}>
              <boxGeometry args={[0.44, 0.09, 0.47]} />
              <meshLambertMaterial color={legCuffColor} />
            </mesh>
          ) : null}
          {/* Shoe */}
          <mesh position={[0, -0.38, 0.07]}>
            <boxGeometry args={[0.44, 0.12, 0.62]} />
            <meshLambertMaterial color={shoeColor} />
          </mesh>
          <mesh position={[0, -0.435, 0.07]}>
            <boxGeometry args={[0.46, 0.035, 0.64]} />
            <meshLambertMaterial color={variant === 'sam' ? '#c9ced6' : '#333333'} />
          </mesh>
          {variant === 'sam' ? (
            <mesh position={[0, -0.36, 0.1]}>
              <boxGeometry args={[0.455, 0.045, 0.3]} />
              <meshLambertMaterial color="#d7261e" />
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
        {/* Upper arm (sleeve) */}
        <mesh position={[0, -upperArmLen / 2, 0]}>
          <boxGeometry args={[0.34, upperArmLen, 0.4]} />
          <meshLambertMaterial color={sleeveColor} />
        </mesh>
        {/* Forearm, pivoted at the elbow */}
        <group position={[0, -upperArmLen, 0]} rotation={[-elbow, 0, 0]}>
          {variant !== 'monster' ? (
            <mesh position={[0, -0.03, 0]}>
              <boxGeometry args={[0.37, 0.1, 0.43]} />
              <meshLambertMaterial color={cuffColor} />
            </mesh>
          ) : null}
          <mesh position={[0, -forearmLen / 2, 0]}>
            <boxGeometry args={[0.32, forearmLen, 0.38]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
          {/* Ben's watch on the left wrist */}
          {variant === 'ben' && side === 'L' ? (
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
          {/* Hand */}
          <mesh position={[0, -forearmLen - 0.05, 0]}>
            <boxGeometry args={[0.3, 0.16, 0.34]} />
            <meshLambertMaterial color={skinColor} />
          </mesh>
          {/* Monster claws */}
          {variant === 'monster'
            ? [-0.1, 0, 0.1].map((clawX) => (
                <mesh
                  key={`claw-${side}-${clawX}`}
                  position={[clawX, -forearmLen - 0.2, 0.04]}
                  rotation={[Math.PI, 0, clawX * 1.4]}
                >
                  <coneGeometry args={[0.045, 0.26, 6]} />
                  <meshLambertMaterial color="#d8cfb8" />
                </mesh>
              ))
            : null}
        </group>
      </group>
    );
  };

  const torsoDetails = () => {
    if (variant === 'sam') {
      return (
        <group>
          {/* Hood bump behind the neck */}
          <mesh position={[0, 1.62, -0.34]}>
            <boxGeometry args={[0.62, 0.36, 0.24]} />
            <meshLambertMaterial color="#14449e" />
          </mesh>
          {/* Backpack with lagging sway */}
          <group
            position={[0, 1.58, -0.4]}
            rotation={[Math.sin(t * 4.4 - 0.9) * 0.045, 0, Math.sin(t * 3.1 - 0.7) * 0.035]}
          >
            <mesh position={[0, -0.36, -0.1]}>
              <boxGeometry args={[0.78, 0.92, 0.34]} />
              <meshLambertMaterial color="#f2761b" />
            </mesh>
            <mesh position={[0, -0.12, -0.3]}>
              <boxGeometry args={[0.68, 0.36, 0.07]} />
              <meshLambertMaterial color="#c85a10" />
            </mesh>
            <mesh position={[0, -0.62, -0.3]}>
              <boxGeometry args={[0.5, 0.3, 0.07]} />
              <meshLambertMaterial color="#ffb03a" />
            </mesh>
          </group>
          {/* Backpack straps over the torso */}
          {[-0.31, 0.31].map((strapX) => (
            <mesh key={`strap-${strapX}`} position={[strapX, 1.3, 0.27]}>
              <boxGeometry args={[0.14, 0.8, 0.04]} />
              <meshLambertMaterial color="#f2761b" />
            </mesh>
          ))}
          {/* Hoodie zipper, pocket, drawstrings */}
          <mesh position={[0, 1.28, 0.262]}>
            <boxGeometry args={[0.06, 0.84, 0.03]} />
            <meshLambertMaterial color="#dfe6ee" />
          </mesh>
          <mesh position={[0, 0.98, 0.27]}>
            <boxGeometry args={[0.56, 0.28, 0.06]} />
            <meshLambertMaterial color="#14449e" />
          </mesh>
          {[-0.15, 0.15].map((stringX) => (
            <mesh
              key={`drawstring-${stringX}`}
              position={[stringX, 1.47, 0.29]}
              rotation={[0, 0, stringX > 0 ? -0.16 : 0.16]}
            >
              <boxGeometry args={[0.045, 0.32, 0.03]} />
              <meshLambertMaterial color="#ffffff" />
            </mesh>
          ))}
        </group>
      );
    }
    if (variant === 'ben') {
      const scarfSway = Math.sin(t * 3.4 - 0.6) * 0.16;
      return (
        <group>
          {/* White undershirt + jacket stripes */}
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
          {/* Scarf ring + swaying tail */}
          <mesh position={[0, 1.71, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.33, 0.11, 8, 16]} />
            <meshLambertMaterial color="#1e9e57" />
          </mesh>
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
        </group>
      );
    }
    // Monster: torn stripes + glowing chest crack + shoulder spikes
    return (
      <group>
        {[-0.28, 0.05, 0.34].map((stripeX, i) => (
          <mesh
            key={`torn-${stripeX}`}
            position={[stripeX, 1.38 - i * 0.24, 0.262]}
            rotation={[0, 0, -0.5 + i * 0.22]}
          >
            <boxGeometry args={[0.42, 0.09, 0.03]} />
            <meshLambertMaterial color="#5e0f14" />
          </mesh>
        ))}
        {[
          {x: -0.08, y: 1.5, r: 0.7},
          {x: 0.04, y: 1.32, r: -0.55},
          {x: -0.05, y: 1.14, r: 0.65},
        ].map((crack, i) => (
          <mesh
            key={`crack-${i}`}
            position={[crack.x, crack.y, 0.27]}
            rotation={[0, 0, crack.r]}
          >
            <boxGeometry args={[0.05, 0.24, 0.02]} />
            <meshBasicMaterial color="#ff3322" />
          </mesh>
        ))}
        {[-1, 1].map((dir) => (
          <mesh
            key={`shoulder-spike-${dir}`}
            position={[dir * 0.6, 1.82, 0]}
            rotation={[0, 0, -dir * 0.45]}
          >
            <coneGeometry args={[0.11, 0.36, 8]} />
            <meshLambertMaterial color="#d8cfb8" />
          </mesh>
        ))}
      </group>
    );
  };

  const headDetails = () => {
    if (variant === 'sam') {
      return (
        <group>
          {/* Hair sides/back under the cap */}
          {[-0.33, 0.33].map((hairX) => (
            <mesh key={`sam-hair-${hairX}`} position={[hairX, 0.42, 0]}>
              <boxGeometry args={[0.09, 0.36, 0.56]} />
              <meshLambertMaterial color={hairColor ?? '#5a3a1a'} />
            </mesh>
          ))}
          {/* Backwards red cap with lagging tilt */}
          <group rotation={[Math.sin(t * 4.4 - 1.1) * 0.03, 0, Math.sin(t * 3.1 - 0.9) * 0.03]}>
            <mesh position={[0, 0.68, -0.02]}>
              <boxGeometry args={[0.72, 0.19, 0.68]} />
              <meshLambertMaterial color="#d7261e" />
            </mesh>
            <mesh position={[0, 0.62, -0.53]}>
              <boxGeometry args={[0.56, 0.06, 0.4]} />
              <meshLambertMaterial color="#b31b14" />
            </mesh>
            <mesh position={[0, 0.6, 0.32]}>
              <boxGeometry args={[0.66, 0.11, 0.05]} />
              <meshLambertMaterial color="#8f130d" />
            </mesh>
            <mesh position={[0, 0.8, -0.02]}>
              <boxGeometry args={[0.16, 0.07, 0.16]} />
              <meshLambertMaterial color="#8f130d" />
            </mesh>
          </group>
        </group>
      );
    }
    if (variant === 'ben') {
      return (
        <group>
          {/* Spiky hair */}
          <mesh position={[0, 0.63, -0.02]}>
            <boxGeometry args={[0.68, 0.17, 0.64]} />
            <meshLambertMaterial color={hairColor ?? '#141414'} />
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
              position={[spike.x, 0.8, spike.z]}
              rotation={[spike.rx, 0, spike.rz]}
            >
              <boxGeometry args={[0.15, 0.36, 0.15]} />
              <meshLambertMaterial color={hairColor ?? '#141414'} />
            </mesh>
          ))}
          {/* Round glasses */}
          {[-0.105, 0.105].map((lensX) => (
            <mesh key={`lens-${lensX}`} position={[lensX, 0.36, 0.335]}>
              <torusGeometry args={[0.13, 0.022, 8, 20]} />
              <meshLambertMaterial color="#22262c" />
            </mesh>
          ))}
          <mesh position={[0, 0.39, 0.335]}>
            <boxGeometry args={[0.1, 0.04, 0.03]} />
            <meshLambertMaterial color="#22262c" />
          </mesh>
        </group>
      );
    }
    // Monster horns
    return (
      <group>
        {[-1, 1].map((dir) => (
          <mesh
            key={`horn-${dir}`}
            position={[dir * 0.31, 0.8, -0.03]}
            rotation={[0.12, 0, -dir * 0.55]}
          >
            <coneGeometry args={[0.13, 0.54, 10]} />
            <meshLambertMaterial color="#d8cfb8" />
          </mesh>
        ))}
      </group>
    );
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

        {/* Torso */}
        <mesh position={[0, 1.27, 0]}>
          <boxGeometry args={[1.0, 0.9, 0.5]} />
          <meshLambertMaterial color={torsoColor} />
        </mesh>
        {torsoDetails()}

        {renderArm('L')}
        {renderArm('R')}

        {/* Head with canvas face + variant details */}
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
            <meshLambertMaterial
              map={faceTexture}
              transparent={!isMonster}
              emissive={isMonster ? '#ff2222' : '#000000'}
              emissiveMap={isMonster ? faceTexture : undefined}
              emissiveIntensity={isMonster ? 0.9 : 0}
            />
          </mesh>
          {headDetails()}
          {/* Falling sweat drop while scared */}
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
          {/* Nose bubble while sleeping */}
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

        {/* Handheld flashlight + beam, aligned with the raised right hand */}
        {hasFlashlight ? (
          <group position={[0.68, 1.6, 0.88]} rotation={[0, pose.bodyYaw * 0.7, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.07, 0.09, 0.34, 16]} />
              <meshLambertMaterial color="#22262c" />
            </mesh>
            <mesh position={[0, 0, 0.19]}>
              <circleGeometry args={[0.075, 20]} />
              <meshLambertMaterial
                color="#fff3c4"
                emissive="#ffe9a3"
                emissiveIntensity={3}
              />
            </mesh>
            <pointLight
              position={[0, 0.05, 0.35]}
              color="#ffd9a0"
              intensity={flashlightIntensity}
              distance={15}
              decay={2}
            />
            <mesh position={[0, 0, 2.35]} rotation={[-Math.PI / 2, 0, 0]}>
              <coneGeometry args={[1.15, 4.4, 16, 1, true]} />
              <meshBasicMaterial
                color="#ffdf9e"
                transparent
                opacity={0.1 + (1 - lightLevel) * 0.08}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
          </group>
        ) : null}

        {/* Floating Zzz while sleeping */}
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
// Character placement per beat
// ---------------------------------------------------------------------------

interface Placement {
  position: Vec3;
  rotationY: number;
  action: string;
  expression: Expression;
  scale: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function samPlacement(beat: Beat, progress: number, frame: number): Placement {
  const action = beat.samAction;
  switch (beat.id) {
    case 'hook':
      return {position: [-0.85, 0, 0.6], rotationY: 0.18, action, expression: 'normal', scale: 1};
    case 'setup':
      return {
        position: [lerp(-0.85, -0.55, progress), 0, lerp(0.6, -0.9, progress)],
        rotationY: Math.PI + 0.25,
        action,
        expression: 'normal',
        scale: 1,
      };
    case 'blackout':
      return {position: [-0.15, 0, -0.9], rotationY: 0.1, action, expression: 'scared', scale: 1};
    case 'one_spot': {
      const approach = easeOutCubic(Math.min(1, progress * 1.6));
      return {
        position: [lerp(-0.15, 0.55, approach), 0, lerp(-0.9, -2.25, approach)],
        rotationY: lerp(0.1, Math.PI / 2 - 0.18, approach),
        action,
        expression: 'scared',
        scale: 1,
      };
    }
    case 'loophole':
      return {
        position: [
          Math.sin(progress * Math.PI * 3) * 0.55,
          0,
          lerp(-2.25, 3.6, easeInCubic(progress)),
        ],
        rotationY: Math.sin(progress * Math.PI * 3) * 0.18,
        action,
        expression: 'scared',
        scale: 1,
      };
    case 'twist':
      return {
        position: [0.35, 0, -1.7],
        rotationY: Math.PI / 2 - 0.35,
        action,
        expression: 'normal',
        scale: 1,
      };
    default:
      return {position: [0, 0, 0], rotationY: 0, action, expression: 'normal', scale: 1};
  }
  void frame;
}

function benPlacement(beat: Beat, progress: number): Placement {
  const action = beat.benAction;
  switch (beat.id) {
    case 'hook':
      return {position: [0.85, 0, 0.6], rotationY: -0.18, action, expression: 'normal', scale: 1};
    case 'setup':
      return {
        position: [lerp(0.85, 0.55, progress), 0, lerp(0.6, -0.9, progress)],
        rotationY: Math.PI - 0.25,
        action,
        expression: 'normal',
        scale: 1,
      };
    case 'twist':
      return {
        position: [2.42, 0.12, HERO_LOCKER_Z],
        rotationY: -Math.PI / 2,
        action,
        expression: 'sleeping',
        scale: 0.86,
      };
    default:
      return {position: [0, 0, -14], rotationY: 0, action, expression: 'normal', scale: 1};
  }
}

function monsterPlacement(beat: Beat, progress: number): Placement {
  switch (beat.id) {
    case 'one_spot':
      return {
        position: [1.15, 0, lerp(-13.5, -10.5, easeInOutCubic(progress))],
        rotationY: -0.08,
        action: 'monster',
        expression: 'monster',
        scale: 1.28,
      };
    case 'loophole':
      return {
        position: [
          Math.sin(progress * Math.PI * 3 - 0.7) * 0.5,
          0,
          lerp(-7.5, -0.4, progress),
        ],
        rotationY: 0,
        action: 'monster',
        expression: 'monster',
        scale: 1.28,
      };
    default:
      return {
        position: [0, 0, -16],
        rotationY: 0,
        action: 'missing',
        expression: 'monster',
        scale: 1.28,
      };
  }
}

// ---------------------------------------------------------------------------
// Camera rig
// ---------------------------------------------------------------------------

interface CameraPose {
  position: Vec3;
  lookAt: Vec3;
  fov: number;
}

function cameraPose(
  cameraType: string,
  progress: number,
  samPosition: Vec3,
  frame: number,
): CameraPose {
  switch (cameraType) {
    case 'push':
      return {
        position: [0, lerp(2.35, 2.1, progress), lerp(9.5, 6.2, progress)],
        lookAt: [0, 1.45, -2.5],
        fov: 55,
      };
    case 'close':
      return {position: [1.7, 1.95, 2.9], lookAt: [-0.15, 1.35, -0.9], fov: 55};
    case 'locker':
      return {
        position: [-1.9, 2.05, 1.1],
        lookAt: [2.1, 1.3, HERO_LOCKER_Z],
        fov: 55,
      };
    case 'chase': {
      const shakeX = Math.sin(frame * 0.9) * 0.09 + Math.sin(frame * 2.3) * 0.045;
      const shakeY = Math.cos(frame * 1.15) * 0.07 + Math.sin(frame * 3.1) * 0.03;
      return {
        position: [samPosition[0] * 0.55 + shakeX, 2.05 + shakeY, samPosition[2] + 5.6],
        lookAt: [samPosition[0], 1.25, samPosition[2] - 1.5],
        fov: lerp(55, 63, easeInOutCubic(progress)),
      };
    }
    case 'twist':
      return {
        position: [-2.05, 2.0, 1.7],
        lookAt: [1.55, 1.3, -2.7],
        fov: lerp(55, 50, easeOutCubic(progress)),
      };
    case 'wide':
    default:
      return {position: [0, 2.3, 9.5], lookAt: [0, 1.5, -4], fov: 55};
  }
}

interface CameraRigProps {
  frame: number;
  fps: number;
  beat: Beat;
  previousBeat: Beat | null;
  progress: number;
  secondsIntoBeat: number;
  samPosition: Vec3;
}

const CameraRig: React.FC<CameraRigProps> = ({
  frame,
  beat,
  previousBeat,
  progress,
  secondsIntoBeat,
  samPosition,
}) => {
  const camera = useThree((state) => state.camera);

  useLayoutEffect(() => {
    const current = cameraPose(beat.camera, progress, samPosition, frame);
    let {position, lookAt, fov} = current;

    if (previousBeat && secondsIntoBeat < 0.5) {
      const previous = cameraPose(previousBeat.camera, 1, samPosition, frame);
      const blend = clamp01(secondsIntoBeat / 0.5);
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
      fov = lerp(previous.fov, current.fov, eased);
    }

    // Tiny handheld drift on calm shots (chase already has its big shake).
    if (beat.camera !== 'chase') {
      const driftX = Math.sin(frame * 0.021) * 0.025 + Math.sin(frame * 0.047) * 0.012;
      const driftY = Math.cos(frame * 0.017) * 0.02 + Math.sin(frame * 0.039) * 0.01;
      position = [position[0] + driftX, position[1] + driftY, position[2]];
      lookAt = [lookAt[0] + driftX * 0.6, lookAt[1] + driftY * 0.6, lookAt[2]];
    }

    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    const perspective = camera as THREE.PerspectiveCamera;
    perspective.fov = fov;
    camera.updateProjectionMatrix();
  }, [camera, frame, beat, previousBeat, progress, secondsIntoBeat, samPosition]);

  return null;
};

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
  framesSinceBeatStart: number;
  lightLevel: number;
}

const Scene: React.FC<SceneProps> = ({
  frame,
  fps,
  beat,
  previousBeat,
  progress,
  secondsIntoBeat,
  framesSinceBeatStart,
  lightLevel,
}) => {
  const sam = samPlacement(beat, progress, frame);
  const ben = benPlacement(beat, progress);
  const monster = monsterPlacement(beat, progress);
  const monsterVisible = beat.monsterVisible && monster.action !== 'missing';

  const bg = useMemo(() => {
    const dark = new THREE.Color('#05070d');
    const lit = new THREE.Color('#aebfd0');
    return dark.lerp(lit, lightLevel);
  }, [lightLevel]);

  return (
    <>
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[bg, 11, 27]} />
      <ambientLight intensity={0.2 + 1.0 * lightLevel} />
      <directionalLight
        position={[2.5, 5, 7]}
        intensity={0.2 + 1.6 * lightLevel}
        color="#fff4e0"
      />

      <CameraRig
        frame={frame}
        fps={fps}
        beat={beat}
        previousBeat={previousBeat}
        progress={progress}
        secondsIntoBeat={secondsIntoBeat}
        samPosition={sam.position}
      />
      <Hallway lightLevel={lightLevel} />
      <Lockers
        frame={frame}
        fps={fps}
        beat={beat}
        framesSinceBeatStart={framesSinceBeatStart}
        lightLevel={lightLevel}
      />

      {/* Sam: yellow skin, blue torso, green legs, brown hair */}
      <Avatar
        position={sam.position}
        rotationY={sam.rotationY}
        action={sam.action}
        expression={sam.expression}
        frame={frame}
        lightLevel={lightLevel}
        skinColor="#f5cd30"
        torsoColor="#1b5bd7"
        legColor="#3aa655"
        hairColor="#5a3a1a"
        scale={sam.scale}
        variant="sam"
      />
      {/* Ben: yellow skin, red torso, blue legs, black hair */}
      <Avatar
        position={ben.position}
        rotationY={ben.rotationY}
        action={ben.action}
        expression={ben.expression}
        frame={frame}
        lightLevel={lightLevel}
        skinColor="#f5cd30"
        torsoColor="#d7261e"
        legColor="#2743c7"
        hairColor="#141414"
        scale={ben.scale}
        variant="ben"
      />
      {/* Monster */}
      {monsterVisible ? (
        <Avatar
          position={monster.position}
          rotationY={monster.rotationY}
          action={monster.action}
          expression={monster.expression}
          frame={frame}
          lightLevel={lightLevel}
          skinColor="#17171d"
          torsoColor="#0d0d12"
          legColor="#0a0a0f"
          hairColor={null}
          scale={monster.scale}
          isMonster
          variant="monster"
        />
      ) : null}
    </>
  );
};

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

  // Light level eases across beat boundaries (fast blackout, slower restore).
  const targetLight = beat.lightsOn ? 1 : 0;
  const previousLight = previousBeat ? (previousBeat.lightsOn ? 1 : 0) : targetLight;
  const transitionSeconds = targetLight < previousLight ? 0.15 : 0.45;
  const lightLevel =
    previousLight === targetLight
      ? targetLight
      : interpolate(secondsIntoBeat, [0, transitionSeconds], [previousLight, targetLight], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.inOut(Easing.ease),
        });

  const captionSpring = spring({
    frame: framesSinceBeatStart,
    fps,
    config: {damping: 15, stiffness: 170, mass: 0.7},
  });
  const captionScale = 0.82 + captionSpring * 0.18;

  return (
    <AbsoluteFill style={{backgroundColor: '#05070d'}}>
      <ThreeCanvas
        width={1080}
        height={1920}
        dpr={1}
        gl={{antialias: false, stencil: false, powerPreference: 'high-performance'}}
        camera={{fov: 55, position: [0, 2.2, 9], near: 0.1, far: 60}}
      >
        <Scene
          frame={frame}
          fps={fps}
          beat={beat}
          previousBeat={previousBeat}
          progress={progress}
          secondsIntoBeat={secondsIntoBeat}
          framesSinceBeatStart={framesSinceBeatStart}
          lightLevel={lightLevel}
        />
      </ThreeCanvas>

      <Audio src={staticFile('voiceover.mp3')} />

      {/* Vignette, stronger in the dark */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.85) 100%)',
          opacity: 0.3 + (1 - lightLevel) * 0.6,
          pointerEvents: 'none',
        }}
      />

      {/* Title during the hook */}
      {beat.id === 'hook' ? (
        <div
          style={{
            position: 'absolute',
            top: 150,
            left: 0,
            right: 0,
            textAlign: 'center',
            fontFamily: "'Arial Black', Arial, sans-serif",
            fontWeight: 900,
            fontSize: 96,
            letterSpacing: 6,
            color: '#ffd23e',
            WebkitTextStroke: '4px black',
            textShadow:
              '0 6px 0 rgba(0,0,0,0.9), 0 0 34px rgba(0,0,0,0.55)',
          }}
        >
          IN THIS TOWN
        </div>
      ) : null}

      {/* Bold outlined Shorts caption */}
      <div
        style={{
          position: 'absolute',
          left: 56,
          right: 56,
          bottom: 300,
          textAlign: 'center',
          fontFamily: "'Arial Black', Arial, sans-serif",
          fontWeight: 900,
          fontSize: 64,
          lineHeight: 1.18,
          color: '#ffffff',
          WebkitTextStroke: '3px black',
          textShadow:
            '0 5px 0 rgba(0,0,0,0.95), 0 0 26px rgba(0,0,0,0.8), 3px 3px 0 rgba(0,0,0,0.9), -3px 3px 0 rgba(0,0,0,0.9)',
          transform: `scale(${captionScale})`,
        }}
      >
        {beat.text}
      </div>
    </AbsoluteFill>
  );
};
