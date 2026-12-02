// Arena AI's 3D scene (React Three Fiber): the ArenaHub shield with eight team blocks around it.
// The blocks show what Arena AI is doing: they drift while idle, draw in while you type, light up in turn while it
// checks the records, and all glow once when the answer is done. Loaded lazily by ArenaMind.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import type { MindState } from './ArenaMind';

const TEAMS = 8;
// The same path as public/arenahub-logo.svg.
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 424 508"><path fill="#ff6600" fill-rule="evenodd" d="M212 0 288 18V134L340 179V30L424 51V315C424 372 366 425 212 508C58 425 0 372 0 315V51L84 30V179L136 134V18ZM20 67 40 61V368Q20 343 20 315ZM384 61 404 67V315Q404 343 384 368ZM195 144H229Q239 144 244 156L276 234Q282 251 296 251H314Q329 251 332 267L346 338Q350 356 334 356H295Q282 356 278 343L262 305Q256 289 243 289H181Q168 289 162 305L146 343Q142 356 129 356H90Q74 356 78 338L92 267Q95 251 110 251H128Q142 251 148 234L180 156Q185 144 195 144ZM212 190 188 251H236Z"/></svg>`;

function Shield({ color, spin, still, state }: { color: string; spin: React.RefObject<number>; still: boolean; state: MindState }) {
  const group = useRef<THREE.Group>(null);
  const { geometry, material } = useMemo(() => {
    const shapes = new SVGLoader().parse(LOGO).paths.flatMap(path => SVGLoader.createShapes(path));
    const g = new THREE.ExtrudeGeometry(shapes, { depth: 105, bevelEnabled: true, bevelThickness: 14, bevelSize: 6, bevelSegments: 3, curveSegments: 10 });
    g.center();
    // SVG's y axis points down; turning the shape over keeps its faces pointing outward.
    g.rotateX(Math.PI);
    g.scale(0.0041, 0.0041, 0.0041);
    return { geometry: g, material: new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.3 }) };
  }, [color]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  const turned = useRef(0);
  useFrame(({ pointer, clock }, delta) => {
    const g = group.current;
    if (!g) return;
    if (still) { g.rotation.set(0.05, -0.35, 0); return; }
    const k = Math.min(1, delta * 4);
    turned.current += (spin.current * Math.PI * 2 - turned.current) * k;
    g.rotation.y += (pointer.x * 0.5 + Math.sin(clock.elapsedTime * 0.5) * 0.22 + turned.current - g.rotation.y) * k;
    g.rotation.x += (-pointer.y * 0.3 - g.rotation.x) * k;
    g.position.y = Math.sin(clock.elapsedTime * 1.1) * 0.05;
    g.scale.setScalar(g.scale.x + ((state === 'typing' ? 1.05 : 1) - g.scale.x) * k);
  });
  return <group ref={group}><mesh geometry={geometry} material={material} /></group>;
}

function Teams({ state, still, color, rest }: { state: MindState; still: boolean; color: string; rest: string }) {
  const group = useRef<THREE.Group>(null);
  const geometry = useMemo(() => new RoundedBoxGeometry(0.4, 0.26, 0.2, 4, 0.06), []);
  const materials = useMemo(() => Array.from({ length: TEAMS }, () => new THREE.MeshStandardMaterial({ color: rest, roughness: 0.45, emissive: new THREE.Color(color), emissiveIntensity: 0 })), [color, rest]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => materials.forEach(m => m.dispose()), [materials]);
  const since = useRef({ state, at: 0 });
  const radius = useRef(1.95), angle = useRef(0);
  useFrame(({ clock }, delta) => {
    const g = group.current;
    if (!g) return;
    if (since.current.state !== state) since.current = { state, at: clock.elapsedTime };
    const t = clock.elapsedTime - since.current.at, k = still ? 1 : Math.min(1, delta * 5);
    radius.current += ((state === 'typing' ? 1.6 : state === 'thinking' ? 1.72 : 1.95) - radius.current) * k;
    if (!still) angle.current += delta * (state === 'thinking' ? 0.7 : 0.16);
    g.children.forEach((child, i) => {
      const a = angle.current + (i / TEAMS) * Math.PI * 2;
      child.position.set(Math.cos(a) * radius.current, still ? 0 : Math.sin(clock.elapsedTime * 0.9 + i * 1.7) * 0.07, Math.sin(a) * radius.current);
      child.rotation.y = Math.PI / 2 - a;
      // Thinking fills the ring one team at a time; writing keeps it lit; done glows once and fades.
      const lit = state === 'thinking' ? (still ? 1 : Math.max(0, 1 - Math.abs(((t * 5) % (TEAMS + 2)) - i) * 0.4))
        : state === 'writing' ? 0.55 : state === 'done' ? (still ? 1 : Math.max(0, 1 - t / 1.4)) : 0;
      materials[i].emissiveIntensity += (lit - materials[i].emissiveIntensity) * (still ? 1 : Math.min(1, delta * 12));
    });
  });
  return <group rotation={[0.36, 0, -0.08]}><group ref={group}>{materials.map((material, i) => <mesh key={i} geometry={geometry} material={material} />)}</group></group>;
}

function FirstFrame({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => { if (!done.current) { done.current = true; requestAnimationFrame(onReady); } });
  return null;
}

export default function ArenaMindStage({ state, still, lite, paused, brand, rest, onReady }: {
  state: MindState; still: boolean; lite: boolean; paused: boolean; brand: string; rest: string; onReady: () => void;
}) {
  const spin = useRef(0);
  const tap = (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); spin.current += 1; };
  return <Canvas frameloop={paused || still ? 'demand' : 'always'} dpr={lite ? [1, 1.5] : [1, 2]} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
    camera={{ fov: 34, near: 0.1, far: 30, position: [0, 0.35, 6.4] }} onCreated={({ gl, camera }) => { gl.toneMapping = THREE.NeutralToneMapping; camera.lookAt(0, 0, 0); }}>
    <ambientLight intensity={0.9} />
    <directionalLight position={[3, 4, 5]} intensity={2.1} color="#fff1e2" />
    <directionalLight position={[-4, 1, 2]} intensity={0.7} color="#b9d2ff" />
    <group onClick={tap}><Shield color={brand} spin={spin} still={still} state={state} /></group>
    <Teams state={state} still={still} color={brand} rest={rest} />
    <FirstFrame onReady={onReady} />
  </Canvas>;
}
