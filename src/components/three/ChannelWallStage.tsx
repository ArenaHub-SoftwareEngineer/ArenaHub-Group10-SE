// Match center's 3D channel wall (React Three Fiber): every featured match is a screen on a slow carousel ring. The picked
// channel turns to face you, grows a little and glows (red when live); its neighbours wait on either side, dimmed.
// Screens show the official game art with the teams and status painted on a canvas texture (no font loader needed).
// Click a screen to tune in to it. Loaded lazily by ChannelWall.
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

const W = 2.5, H = W * 9 / 16;
const RADIUS = 3.4;

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, lines: number) {
  const words = text.split(/\s+/), out: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    let last = kept[lines - 1];
    while (ctx.measureText(last + '…').width > width && last.length > 1) last = last.slice(0, -1);
    kept[lines - 1] = last + '…';
    return kept;
  }
  return out;
}

/** Paints one screen: game art (cover), a dark fade, a LIVE or time badge, the game in brand colour and the teams. */
function paint(canvas: HTMLCanvasElement, channel: Channel, colors: ChannelColors, art: HTMLImageElement | null) {
  const ctx = canvas.getContext('2d')!;
  const cw = canvas.width, ch = canvas.height;
  ctx.fillStyle = '#121214';
  ctx.fillRect(0, 0, cw, ch);
  if (art && art.naturalWidth) {
    const scale = Math.max(cw / art.naturalWidth, ch / art.naturalHeight);
    const w = art.naturalWidth * scale, h = art.naturalHeight * scale;
    ctx.drawImage(art, (cw - w) / 2, (ch - h) / 2, w, h);
  }
  const fade = ctx.createLinearGradient(0, 0, 0, ch);
  fade.addColorStop(0, 'rgba(0,0,0,.45)'); fade.addColorStop(0.35, 'rgba(0,0,0,.05)'); fade.addColorStop(0.62, 'rgba(0,0,0,.55)'); fade.addColorStop(1, 'rgba(0,0,0,.92)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, cw, ch);
  const font = '"Google Sans Flex", "Google Sans", Inter, system-ui, sans-serif';
  // Badge.
  ctx.font = `800 30px ${font}`;
  const badge = channel.live ? 'LIVE' : channel.status;
  const bw = ctx.measureText(badge).width + (channel.live ? 64 : 40);
  ctx.fillStyle = channel.live ? colors.live : 'rgba(0,0,0,.66)';
  ctx.beginPath(); ctx.roundRect(36, 34, bw, 54, 12); ctx.fill();
  ctx.fillStyle = '#ffffff';
  if (channel.live) { ctx.beginPath(); ctx.arc(64, 61, 9, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillText(badge, channel.live ? 84 : 56, 72);
  // Game, then teams in heavy poster type.
  ctx.fillStyle = colors.brand;
  ctx.font = `800 32px ${font}`;
  ctx.fillText(channel.game.toUpperCase(), 44, ch - 176);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 64px ${font}`;
  wrap(ctx, channel.title.toUpperCase(), cw - 88, 2).forEach((text, i, all) => ctx.fillText(text, 44, ch - 104 + (i - (all.length - 1)) * 68 + (all.length - 1) * 34));
  if (channel.live) {
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.font = `700 30px ${font}`;
    ctx.fillText(channel.status, 44, ch - 34);
  }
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
  const screenMat = useMemo(() => new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true }), [texture]);
  const frameMat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#17171a', roughness: 0.3, metalness: 0.6, clearcoat: 0.8, transparent: true }), []);
  const rimMat = useMemo(() => new THREE.MeshBasicMaterial({ color: channel.live ? colors.live : colors.brand, transparent: true, opacity: 0, toneMapped: false }), [channel.live, colors.live, colors.brand]);
  useEffect(() => () => { texture.dispose(); screenMat.dispose(); frameMat.dispose(); rimMat.dispose(); }, [texture, screenMat, frameMat, rimMat]);

  const born = useRef(still ? 1 : 0);
  const step = Math.min((Math.PI * 2) / Math.max(count, 1), 0.52);
  const white = useMemo(() => new THREE.Color('#ffffff'), []);
  const dim = useMemo(() => new THREE.Color('#5a5a62'), []);

  useFrame((frame, delta) => {
    const g = group.current;
    if (!g) return;
    const t = frame.clock.elapsedTime;
    const k = Math.min(1, delta * 5);
    if (born.current < 1) born.current = Math.min(1, born.current + Math.min(delta, 1 / 20) * 1.4);
    // Shortest way round the ring to the active screen.
    let offset = index - active;
    if (offset > count / 2) offset -= count;
    if (offset < -count / 2) offset += count;
    const angle = offset * step;
    const front = offset === 0;
    const enter = Math.max(0, Math.min(1, born.current * 1.6 - Math.abs(offset) * 0.15));
    const e = 1 - Math.pow(1 - enter, 3);
    const bob = front && !still ? Math.sin(t * 1.4) * 0.04 : 0;
    const tx = Math.sin(angle) * RADIUS;
    const tz = Math.cos(angle) * RADIUS - RADIUS + (front ? 0.35 : 0) + (hovered && !front ? 0.25 : 0);
    const ty = bob + (1 - e) * -1.4 + (hovered && !front ? 0.08 : 0);
    g.position.x += (tx - g.position.x) * k;
    g.position.y += (ty - g.position.y) * k;
    g.position.z += (tz - g.position.z) * k;
    g.rotation.y += (angle * 0.9 - g.rotation.y) * k;
    const scale = (front ? 1.06 : 0.9) * Math.max(0.001, e);
    g.scale.x += (scale - g.scale.x) * k; g.scale.y = g.scale.z = g.scale.x;
    const far = Math.abs(angle) > 1.9 ? 0 : 1;
    screenMat.opacity += (far - screenMat.opacity) * k;
    frameMat.opacity = screenMat.opacity;
    screenMat.color.lerp(front || hovered ? white : dim, k);
    const glow = front ? (channel.live && !still ? 0.75 + Math.sin(t * 3) * 0.2 : 0.75) : hovered ? 0.4 : 0;
    rimMat.opacity += (glow * screenMat.opacity - rimMat.opacity) * k;
  });

  return <group ref={group} position={[0, -1.4, -RADIUS]}
    onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover?.(index); document.body.style.cursor = 'pointer'; }}
    onPointerOut={() => { onHover?.(null); document.body.style.cursor = ''; }}
    onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); document.body.style.cursor = ''; onSelect?.(index); }}>
    <mesh material={rimMat} position={[0, 0, -0.06]}><boxGeometry args={[W + 0.2, H + 0.2, 0.02]} /></mesh>
    <mesh material={frameMat}><boxGeometry args={[W + 0.1, H + 0.1, 0.09]} /></mesh>
    <mesh material={screenMat} position={[0, 0, 0.047]}><planeGeometry args={[W, H]} /></mesh>
  </group>;
}

function Rig({ still }: { still: boolean }) {
  useFrame(({ camera, pointer }, delta) => {
    const k = Math.min(1, delta * 2.2);
    const x = still ? 0 : pointer.x * 0.35, y = still ? 0.25 : 0.25 + pointer.y * 0.15;
    camera.position.x += (x - camera.position.x) * k;
    camera.position.y += (y - camera.position.y) * k;
    camera.lookAt(0, 0.05, -0.4);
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
    camera={{ fov: 30, near: 0.1, far: 40, position: [0, 0.25, 5.4] }}
    onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}
    onPointerMissed={() => onHover?.(null)}
  >
    <ambientLight intensity={0.7} />
    <directionalLight position={[2, 4, 6]} intensity={1.4} color="#fff1e2" />
    <pointLight position={[0, -1.6, 1.5]} intensity={12} color={channels[active]?.live ? colors.live : colors.brand} distance={8} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.05, -1.5]}>
      <circleGeometry args={[7, 64]} />
      <meshStandardMaterial color={colors.floor} roughness={0.85} transparent opacity={0.5} />
    </mesh>
    {channels.map((channel, index) => <Screen key={channel.key} channel={channel} index={index} active={active} count={channels.length}
      colors={colors} hovered={hovered === index} still={still} onHover={onHover} onSelect={onSelect} />)}
    <Rig still={still} />
    <FirstFrame onReady={onReady} />
  </Canvas>;
}
