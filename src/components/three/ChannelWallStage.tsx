// Match center's 3D channel wall (React Three Fiber): every featured match is a rounded glass screen on a slow
// carousel ring, showing the official game art and one small status pill (the names are in the poster text beside it).
// The picked channel turns to face you, leans toward the pointer and casts a soft glow and a floor reflection; the others
// wait on either side, dimmed and smaller. Click a screen to tune in. Loaded lazily by ChannelWall.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

export interface Channel { key: string; title: string; game: string; status: string; live: boolean; image?: string }
export interface ChannelColors { brand: string; live: string; surface: string; floor: string; muted: string }
export interface ChannelWallStageProps {
  channels: Channel[]; active: number; colors: ChannelColors; hovered: number | null;
  still?: boolean; lite?: boolean; paused?: boolean;
  onHover?: (index: number | null) => void; onSelect?: (index: number) => void; onReady?: () => void;
}

const W = 2.6, H = W * 9 / 16, R = 0.16;
const RADIUS = 3.6;
const FLOOR = -H / 2 - 0.12;

/** A rounded rectangle with UVs from 0 to 1 across its width and height, so a texture fills it like a card. */
function roundedCard(width: number, height: number, radius: number) {
  const shape = new THREE.Shape();
  const x = -width / 2, y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  const geometry = new THREE.ShapeGeometry(shape, 10);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - x) / width, (pos.getY(i) - y) / height);
  return geometry;
}
const card = roundedCard(W, H, R);
const glass = roundedCard(W + 0.08, H + 0.08, R + 0.04);

let glowTexture: THREE.CanvasTexture | null = null;
/** Soft round light, white in the middle; tinted by each material's colour. */
function softGlow() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

let fadeTexture: THREE.CanvasTexture | null = null;
/** Alpha ramp for the floor reflection: strongest at the screen's foot, gone a little way down. */
function reflectionFade() {
  if (fadeTexture) return fadeTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 4; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgb(0,0,0)'); g.addColorStop(0.55, 'rgb(0,0,0)'); g.addColorStop(1, 'rgb(255,255,255)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 4, 128);
  fadeTexture = new THREE.CanvasTexture(canvas);
  return fadeTexture;
}

/** The screen picture: game art, a soft vignette and one pill (LIVE, or when it starts). */
function paint(canvas: HTMLCanvasElement, channel: Channel, colors: ChannelColors, art: HTMLImageElement | null) {
  const ctx = canvas.getContext('2d')!;
  const cw = canvas.width, ch = canvas.height;
  ctx.fillStyle = '#111114';
  ctx.fillRect(0, 0, cw, ch);
  if (art && art.naturalWidth) {
    const scale = Math.max(cw / art.naturalWidth, ch / art.naturalHeight) * 1.04;
    const w = art.naturalWidth * scale, h = art.naturalHeight * scale;
    ctx.drawImage(art, (cw - w) / 2, (ch - h) / 2, w, h);
  }
  const fade = ctx.createLinearGradient(0, 0, 0, ch);
  fade.addColorStop(0, 'rgba(0,0,0,.35)'); fade.addColorStop(0.3, 'rgba(0,0,0,0)'); fade.addColorStop(0.75, 'rgba(0,0,0,.1)'); fade.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, cw, ch);
  const font = '"Google Sans Flex", "Google Sans", Inter, system-ui, sans-serif';
  ctx.font = `800 34px ${font}`;
  const label = channel.live ? 'LIVE' : channel.status;
  const pad = channel.live ? 70 : 44;
  const bw = ctx.measureText(label).width + pad;
  ctx.fillStyle = channel.live ? colors.live : 'rgba(10,10,12,.62)';
  ctx.beginPath(); ctx.roundRect(40, 40, bw, 60, 30); ctx.fill();
  ctx.fillStyle = '#ffffff';
  if (channel.live) { ctx.beginPath(); ctx.arc(72, 70, 9, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillText(label, channel.live ? 92 : 62, 82);
}

function Screen({ channel, index, active, count, colors, hovered, still, onHover, onSelect }: {
  channel: Channel; index: number; active: number; count: number; colors: ChannelColors; hovered: boolean; still: boolean;
  onHover?: (index: number | null) => void; onSelect?: (index: number) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const { texture, canvas } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 576;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return { texture: t, canvas: c };
  }, []);
  useEffect(() => {
    let alive = true;
    paint(canvas, channel, colors, null);
    texture.needsUpdate = true;
    if (!channel.image) return;
    const art = new Image();
    art.decoding = 'async';
    art.onload = () => { if (!alive) return; paint(canvas, channel, colors, art); texture.needsUpdate = true; };
    art.src = channel.image;
    return () => { alive = false; };
  }, [canvas, texture, channel, colors]);
  const tint = channel.live ? colors.live : colors.brand;
  const mats = useMemo(() => ({
    screen: new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true }),
    // A thin pane of glass around the picture: faint white, brighter at the picked screen.
    glass: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, depthWrite: false }),
    glow: new THREE.MeshBasicMaterial({ color: tint, map: softGlow(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    mirror: new THREE.MeshBasicMaterial({ map: texture, alphaMap: reflectionFade(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  }), [texture, tint]);
  useEffect(() => () => { texture.dispose(); Object.values(mats).forEach(mat => mat.dispose()); }, [texture, mats]);

  const born = useRef(still ? 1 : 0);
  const step = Math.min((Math.PI * 2) / Math.max(count, 1), 0.5);
  const white = useMemo(() => new THREE.Color('#ffffff'), []);
  const dim = useMemo(() => new THREE.Color('#4a4a52'), []);

  useFrame(({ clock, pointer }, delta) => {
    const g = group.current;
    if (!g) return;
    const t = clock.elapsedTime;
    const k = Math.min(1, delta * 5);
    if (born.current < 1) born.current = Math.min(1, born.current + Math.min(delta, 1 / 20) * 1.3);
    // Shortest way round the ring to the active screen.
    let offset = index - active;
    if (offset > count / 2) offset -= count;
    if (offset < -count / 2) offset += count;
    const angle = offset * step;
    const front = offset === 0;
    const enter = Math.max(0, Math.min(1, born.current * 1.6 - Math.abs(offset) * 0.15));
    const e = 1 - Math.pow(1 - enter, 3);
    const float = still ? 0 : Math.sin(t * 1.2 + index) * (front ? 0.035 : 0.02);
    const tx = Math.sin(angle) * RADIUS;
    const tz = Math.cos(angle) * RADIUS - RADIUS + (front ? 0.4 : 0) + (hovered && !front ? 0.3 : 0);
    g.position.x += (tx - g.position.x) * k;
    g.position.y += (float + (1 - e) * -1.2 + (hovered && !front ? 0.06 : 0) - g.position.y) * k;
    g.position.z += (tz - g.position.z) * k;
    // The picked screen leans a little toward the pointer, like a card in the hand.
    const leanY = front && !still ? pointer.x * 0.18 : 0;
    const leanX = front && !still ? -pointer.y * 0.1 : 0;
    g.rotation.y += (angle * 0.85 + leanY - g.rotation.y) * k;
    g.rotation.x += (leanX - g.rotation.x) * k;
    const scale = (front ? 1.04 : 0.86) * Math.max(0.001, e);
    g.scale.x += (scale - g.scale.x) * k; g.scale.y = g.scale.z = g.scale.x;
    const visible = Math.abs(angle) > 1.8 ? 0 : 1;
    mats.screen.opacity += (visible - mats.screen.opacity) * k;
    mats.screen.color.lerp(front || hovered ? white : dim, k);
    mats.glass.opacity += ((front ? 0.16 : hovered ? 0.12 : 0.05) * visible - mats.glass.opacity) * k;
    const glow = front ? (channel.live && !still ? 0.5 + Math.sin(t * 2.2) * 0.12 : 0.4) : hovered ? 0.2 : 0;
    mats.glow.opacity += (glow * visible - mats.glow.opacity) * k;
    mats.mirror.opacity += ((front ? 0.22 : 0.1) * visible - mats.mirror.opacity) * k;
  });

  return <group ref={group} position={[0, -1.2, -RADIUS]}
    onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover?.(index); document.body.style.cursor = 'pointer'; }}
    onPointerOut={() => { onHover?.(null); document.body.style.cursor = ''; }}
    onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); document.body.style.cursor = ''; onSelect?.(index); }}>
    <mesh material={mats.glow} position={[0, 0, -0.25]}><planeGeometry args={[W * 1.9, H * 2.3]} /></mesh>
    <mesh geometry={glass} material={mats.glass} position={[0, 0, -0.01]} />
    <mesh geometry={card} material={mats.screen} />
    {/* Floor reflection: the same picture, flipped, fading out. */}
    <mesh geometry={card} material={mats.mirror} position={[0, FLOOR * 2 - 0.02, 0]} scale={[1, -1, 1]} />
  </group>;
}

function Rig({ still }: { still: boolean }) {
  useFrame(({ camera, pointer }, delta) => {
    const k = Math.min(1, delta * 2.2);
    const x = still ? 0 : pointer.x * 0.25, y = still ? 0.3 : 0.3 + pointer.y * 0.12;
    camera.position.x += (x - camera.position.x) * k;
    camera.position.y += (y - camera.position.y) * k;
    camera.lookAt(0, -0.05, -0.4);
  });
  return null;
}

function FirstFrame({ onReady }: { onReady?: () => void }) {
  const done = useRef(false);
  useFrame(() => { if (!done.current) { done.current = true; requestAnimationFrame(() => onReady?.()); } });
  return null;
}

export default function ChannelWallStage(props: ChannelWallStageProps) {
  const { channels, active, colors, hovered, still = false, lite = false, paused = false, onHover, onSelect, onReady } = props;
  useEffect(() => () => { document.body.style.cursor = ''; }, []);
  return <Canvas
    frameloop={paused ? 'demand' : 'always'}
    dpr={lite ? [1, 1.5] : [1, 2]}
    gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
    camera={{ fov: 30, near: 0.1, far: 40, position: [0, 0.3, 5.6] }}
    onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}
    onPointerMissed={() => onHover?.(null)}
  >
    {channels.map((channel, index) => <Screen key={channel.key} channel={channel} index={index} active={active} count={channels.length}
      colors={colors} hovered={hovered === index} still={still} onHover={onHover} onSelect={onSelect} />)}
    <Rig still={still} />
    <FirstFrame onReady={onReady} />
  </Canvas>;
}
