// Champion moment (React Three Fiber). A timed sequence, about 6 s, then a calm loop:
//   0.0 s  camera pulls in through falling light; beams in the game's colours sweep the stage
//   0.4 s  the gold trophy rises out of the floor on a turning plinth
//   1.0 s  the team's logo medallion drops in spinning, lands above the trophy (shockwave ring on the floor)
//   1.4 s  a laurel of gold leaves grows around the medallion; confetti in team + game colours starts falling
//   2.0 s  fireworks burst behind, then every few seconds; sparks in the team colour keep rising
// With a team picture (photo mode) the picture is the hero instead:
//   0.5 s  a gold-framed board swings up from the floor, the picture developing from the bottom up
//   1.0 s  the trophy rises beside it (in front of it on phones); the logo medallion lands on the frame's corner as a seal
//   2.2 s  a light sweep crosses the picture, then again every few seconds; the board floats and leans toward the pointer
// Loaded lazily by ChampionCelebration. `still` (reduced motion) renders the finished pose once.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export interface ChampionStageProps {
  logo?: string;
  monogram: string;
  color: string;
  primary: string;
  secondary: string;
  playKey: number;
  still?: boolean;
  lite?: boolean;
  /** Portrait screens with more under the scene (a team picture): pull the camera back to leave room. */
  roomy?: boolean;
  /** The team picture. When given it hangs in the scene as a gold-framed board, with the trophy beside it. */
  photo?: string;
  onReady?: () => void;
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const backOut = (t: number) => { const c = 1.7, x = Math.min(1, Math.max(0, t)) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const window01 = (t: number, start: number, length: number) => Math.min(1, Math.max(0, (t - start) / length));

/** The medallion face: the logo filling a disc inside a gold rim, or the college code when there is no logo. */
function useCrestTexture(logo: string | undefined, monogram: string, color: string) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
  useEffect(() => {
    let live = true;
    const canvas = texture.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const c = 512;
    const paint = (image?: HTMLImageElement) => {
      if (!live) return;
      ctx.clearRect(0, 0, 1024, 1024);
      const bg = ctx.createRadialGradient(c * .75, c * .7, 30, c, c, c);
      bg.addColorStop(0, '#2b2b33'); bg.addColorStop(1, '#0d0d11');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 1024);
      const glow = ctx.createRadialGradient(c, c, c * .2, c, c, c);
      glow.addColorStop(0, `${color}55`); glow.addColorStop(1, `${color}00`);
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 1024, 1024);
      if (image) {
        const scale = Math.min(820 / image.width, 820 / image.height);
        const w = image.width * scale, h = image.height * scale;
        ctx.save(); ctx.beginPath(); ctx.arc(c, c, c * .9, 0, Math.PI * 2); ctx.clip();
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, c - w / 2, c - h / 2, w, h);
        ctx.restore();
      } else {
        ctx.fillStyle = '#f7f3e8';
        ctx.font = `900 ${monogram.length > 3 ? 230 : 300}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(monogram, c, c + 16);
      }
      const rim = ctx.createLinearGradient(0, 0, 1024, 1024);
      rim.addColorStop(0, '#fff1b8'); rim.addColorStop(.5, '#c89b2c'); rim.addColorStop(1, '#ffe08a');
      ctx.strokeStyle = rim; ctx.lineWidth = 34;
      ctx.beginPath(); ctx.arc(c, c, c * .95, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(c, c, c * .875, 0, Math.PI * 2); ctx.stroke();
      texture.needsUpdate = true;
    };
    if (!logo) paint();
    else { const image = new Image(); image.onload = () => paint(image); image.onerror = () => paint(); image.src = logo; }
    return () => { live = false; };
  }, [texture, logo, monogram, color]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** A soft round dot for the particles, so they read as light rather than squares. */
function useDotTexture() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

const gold = { color: '#e9b949', metalness: 1, roughness: .22, emissive: '#3a2400', emissiveIntensity: .35 } as const;

/** The team picture as a texture, plus how to crop it to the 16:9 board (cover fit). */
function usePhotoTexture(photo?: string) {
  const [state, setState] = useState<{ texture: THREE.Texture; scale: THREE.Vector2; offset: THREE.Vector2 } | null>(null);
  useEffect(() => {
    if (!photo) { setState(null); return; }
    let live = true;
    let made: THREE.Texture | null = null;
    new THREE.TextureLoader().load(photo, texture => {
      if (!live) { texture.dispose(); return; }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      made = texture;
      const image = texture.image as { width: number; height: number };
      const aspect = image.width / image.height, board = 16 / 9;
      const scale = aspect > board ? new THREE.Vector2(board / aspect, 1) : new THREE.Vector2(1, aspect / board);
      setState({ texture, scale, offset: new THREE.Vector2((1 - scale.x) / 2, (1 - scale.y) * .6) });
    });
    return () => { live = false; made?.dispose(); };
  }, [photo]);
  return state;
}

const PHOTO_VERTEX = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// The picture develops from the bottom up out of a dark print in the team colour, a light band sweeps across it,
// and the edges fall off a little so it sits in the frame like a print under stage light.
const PHOTO_FRAGMENT = /* glsl */`
uniform sampler2D map;
uniform vec2 crop;
uniform vec2 shift;
uniform float reveal;
uniform float shine;
uniform vec3 tint;
varying vec2 vUv;
void main() {
  vec3 color = texture2D(map, vUv * crop + shift).rgb;
  float edge = reveal * 1.3 - .15;
  float hidden = smoothstep(edge - .15, edge + .15, vUv.y);
  float grey = dot(color, vec3(.299, .587, .114));
  color = mix(color, tint * grey * .35, hidden);
  float band = exp(-pow((vUv.x + vUv.y * .45 - shine) * 7.0, 2.0));
  color += band * .28 * (1.0 - hidden);
  vec2 d = vUv - .5;
  color *= 1.15 - dot(d, d) * .45;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

function PhotoBoard({ photo, color, width, start }: { photo: NonNullable<ReturnType<typeof usePhotoTexture>>; color: string; width: number; start: React.MutableRefObject<number> }) {
  const group = useRef<THREE.Group>(null);
  const height = width * 9 / 16;
  const uniforms = useMemo(() => ({
    map: { value: photo.texture }, crop: { value: photo.scale }, shift: { value: photo.offset },
    reveal: { value: 0 }, shine: { value: -1 }, tint: { value: new THREE.Color(color) },
  }), [photo, color]);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const haloMap = useHaloTexture();
  useFrame(({ clock, pointer }) => {
    const g = group.current; if (!g) return;
    const t = clock.elapsedTime - start.current;
    const swing = window01(t, .45, 1.2);
    // Swings up from lying on the floor, overshoots a touch, then floats and leans toward the pointer.
    g.rotation.x = (1 - backOut(swing)) * -1.35 + (swing >= 1 ? THREE.MathUtils.lerp(g.rotation.x, pointer.y * .06, .05) : 0);
    g.rotation.y = swing >= 1 ? THREE.MathUtils.lerp(g.rotation.y, pointer.x * .12, .05) : 0;
    g.position.y = (1 - ease(swing)) * -2.2 + (swing >= 1 ? Math.sin(t * 1.1) * .05 : 0);
    g.scale.setScalar(.75 + ease(swing) * .25);
    uniforms.reveal.value = ease(window01(t, .8, 1.4));
    // A sweep at 2.2 s, then every 5 s.
    const local = t < 2.2 ? -1 : (t - 2.2) % 5;
    uniforms.shine.value = local < 0 || local > 1.1 ? -1 : -.5 + (local / 1.1) * 2.6;
    if (halo.current) halo.current.opacity = ease(window01(t, 1, 1)) * .32;
  });
  const frame = { w: width + .34, h: height + .34 };
  return <group ref={group}>
    {/* Soft light behind the board in the team colour. */}
    <mesh position={[0, 0, -.25]} scale={[frame.w * 1.35, frame.h * 1.55, 1]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial ref={halo} color={color} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} alphaMap={haloMap} />
    </mesh>
    <mesh position={[0, 0, -.08]}><boxGeometry args={[frame.w, frame.h, .14]} /><meshStandardMaterial {...gold} /></mesh>
    <mesh position={[0, 0, -.005]}><planeGeometry args={[width + .08, height + .08]} /><meshStandardMaterial color="#0b0b0f" roughness={.6} /></mesh>
    <mesh position={[0, 0, .01]}>
      <planeGeometry args={[width, height]} />
      <shaderMaterial vertexShader={PHOTO_VERTEX} fragmentShader={PHOTO_FRAGMENT} uniforms={uniforms} toneMapped={false} />
    </mesh>
    {/* A gold name plate under the picture. */}
    <mesh position={[0, -frame.h / 2 - .02, .05]}><boxGeometry args={[Math.min(2.4, width * .32), .2, .1]} /><meshStandardMaterial {...gold} /></mesh>
  </group>;
}

/** A radial fade used as the halo's alpha. */
function useHaloTexture() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#fff'); g.addColorStop(.55, '#888'); g.addColorStop(1, '#000');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function Trophy({ start }: { start: React.MutableRefObject<number> }) {
  const group = useRef<THREE.Group>(null);
  const cup = useMemo(() => {
    // Half profile of a cup, turned around the Y axis.
    const points = [
      [0, 0], [.55, 0], [.6, .06], [.32, .14], [.16, .3], [.12, .62], [.18, .74], [.5, .9], [.72, 1.25], [.82, 1.7], [.86, 1.9], [.8, 1.92], [.74, 1.72], [.64, 1.3], [.0, 1.18],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(points, 64);
  }, []);
  useEffect(() => () => cup.dispose(), [cup]);
  useFrame(({ clock }) => {
    const g = group.current; if (!g) return;
    const t = clock.elapsedTime - start.current;
    const rise = ease(window01(t, .4, 1.1));
    g.position.y = -3.2 + rise * 1.45;
    g.rotation.y = t * .35;
    g.scale.setScalar(.6 + rise * .4);
  });
  return <group ref={group} position={[0, -3.2, 0]}>
    <mesh geometry={cup} castShadow><meshStandardMaterial {...gold} side={THREE.DoubleSide} /></mesh>
    {[-1, 1].map(side => <mesh key={side} position={[side * .86, 1.42, 0]} rotation={[0, 0, side * .25]}>
      <torusGeometry args={[.26, .045, 12, 32, Math.PI * 1.15]} /><meshStandardMaterial {...gold} />
    </mesh>)}
    <mesh position={[0, -.18, 0]}><cylinderGeometry args={[.62, .72, .36, 48]} /><meshStandardMaterial color="#17171c" metalness={.6} roughness={.35} /></mesh>
    <mesh position={[0, -.42, 0]}><cylinderGeometry args={[.8, .86, .16, 48]} /><meshStandardMaterial {...gold} /></mesh>
  </group>;
}

function Medallion({ texture, color, start }: { texture: THREE.Texture; color: string; start: React.MutableRefObject<number> }) {
  const group = useRef<THREE.Group>(null);
  const laurel = useRef<THREE.InstancedMesh>(null);
  const LEAVES = 30;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock, pointer }) => {
    const g = group.current; if (!g) return;
    const t = clock.elapsedTime - start.current;
    const drop = window01(t, 1, .75);
    g.position.y = THREE.MathUtils.lerp(5.2, 1.8, backOut(drop)) + (drop >= 1 ? Math.sin(t * 1.4) * .06 : 0);
    // Two full spins on the way down, then it settles facing the camera and follows the pointer a little.
    const spin = (1 - ease(drop)) * Math.PI * 4;
    g.rotation.y = spin + (drop >= 1 ? THREE.MathUtils.lerp(g.rotation.y, pointer.x * .35, .06) : 0);
    g.rotation.x = drop >= 1 ? THREE.MathUtils.lerp(g.rotation.x, -pointer.y * .2, .06) : 0;
    const leaves = laurel.current; if (!leaves) return;
    const grow = window01(t, 1.4, 1.1);
    for (let i = 0; i < LEAVES; i++) {
      const half = i < LEAVES / 2 ? -1 : 1;
      const k = (i % (LEAVES / 2)) / (LEAVES / 2 - 1);
      // Two branches from the bottom up each side, leaving the top open like a laurel wreath.
      const angle = -Math.PI / 2 + half * (.25 + k * 2.45);
      const shown = ease((grow * (LEAVES / 2 + 3) - k * (LEAVES / 2)) / 3);
      dummy.position.set(Math.cos(angle) * 1.62, Math.sin(angle) * 1.62, -.05);
      dummy.rotation.set(0, 0, angle + half * .9);
      dummy.scale.set(.11 * shown, .3 * shown, .05 * shown);
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
    }
    leaves.instanceMatrix.needsUpdate = true;
  });
  return <group ref={group} position={[0, 4.5, 0]}>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[1.3, 1.3, .18, 96]} />
      <meshStandardMaterial color="#d9a93a" metalness={1} roughness={.25} />
    </mesh>
    {/* Faces are their own discs: a circle's UVs keep the logo upright, a cylinder cap's turn it. */}
    <mesh position={[0, 0, .092]}><circleGeometry args={[1.3, 96]} /><meshStandardMaterial map={texture} metalness={.25} roughness={.45} /></mesh>
    <mesh position={[0, 0, -.092]} rotation={[0, Math.PI, 0]}><circleGeometry args={[1.3, 96]} /><meshStandardMaterial map={texture} metalness={.25} roughness={.45} /></mesh>
    <mesh position={[0, 0, -.02]}><torusGeometry args={[1.36, .06, 16, 96]} /><meshStandardMaterial {...gold} /></mesh>
    <instancedMesh ref={laurel} args={[undefined, undefined, LEAVES]}>
      <sphereGeometry args={[1, 12, 8]} /><meshStandardMaterial {...gold} />
    </instancedMesh>
    <pointLight color={color} intensity={6} distance={6} position={[0, 0, 1.4]} />
  </group>;
}

/** Light beams that sweep from the floor in the game's colours. */
function Beams({ primary, secondary, start }: { primary: string; secondary: string; start: React.MutableRefObject<number> }) {
  const group = useRef<THREE.Group>(null);
  const beams = useMemo(() => Array.from({ length: 6 }, (_, i) => ({ x: (i - 2.5) * 1.9, color: i % 2 ? secondary : primary, phase: i * 1.3 })), [primary, secondary]);
  useFrame(({ clock }) => {
    const g = group.current; if (!g) return;
    const t = clock.elapsedTime - start.current;
    const on = ease(window01(t, 0, 1.2));
    g.children.forEach((beam, i) => {
      const b = beams[i];
      beam.rotation.z = Math.sin(t * .6 + b.phase) * .35 + (b.x < 0 ? -.12 : .12);
      ((beam as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = on * (.1 + Math.sin(t * 1.3 + b.phase) * .04);
    });
  });
  return <group ref={group} position={[0, -2.4, -3]}>
    {beams.map(b => <mesh key={b.x} position={[b.x, 0, 0]}>
      <coneGeometry args={[1.1, 11, 32, 1, true]} />
      <meshBasicMaterial color={b.color} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>)}
  </group>;
}

/** Paper confetti: thin quads tumbling down in team, game and gold colours. */
function Confetti({ colors, count, start }: { colors: string[]; count: number; start: React.MutableRefObject<number> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => ({
    x: (Math.random() - .5) * 13, z: (Math.random() - .5) * 6 - .5, y0: 6 + Math.random() * 9,
    speed: .9 + Math.random() * 1.1, spin: (Math.random() - .5) * 8, sway: Math.random() * Math.PI * 2, color: colors[i % colors.length],
  })), [count, colors]);
  useEffect(() => {
    const m = mesh.current; if (!m) return;
    const c = new THREE.Color();
    pieces.forEach((p, i) => m.setColorAt(i, c.set(p.color)));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [pieces]);
  useFrame(({ clock }) => {
    const m = mesh.current; if (!m) return;
    const t = clock.elapsedTime - start.current - 1.4;
    pieces.forEach((p, i) => {
      if (t < 0) { dummy.scale.setScalar(0); }
      else {
        const fall = (p.y0 + 4 - ((t * p.speed) % (p.y0 + 4)));
        dummy.position.set(p.x + Math.sin(t * 1.5 + p.sway) * .4, fall - 4, p.z);
        dummy.rotation.set(t * p.spin, t * p.spin * .7, p.sway);
        dummy.scale.set(.09, .16, .01);
      }
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
    <planeGeometry args={[1, 1]} /><meshStandardMaterial side={THREE.DoubleSide} metalness={.4} roughness={.5} />
  </instancedMesh>;
}

/** Fireworks: bursts of glowing dots that fly out, droop and fade, then go again from a new spot. */
function Fireworks({ colors, dot, bursts, start }: { colors: string[]; dot: THREE.Texture; bursts: number; start: React.MutableRefObject<number> }) {
  const PER = 90;
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bursts * PER * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bursts * PER * 3), 3));
    return g;
  }, [bursts]);
  const state = useMemo(() => Array.from({ length: bursts }, (_, b) => ({
    at: 2 + b * 1.1, origin: new THREE.Vector3(), color: new THREE.Color(colors[b % colors.length]),
    dirs: Array.from({ length: PER }, () => new THREE.Vector3().randomDirection().multiplyScalar(.7 + Math.random() * .5)),
  })), [bursts, colors]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useRef<THREE.PointsMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime - start.current;
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const col = geometry.attributes.color as THREE.BufferAttribute;
    state.forEach((burst, b) => {
      const cycle = bursts * 1.1 + 1.2;
      const local = t < burst.at ? -1 : (t - burst.at) % cycle;
      if (local >= 0 && local < .05) burst.origin.set((Math.random() - .5) * 9, 1.5 + Math.random() * 3, -4 - Math.random() * 2);
      const life = local < 0 ? 1 : local / 1.8;
      const fade = life >= 1 ? 0 : Math.pow(1 - life, 1.4);
      burst.dirs.forEach((d, i) => {
        const k = b * PER + i;
        const r = ease(Math.min(1, life * 1.6)) * 2.6;
        pos.setXYZ(k, burst.origin.x + d.x * r, burst.origin.y + d.y * r - life * life * 1.4, burst.origin.z + d.z * r);
        col.setXYZ(k, burst.color.r * fade, burst.color.g * fade, burst.color.b * fade);
      });
    });
    pos.needsUpdate = true; col.needsUpdate = true;
  });
  return <points geometry={geometry}>
    <pointsMaterial ref={material} size={.16} map={dot} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} />
  </points>;
}

/** Sparks in the team colour rising from the floor around the trophy. */
function Sparks({ color, dot, count, start }: { color: string; dot: THREE.Texture; count: number; start: React.MutableRefObject<number> }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    return g;
  }, [count]);
  const seeds = useMemo(() => Array.from({ length: count }, () => ({ a: Math.random() * Math.PI * 2, r: .8 + Math.random() * 2.6, s: .4 + Math.random() * .9, o: Math.random() * 6 })), [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useRef<THREE.PointsMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime - start.current;
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    seeds.forEach((p, i) => {
      const y = ((t * p.s + p.o) % 6) - 2.4;
      pos.setXYZ(i, Math.cos(p.a + t * .2) * p.r, y, Math.sin(p.a + t * .2) * p.r * .6);
    });
    pos.needsUpdate = true;
    if (material.current) material.current.opacity = ease(window01(t, .6, 1)) * .9;
  });
  return <points geometry={geometry}>
    <pointsMaterial ref={material} color={color} size={.09} map={dot} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
  </points>;
}

/** A ring on the floor that blasts outward when the medallion lands. */
function Shockwave({ color, start }: { color: string; start: React.MutableRefObject<number> }) {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = mesh.current; if (!m) return;
    const k = window01(clock.elapsedTime - start.current, 1.7, 1.1);
    m.scale.setScalar(.2 + ease(k) * 7);
    (m.material as THREE.MeshBasicMaterial).opacity = k > 0 && k < 1 ? (1 - k) * .8 : 0;
  });
  return <mesh ref={mesh} position={[0, -2.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
    <ringGeometry args={[.9, 1, 96]} />
    <meshBasicMaterial color={color} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
  </mesh>;
}

function Floor({ color }: { color: string }) {
  return <group position={[0, -2.2, 0]}>
    <mesh rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[9, 64]} /><meshStandardMaterial color="#0b0b0f" metalness={.7} roughness={.35} transparent opacity={.85} /></mesh>
    {[2.2, 3.4, 4.8].map((r, i) => <mesh key={r} rotation={[-Math.PI / 2, 0, 0]} position={[0, .01, 0]}>
      <ringGeometry args={[r, r + .02, 128]} /><meshBasicMaterial color={i === 0 ? color : '#c89b2c'} transparent opacity={.35 - i * .08} />
    </mesh>)}
  </group>;
}

function Rig({ start, still, roomy, photo }: { start: React.MutableRefObject<number>; still?: boolean; roomy?: boolean; photo?: boolean }) {
  const { camera, size } = useThree();
  useFrame(({ clock, pointer }) => {
    const t = still ? 10 : clock.elapsedTime - start.current;
    const pull = ease(window01(t, 0, 2.6));
    // Phones are narrow: back the camera off so the trophy and medallion still fit.
    // Portrait also aims lower, which lifts the trophy into the top half, clear of the name underneath.
    const portrait = size.width < size.height;
    // Photo mode frames the board in the upper part of the screen and leaves the lower part for the name.
    const far = photo ? (portrait ? 18 : 11.5) : portrait ? (roomy ? 21 : 15.5) : 11.5;
    camera.position.set(pointer.x * .5, THREE.MathUtils.lerp(2.4, .5, pull) + pointer.y * .3, THREE.MathUtils.lerp(far + 6, far, pull));
    camera.lookAt(0, photo ? .6 : portrait ? (roomy ? -3.4 : -1.3) : .1, 0);
  });
  return null;
}

function Scene(props: ChampionStageProps) {
  const start = useRef(0);
  const { clock, invalidate } = useThree();
  const crest = useCrestTexture(props.logo, props.monogram, props.color);
  const dot = useDotTexture();
  const photo = usePhotoTexture(props.photo);
  const portrait = useThree(state => state.size.width < state.size.height);
  // Photo mode layout. Landscape: board in the middle, trophy to its right, logo seal on its top-left corner.
  // Portrait: a narrower, higher board with the trophy under it.
  const board = portrait ? { width: 4.8, y: 3.5 } : { width: 7, y: 1.75 };
  const boardH = board.width * 9 / 16;
  const seal = portrait ? .42 : .5;
  const colors = useMemo(() => [props.color, props.primary, props.secondary, '#f5d77a', '#ffffff'], [props.color, props.primary, props.secondary]);
  // Replays start the sequence from zero. A still scene is drawn at its finished pose.
  useEffect(() => { start.current = props.still ? clock.elapsedTime - 10 : clock.elapsedTime; invalidate(); }, [props.playKey, props.still, clock, invalidate]);
  useEffect(() => { const id = requestAnimationFrame(() => props.onReady?.()); return () => cancelAnimationFrame(id); }, []);
  return <>
    <Rig start={start} still={props.still} roomy={props.roomy} photo={!!photo} />
    <ambientLight intensity={.35} />
    <spotLight position={[0, 9, 4]} angle={.5} penumbra={.6} intensity={140} color="#fff3d6" />
    <directionalLight position={[-4, 3, 5]} intensity={1.6} color={props.primary} />
    <directionalLight position={[5, 2, 3]} intensity={1.2} color={props.secondary} />
    <pointLight position={[0, -1, 3]} intensity={8} color={props.color} distance={8} />
    <Beams primary={props.primary} secondary={props.secondary} start={start} />
    <Floor color={props.color} />
    <Shockwave color={props.color} start={start} />
    {photo ? <>
      <group position={[0, board.y, -1.2]}><PhotoBoard photo={photo} color={props.color} width={board.width} start={start} /></group>
      <group position={portrait ? [0, 1.1, .6] : [4.9, .25, .9]} scale={portrait ? .75 : .95}><Trophy start={start} /></group>
      <group position={[-board.width / 2 + .15, board.y + boardH / 2 - .1 - 1.8 * seal, -.7]} scale={seal}><Medallion texture={crest} color={props.color} start={start} /></group>
    </> : <>
      <Trophy start={start} />
      <Medallion texture={crest} color={props.color} start={start} />
    </>}
    <Sparks color={props.color} dot={dot} count={props.lite ? 70 : 160} start={start} />
    {!props.still && <Confetti colors={colors} count={props.lite ? 140 : 320} start={start} />}
    {!props.still && <Fireworks colors={colors} dot={dot} bursts={props.lite ? 3 : 5} start={start} />}
  </>;
}

export default function ChampionStage(props: ChampionStageProps) {
  return <Canvas dpr={props.lite ? [1, 1.5] : [1, 2]} frameloop={props.still ? 'demand' : 'always'}
    gl={{ antialias: !props.lite, alpha: true, powerPreference: 'high-performance' }}
    camera={{ fov: 40, position: [0, 2.4, 16], near: .1, far: 60 }}>
    <Scene {...props} />
  </Canvas>;
}
