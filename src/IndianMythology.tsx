import React, {useMemo} from 'react';
import {AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {Composition} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import * as THREE from 'three';
import sceneJson from '../public/scene.json';

type MythBeat = {
  id: string; text: string; deity?: string; place?: string; prop?: string;
  cameraMove?: string; mood?: string; action?: string; start: number; end: number;
  counter?: number | null;
};
type MythScene = {
  fps?: number; durationInFrames?: number; title?: string; beats?: MythBeat[];
  words?: {text: string; start: number; end: number}[]; counterLabel?: string;
};
const data = sceneJson as unknown as MythScene & {storyId?: string};
const colors: Record<string, string> = {
  shiva: '#79b8d8', hanuman: '#c96d35', krishna: '#477cc4',
};
const places: Record<string, string> = {
  kailash: '#b8d5e8', cave: '#5d6478', lake: '#8fc8d7', temple: '#f2c98e',
  forest: '#8dbb8b', camp: '#d9a66d', mountain: '#b5c8d7', sky: '#9bc9ed',
  vrindavan: '#a8d5a0', village: '#e8c18d', hill: '#a5c68c', river: '#86c6dc',
  sunrise: '#f6b17e',
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => { const x = clamp(v); return x * x * (3 - 2 * x); };

const Mountain: React.FC<{x: number; z: number; h: number; c: string}> = ({x,z,h,c}) => (
  <mesh position={[x,h/2-0.1,z]}>
    <coneGeometry args={[h*0.62,h,5]} />
    <meshBasicMaterial color={c} />
  </mesh>
);

const Temple: React.FC<{x: number; z: number}> = ({x,z}) => (
  <group position={[x,0,z]}>
    <mesh position={[0,0.85,0]}><boxGeometry args={[2.5,1.7,1.5]}/><meshStandardMaterial color="#d9b47b"/></mesh>
    <mesh position={[0,1.95,0]}><coneGeometry args={[1.05,1.0,8]}/><meshStandardMaterial color="#a75b42"/></mesh>
    {[-0.85,0.85].map((x)=><mesh key={x} position={[x,0.9,0.83]}><cylinderGeometry args={[0.09,0.12,1.7,8]}/><meshStandardMaterial color="#f4dfb5"/></mesh>)}
    <mesh position={[0,0.55,0.79]}><boxGeometry args={[0.42,0.95,0.08]}/><meshStandardMaterial color="#714b37"/></mesh>
  </group>
);

const River: React.FC<{frame: number}> = ({frame}) => (
  <group position={[0,-0.25,-1.5]}>
    <mesh rotation={[-Math.PI/2,0,0]}><planeGeometry args={[18,7]}/><meshBasicMaterial color="#56aeca" transparent opacity={0.9}/></mesh>
    {Array.from({length:9},(_,i)=><mesh key={i} position={[-5.5+i*1.35,0.02,Math.sin(frame*0.025+i)*0.22]} rotation={[-Math.PI/2,0,0]}><ringGeometry args={[0.22,0.27,16]}/><meshBasicMaterial color="#d8f7ff" transparent opacity={0.45}/></mesh>)}
  </group>
);


const InscribedStone: React.FC<{word: string; x: number; z: number; tint: string}> = ({word,x,z,tint}) => {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0,0,512,256);
      ctx.font = 'bold 150px "Noto Sans Devanagari", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 10; ctx.strokeStyle = '#34271f'; ctx.strokeText(word,256,132);
      ctx.fillStyle = tint; ctx.fillText(word,256,132);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  },[word,tint]);
  return <group position={[x,0.12,z]} rotation={[0,0.08*Math.sin(x),0]}>
    <mesh scale={[0.62,0.34,0.46]}><dodecahedronGeometry args={[0.72,0]}/><meshStandardMaterial color="#8b9290" roughness={1}/></mesh>
    <mesh position={[0,0.13,0.43]}><planeGeometry args={[0.66,0.31]}/><meshBasicMaterial map={texture} transparent depthWrite={false}/></mesh>
  </group>;
};

const ForestMonkeys: React.FC<{frame:number}> = ({frame}) => <group>
  {[-4.6,-1.7,2.2,4.8].map((x,i)=><group key={i} position={[x,1.7+(i%2)*0.8,-3.3]} rotation={[0,0,Math.sin(frame*0.035+i)*0.08]}>
    <mesh><sphereGeometry args={[0.34,12,10]}/><meshStandardMaterial color={i%2?'#9a6444':'#b77a50'}/></mesh>
    <mesh position={[0,0.42,0.04]}><sphereGeometry args={[0.25,12,10]}/><meshStandardMaterial color="#b77a50"/></mesh>
    {[-0.17,0.17].map((dx,j)=><mesh key={j} position={[dx,0.47,0.18]}><sphereGeometry args={[0.09,8,6]}/><meshStandardMaterial color="#d69a70"/></mesh>)}
    <mesh position={[0,0.37,0.25]}><sphereGeometry args={[0.12,10,8]}/><meshStandardMaterial color="#e5b28a"/></mesh>
    <mesh position={[0.25,-0.25,0]} rotation={[0,0,Math.sin(frame*0.06+i)*0.3]}><torusGeometry args={[0.42,0.045,6,18,Math.PI*1.45]}/><meshStandardMaterial color="#9a6444"/></mesh>
    <mesh position={[-0.13,-0.35,0]}><capsuleGeometry args={[0.07,0.34,4,6]}/><meshStandardMaterial color="#9a6444"/></mesh>
    <mesh position={[0.13,-0.35,0]}><capsuleGeometry args={[0.07,0.34,4,6]}/><meshStandardMaterial color="#9a6444"/></mesh>
  </group>)}
</group>;

const BirdFlock: React.FC<{frame:number}> = ({frame}) => <group>
  {Array.from({length:8},(_,i)=><group key={i} position={[-5.2+(i*1.42)%10,3.5+(i%3)*0.48+Math.sin(frame*0.04+i)*0.12,-5.2]} rotation={[0,0,Math.sin(frame*0.035+i)*0.08]}>
    <mesh scale={[0.13,0.045,0.06]}><sphereGeometry args={[1,8,6]}/><meshBasicMaterial color="#263743"/></mesh>
    <mesh position={[-0.12,0.06,0]} rotation={[0,0,0.45+Math.sin(frame*0.12+i)*0.2]}><boxGeometry args={[0.22,0.035,0.045]}/><meshBasicMaterial color="#263743"/></mesh>
    <mesh position={[0.12,0.06,0]} rotation={[0,0,-0.45-Math.sin(frame*0.12+i)*0.2]}><boxGeometry args={[0.22,0.035,0.045]}/><meshBasicMaterial color="#263743"/></mesh>
  </group>)}
</group>;

const SkullProps: React.FC<{frame:number}> = ({frame}) => <group>
  {[-4.7,-3.4,3.5,4.8].map((x,i)=><group key={i} position={[x,0.25,-1.5-(i%2)*0.5]} rotation={[0,0,(i%2?1:-1)*0.12]}>
    <mesh><sphereGeometry args={[0.25,12,10]}/><meshStandardMaterial color="#e5dfca" roughness={0.95}/></mesh>
    <mesh position={[0,-0.17,0.04]}><boxGeometry args={[0.24,0.13,0.28]}/><meshStandardMaterial color="#e5dfca"/></mesh>
    {[-0.09,0.09].map((x,j)=><mesh key={j} position={[x,0.015,0.22]}><sphereGeometry args={[0.065,8,6]}/><meshBasicMaterial color="#332c2a"/></mesh>)}
  </group>)}
</group>;

const ShivaSmoke: React.FC<{frame:number}> = ({frame}) => <group>
  {Array.from({length:6},(_,i)=><mesh key={i} position={[2.8+Math.sin(frame*0.025+i)*0.18,0.5+i*0.42,-1.3]}>
    <sphereGeometry args={[0.18+i*0.025,10,8]}/><meshBasicMaterial color="#d7dce0" transparent opacity={0.22-i*0.018}/>
  </mesh>)}
  <group position={[2.8,0.18,-1.3]}>
    <mesh><cylinderGeometry args={[0.16,0.22,0.3,8]}/><meshStandardMaterial color="#a16a3e"/></mesh>
    {[-0.12,0,0.12].map((x,i)=><mesh key={i} position={[x,0.24,0]} rotation={[0,0,(i-1)*0.55]}><sphereGeometry args={[0.11,8,6]}/><meshStandardMaterial color="#5b8b45"/></mesh>)}
  </group>
</group>;

const Prop: React.FC<{kind: string; frame: number}> = ({kind,frame}) => {
  const gold = '#e9b84e';
  if (kind === 'trident') return <group position={[1.15,1.2,0.1]} rotation={[0,0,-0.12]}>
    <mesh rotation={[0,0,Math.sin(frame*0.035)*0.035]}><cylinderGeometry args={[0.045,0.06,2.6,8]}/><meshStandardMaterial color={gold} metalness={0.55}/></mesh>
    {[-0.22,0,0.22].map((x)=><mesh key={x} position={[x,1.25,0]} rotation={[0,0,x===0?0:x*1.9]}><coneGeometry args={[0.11,0.62,6]}/><meshStandardMaterial color={gold} metalness={0.6}/></mesh>)}
  </group>;
  if (kind === 'gada') return <group position={[1.1,0.9,0]} rotation={[0,0,-0.35]}>
    <mesh><cylinderGeometry args={[0.07,0.07,1.7,8]}/><meshStandardMaterial color={gold}/></mesh>
    <mesh position={[0,0.95,0]}><sphereGeometry args={[0.36,10,8]}/><meshStandardMaterial color={gold} metalness={0.45}/></mesh>
  </group>;
  if (kind === 'bow') return <group position={[1.15,1.1,0]}>
    <mesh rotation={[0,0,0.18]}><torusGeometry args={[0.72,0.045,8,24,Math.PI]}/><meshStandardMaterial color={gold}/></mesh>
    <mesh position={[0,0.7,0]}><cylinderGeometry args={[0.012,0.012,1.4,4]}/><meshBasicMaterial color="#f5ead2"/></mesh>
  </group>;
  if (kind === 'flute' || kind === 'damaru') return <group position={[0.85,1.15,0]} rotation={[0,0,0.18]}>
    <mesh><cylinderGeometry args={[0.055,0.055,1.65,8]}/><meshStandardMaterial color={kind==='flute'?'#d8a75d':'#9b6541'}/></mesh>
    {kind==='damaru' ? <mesh><sphereGeometry args={[0.28,8,6]}/><meshStandardMaterial color="#b87a4d"/></mesh> : null}
  </group>;
  if (kind === 'mountain') return <group position={[1.2,0.9,0]} rotation={[0,0,frame*0.002]}>
    <mesh><coneGeometry args={[0.7,1.5,5]}/><meshStandardMaterial color="#a8c7a0"/></mesh>
    <mesh position={[0,0.45,0.01]}><coneGeometry args={[0.28,0.58,5]}/><meshStandardMaterial color="#eef7ff"/></mesh>
  </group>;
  if (kind === 'herbs') return <group position={[1.1,0.55,0]}>
    {[-0.24,0,0.24].map((x,i)=><group key={i} position={[x,0,0]} rotation={[0,0,(i-1)*0.3]}><mesh position={[0,0.28,0]}><cylinderGeometry args={[0.025,0.04,0.55,6]}/><meshStandardMaterial color="#5b8c4c"/></mesh><mesh position={[0.1,0.45,0]} rotation={[0,0,-0.5]}><sphereGeometry args={[0.17,10,8]}/><meshStandardMaterial color={i===1?"#a6d66b":"#4f9b59"}/></mesh></group>)}
    <mesh position={[0,0.03,0]}><cylinderGeometry args={[0.34,0.3,0.12,12]}/><meshStandardMaterial color="#9b7046"/></mesh>
  </group>;
  if (kind === 'clouds') return <group position={[1.05,1.1,0]}>{[-0.35,0,0.35].map((x,i)=><mesh key={i} position={[x,Math.sin(frame*0.03+i)*0.08,0]}><sphereGeometry args={[0.34,12,10]}/><meshStandardMaterial color="#eef7ff" transparent opacity={0.88}/></mesh>)}</group>;
  if (kind === 'sun') return <group position={[1.1,1.1,0]}><mesh><sphereGeometry args={[0.32,16,12]}/><meshBasicMaterial color="#ffd56a"/></mesh><mesh><sphereGeometry args={[0.48,16,12]}/><meshBasicMaterial color="#ffd56a" transparent opacity={0.16}/></mesh></group>;
  if (kind === 'cow') return <SupportFigure kind="nandi" x={1.15} z={0} frame={frame}/>;
  if (kind === 'lotus' || kind === 'diya') return <group position={[1.15,0.45,0]}>
    <mesh><sphereGeometry args={[0.22,10,8]}/><meshStandardMaterial color={kind==='lotus'?'#ef91b6':'#d7a34d'}/></mesh>
    <mesh position={[0,0.28,0]}><coneGeometry args={[0.09,0.35,6]}/><meshBasicMaterial color="#ffd66b"/></mesh>
  </group>;
  return <group position={[1.15,1,0]}><mesh><torusGeometry args={[0.42,0.08,8,24]}/><meshStandardMaterial color={gold} metalness={0.5}/></mesh></group>;
};

const Deity: React.FC<{kind: string; frame: number; mood: string; action: string; prop: string}> = ({kind,frame,mood,action,prop}) => {
  const bob = Math.sin(frame*0.045)*0.06;
  const gesture = action === 'raise_prop' ? -0.72 + Math.sin(frame*0.06)*0.10 : action === 'gesture' ? Math.sin(frame*0.07)*0.30 : action === 'walk' ? Math.sin(frame*0.12)*0.22 : action === 'cheer' ? -0.95+Math.sin(frame*0.15)*0.16 : 0.04;
  const flight = kind === 'hanuman' && (action === 'fly' || action === 'leap' || action === 'raise_prop') ? 0.28 + Math.abs(Math.sin(frame*0.09))*0.18 : 0;
  const headTilt = mood === 'concern' ? 0.12 : mood === 'triumph' ? -0.08 : 0;
  const stride = action === 'walk' ? Math.sin(frame*0.12)*0.28 : action === 'fly' ? Math.sin(frame*0.18)*0.18 : 0;
  const skin = colors[kind] || '#7da8d8';
  return <group position={[0,bob+flight,0]} rotation={[0,0,kind==='hanuman' && flight>0 ? Math.sin(frame*0.05)*0.07 : 0]}>
    <mesh position={[0,0.95,0]}><capsuleGeometry args={[0.42,0.85,5,10]}/><meshStandardMaterial color={kind==='hanuman'?'#e6a05c':'#f0c36e'}/></mesh>
    <group position={[0,1.92,0]} rotation={[0,0,headTilt]}><mesh><sphereGeometry args={[0.48,20,16]}/><meshStandardMaterial color={skin} roughness={0.72}/></mesh></group>
    <mesh position={[0,2.42,0]}><coneGeometry args={[0.28,0.68,7]}/><meshStandardMaterial color="#e6b84f" metalness={0.35}/></mesh>
    <mesh position={[0,2.12,0.39]}><boxGeometry args={[0.38,0.07,0.035]}/><meshBasicMaterial color="#b43e36"/></mesh>
    <mesh position={[0,1.84,0.43]}><sphereGeometry args={[0.055,10,8]}/><meshStandardMaterial color="#b77d61"/></mesh>
    <mesh position={[0,1.76,0.41]}><torusGeometry args={[0.075,0.018,6,14,Math.PI]}/><meshBasicMaterial color="#5a2525"/></mesh>
    {[-0.16,0.16].map((x,i)=><mesh key={"brow"+i} position={[x,2.08,0.42]} rotation={[0,0,i===0?0.12:-0.12]}><boxGeometry args={[0.15,0.035,0.035]}/><meshStandardMaterial color={kind==="shiva"?"#25252b":"#57372b"}/></mesh>)}
    {Array.from({length:5},(_,i)=><mesh key={"bead"+i} position={[-0.28+i*0.14,1.55-Math.sin(i/4*Math.PI)*0.16,0.39]}><sphereGeometry args={[0.045,8,6]}/><meshStandardMaterial color={i%2?"#f2cf70":"#a84e38"} metalness={0.35}/></mesh>)}
    {[-0.16,0.16].map((x)=><mesh key={x} position={[x,1.99,0.42]}><sphereGeometry args={[0.045,8,8]}/><meshBasicMaterial color="#211c1a"/></mesh>)}
    <group position={[-0.48,1.48,0]} rotation={[0,0,gesture]}><mesh position={[0,-0.38,0]}><capsuleGeometry args={[0.13,0.66,5,10]}/><meshStandardMaterial color={skin}/></mesh><mesh position={[0,-0.82,0.03]}><sphereGeometry args={[0.16,12,10]}/><meshStandardMaterial color={skin}/></mesh></group>
    <group position={[0.48,1.48,0]} rotation={[0,0,-gesture]}><mesh position={[0,-0.38,0]}><capsuleGeometry args={[0.13,0.66,5,10]}/><meshStandardMaterial color={skin}/></mesh><mesh position={[0,-0.82,0.03]}><sphereGeometry args={[0.16,12,10]}/><meshStandardMaterial color={skin}/></mesh></group>
    <group position={[-0.22,0.52,0]} rotation={[0,0,stride]}><mesh position={[0,-0.28,0]}><capsuleGeometry args={[0.16,0.62,5,10]}/><meshStandardMaterial color={skin}/></mesh></group>
    <group position={[0.22,0.52,0]} rotation={[0,0,-stride]}><mesh position={[0,-0.28,0]}><capsuleGeometry args={[0.16,0.62,5,10]}/><meshStandardMaterial color={skin}/></mesh></group>
    <mesh position={[0,0.46,0]}><torusGeometry args={[0.45,0.055,7,24]}/><meshStandardMaterial color="#e8b64f" metalness={0.5}/></mesh>
    <mesh position={[0,1.48,0.39]}><torusGeometry args={[0.31,0.045,8,24]}/><meshStandardMaterial color="#f2ce70" metalness={0.55}/></mesh>
    <mesh position={[0,1.28,0.38]}><torusGeometry args={[0.36,0.035,8,24]}/><meshStandardMaterial color="#d89a36" metalness={0.5}/></mesh>
    {[-0.56,0.56].map((x,i)=><mesh key={'cuff'+i} position={[x,0.83,0.02]}><torusGeometry args={[0.15,0.045,8,16]}/><meshStandardMaterial color="#f1c75b" metalness={0.6}/></mesh>)}
    <mesh position={[0,0.12,0]} scale={[0.55,0.18,0.38]}><sphereGeometry args={[1,16,10]}/><meshStandardMaterial color={kind==='hanuman'?'#b94335':'#bd3f4a'}/></mesh>
    <mesh position={[0,2.9,-0.04]}><torusGeometry args={[0.82,0.045,8,28]}/><meshBasicMaterial color="#ffd76a" transparent opacity={0.75}/></mesh>
    {kind === 'shiva' ? <>
      <mesh position={[0,2.55,-0.02]} scale={[1.25,1.35,1]}><sphereGeometry args={[0.28,16,12]}/><meshStandardMaterial color="#24252b" roughness={0.9}/></mesh>
      <mesh position={[0,2.88,-0.08]}><torusGeometry args={[0.24,0.06,8,20]}/><meshStandardMaterial color="#24252b"/></mesh>
      <mesh position={[-0.34,2.48,-0.03]} rotation={[0,0,0.35]}><capsuleGeometry args={[0.07,0.42,4,8]}/><meshStandardMaterial color="#24252b"/></mesh>
      <mesh position={[0,2.35,0.45]}><sphereGeometry args={[0.055,10,8]}/><meshBasicMaterial color="#d53c37"/></mesh>
      <mesh position={[0,2.15,0.43]}><boxGeometry args={[0.3,0.045,0.035]}/><meshBasicMaterial color="#f4eee0"/></mesh>
      <mesh position={[0,2.23,0.43]}><boxGeometry args={[0.3,0.045,0.035]}/><meshBasicMaterial color="#f4eee0"/></mesh>
      <mesh position={[0,2.31,0.43]}><boxGeometry args={[0.3,0.045,0.035]}/><meshBasicMaterial color="#f4eee0"/></mesh>
      <mesh position={[0.22,2.66,0.06]} rotation={[0,0,-0.35]}><torusGeometry args={[0.22,0.035,6,18,Math.PI]}/><meshStandardMaterial color="#b8dce8"/></mesh>
      <mesh position={[0,0.95,0.43]}><torusGeometry args={[0.38,0.09,7,20]}/><meshStandardMaterial color="#9b6541"/></mesh>
    </> : null}
    {kind === 'hanuman' ? <>
      <mesh position={[-0.48,2.0,0]}><sphereGeometry args={[0.19,10,8]}/><meshStandardMaterial color="#d88a4c"/></mesh>
      <mesh position={[0.48,2.0,0]}><sphereGeometry args={[0.19,10,8]}/><meshStandardMaterial color="#d88a4c"/></mesh>
      <mesh position={[0,1.83,0.4]}><sphereGeometry args={[0.23,10,8]}/><meshStandardMaterial color="#e7a66b"/></mesh>
      <mesh position={[0.5,0.38,-0.1]} rotation={[0,0,-0.65+Math.sin(frame*0.08)*0.22]}><torusGeometry args={[0.58,0.055,7,24,Math.PI]}/><meshStandardMaterial color="#d88a4c"/></mesh>
    </> : null}
    {kind === 'krishna' ? <>
      <mesh position={[0.28,3.27,0]} rotation={[0,0,-0.45]}><cylinderGeometry args={[0.035,0.08,0.72,6]}/><meshStandardMaterial color="#2f8d56"/></mesh>
      <mesh position={[0.48,3.55,0]}><sphereGeometry args={[0.16,8,6]}/><meshStandardMaterial color="#24985b"/></mesh>
      <mesh position={[0.48,3.68,0]}><sphereGeometry args={[0.1,8,6]}/><meshStandardMaterial color="#2c74c9"/></mesh>
      <mesh position={[0,0.56,0]}><coneGeometry args={[0.48,0.5,8]}/><meshStandardMaterial color="#e8b84f"/></mesh>
    </> : null}
    <Prop kind={prop} frame={frame}/>
  </group>;
};


// Expanded supporting cast: Nandi, Parvati, Rama, Lakshmana, sages and wildlife.
const SupportFigure: React.FC<{kind: string; x: number; z: number; frame: number}> = ({kind,x,z,frame}) => {
  const bob = Math.sin(frame*0.035+x)*0.035;
  if(kind==='nandi') return <group position={[x,0.12+bob,z]} scale={0.72}>
    <mesh position={[0,0.65,0]} scale={[1.05,0.68,0.58]}><sphereGeometry args={[0.72,20,14]}/><meshStandardMaterial color="#eee9dc"/></mesh>
    <mesh position={[0.55,1.08,0.02]}><sphereGeometry args={[0.43,18,14]}/><meshStandardMaterial color="#eee9dc"/></mesh>
    <mesh position={[0.32,1.45,0]} rotation={[0,0,-0.4]}><coneGeometry args={[0.11,0.42,8]}/><meshStandardMaterial color="#eee9dc"/></mesh>
    <mesh position={[0.78,1.45,0]} rotation={[0,0,0.4]}><coneGeometry args={[0.11,0.42,8]}/><meshStandardMaterial color="#eee9dc"/></mesh>
    <mesh position={[0.9,1.02,0.36]}><sphereGeometry args={[0.045,10,8]}/><meshBasicMaterial color="#29221d"/></mesh>
    {[[-0.55,0.3],[-0.1,0.3],[0.45,0.3]].map(([px,py],i)=><mesh key={i} position={[px,py,0]}><cylinderGeometry args={[0.12,0.14,0.55,10]}/><meshStandardMaterial color="#e9e0cf"/></mesh>)}
    <mesh position={[0.05,1.28,0]}><torusGeometry args={[0.38,0.055,8,20]}/><meshStandardMaterial color="#d5a13b" metalness={0.45}/></mesh>
  </group>;
  const parvati=kind==='parvati', rama=kind==='rama', lakshmana=kind==='lakshmana';
  const skin=parvati?'#d99a78':rama?'#4e83c4':'#bd805b';
  return <group position={[x,bob,z]} scale={0.72}>
    <mesh position={[0,0.88,0]}><capsuleGeometry args={[0.34,0.72,5,12]}/><meshStandardMaterial color={parvati?'#b94f72':rama?'#e8b64c':'#4d9b68'}/></mesh>
    <mesh position={[0,1.82,0]}><sphereGeometry args={[0.38,20,16]}/><meshStandardMaterial color={skin}/></mesh>
    {[-0.13,0.13].map((x,i)=><mesh key={i} position={[x,1.9,0.34]}><sphereGeometry args={[0.04,10,8]}/><meshBasicMaterial color="#201a18"/></mesh>)}
    <mesh position={[0,2.22,0]}><coneGeometry args={[0.28,0.46,8]}/><meshStandardMaterial color="#d9a83e" metalness={0.35}/></mesh>
    <mesh position={[0,1.34,0.34]}><torusGeometry args={[0.28,0.045,8,20]}/><meshStandardMaterial color="#e7bd63" metalness={0.5}/></mesh>
    {parvati?<mesh position={[0,1.85,-0.16]}><sphereGeometry args={[0.4,14,10]}/><meshStandardMaterial color="#24202a"/></mesh>:null}
    {(rama||lakshmana)?<mesh position={[0.58,1.2,0]} rotation={[0,0,0.18]}><cylinderGeometry args={[0.025,0.025,1.8,6]}/><meshStandardMaterial color="#c99545"/></mesh>:null}
  </group>;
};
const SupportingCast: React.FC<{storyId: string; beatIndex: number; frame: number}> = ({storyId,beatIndex,frame}) => {
  let cast:string[]=[];
  if(storyId==='shiva-kailash') cast=beatIndex<3?['nandi','sage']:beatIndex<8?['nandi','deer']:['sage','deer'];
  if(storyId==='shiva-ganga') cast=beatIndex<4?['parvati','nandi']:beatIndex<9?['sage','deer']:['parvati','sage'];
  if(storyId==='shiva-neelkanth') cast=beatIndex<5?['parvati','sage']:['parvati','nandi'];
  if(storyId==='hanuman-sanjeevani') cast=beatIndex<3?['rama','lakshmana']:beatIndex<9?['sage','deer']:['rama','lakshmana'];
  return <group>
    {cast.map((kind,i)=>kind==='deer'?<group key={kind+i} position={[-2.25+i*4.5,0.1,-0.7]} scale={0.48}>
      <mesh position={[0,0.72,0]} scale={[1.1,0.62,0.55]}><sphereGeometry args={[0.55,14,10]}/><meshStandardMaterial color="#b98250"/></mesh>
      <mesh position={[0.55,1.08,0]}><sphereGeometry args={[0.25,14,10]}/><meshStandardMaterial color="#b98250"/></mesh>
      <mesh position={[0.66,1.13,0.22]}><sphereGeometry args={[0.035,8,6]}/><meshBasicMaterial color="#211914"/></mesh>
      {[[-0.5,0.25],[-0.1,0.25],[0.35,0.25]].map(([x,y],j)=><mesh key={j} position={[x,y,0]}><cylinderGeometry args={[0.06,0.07,0.5,7]}/><meshStandardMaterial color="#8a5d3c"/></mesh>)}
    </group>:<SupportFigure key={kind+i} kind={kind} x={-2.15+i*4.3} z={-0.45} frame={frame}/>)}
    {Array.from({length:12},(_,i)=><mesh key={'spark'+i} position={[-3.6+(i*0.66)%7.2,1.0+(i%5)*0.62,-1.6]}><sphereGeometry args={[0.035+(i%3)*0.012,8,6]}/><meshBasicMaterial color={i%2?'#fff0ae':'#a8e8ff'} transparent opacity={0.55+0.25*Math.sin(frame*0.04+i)}/></mesh>)}
  </group>;
};

const Environment: React.FC<{place: string; frame: number; deity: string; storyId: string}> = ({place,frame,deity,storyId}) => {
  const isHanuman = deity === 'hanuman';
  const isShiva = deity === 'shiva';
  const sky = places[place] || '#a9cbe5';
  return <group>
    <color attach="background" args={[sky]}/>
    <ambientLight intensity={0.75}/>
    <directionalLight position={[4,7,5]} intensity={1.25} color="#fff0d2"/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-0.22,0]}><planeGeometry args={[22,18]}/><meshStandardMaterial color={place==='cave'?'#434a5b':place==='river'?'#78a98a':'#829d79'}/></mesh>
    <Mountain x={-5} z={-5} h={6.5} c="#6d8fa8"/>
    <Mountain x={-2.5} z={-6} h={8} c="#a7bdcb"/>
    <Mountain x={3.8} z={-6} h={7} c="#7895ad"/>
    <Mountain x={6} z={-4} h={5} c={isShiva?'#d9edf5':'#a7bdcb'}/>
    {isShiva ? <>
      <Mountain x={-5.4} z={-7.2} h={9.2} c="#e9f6fb"/>
      <Mountain x={-1.8} z={-7.8} h={10.5} c="#f5fbff"/>
      <Mountain x={2.4} z={-7.4} h={9.4} c="#dcecf5"/>
      <Mountain x={5.4} z={-7.1} h={7.6} c="#eff8fc"/>
    </> : null}
    {place==='temple'||place==='vrindavan'||place==='village'||place==='camp' ? <Temple x={-3.4} z={-2.2}/> : null}
    {place==='river'||place==='lake'||place==='vrindavan' ? <River frame={frame}/> : null}
    {Array.from({length:6},(_,i)=><group key={'tree'+i} position={[-6+i*2.35,0,-3.5-(i%2)*1.4]}><mesh position={[0,0.75,0]}><cylinderGeometry args={[0.12,0.2,1.5,7]}/><meshStandardMaterial color="#725039"/></mesh><mesh position={[0,1.75,0]}><coneGeometry args={[0.85,1.8,7]}/><meshStandardMaterial color={i%2?'#4f8760':'#6b9a62'}/></mesh><mesh position={[0,2.2,0]}><coneGeometry args={[0.55,1.25,7]}/><meshStandardMaterial color="#82aa6a"/></mesh></group>)}
    {Array.from({length:10},(_,i)=><mesh key={'rock'+i} position={[-6+i*1.3,0.03,-2.5-(i%3)*0.8]} scale={[0.5,0.22,0.38]}><dodecahedronGeometry args={[0.45,0]}/><meshStandardMaterial color={i%2?'#7d8990':'#a0a6a4'}/></mesh>)}
    {Array.from({length:7},(_,i)=><mesh key={i} position={[-6+i*2,3.8+Math.sin(frame*0.012+i)*0.12,-7]}><sphereGeometry args={[0.55,7,6]}/><meshBasicMaterial color="#ffffff" transparent opacity={0.38}/></mesh>)}
    <mesh position={[0,4,-8]}><sphereGeometry args={[0.8,12,10]}/><meshBasicMaterial color={isShiva?'#e9f6ff':'#ffe3a1'}/></mesh>
    <BirdFlock frame={frame}/>
    {Array.from({length:30},(_,i)=><mesh key={'grass'+i} position={[-6+(i*0.47)%12,0.08,-1.2-(i%4)*0.62]} rotation={[0,0,Math.sin(frame*0.035+i)*0.12]}>
      <coneGeometry args={[0.055,0.42+(i%3)*0.08,4]}/><meshStandardMaterial color={i%2?'#4f8b45':'#78a85a'}/>
    </mesh>)}
    {Array.from({length:12},(_,i)=><mesh key={'leaf'+i} position={[-5+(i*0.91)%10,1.2+(i%4)*0.55+Math.sin(frame*0.025+i)*0.18,-2.4-(i%3)]} rotation={[0,0,frame*0.018+i]}>
      <sphereGeometry args={[0.12,7,5]}/><meshStandardMaterial color={i%2?'#4d8c48':'#8ab95c'}/>
    </mesh>)}
    {isHanuman ? <>
      <ForestMonkeys frame={frame}/>
      {[-5.2,-2.8,0.7,3.1,5.2].map((x,i)=><mesh key={'vine'+i} position={[x,1.45,-3.1]} rotation={[0,0,Math.sin(frame*0.025+i)*0.12]}>
        <torusGeometry args={[0.48,0.045,6,20,Math.PI*1.4]}/><meshStandardMaterial color="#397447"/>
      </mesh>)}
      {[-4.4,-1.8,1.8,4.2].map((x,i)=><InscribedStone key={i} word="राम" x={x} z={-0.4-(i%2)*0.35} tint="#f6d9a2"/>)}
    </> : null}
    {isShiva ? <>
      <SkullProps frame={frame}/>
      <ShivaSmoke frame={frame}/>
      {[-4.2,-1.7,1.7,4.1].map((x,i)=><InscribedStone key={i} word="ॐ" x={x} z={-0.35-(i%2)*0.42} tint="#f7e5a5"/>)}
    </> : null}
  </group>;
};

const wordAt = (words: MythScene['words'], time: number) => {
  if (!words) return null;
  return words.find((w) => time >= w.start && time < w.end) || null;
};

export const IndianMythologyStory: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const time = frame / fps;
  const beats = data.beats || [];
  const beat = beats.find((b) => time >= b.start && time < b.end) || beats[beats.length-1];
  const active = beat || {id:'intro',deity:'shiva',place:'kailash',prop:'trident',mood:'wonder',action:'idle',start:0,end:5};
  const progress = ease((time-active.start)/Math.max(0.1,active.end-active.start));
  const cameraX = active.cameraMove === 'orbit' ? Math.sin(frame*0.012)*0.8 : active.cameraMove === 'track' ? interpolate(progress,[0,1],[-0.6,0.6]) : 0;
  const cameraZ = active.cameraMove === 'push' ? interpolate(progress,[0,1],[10,7.9]) : active.cameraMove === 'close' ? 8.1 : 9.1;
  const word = wordAt(data.words,time);
  const wordScale = word ? 1 + 0.16 * (1 - clamp((time-word.start)/0.16)) : 1;
  const entrance = spring({frame:Math.max(0,frame-Math.round(active.start*fps)),fps,config:{damping:14,stiffness:120}});
  return <AbsoluteFill style={{backgroundColor:'#a9cbe5'}}>
    <ThreeCanvas width={1080} height={1920} dpr={1} gl={{antialias:false,stencil:false,powerPreference:'high-performance'}} camera={{fov:39,position:[cameraX,3.1,cameraZ]}}>
      <Environment place={active.place || 'kailash'} frame={frame} deity={active.deity || 'shiva'} storyId={data.storyId || ''}/>
      <group position={[0,0.1,0]} scale={1.08+0.08*entrance}>
        <Deity kind={active.deity || 'shiva'} frame={frame} mood={active.mood || 'wonder'} action={active.action || 'idle'} prop={active.prop || 'aura'}/>
        <SupportingCast storyId={data.storyId || ''} beatIndex={Math.max(0,beats.indexOf(active))} frame={frame}/>
      </group>
    </ThreeCanvas>
    <div style={{position:'absolute',top:'5%',left:'6%',right:'6%',textAlign:'center',padding:'22px 26px',borderRadius:26,background:'rgba(16,24,44,.52)',border:'2px solid rgba(255,220,150,.8)',color:'#fff',fontFamily:'Arial,sans-serif',fontSize:44,fontWeight:900,textShadow:'0 3px 12px rgba(0,0,0,.65)'}}>
      {data.title || 'Indian Mythology'}
    </div>
    {active.counter ? <div style={{position:'absolute',top:'16%',left:0,right:0,textAlign:'center',fontFamily:'Arial,sans-serif',fontSize:38,fontWeight:900,color:'#fff2c7',textShadow:'0 3px 8px #38251a'}}>✦ {data.counterLabel || 'दृश्य'} {active.counter} ✦</div> : null}
    {word ? <div style={{position:'absolute',top:'73%',left:28,right:28,textAlign:'center',fontFamily:'Arial,sans-serif',fontSize:66,fontWeight:900,color:'#fff2b8',WebkitTextStroke:'3px #3b2418',paintOrder:'stroke fill',textShadow:'0 5px 12px rgba(0,0,0,.7)',transform:'scale('+wordScale+')'}}>{word.text}</div> : null}
    <Audio src={staticFile('voiceover.mp3')}/>
    <Audio src={staticFile('sfx.mp3')}/>
  </AbsoluteFill>;
};

export const IndianMythologyComposition: React.FC = () => <Composition
  id="IndianMythology"
  component={IndianMythologyStory}
  durationInFrames={data.durationInFrames || 24*90}
  fps={data.fps || 24}
  width={1080}
  height={1920}
/>;
