// Standings podium (React Three Fiber). The top three teams stand on a podium, each with its crest as a floating
// medallion (uploaded logo, else the college code on the college colour). Every other team is a column on an arc
// behind, as tall as its series wins; teams that are out go grey. When the order changes the podium rises again,
// so a saved score is something you see happen. A champion gets a gold crown of lights and a spotlight.
// Decorative: the table under it states the same thing in text. Loaded lazily by StandingsPodium.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface PodiumTeam { id: string; name: string; monogram: string; color: string; logo?: string; wins: number; out: boolean; live: boolean }
export interface StandingsPodiumStageProps {
  teams: PodiumTeam[];
  champion: boolean;
  playKey: string;
  brand: string;
  still?: boolean;
  lite?: boolean;
  paused?: boolean;
  onReady?: () => void;
}

const GOLD = '#f5c451';
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const backOut = (t: number) => { const c = 1.5, x = clamp01(t) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const fontFamily = () => getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';

/** Crest face: logo or monogram on a disc in the team colour. Redraws once the logo image arrives. */
function useCrestTexture(team: PodiumTeam) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return tex;
  }, []);
  useEffect(() => {
    const canvas = texture.image as HTMLCanvasElement, ctx = canvas.getContext('2d')!;
    let cancelled = false;
    const paint = (logo?: HTMLImageElement) => {
      ctx.clearRect(0, 0, 256, 256);
      const g = ctx.createRadialGradient(100, 80, 10, 128, 128, 128);
      g.addColorStop(0, new THREE.Color(team.color).lerp(new THREE.Color('#ffffff'), .25).getStyle());
      g.addColorStop(1, new THREE.Color(team.color).lerp(new THREE.Color('#000000'), .45).getStyle());
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(128, 128, 126, 0, Math.PI * 2); ctx.fill();
      if (logo) {
        ctx.save(); ctx.beginPath(); ctx.arc(128, 128, 112, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = '#ffffff'; ctx.fill();
        const s = Math.min(224 / logo.width, 224 / logo.height); ctx.drawImage(logo, 128 - logo.width * s / 2, 128 - logo.height * s / 2, logo.width * s, logo.height * s);
        ctx.restore();
      } else {
        const text = team.monogram.slice(0, 5);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `900 ${text.length > 4 ? 60 : text.length > 3 ? 72 : 92}px ${fontFamily()}`;
        ctx.fillText(text, 128, 136);
      }
      texture.needsUpdate = true;
    };
    paint();
    if (team.logo) {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { if (!cancelled) paint(img); };
      img.src = team.logo;
    }
    return () => { cancelled = true; };
  }, [team.color, team.logo, team.monogram, texture]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** Big place number and team name painted on the podium front. */
function useFrontTexture(place: number, name: string, tone: string) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 320;
    const ctx = canvas.getContext('2d')!, font = fontFamily();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = tone; ctx.font = `1000 210px ${font}`; ctx.fillText(String(place), 256, 210);
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = `800 40px ${font}`;
    let label = name.toUpperCase();
    while (ctx.measureText(label).width > 470 && label.length > 4) label = `${label.slice(0, -2)}…`;
    ctx.fillText(label, 256, 284);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return tex;
  }, [place, name, tone]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

const PODIUM = [
  { place: 1, x: 0, h: 1.75, delay: .25, tone: GOLD },
  { place: 2, x: -2.15, h: 1.2, delay: .1, tone: '#d9dde6' },
  { place: 3, x: 2.15, h: .85, delay: 0, tone: '#e0a26b' },
];

function Step({ team, slot, start, still, champion }: { team: PodiumTeam; slot: typeof PODIUM[number]; start: React.MutableRefObject<number>; still?: boolean; champion: boolean }) {
  const block = useRef<THREE.Group>(null), crest = useRef<THREE.Group>(null), halo = useRef<THREE.Mesh>(null);
  const face = useCrestTexture(team);
  const front = useFrontTexture(slot.place, team.name, slot.tone);
  const geometry = useMemo(() => new RoundedBoxGeometry(1.95, 1, 1.5, 4, .08), []);
  const rim = useMemo(() => new THREE.Color(team.color), [team.color]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ clock }) => {
    const t = still ? 10 : clock.elapsedTime - start.current;
    const rise = backOut((t - slot.delay) / .9);
    if (block.current) { block.current.scale.y = Math.max(.001, rise); }
    if (crest.current) {
      const drop = ease((t - slot.delay - .55) / .8);
      const bob = still ? 0 : Math.sin(clock.elapsedTime * 1.4 + slot.x) * .06;
      crest.current.position.y = slot.h + .95 + (1 - drop) * 3 + bob;
      crest.current.rotation.y = still ? 0 : Math.sin(clock.elapsedTime * .6 + slot.place) * .35;
      crest.current.scale.setScalar(Math.max(.001, drop));
    }
    if (halo.current) {
      const m = halo.current.material as THREE.MeshBasicMaterial;
      m.opacity = (champion && slot.place === 1 ? .55 : .28) * ease((t - slot.delay - .9) / .6) * (still ? 1 : .8 + Math.sin(clock.elapsedTime * 2) * .2);
    }
  });

  return <group position={[slot.x, 0, 0]}>
    <group ref={block}>
      <mesh geometry={geometry} position={[0, slot.h / 2, 0]} scale={[1, slot.h, 1]}>
        <meshStandardMaterial color="#1b1b22" metalness={.35} roughness={.45} />
      </mesh>
      <mesh position={[0, slot.h + .005, .74]}>
        <boxGeometry args={[1.8, .04, .04]} />
        <meshBasicMaterial color={slot.tone} toneMapped={false} />
      </mesh>
      <mesh position={[0, slot.h * .52, .752]}>
        <planeGeometry args={[1.7, Math.min(1.06, slot.h * .9)]} />
        <meshBasicMaterial map={front} transparent toneMapped={false} />
      </mesh>
    </group>
    <mesh ref={halo} position={[0, slot.h + .02, 0]} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[.55, .78, 48]} />
      <meshBasicMaterial color={slot.place === 1 && champion ? GOLD : rim} transparent opacity={0} toneMapped={false} depthWrite={false} />
    </mesh>
    <group ref={crest}>
      <mesh rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[.66, .66, .1, 48]} />
        <meshStandardMaterial color={slot.tone} metalness={.8} roughness={.25} />
      </mesh>
      <mesh position={[0, 0, .056]}>
        <circleGeometry args={[.6, 48]} />
        <meshBasicMaterial map={face} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -.056]} rotation-y={Math.PI}>
        <circleGeometry args={[.6, 48]} />
        <meshBasicMaterial map={face} toneMapped={false} />
      </mesh>
    </group>
  </group>;
}

/** Everyone else: a column per team on an arc behind the podium, height by series wins. */
function Field({ teams, start, still }: { teams: PodiumTeam[]; start: React.MutableRefObject<number>; still?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null), caps = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = teams.length;
  const most = Math.max(1, ...teams.map(team => team.wins));
  const slots = useMemo(() => teams.map((team, i) => {
    const spread = Math.min(1.25, .14 * count + .2);
    const a = count === 1 ? 0 : -spread + (2 * spread * i) / (count - 1);
    return { x: Math.sin(a) * 4.6, z: -Math.cos(a) * 4.6 + 1.2, h: .25 + (team.wins / most) * 1.7, team, i };
  }), [teams, count, most]);
  useEffect(() => {
    const color = new THREE.Color();
    slots.forEach(slot => {
      color.set(slot.team.out ? '#3a3a44' : slot.team.color);
      mesh.current?.setColorAt(slot.i, color);
      caps.current?.setColorAt(slot.i, slot.team.out ? color.set('#55555f') : color.set(slot.team.color).lerp(new THREE.Color('#ffffff'), .35));
    });
    if (mesh.current?.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    if (caps.current?.instanceColor) caps.current.instanceColor.needsUpdate = true;
  }, [slots]);
  useFrame(({ clock }) => {
    const t = still ? 10 : clock.elapsedTime - start.current;
    slots.forEach(slot => {
      const grow = Math.max(.001, ease((t - 1 - slot.i * .06) / .9));
      const pulse = slot.team.live && !still ? 1 + Math.sin(clock.elapsedTime * 5) * .04 : 1;
      dummy.position.set(slot.x, (slot.h * grow) / 2, slot.z); dummy.scale.set(.36 * pulse, slot.h * grow, .36 * pulse); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); mesh.current?.setMatrixAt(slot.i, dummy.matrix);
      dummy.position.set(slot.x, slot.h * grow + .03, slot.z); dummy.scale.set(.4 * pulse, .06, .4 * pulse); dummy.updateMatrix(); caps.current?.setMatrixAt(slot.i, dummy.matrix);
    });
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
    if (caps.current) caps.current.instanceMatrix.needsUpdate = true;
  });
  if (!count) return null;
  return <>
    <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial metalness={.2} roughness={.55} transparent opacity={.9} />
    </instancedMesh>
    <instancedMesh ref={caps} args={[undefined, undefined, count]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  </>;
}

/** Champion crown: gold lights circling the first-place medallion, with a soft light cone from above. */
function Crown({ height, start, still }: { height: number; start: React.MutableRefObject<number>; still?: boolean }) {
  const group = useRef<THREE.Group>(null), cone = useRef<THREE.Mesh>(null);
  const N = 10;
  useFrame(({ clock }) => {
    const t = still ? 10 : clock.elapsedTime - start.current, shown = ease((t - 1.4) / .8);
    if (group.current) { group.current.rotation.y = still ? 0 : clock.elapsedTime * .8; group.current.scale.setScalar(Math.max(.001, shown)); }
    if (cone.current) (cone.current.material as THREE.MeshBasicMaterial).opacity = .1 * shown;
  });
  return <>
    <group ref={group} position={[0, height + 1.85, 0]}>
      {Array.from({ length: N }, (_, i) => <mesh key={i} position={[Math.cos(i / N * Math.PI * 2) * .55, Math.sin(i * 2.1) * .05, Math.sin(i / N * Math.PI * 2) * .55]}>
        <sphereGeometry args={[.055, 12, 12]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} />
      </mesh>)}
    </group>
    <mesh ref={cone} position={[0, height + 2.6, 0]}>
      <coneGeometry args={[1.25, 4.2, 40, 1, true]} />
      <meshBasicMaterial color={GOLD} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  </>;
}

function Floor({ brand }: { brand: string }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    g.addColorStop(0, new THREE.Color(brand).multiplyScalar(.5).getStyle()); g.addColorStop(.45, 'rgba(30,30,38,.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 2;
    for (let r = 60; r < 256; r += 48) { ctx.beginPath(); ctx.arc(256, 256, r, 0, Math.PI * 2); ctx.stroke(); }
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }, [brand]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <mesh rotation-x={-Math.PI / 2} position={[0, -.001, -.5]}>
    <planeGeometry args={[13, 13]} />
    <meshBasicMaterial map={texture} transparent depthWrite={false} />
  </mesh>;
}

function Scene({ teams, champion, playKey, brand, still, paused, lite, onReady }: StandingsPodiumStageProps) {
  const start = useRef(0);
  const { clock, invalidate, camera, size } = useThree();
  const rig = useRef<THREE.Group>(null);
  const top = teams.slice(0, 3), rest = teams.slice(3, lite ? 11 : 15);
  const ready = useRef(false);
  useEffect(() => { start.current = clock.elapsedTime; invalidate(); }, [playKey, clock, invalidate]);
  useEffect(() => {
    // Narrow hosts pull the camera back so the whole podium fits.
    const aspect = size.width / Math.max(1, size.height);
    camera.position.set(0, 3.1, aspect < 1.1 ? 11.5 : aspect < 1.5 ? 9.6 : 8.6);
    camera.lookAt(0, 1.15, 0);
    invalidate();
  }, [camera, size, invalidate]);
  useFrame(({ clock: c, pointer }) => {
    if (!ready.current) { ready.current = true; onReady?.(); }
    if (rig.current && !still) {
      rig.current.rotation.y = THREE.MathUtils.lerp(rig.current.rotation.y, Math.sin(c.elapsedTime * .18) * .16 + pointer.x * .18, .05);
      rig.current.rotation.x = THREE.MathUtils.lerp(rig.current.rotation.x, -pointer.y * .04, .05);
    }
  });
  return <>
    <ambientLight intensity={.55} />
    <directionalLight position={[3, 7, 6]} intensity={1.7} />
    <pointLight position={[-4, 3, -3]} intensity={18} color={brand} distance={14} />
    <pointLight position={[0, 4.2, 2]} intensity={champion ? 16 : 8} color={GOLD} distance={8} />
    <group ref={rig}>
      <Floor brand={brand} />
      <Field teams={rest} start={start} still={still} />
      {top.map((team, i) => <Step key={`${team.id}-${i}`} team={team} slot={PODIUM[i]} start={start} still={still} champion={champion} />)}
      {champion && top[0] && <Crown height={PODIUM[0].h} start={start} still={still} />}
    </group>
  </>;
}

export default function StandingsPodiumStage(props: StandingsPodiumStageProps) {
  return <div className="adp-stage-canvas">
    <Canvas frameloop={props.paused || props.still ? 'demand' : 'always'} dpr={props.lite ? [1, 1.5] : [1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ fov: 34, near: .1, far: 60, position: [0, 3.1, 8.6] }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}>
      <Scene {...props} />
    </Canvas>
  </div>;
}
