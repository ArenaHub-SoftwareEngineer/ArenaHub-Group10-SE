// Help page 3D scene (React Three Fiber): one tile per help topic, standing in a shallow arc.
// The chosen topic steps forward and lights up in its colour; hover lifts a tile; click picks it.
// The arc tilts toward the pointer and the tiles breathe. Loaded lazily by HelpTopics.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

export interface HelpTile { id: string; label: string; count: number; color: string }
export interface HelpTopicsStageProps {
  tiles: HelpTile[];
  selected: string;
  hovered: string | null;
  surface: string;
  text: string;
  muted: string;
  still?: boolean;
  lite?: boolean;
  paused?: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  onReady?: () => void;
}

const W = 1.5, H = 1.9, D = 0.18;
const GAP = 1.72;
const family = '"Google Sans Flex", system-ui, "Segoe UI", sans-serif';

function slab() {
  const r = 0.16, s = new THREE.Shape();
  s.moveTo(-W / 2 + r, -H / 2);
  s.lineTo(W / 2 - r, -H / 2); s.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + r);
  s.lineTo(W / 2, H / 2 - r); s.quadraticCurveTo(W / 2, H / 2, W / 2 - r, H / 2);
  s.lineTo(-W / 2 + r, H / 2); s.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - r);
  s.lineTo(-W / 2, -H / 2 + r); s.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + r, -H / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3, curveSegments: 8 });
  g.translate(0, 0, -D / 2);
  return g;
}

/** The printed face: big index number, the topic word and how many answers it holds. */
function useFace(tile: HelpTile, index: number, surface: string, text: string, muted: string) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 472; c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = surface; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 52); ctx.fill();
    const wash = ctx.createLinearGradient(0, c.height, 0, c.height * 0.25);
    wash.addColorStop(0, tile.color); wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.32; ctx.fillStyle = wash; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 52); ctx.fill(); ctx.globalAlpha = 1;
    ctx.textBaseline = 'top';
    ctx.fillStyle = tile.color; ctx.font = `1000 150px ${family}`;
    ctx.fillText(String(index + 1).padStart(2, '0'), 36, 30);
    ctx.fillStyle = text; ctx.font = `1000 64px ${family}`;
    const words = tile.label.toUpperCase().split(' ');
    words.slice(0, 2).forEach((word, i) => ctx.fillText(word, 36, 360 + i * 66 - (words.length > 1 ? 66 : 0)));
    ctx.fillStyle = muted; ctx.font = `700 34px ${family}`;
    ctx.fillText(`${tile.count} ${tile.count === 1 ? 'answer' : 'answers'}`, 36, 520);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    return map;
  }, [tile.color, tile.label, tile.count, index, surface, text, muted]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function Tile({ tile, index, total, chosen, lit, still, geometry, surface, text, muted, onHover, onSelect }: {
  tile: HelpTile; index: number; total: number; chosen: boolean; lit: boolean; still: boolean; geometry: THREE.ExtrudeGeometry;
  surface: string; text: string; muted: string; onHover?: (id: string | null) => void; onSelect?: (id: string) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const face = useFace(tile, index, surface, text, muted);
  const body = useMemo(() => new THREE.MeshPhysicalMaterial({ color: surface, roughness: 0.42, metalness: 0.15, clearcoat: 0.6, emissive: new THREE.Color(tile.color), emissiveIntensity: 0 }), [surface, tile.color]);
  const front = useMemo(() => new THREE.MeshBasicMaterial({ map: face, toneMapped: false }), [face]);
  useEffect(() => () => { body.dispose(); front.dispose(); }, [body, front]);
  const spread = total > 1 ? (index / (total - 1)) * 2 - 1 : 0;
  const home = useMemo(() => new THREE.Vector3(spread * GAP * (total - 1) / 2, -Math.abs(spread) * 0.18, -Math.abs(spread) * 0.9), [spread, total]);
  const arrive = useRef(still ? 1 : 0);
  useFrame((frame, delta) => {
    const g = group.current;
    if (!g) return;
    if (arrive.current < 1) arrive.current = Math.min(1, arrive.current + delta * (1.1 - index * 0.06));
    const e = 1 - Math.pow(1 - Math.max(0, arrive.current), 3);
    const k = Math.min(1, delta * 7);
    const bob = still ? 0 : Math.sin(frame.clock.elapsedTime * 1.1 + index * 0.9) * 0.05;
    const forward = chosen ? 0.95 : lit ? 0.35 : 0;
    g.position.x += (home.x - g.position.x) * k;
    g.position.y += (home.y + (chosen ? 0.16 : lit ? 0.1 : 0) + bob - (1 - e) * 2.2 - g.position.y) * k;
    g.position.z += (home.z + forward - g.position.z) * k;
    g.rotation.y += ((-spread * 0.38) * (chosen ? 0.35 : 1) - g.rotation.y) * k;
    const scale = chosen ? 1.12 : 1;
    g.scale.setScalar(g.scale.x + (scale - g.scale.x) * k);
    body.emissiveIntensity += ((chosen ? 0.55 : lit ? 0.25 : 0) - body.emissiveIntensity) * k;
  });
  return <group ref={group} position={[home.x, home.y - 2.2, home.z]}
    onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover?.(tile.id); document.body.style.cursor = 'pointer'; }}
    onPointerOut={() => { onHover?.(null); document.body.style.cursor = ''; }}
    onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelect?.(tile.id); }}>
    <mesh geometry={geometry} material={body} castShadow={!still} />
    <mesh position={[0, 0, D / 2 + 0.032]} material={front}><planeGeometry args={[W - 0.06, H - 0.06]} /></mesh>
  </group>;
}

function Arc(props: HelpTopicsStageProps) {
  const { tiles, selected, hovered, still = false, surface, text, muted, onHover, onSelect } = props;
  const group = useRef<THREE.Group>(null);
  const geometry = useMemo(slab, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const { pointer, camera, size } = useThree();
  // Back the camera off until the whole arc fits, so narrow phones never clip the outer tiles.
  useEffect(() => {
    const half = Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2));
    const width = GAP * (tiles.length - 1) + W * 2.3;
    const fitWidth = width / 2 / (half * (size.width / Math.max(1, size.height)));
    const fitHeight = (H * 1.45) / 2 / half;
    camera.position.set(0, 0.15, Math.max(fitWidth, fitHeight) + 0.4);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, tiles.length]);
  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const k = Math.min(1, delta * 3);
    g.rotation.x += ((still ? -0.06 : -0.06 - pointer.y * 0.1) - g.rotation.x) * k;
    g.rotation.y += ((still ? 0 : pointer.x * 0.16) - g.rotation.y) * k;
  });
  return <group ref={group}>
    {tiles.map((tile, index) => <Tile key={tile.id} tile={tile} index={index} total={tiles.length} chosen={selected === tile.id} lit={hovered === tile.id}
      still={still} geometry={geometry} surface={surface} text={text} muted={muted} onHover={onHover} onSelect={onSelect} />)}
  </group>;
}

function FirstFrame({ onReady }: { onReady?: () => void }) {
  const done = useRef(false);
  useFrame(() => { if (!done.current) { done.current = true; requestAnimationFrame(() => onReady?.()); } });
  return null;
}

export default function HelpTopicsStage(props: HelpTopicsStageProps) {
  const { lite = false, paused = false, onHover } = props;
  return <div className="hlp-stage-canvas">
    <Canvas
      frameloop={paused ? 'demand' : 'always'}
      dpr={lite ? [1, 1.5] : [1, 2]}
      shadows={!lite}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ fov: 30, near: 0.1, far: 40, position: [0, 0.2, 8.6] }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}
      onPointerMissed={() => onHover?.(null)}
    >
      <ambientLight intensity={0.75} />
      <directionalLight position={[3, 5, 6]} intensity={1.7} color="#fff1e2" castShadow={!lite} />
      <pointLight position={[-4, -1, 4]} intensity={10} color="#ff8a3d" distance={14} />
      <Arc {...props} />
      <FirstFrame onReady={props.onReady} />
    </Canvas>
  </div>;
}
