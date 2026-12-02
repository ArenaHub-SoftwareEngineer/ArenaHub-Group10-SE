// Settings invite 3D scene (React Three Fiber): the guest invitation as a physical pass.
// The front shows the QR and code, the back the ArenaHub mark; an orange ring around it drains as the code ages.
// The pass floats and leans toward the pointer; drag sideways to spin it over. Loaded lazily by InvitePass.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

export interface InvitePassStageProps {
  image: string;
  code: string;
  progress: number;
  brand: string;
  surface: string;
  text: string;
  muted: string;
  still?: boolean;
  lite?: boolean;
  paused?: boolean;
  onReady?: () => void;
}

const W = 2.1, H = 2.9, D = 0.08;
const family = '"Google Sans Flex", system-ui, "Segoe UI", sans-serif';

function card() {
  const r = 0.22, s = new THREE.Shape();
  s.moveTo(-W / 2 + r, -H / 2);
  s.lineTo(W / 2 - r, -H / 2); s.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + r);
  s.lineTo(W / 2, H / 2 - r); s.quadraticCurveTo(W / 2, H / 2, W / 2 - r, H / 2);
  s.lineTo(-W / 2 + r, H / 2); s.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - r);
  s.lineTo(-W / 2, -H / 2 + r); s.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + r, -H / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -D / 2);
  return g;
}

function paintCanvas(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, c: HTMLCanvasElement) => void) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  draw(c.getContext('2d')!, c);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return map;
}

/** Front face: "Guest pass", the QR on a white tile, then the code in big type. Redrawn when the QR loads. */
function useFront(image: string, code: string, brand: string, surface: string, text: string, muted: string) {
  const texture = useMemo(() => paintCanvas(840, 1160, () => undefined), []);
  useEffect(() => {
    let live = true;
    const img = new Image();
    const draw = () => {
      const c = texture.image as HTMLCanvasElement, ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = surface; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 80); ctx.fill();
      const wash = ctx.createLinearGradient(0, 0, 0, c.height * 0.5);
      wash.addColorStop(0, brand); wash.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.22; ctx.fillStyle = wash; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 80); ctx.fill(); ctx.globalAlpha = 1;
      ctx.textBaseline = 'top';
      ctx.fillStyle = text; ctx.font = `1000 76px ${family}`; ctx.fillText('GUEST', 64, 60);
      ctx.fillStyle = muted; ctx.font = `200 76px ${family}`; ctx.fillText('PASS', 64 + ctx.measureText('GUEST ').width + 20, 60);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(110, 196, 620, 620, 40); ctx.fill();
      if (img.complete && img.naturalWidth) { ctx.imageSmoothingEnabled = false; ctx.drawImage(img, 130, 216, 580, 580); }
      ctx.fillStyle = muted; ctx.font = `700 34px ${family}`; ctx.fillText('INVITE CODE', 64, 880);
      ctx.fillStyle = brand; ctx.font = `900 84px ui-monospace, "JetBrains Mono", Consolas, monospace`;
      ctx.fillText(code.length === 10 ? `${code.slice(0, 5)}-${code.slice(5)}` : code.slice(0, 12), 64, 930);
      texture.needsUpdate = true;
    };
    img.onload = () => { if (live) draw(); };
    img.src = image;
    draw();
    return () => { live = false; };
  }, [texture, image, code, brand, surface, text, muted]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function useBack(brand: string, surface: string, text: string, muted: string) {
  const texture = useMemo(() => paintCanvas(840, 1160, (ctx, c) => {
    ctx.fillStyle = surface; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 80); ctx.fill();
    ctx.strokeStyle = brand; ctx.lineWidth = 6; ctx.globalAlpha = 0.5;
    for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(c.width / 2, c.height / 2, 90 + i * 60, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha *= 0.78; }
    ctx.globalAlpha = 1; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillStyle = text; ctx.font = `1000 110px ${family}`; ctx.fillText('ARENA', c.width / 2, c.height / 2 - 50);
    ctx.fillStyle = brand; ctx.fillText('HUB', c.width / 2, c.height / 2 + 60);
    ctx.fillStyle = muted; ctx.font = `700 34px ${family}`; ctx.fillText('Watch matches · Read chat', c.width / 2, c.height - 110);
  }), [brand, surface, text, muted]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** The time ring: a flat arc that drains clockwise from the top as the code ages. */
function Ring({ progress, brand, muted }: { progress: number; brand: string; muted: string }) {
  const shown = useRef(progress);
  const mesh = useRef<THREE.Mesh>(null);
  const track = useMemo(() => new THREE.RingGeometry(1.98, 2.04, 128), []);
  const fill = useMemo(() => new THREE.MeshBasicMaterial({ color: brand, toneMapped: false, side: THREE.DoubleSide }), [brand]);
  const back = useMemo(() => new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.18, side: THREE.DoubleSide }), [muted]);
  const geometry = useRef<THREE.RingGeometry | null>(null);
  useEffect(() => () => { track.dispose(); fill.dispose(); back.dispose(); geometry.current?.dispose(); }, [track, fill, back]);
  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    const next = shown.current + (progress - shown.current) * Math.min(1, delta * 4);
    if (Math.abs(next - shown.current) < 0.0005 && geometry.current) return;
    shown.current = next;
    const sweep = Math.max(0.001, next) * Math.PI * 2;
    const g = new THREE.RingGeometry(1.94, 2.08, 128, 1, Math.PI / 2 - sweep, sweep);
    geometry.current?.dispose();
    geometry.current = g;
    m.geometry = g;
  });
  return <group position={[0, 0, -0.3]}>
    <mesh geometry={track} material={back} />
    <mesh ref={mesh} material={fill} />
  </group>;
}

function Pass(props: InvitePassStageProps) {
  const { image, code, progress, brand, surface, text, muted, still = false } = props;
  const group = useRef<THREE.Group>(null);
  const spin = useRef({ angle: 0, velocity: 0, dragging: false, lastX: 0 });
  const geometry = useMemo(card, []);
  const front = useFront(image, code, brand, surface, text, muted);
  const backFace = useBack(brand, surface, text, muted);
  const edge = useMemo(() => new THREE.MeshPhysicalMaterial({ color: surface, roughness: 0.35, metalness: 0.25, clearcoat: 0.8 }), [surface]);
  const frontMat = useMemo(() => new THREE.MeshBasicMaterial({ map: front, toneMapped: false }), [front]);
  const backMat = useMemo(() => new THREE.MeshBasicMaterial({ map: backFace, toneMapped: false }), [backFace]);
  useEffect(() => () => { geometry.dispose(); edge.dispose(); frontMat.dispose(); backMat.dispose(); }, [geometry, edge, frontMat, backMat]);
  const { pointer, gl } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    const up = () => { spin.current.dragging = false; };
    const move = (e: PointerEvent) => {
      const s = spin.current;
      if (!s.dragging) return;
      const dx = e.clientX - s.lastX; s.lastX = e.clientX;
      s.angle += dx * 0.012; s.velocity = dx * 0.012;
    };
    window.addEventListener('pointerup', up); window.addEventListener('pointermove', move);
    el.style.touchAction = 'pan-y';
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointermove', move); };
  }, [gl]);
  const arrive = useRef(still ? 1 : 0);
  useFrame((frame, delta) => {
    const g = group.current;
    if (!g) return;
    const s = spin.current;
    if (arrive.current < 1) arrive.current = Math.min(1, arrive.current + delta * 0.8);
    const e = 1 - Math.pow(1 - arrive.current, 3);
    if (!s.dragging) {
      // Settle on the nearest face after a fling.
      s.angle += s.velocity; s.velocity *= 0.9;
      const target = Math.round(s.angle / Math.PI) * Math.PI;
      if (Math.abs(s.velocity) < 0.01) s.angle += (target - s.angle) * Math.min(1, delta * 5);
    }
    const t = frame.clock.elapsedTime;
    const k = Math.min(1, delta * 4);
    g.position.y = still ? 0 : Math.sin(t * 1.2) * 0.07 - (1 - e) * 1.5;
    g.rotation.y = s.angle + (1 - e) * -1.6 + (still ? 0 : pointer.x * 0.22);
    g.rotation.x += ((still ? 0 : -pointer.y * 0.16 + Math.sin(t * 0.7) * 0.03) - g.rotation.x) * k;
  });
  return <group>
    <Ring progress={progress} brand={brand} muted={muted} />
    <group ref={group} onPointerDown={(e: ThreeEvent<PointerEvent>) => { spin.current.dragging = true; spin.current.lastX = e.clientX; spin.current.velocity = 0; }}
      onPointerOver={() => { document.body.style.cursor = 'grab'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
      <mesh geometry={geometry} material={edge} castShadow={!still} />
      <mesh position={[0, 0, D / 2 + 0.032]} material={frontMat}><planeGeometry args={[W - 0.04, H - 0.04]} /></mesh>
      <mesh position={[0, 0, -D / 2 - 0.032]} rotation={[0, Math.PI, 0]} material={backMat}><planeGeometry args={[W - 0.04, H - 0.04]} /></mesh>
    </group>
  </group>;
}

function FirstFrame({ onReady }: { onReady?: () => void }) {
  const done = useRef(false);
  useFrame(() => { if (!done.current) { done.current = true; requestAnimationFrame(() => onReady?.()); } });
  return null;
}

export default function InvitePassStage(props: InvitePassStageProps) {
  const { lite = false, paused = false } = props;
  return <div className="stg-pass-canvas">
    <Canvas
      frameloop={paused ? 'demand' : 'always'}
      dpr={lite ? [1, 1.5] : [1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ fov: 32, near: 0.1, far: 30, position: [0, 0, 8.4] }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}
    >
      <ambientLight intensity={0.8} />
      <directionalLight position={[3, 4, 5]} intensity={1.6} color="#fff1e2" />
      <pointLight position={[-3, -2, 3]} intensity={8} color="#ff8a3d" distance={12} />
      <Pass {...props} />
      <FirstFrame onReady={props.onReady} />
    </Canvas>
  </div>;
}
