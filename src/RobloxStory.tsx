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

function createFaceTexture(expression: Expression): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  if (expression === 'monster') {
    ctx.fillStyle = '#101014';
    ctx.fillRect(0, 0, 256, 256);
    // Glowing red eyes
    ctx.save();
    ctx.shadowColor = '#ff1a1a';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#ff2222';
    ctx.beginPath();
    ctx.ellipse(78, 105, 20, 26, 0, 0, Math.PI * 2);
    ctx.ellipse(178, 105, 20, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Jagged mouth
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath();
    const mouthY = 185;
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

  if (expression === 'normal') {
    ctx.beginPath();
    ctx.arc(82, 105, 11, 0, Math.PI * 2);
    ctx.arc(174, 105, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(128, 150, 42, 0.15 * Math.PI, 0.85 * Math.PI);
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
    // Open screaming mouth
    ctx.beginPath();
    ctx.ellipse(128, 190, 30, 40, 0, 0, Math.PI * 2);
    ctx.fill();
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
    ctx.beginPath();
    ctx.ellipse(128, 185, 17, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    // Rosy cheek
    ctx.fillStyle = 'rgba(255,120,120,0.45)';
    ctx.beginPath();
    ctx.ellipse(52, 155, 20, 12, 0, 0, Math.PI * 2);
    ctx.fill();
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
  const doorZ = [1.8, -1.6, -5.2, -8.8, -12.4];

  return (
    <group>
      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -6]}>
        <planeGeometry args={[6, 24]} />
        <meshStandardMaterial map={floorTexture} roughness={0.85} />
      </mesh>
      {/* Ceiling */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 4.2, -6]}>
        <planeGeometry args={[6, 24]} />
        <meshStandardMaterial color="#e8e4da" roughness={0.95} />
      </mesh>
      {/* Left wall */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-3, 2.1, -6]}>
        <planeGeometry args={[24, 4.2]} />
        <meshStandardMaterial color="#dfe6d8" roughness={0.95} />
      </mesh>
      {/* Right wall */}
      <mesh rotation={[0, -Math.PI / 2, 0]} position={[3, 2.1, -6]}>
        <planeGeometry args={[24, 4.2]} />
        <meshStandardMaterial color="#d8e2ea" roughness={0.95} />
      </mesh>
      {/* Back wall */}
      <mesh position={[0, 2.1, -18]}>
        <planeGeometry args={[6, 4.2]} />
        <meshStandardMaterial color="#cfd8cf" roughness={0.95} />
      </mesh>
      {/* Baseboards */}
      <mesh position={[-2.96, 0.14, -6]}>
        <boxGeometry args={[0.08, 0.28, 24]} />
        <meshStandardMaterial color="#3c4a57" roughness={0.8} />
      </mesh>
      <mesh position={[2.96, 0.14, -6]}>
        <boxGeometry args={[0.08, 0.28, 24]} />
        <meshStandardMaterial color="#3c4a57" roughness={0.8} />
      </mesh>
      {/* Wall stripe */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-2.99, 3.35, -6]}>
        <planeGeometry args={[24, 0.35]} />
        <meshStandardMaterial color="#2e6fb7" roughness={0.9} />
      </mesh>
      <mesh rotation={[0, -Math.PI / 2, 0]} position={[2.99, 3.35, -6]}>
        <planeGeometry args={[24, 0.35]} />
        <meshStandardMaterial color="#2e6fb7" roughness={0.9} />
      </mesh>

      {/* Ceiling light panels */}
      {lightZ.map((z) => (
        <group key={`light-${z}`} position={[0, 4.14, z]}>
          <mesh>
            <boxGeometry args={[2.4, 0.1, 1.05]} />
            <meshStandardMaterial color="#39424d" roughness={0.7} />
          </mesh>
          <mesh position={[0, -0.06, 0]}>
            <boxGeometry args={[2.2, 0.05, 0.88]} />
            <meshStandardMaterial
              color="#f5f7fa"
              emissive="#ffffff"
              emissiveIntensity={2.4 * lightLevel}
              roughness={0.4}
            />
          </mesh>
        </group>
      ))}

      {/* Classroom doors on the left wall */}
      {doorZ.map((z) => (
        <group key={`door-${z}`} position={[0, 0, z]}>
          <mesh position={[-2.95, 1.32, 0]}>
            <boxGeometry args={[0.1, 2.64, 1.16]} />
            <meshStandardMaterial color="#8a5a33" roughness={0.8} />
          </mesh>
          <mesh position={[-2.88, 1.82, 0]}>
            <boxGeometry args={[0.05, 0.78, 0.46]} />
            <meshStandardMaterial
              color="#9fd4e8"
              emissive="#6fb6d8"
              emissiveIntensity={0.25 + 0.55 * lightLevel}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[-2.86, 1.28, 0.42]}>
            <boxGeometry args={[0.09, 0.07, 0.2]} />
            <meshStandardMaterial color="#c9ced6" metalness={0.7} roughness={0.35} />
          </mesh>
        </group>
      ))}

      {/* Red poster on the left wall */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-2.97, 2.05, -3.4]}>
        <planeGeometry args={[1.15, 1.58]} />
        <meshStandardMaterial map={posterTexture} roughness={0.9} />
      </mesh>

      {/* Back double doors with glowing windows + exit sign */}
      <group position={[0, 0, -17.92]}>
        {[-0.62, 0.62].map((x) => (
          <group key={`back-door-${x}`} position={[x, 0, 0]}>
            <mesh position={[0, 1.35, 0]}>
              <boxGeometry args={[1.16, 2.7, 0.1]} />
              <meshStandardMaterial color="#4a5a68" roughness={0.8} />
            </mesh>
            <mesh position={[0, 1.9, 0.07]}>
              <boxGeometry args={[0.5, 0.85, 0.04]} />
              <meshStandardMaterial
                color="#bfe6ff"
                emissive="#8fc9ee"
                emissiveIntensity={0.5}
                roughness={0.25}
              />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 3.05, 0.08]}>
          <boxGeometry args={[0.95, 0.34, 0.08]} />
          <meshStandardMaterial
            color="#7a0d0d"
            emissive="#ff2222"
            emissiveIntensity={1.4}
            roughness={0.5}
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
        <meshStandardMaterial color="#173a5e" roughness={0.7} />
      </mesh>
    ));

  return (
    <group>
      {lockerZ.map((z) => (
        <group key={`locker-${z}`} position={[2.72, 1.22, z]}>
          <mesh>
            <boxGeometry args={[0.52, 2.44, 0.62]} />
            <meshStandardMaterial color="#1f5fa8" roughness={0.55} metalness={0.25} />
          </mesh>
          <group position={[-0.28, 0, 0]}>
            <mesh>
              <boxGeometry args={[0.05, 2.32, 0.54]} />
              <meshStandardMaterial color="#2a72c4" roughness={0.5} metalness={0.25} />
            </mesh>
            {vents(0.62, `locker-${z}`)}
            <mesh position={[-0.05, -0.05, 0.19]}>
              <boxGeometry args={[0.05, 0.22, 0.06]} />
              <meshStandardMaterial color="#d5dbe3" metalness={0.75} roughness={0.3} />
            </mesh>
          </group>
        </group>
      ))}

      {/* Hero locker with hinged door */}
      <group position={[2.72, 1.22, HERO_LOCKER_Z]}>
        {/* Shell: top, bottom, sides, back */}
        <mesh position={[0, 1.22, 0]}>
          <boxGeometry args={[0.52, 0.07, HERO_LOCKER_WIDTH]} />
          <meshStandardMaterial color="#1f5fa8" roughness={0.55} metalness={0.25} />
        </mesh>
        <mesh position={[0, -1.22, 0]}>
          <boxGeometry args={[0.52, 0.07, HERO_LOCKER_WIDTH]} />
          <meshStandardMaterial color="#1f5fa8" roughness={0.55} metalness={0.25} />
        </mesh>
        {[-HERO_LOCKER_WIDTH / 2, HERO_LOCKER_WIDTH / 2].map((z) => (
          <mesh key={`hero-side-${z}`} position={[0, 0, z]}>
            <boxGeometry args={[0.52, 2.44, 0.07]} />
            <meshStandardMaterial color="#1f5fa8" roughness={0.55} metalness={0.25} />
          </mesh>
        ))}
        <mesh position={[0.24, 0, 0]}>
          <boxGeometry args={[0.06, 2.44, HERO_LOCKER_WIDTH]} />
          <meshStandardMaterial color="#0b1522" roughness={0.95} />
        </mesh>
        {/* Dark interior volume */}
        <mesh position={[0.05, 0, 0]}>
          <boxGeometry args={[0.34, 2.3, HERO_LOCKER_WIDTH - 0.14]} />
          <meshStandardMaterial
            color="#060b12"
            emissive="#1d5c2e"
            emissiveIntensity={beat.id === 'one_spot' ? 0.55 * (1 - lightLevel) : 0}
            roughness={1}
          />
        </mesh>
        {/* Glowing seam while closed during one_spot */}
        {beat.id === 'one_spot' ? (
          <mesh position={[-0.29, 0, 0]}>
            <boxGeometry args={[0.02, 2.3, 0.045]} />
            <meshStandardMaterial
              color="#0c2b16"
              emissive="#39ff7a"
              emissiveIntensity={2.2 * (1 - lightLevel)}
              roughness={0.5}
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
            <meshStandardMaterial color="#2a72c4" roughness={0.5} metalness={0.25} />
          </mesh>
          <group position={[-0.04, 0, HERO_LOCKER_WIDTH / 2]}>
            {vents(HERO_LOCKER_WIDTH, 'hero')}
            <mesh position={[-0.02, -0.05, HERO_LOCKER_WIDTH / 2 - 0.16]}>
              <boxGeometry args={[0.05, 0.22, 0.06]} />
              <meshStandardMaterial color="#d5dbe3" metalness={0.75} roughness={0.3} />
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
}

interface Pose {
  armLX: number;
  armLZ: number;
  armRX: number;
  armRZ: number;
  legLX: number;
  legRX: number;
  bobY: number;
  leanX: number;
  shakeX: number;
  headTiltZ: number;
}

function getPose(action: string, frame: number): Pose {
  const t = frame / 30;
  const base: Pose = {
    armLX: 0,
    armLZ: 0.06,
    armRX: 0,
    armRZ: -0.06,
    legLX: 0,
    legRX: 0,
    bobY: 0,
    leanX: 0,
    shakeX: 0,
    headTiltZ: 0,
  };
  switch (action) {
    case 'walk': {
      const swing = Math.sin(frame * 0.28) * 0.7;
      return {
        ...base,
        armLX: swing,
        armRX: -swing,
        legLX: -swing,
        legRX: swing,
        bobY: Math.abs(Math.sin(frame * 0.28)) * 0.05,
        leanX: 0.06,
      };
    }
    case 'run': {
      const swing = Math.sin(frame * 0.55) * 1.05;
      return {
        ...base,
        armLX: swing,
        armRX: -swing,
        armLZ: 0.25,
        armRZ: -0.25,
        legLX: -swing,
        legRX: swing,
        bobY: Math.abs(Math.sin(frame * 0.55)) * 0.13,
        leanX: 0.28,
      };
    }
    case 'scared':
      return {
        ...base,
        armLZ: -2.55 + Math.sin(t * 22) * 0.08,
        armRZ: 2.55 - Math.sin(t * 22) * 0.08,
        shakeX: Math.sin(frame * 1.7) * 0.02,
        bobY: Math.abs(Math.sin(t * 9)) * 0.03,
        headTiltZ: Math.sin(t * 13) * 0.05,
      };
    case 'flashlight':
      return {
        ...base,
        armRX: -Math.PI / 2 + Math.sin(t * 7) * 0.05,
        armLZ: -0.7,
        armLX: 0.25,
        shakeX: Math.sin(frame * 1.3) * 0.012,
        leanX: 0.1,
      };
    case 'point':
      return {
        ...base,
        armRX: -Math.PI / 2,
        armLZ: 0.35,
        armLX: -0.2,
        bobY: Math.abs(Math.sin(t * 6)) * 0.04,
        leanX: 0.08,
      };
    case 'sleeping':
      return {
        ...base,
        armLX: 0.15,
        armRX: 0.15,
        armLZ: 0.18,
        armRZ: -0.18,
        legLX: -1.15,
        legRX: -1.05,
        leanX: -0.16,
        headTiltZ: 0.32,
        bobY: Math.sin(t * 1.6) * 0.015,
      };
    case 'monster': {
      const sway = Math.sin(t * 1.8) * 0.12;
      const step = Math.sin(frame * 0.16) * 0.4;
      return {
        ...base,
        armLX: -0.75 + sway,
        armRX: -0.75 - sway,
        armLZ: 0.3,
        armRZ: -0.3,
        legLX: step,
        legRX: -step,
        bobY: Math.abs(Math.sin(frame * 0.16)) * 0.04,
        leanX: 0.18,
        headTiltZ: Math.sin(t * 0.9) * 0.14,
      };
    }
    case 'idle':
    default:
      return {
        ...base,
        armLX: Math.sin(t * 2) * 0.09,
        armRX: -Math.sin(t * 2) * 0.09,
        bobY: Math.sin(t * 2.4) * 0.025,
        headTiltZ: Math.sin(t * 1.1) * 0.04,
      };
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
}) => {
  const faceTexture = useMemo(() => createFaceTexture(expression), [expression]);
  const zzzTexture = useMemo(createZzzTexture, []);

  if (action === 'missing') {
    return null;
  }

  const pose = getPose(action, frame);
  const hasFlashlight = action === 'flashlight';
  const flashlightIntensity = hasFlashlight ? (1 - lightLevel) * 30 + 2 : 0;
  const zzzProgress = (frame % 90) / 90;

  return (
    <group
      position={[position[0] + pose.shakeX, position[1] + pose.bobY, position[2]]}
      rotation={[0, rotationY, 0]}
      scale={scale}
    >
      <group rotation={[pose.leanX, 0, 0]}>
        {/* Legs, pivoted at the hips */}
        <group position={[-0.24, 0.82, 0]} rotation={[pose.legLX, 0, 0]}>
          <mesh position={[0, -0.4, 0]}>
            <boxGeometry args={[0.42, 0.8, 0.45]} />
            <meshStandardMaterial color={legColor} roughness={0.75} />
          </mesh>
        </group>
        <group position={[0.24, 0.82, 0]} rotation={[pose.legRX, 0, 0]}>
          <mesh position={[0, -0.4, 0]}>
            <boxGeometry args={[0.42, 0.8, 0.45]} />
            <meshStandardMaterial color={legColor} roughness={0.75} />
          </mesh>
        </group>

        {/* Torso */}
        <mesh position={[0, 1.27, 0]}>
          <boxGeometry args={[1.0, 0.9, 0.5]} />
          <meshStandardMaterial color={torsoColor} roughness={0.75} />
        </mesh>

        {/* Arms, pivoted at the shoulders */}
        <group position={[-0.68, 1.64, 0]} rotation={[pose.armLX, 0, pose.armLZ]}>
          <mesh position={[0, -0.42, 0]}>
            <boxGeometry args={[0.34, 0.88, 0.4]} />
            <meshStandardMaterial color={skinColor} roughness={0.75} />
          </mesh>
        </group>
        <group position={[0.68, 1.64, 0]} rotation={[pose.armRX, 0, pose.armRZ]}>
          <mesh position={[0, -0.42, 0]}>
            <boxGeometry args={[0.34, 0.88, 0.4]} />
            <meshStandardMaterial color={skinColor} roughness={0.75} />
          </mesh>
        </group>

        {/* Head with canvas face + blocky hair */}
        <group position={[0, 1.74, 0]} rotation={[0, 0, pose.headTiltZ]}>
          <mesh position={[0, 0.31, 0]}>
            <boxGeometry args={[0.62, 0.62, 0.58]} />
            <meshStandardMaterial color={skinColor} roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.31, 0.296]}>
            <planeGeometry args={[0.58, 0.58]} />
            <meshStandardMaterial
              map={faceTexture}
              transparent={!isMonster}
              emissive={isMonster ? '#ff2222' : '#000000'}
              emissiveMap={isMonster ? faceTexture : undefined}
              emissiveIntensity={isMonster ? 0.9 : 0}
              roughness={0.7}
            />
          </mesh>
          {hairColor ? (
            <group>
              <mesh position={[0, 0.68, -0.02]}>
                <boxGeometry args={[0.7, 0.2, 0.68]} />
                <meshStandardMaterial color={hairColor} roughness={0.9} />
              </mesh>
              <mesh position={[0, 0.55, 0.3]}>
                <boxGeometry args={[0.7, 0.24, 0.1]} />
                <meshStandardMaterial color={hairColor} roughness={0.9} />
              </mesh>
              <mesh position={[0, 0.42, -0.31]}>
                <boxGeometry args={[0.7, 0.5, 0.09]} />
                <meshStandardMaterial color={hairColor} roughness={0.9} />
              </mesh>
            </group>
          ) : null}
        </group>

        {/* Handheld flashlight + beam */}
        {hasFlashlight ? (
          <group position={[0.68, 1.64, 0.85]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.07, 0.09, 0.34, 16]} />
              <meshStandardMaterial color="#22262c" metalness={0.6} roughness={0.4} />
            </mesh>
            <mesh position={[0, 0, 0.19]}>
              <circleGeometry args={[0.075, 20]} />
              <meshStandardMaterial
                color="#fff3c4"
                emissive="#ffe9a3"
                emissiveIntensity={3}
                roughness={0.3}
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
              <coneGeometry args={[1.15, 4.4, 32, 1, true]} />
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
    case 'one_spot':
      return {
        position: [lerp(-0.15, 0.55, Math.min(1, progress * 1.6)), 0, lerp(-0.9, -2.25, Math.min(1, progress * 1.6))],
        rotationY: lerp(0.1, Math.PI / 2 - 0.18, Math.min(1, progress * 1.6)),
        action,
        expression: 'scared',
        scale: 1,
      };
    case 'loophole':
      return {
        position: [
          Math.sin(progress * Math.PI * 3) * 0.55,
          0,
          lerp(-2.25, 3.6, progress),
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
        position: [1.15, 0, lerp(-13.5, -10.5, progress)],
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
      };
    case 'close':
      return {position: [1.7, 1.95, 2.9], lookAt: [-0.15, 1.35, -0.9]};
    case 'locker':
      return {position: [-1.9, 2.05, 1.1], lookAt: [2.1, 1.3, HERO_LOCKER_Z]};
    case 'chase': {
      const shakeX = Math.sin(frame * 0.9) * 0.09 + Math.sin(frame * 2.3) * 0.045;
      const shakeY = Math.cos(frame * 1.15) * 0.07 + Math.sin(frame * 3.1) * 0.03;
      return {
        position: [samPosition[0] * 0.55 + shakeX, 2.05 + shakeY, samPosition[2] + 5.6],
        lookAt: [samPosition[0], 1.25, samPosition[2] - 1.5],
      };
    }
    case 'twist':
      return {position: [-2.05, 2.0, 1.7], lookAt: [1.55, 1.3, -2.7]};
    case 'wide':
    default:
      return {position: [0, 2.3, 9.5], lookAt: [0, 1.5, -4]};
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
    let {position, lookAt} = current;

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
    }

    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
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
      <ambientLight intensity={0.12 + 0.78 * lightLevel} />
      <directionalLight
        position={[2.5, 5, 7]}
        intensity={0.15 + 1.15 * lightLevel}
        color="#fff4e0"
      />
      <pointLight
        position={[0, 3.7, -2]}
        color="#ffffff"
        intensity={lightLevel * 26}
        distance={16}
        decay={2}
      />
      {/* Extra flashlight fill during any dark beat */}
      {lightLevel < 0.5 && sam.action !== 'flashlight' ? (
        <pointLight
          position={[sam.position[0] + 0.5, 1.7, sam.position[2] + 0.6]}
          color="#ffd9a0"
          intensity={(1 - lightLevel) * 16}
          distance={13}
          decay={2}
        />
      ) : null}
      {/* Subtle red glow around the monster in the dark */}
      {monsterVisible ? (
        <pointLight
          position={[monster.position[0], 2.4, monster.position[2] + 0.6]}
          color="#ff2a2a"
          intensity={(1 - lightLevel) * 7}
          distance={6}
          decay={2}
        />
      ) : null}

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
