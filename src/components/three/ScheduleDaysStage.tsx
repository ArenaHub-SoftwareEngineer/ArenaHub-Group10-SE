// The schedule pop-up's 3D day ribbon (React Three Fiber). Every event day is a slab; on it stand one tower per game,
// one cube per match, so the busiest days and the game mix read at a glance. The picked day rises and lights up,
// the others settle back; games filtered out fade to glass. Hover lifts a day, click picks it.
//
// An orthographic camera keeps day i exactly above the i-th day button under the canvas (same width each), so the
// scene and the buttons stay aligned at any width. Loaded lazily by ScheduleDays.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

export interface DayColumn { color: string; count: number; dim: boolean }
export interface StageDay { key: string; columns: DayColumn[] }

export interface ScheduleDaysStageProps {
  days: StageDay[];
  selected: number;
  slab: string;
  slabOn: string;
  still?: boolean;
  lite?: boolean;
  paused?: boolean;
  hovered: number | null;
  onHover: (index: number | null) => void;
  onSelect: (index: number) => void;
  onReady?: () => void;
}

const CUBE = 0.12;
const GAP = 0.03;
const box = new THREE.BoxGeometry(1, 1, 1);

function Tower({ column, x, delay, cubeH, lit, still }: { column: DayColumn; x: number; delay: number; cubeH: number; lit: boolean; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: column.color, roughness: 0.45, metalness: 0.15, transparent: true, emissive: new THREE.Color(column.color), emissiveIntensity: 0.05 }), [column.color]);
  useEffect(() => () => material.dispose(), [material]);
  const grow = useRef(still ? 1 : 0);
  const count = Math.min(column.count, 14);

  useFrame((frame, delta) => {
    const t = frame.clock.elapsedTime;
    if (grow.current < 1) grow.current = t < delay ? 0 : Math.min(1, grow.current + Math.min(delta, 1 / 20) * 1.8);
    const k = Math.min(1, delta * 9);
    material.opacity += ((column.dim ? 0.14 : 1) - material.opacity) * k;
    material.emissiveIntensity += ((lit && !column.dim ? 0.42 : 0.05) - material.emissiveIntensity) * k;
    const g = group.current;
    if (!g) return;
    g.children.forEach((cube, i) => {
      // Cubes drop in one after another, each with a small overshoot.
      const local = Math.max(0, Math.min(1, grow.current * (count + 2) - i));
      const ease = local === 1 ? 1 : 1 + 2.2 * Math.pow(local - 1, 3) + 1.2 * Math.pow(local - 1, 2);
      const restY = cubeH / 2 + i * (cubeH + GAP);
      cube.position.y = restY + (1 - ease) * 0.9;
      cube.scale.set(CUBE, cubeH * Math.max(0.001, Math.min(1, local * 1.4)), CUBE);
    });
  });

  return <group ref={group} position={[x, 0.08, 0]}>
    {Array.from({ length: count }, (_, i) => <mesh key={i} geometry={box} material={material} castShadow={false} />)}
  </group>;
}

function Day({ day, index, x, picked, anyPicked, hovered, cubeH, slab, slabOn, still, onHover, onSelect }: {
  day: StageDay; index: number; x: number; picked: boolean; anyPicked: boolean; hovered: boolean; cubeH: number; slab: string; slabOn: string; still: boolean;
  onHover: (index: number | null) => void; onSelect: (index: number) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const plate = useMemo(() => new THREE.MeshStandardMaterial({ color: slab, roughness: 0.8, metalness: 0.05 }), [slab]);
  const rim = useMemo(() => new THREE.MeshBasicMaterial({ color: slabOn, transparent: true, opacity: 0, toneMapped: false }), [slabOn]);
  useEffect(() => () => { plate.dispose(); rim.dispose(); }, [plate, rim]);
  const base = useMemo(() => new THREE.Color(slab), [slab]);
  const on = useMemo(() => new THREE.Color(slabOn), [slabOn]);

  useFrame((frame, delta) => {
    const g = group.current;
    if (!g) return;
    const k = Math.min(1, delta * 8);
    const lift = picked ? 0.16 : hovered ? 0.08 : 0;
    const t = frame.clock.elapsedTime;
    const bob = picked && !still ? Math.sin(t * 2.2) * 0.012 : 0;
    g.position.y += (lift + bob - g.position.y) * k;
    // Each day stands at an angle so its sides show; the picked day swings to face the viewer.
    const sway = still ? 0 : Math.sin(t * 0.6 + index * 0.7) * 0.05;
    const turn = picked ? -0.12 : hovered ? -0.3 : -0.55;
    g.rotation.y += (turn + sway - g.rotation.y) * k * 0.7;
    plate.color.lerp(picked ? on : base, k * 0.6);
    rim.opacity += ((picked ? 0.9 : hovered ? 0.35 : 0) - rim.opacity) * k;
    const scale = anyPicked && !picked && !hovered ? 0.94 : 1;
    g.scale.x += (scale - g.scale.x) * k;
    g.scale.z += (scale - g.scale.z) * k;
  });

  const columns = day.columns;
  const pitch = 0.15;
  return <group ref={group} position={[x, 0, 0]}>
    <mesh position={[0, 0.04, 0]} material={plate}><boxGeometry args={[0.7, 0.08, 0.46]} /></mesh>
    <mesh position={[0, -0.005, 0]} material={rim}><boxGeometry args={[0.74, 0.02, 0.5]} /></mesh>
    {columns.map((column, g) => <Tower key={g} column={column} x={(g - (columns.length - 1) / 2) * pitch} delay={0.12 + index * 0.08 + g * 0.04}
      cubeH={cubeH} lit={picked} still={still} />)}
    {/* An invisible column over the whole day, so the day is easy to point at and click. */}
    <mesh position={[0, 0.6, 0]} visible={false}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => { event.stopPropagation(); onHover(index); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { onHover(null); document.body.style.cursor = ''; }}
      onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect(index); }}>
      <boxGeometry args={[0.96, 1.4, 0.8]} />
    </mesh>
  </group>;
}

/** Orthographic framing: one world unit per day across the full width, the slabs near the bottom edge. */
function Rig({ days, maxH }: { days: number; maxH: number }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const ortho = camera as THREE.OrthographicCamera;
    ortho.zoom = size.width / Math.max(1, days);
    const visible = size.height / ortho.zoom;
    ortho.position.set(0, 5, 6.4);
    // Aim so the slab line sits about 22% up from the bottom, leaving the rest for the towers.
    ortho.lookAt(0, Math.min(maxH, visible) * 0.5 - visible * 0.3 + 0.05, -0.1);
    ortho.updateProjectionMatrix();
  }, [camera, size.width, size.height, days, maxH]);
  return null;
}

function FirstFrame({ onReady }: { onReady?: () => void }) {
  const done = useRef(false);
  useFrame(() => { if (!done.current) { done.current = true; requestAnimationFrame(() => onReady?.()); } });
  return null;
}

function Scene({ days, selected, hovered, slab, slabOn, still, onHover, onSelect, onReady }: ScheduleDaysStageProps) {
  const { size } = useThree();
  const n = Math.max(1, days.length);
  const visible = size.height / (size.width / n);
  const tallest = Math.max(1, ...days.flatMap(day => day.columns.map(column => Math.min(14, column.count))));
  // Cubes shrink on busy days so the tallest tower still fits under the top edge.
  const cubeH = Math.max(0.035, Math.min(CUBE, (visible * 0.62) / tallest - GAP));
  const maxH = tallest * (cubeH + GAP) + 0.25;
  return <>
    <Rig days={n} maxH={maxH} />
    <ambientLight intensity={0.75} />
    <directionalLight position={[3, 6, 5]} intensity={1.6} color="#fff3e6" />
    <directionalLight position={[-4, 2, -3]} intensity={0.5} color="#7cb4ff" />
    {days.map((day, i) => <Day key={day.key} day={day} index={i} x={i - (n - 1) / 2} picked={i === selected} anyPicked={selected >= 0}
      hovered={hovered === i} cubeH={cubeH} slab={slab} slabOn={slabOn} still={Boolean(still)} onHover={onHover} onSelect={onSelect} />)}
    <FirstFrame onReady={onReady} />
  </>;
}

export default function ScheduleDaysStage(props: ScheduleDaysStageProps) {
  useEffect(() => () => { document.body.style.cursor = ''; }, []);
  return <Canvas
    orthographic
    frameloop={props.paused ? 'demand' : 'always'}
    dpr={props.lite ? [1, 1.5] : [1, 2]}
    gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
    camera={{ position: [0, 5, 6.4], zoom: 100, near: 0.1, far: 50 }}
    onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}
    onPointerMissed={() => props.onHover(null)}
  >
    <Scene {...props} />
  </Canvas>;
}
