// Fair play check, as a short motion film (React Three Fiber). Four chapters, driven by the page:
//   0 Pick your game: three game cards fly in and fan out; the picked one steps forward.
//   1 Pick your device: the card shrinks onto a phone screen while a PC and a second phone wait dimly behind.
//   2 Scan: a light beam sweeps the phone, a ring turns around it, and six check tiles turn green one by one.
//   3 Clear to play: a green shield with a check rises in front of the phone, a shockwave rolls out and sparks burst.
// The page owns the clock (it also writes the captions), so the scene only reads `chapter` and animates from the
// moment it changes. Decorative: the steps are listed in text beside it. Loaded lazily by FairPlayFilm.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface FairPlayFilmStageProps {
  chapter: number;
  brand: string;
  pass: string;
  still?: boolean;
  lite?: boolean;
  paused?: boolean;
  onReady?: () => void;
}

const ART = ['/fairplay-dota2.jpg', '/fairplay-mlbb.webp', '/fairplay-codm.webp'];
const PICK = 1;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const inOut = (t: number) => { const x = clamp01(t); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const backOut = (t: number) => { const c = 1.6, x = clamp01(t) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function useArt() {
  const textures = useMemo(() => {
    const loader = new THREE.TextureLoader();
    return ART.map(src => { const tex = loader.load(src); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex; });
  }, []);
  useEffect(() => () => textures.forEach(tex => tex.dispose()), [textures]);
  return textures;
}

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

const drawCheck = (ctx: CanvasRenderingContext2D, size: number, width: number) => {
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(size * .27, size * .53); ctx.lineTo(size * .44, size * .69); ctx.lineTo(size * .75, size * .34); ctx.stroke();
};

function Scene({ chapter, brand, pass, still, lite, onReady }: FairPlayFilmStageProps) {
  const { invalidate, size, camera } = useThree();
  const art = useArt();
  const since = useRef(0), seen = useRef(-1), ready = useRef(false);
  const rig = useRef<THREE.Group>(null);
  const cards = useRef<Array<THREE.Mesh | null>>([]);
  const frames = useRef<Array<THREE.Mesh | null>>([]);
  const phone = useRef<THREE.Group>(null), screen = useRef<THREE.Mesh>(null), screenDim = useRef<THREE.Mesh>(null);
  const ghosts = useRef<THREE.Group>(null), pick = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.Mesh>(null), sweep = useRef<THREE.Mesh>(null), ring = useRef<THREE.Mesh>(null);
  const tiles = useRef<Array<THREE.Group | null>>([]);
  const shield = useRef<THREE.Group>(null), wave = useRef<THREE.Mesh>(null), sparks = useRef<THREE.InstancedMesh>(null);

  const passColor = useMemo(() => new THREE.Color(pass), [pass]);
  const greyColor = useMemo(() => new THREE.Color('#3a3a44'), []);
  const phoneGeo = useMemo(() => new RoundedBoxGeometry(1.2, 2.35, .12, 5, .14), []);
  const monitorGeo = useMemo(() => new RoundedBoxGeometry(2.3, 1.45, .1, 4, .06), []);
  const tileGeo = useMemo(() => new RoundedBoxGeometry(.46, .46, .08, 3, .07), []);
  const cardGeo = useMemo(() => new RoundedBoxGeometry(1.64, 2.18, .05, 3, .08), []);
  const shieldGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 1); s.bezierCurveTo(.45, .82, .78, .8, .95, .78); s.bezierCurveTo(.98, .1, .74, -.62, 0, -1.08);
    s.bezierCurveTo(-.74, -.62, -.98, .1, -.95, .78); s.bezierCurveTo(-.78, .8, -.45, .82, 0, 1);
    const geo = new THREE.ExtrudeGeometry(s, { depth: .16, bevelEnabled: true, bevelThickness: .06, bevelSize: .06, bevelSegments: 4, curveSegments: 24 });
    geo.center(); return geo;
  }, []);
  const checkTex = useMemo(() => canvasTexture(256, 256, ctx => drawCheck(ctx, 256, 26)), []);
  const smallCheck = useMemo(() => canvasTexture(128, 128, ctx => drawCheck(ctx, 128, 16)), []);
  const floorTex = useMemo(() => canvasTexture(512, 512, ctx => {
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    g.addColorStop(0, new THREE.Color(brand).multiplyScalar(.45).getStyle()); g.addColorStop(.5, 'rgba(28,28,36,.85)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 2;
    for (let r = 50; r < 256; r += 44) { ctx.beginPath(); ctx.arc(256, 256, r, 0, Math.PI * 2); ctx.stroke(); }
  }), [brand]);
  useEffect(() => () => { [phoneGeo, monitorGeo, tileGeo, cardGeo, shieldGeo].forEach(geo => geo.dispose()); [checkTex, smallCheck, floorTex].forEach(tex => tex.dispose()); }, [phoneGeo, monitorGeo, tileGeo, cardGeo, shieldGeo, checkTex, smallCheck, floorTex]);

  const SPARKS = lite ? 24 : 48;
  const sparkDirs = useMemo(() => Array.from({ length: SPARKS }, (_, i) => {
    const a = (i / SPARKS) * Math.PI * 2 + (i % 3) * .2, up = .4 + ((i * 37) % 10) / 10;
    return new THREE.Vector3(Math.cos(a) * 2.4, up * 1.6, Math.sin(a) * .9);
  }), [SPARKS]);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => { invalidate(); }, [chapter, invalidate]);
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    camera.position.set(0, .55, aspect < .9 ? 10.5 : aspect < 1.3 ? 8.6 : 7.4);
    camera.lookAt(0, .35, 0); invalidate();
  }, [size, camera, invalidate]);

  useFrame(({ clock, pointer }) => {
    if (!ready.current) { ready.current = true; onReady?.(); }
    if (seen.current !== chapter) { seen.current = chapter; since.current = clock.elapsedTime; }
    const t = still ? 3.4 : clock.elapsedTime - since.current;
    const now = clock.elapsedTime;
    const ch = chapter;

    if (rig.current && !still) {
      rig.current.rotation.y = THREE.MathUtils.lerp(rig.current.rotation.y, Math.sin(now * .25) * .1 + pointer.x * .14, .05);
      rig.current.rotation.x = THREE.MathUtils.lerp(rig.current.rotation.x, -pointer.y * .05, .05);
    }

    // ---- 0: game cards
    cards.current.forEach((card, i) => {
      const frame = frames.current[i];
      if (!card || !frame) return;
      const side = i - 1;
      const arrive = backOut((t - i * .12) / .8);
      const choose = inOut((t - 1.7) / .8);
      let x = side * 1.95, y = mix(-3.2, .35, arrive), z = side ? -.35 : 0, ry = -side * .32, s = 1, op = 1;
      if (ch === 0) {
        if (i === PICK) { z = mix(0, .9, choose); s = mix(1, 1.14, choose); }
        else { z = mix(z, -1.2, choose); op = mix(1, .25, choose); x = side * mix(1.95, 2.35, choose); }
        y += still ? 0 : Math.sin(now * 1.3 + i) * .04;
      } else if (ch === 1 && i === PICK) {
        // The picked card flies onto the phone screen, then hands over to it.
        const fly = inOut(t / .8);
        x = 0; y = mix(.35, .45, fly); z = mix(.9, .12, fly); s = mix(1.14, .62, fly); ry = 0; op = 1 - clamp01((t - .7) / .25);
      } else { op = 0; }
      card.position.set(x, y, z); card.rotation.set(0, ry, 0); card.scale.setScalar(Math.max(.001, s));
      frame.position.set(x, y, z - .035); frame.rotation.copy(card.rotation); frame.scale.copy(card.scale);
      (card.material as THREE.MeshBasicMaterial).opacity = op;
      (frame.material as THREE.MeshStandardMaterial).opacity = op;
      card.visible = frame.visible = op > .01;
    });

    // ---- phone
    if (phone.current) {
      const enter = ch === 0 ? 0 : ch === 1 ? backOut((t - .35) / .8) : 1;
      phone.current.visible = enter > .001;
      phone.current.scale.setScalar(Math.max(.001, enter));
      const turn = ch === 1 ? mix(-1.1, 0, ease((t - .35) / 1)) : ch === 3 ? Math.sin(inOut(t / 1.2) * Math.PI) * -.5 : 0;
      phone.current.rotation.y = turn + (still ? 0 : Math.sin(now * .8) * .05);
      phone.current.position.set(ch === 3 ? mix(0, -1.6, inOut((t - .1) / .9)) : 0, .45 + (still ? 0 : Math.sin(now * 1.1) * .05), ch === 3 ? mix(0, -.6, inOut((t - .1) / .9)) : 0);
    }
    if (screenDim.current) (screenDim.current.material as THREE.MeshBasicMaterial).opacity = ch >= 2 ? .45 * ease(t / .5) + (ch === 3 ? .1 : 0) : 0;
    if (pick.current) {
      const m = pick.current.material as THREE.MeshBasicMaterial;
      m.opacity = ch === 1 ? ease((t - 1.9) / .5) * (still ? .9 : .7 + Math.sin(now * 4) * .25) : 0;
      pick.current.scale.setScalar(ch === 1 ? mix(.85, 1, ease((t - 1.9) / .5)) : 1);
    }
    if (ghosts.current) {
      const show = ch === 1 ? ease((t - .1) / .6) * (1 - ease((t - 2.1) / .7)) : 0;
      ghosts.current.visible = show > .01;
      ghosts.current.children.forEach((child, i) => {
        const mesh = child as THREE.Mesh; (mesh.material as THREE.MeshBasicMaterial).opacity = .2 * show;
        mesh.position.x = (i === 0 ? -2.7 : 2.55) * mix(1.15, 1, show);
      });
    }

    // ---- 2: scan
    const scanning = ch === 2;
    if (beam.current && sweep.current) {
      const cycle = (t % 1.5) / 1.5, ping = cycle < .5 ? cycle * 2 : 2 - cycle * 2;
      const y = .45 + mix(1.1, -1.1, inOut(ping));
      const on = scanning ? ease(t / .3) : 0;
      beam.current.position.y = y; sweep.current.position.y = y + (cycle < .5 ? .28 : -.28);
      (beam.current.material as THREE.MeshBasicMaterial).opacity = on;
      (sweep.current.material as THREE.MeshBasicMaterial).opacity = on * .22;
      beam.current.visible = sweep.current.visible = on > .01;
    }
    if (ring.current) {
      const on = scanning ? ease(t / .5) * (1 - ease((t - 3.4) / .4)) : 0;
      ring.current.visible = on > .01; ring.current.rotation.z = now * 1.4; ring.current.rotation.x = Math.PI / 2 + Math.sin(now) * .25;
      ring.current.scale.setScalar(mix(.6, 1, on)); (ring.current.material as THREE.MeshBasicMaterial).opacity = on * .8;
    }
    tiles.current.forEach((tile, i) => {
      if (!tile) return;
      const appear = ch === 2 ? backOut((t - .15 - i * .06) / .5) : ch === 3 ? 1 - ease((t - .2) / .5) : 0;
      const green = ch === 2 ? clamp01((t - .7 - i * .42) / .15) : ch === 3 ? 1 : 0;
      tile.visible = appear > .01; tile.scale.setScalar(Math.max(.001, appear * (1 + Math.sin(clamp01((t - .7 - i * .42) / .3) * Math.PI) * .25 * (ch === 2 ? 1 : 0))));
      const body = tile.children[0] as THREE.Mesh, tick = tile.children[1] as THREE.Mesh;
      (body.material as THREE.MeshStandardMaterial).color.copy(greyColor).lerp(passColor, green);
      (body.material as THREE.MeshStandardMaterial).emissive.copy(passColor).multiplyScalar(green * .35);
      (tick.material as THREE.MeshBasicMaterial).opacity = green;
    });

    // ---- 3: clear to play
    if (shield.current) {
      const rise = ch === 3 ? backOut((t - .35) / .9) : 0;
      shield.current.visible = rise > .001;
      shield.current.scale.setScalar(Math.max(.001, rise));
      shield.current.position.set(ch === 3 ? mix(0, .9, inOut((t - .1) / .9)) : 0, .5 + (still ? 0 : Math.sin(now * 1.6) * .06), .6);
      shield.current.rotation.y = ch === 3 ? mix(Math.PI * 1.5, 0, ease((t - .35) / 1.1)) + (still ? 0 : Math.sin(now * .9) * .12) : 0;
    }
    if (wave.current) {
      const p = ch === 3 ? clamp01((t - .9) / 1.4) : 0;
      wave.current.visible = p > 0 && p < 1;
      wave.current.scale.setScalar(mix(.3, 4.2, ease(p)));
      (wave.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * .7;
    }
    if (sparks.current) {
      const p = ch === 3 && !still ? clamp01((t - .95) / 1.6) : 0;
      sparks.current.visible = p > 0 && p < 1;
      sparkDirs.forEach((dir, i) => {
        const k = ease(p);
        dummy.position.set(.9 + dir.x * k, .5 + dir.y * k - p * p * 1.4, .6 + dir.z * k);
        dummy.scale.setScalar(Math.max(.001, (1 - p) * .055)); dummy.updateMatrix(); sparks.current!.setMatrixAt(i, dummy.matrix);
      });
      sparks.current.instanceMatrix.needsUpdate = true;
    }
  });

  return <>
    <ambientLight intensity={.6} />
    <directionalLight position={[2.5, 5, 6]} intensity={1.6} />
    <pointLight position={[-3, 2, 2]} intensity={14} color={brand} distance={12} />
    <pointLight position={[2, 1.5, 3]} intensity={chapter === 3 ? 18 : 6} color={pass} distance={9} />
    <group ref={rig}>
      <mesh rotation-x={-Math.PI / 2} position={[0, -1.05, -.5]}>
        <planeGeometry args={[14, 14]} />
        <meshBasicMaterial map={floorTex} transparent depthWrite={false} />
      </mesh>

      {art.map((tex, i) => <React.Fragment key={i}>
        <mesh ref={node => { frames.current[i] = node; }} geometry={cardGeo}>
          <meshStandardMaterial color="#26262e" metalness={.5} roughness={.35} transparent />
        </mesh>
        <mesh ref={node => { cards.current[i] = node; }}>
          <planeGeometry args={[1.52, 2.06]} />
          <meshBasicMaterial map={tex} transparent toneMapped={false} />
        </mesh>
      </React.Fragment>)}

      <group ref={ghosts}>
        <mesh geometry={monitorGeo} position={[-2.7, .55, -1]}><meshBasicMaterial color="#9a9aa8" transparent opacity={0} depthWrite={false} /></mesh>
        <mesh geometry={phoneGeo} position={[2.55, .45, -1]} scale={.8}><meshBasicMaterial color="#9a9aa8" transparent opacity={0} depthWrite={false} /></mesh>
      </group>

      <group ref={phone} position={[0, .45, 0]}>
        <mesh geometry={phoneGeo}><meshStandardMaterial color="#141418" metalness={.7} roughness={.3} /></mesh>
        <mesh ref={screen} position={[0, 0, .065]}>
          <planeGeometry args={[1.06, 2.16]} />
          <meshBasicMaterial map={art[PICK]} toneMapped={false} />
        </mesh>
        <mesh ref={screenDim} position={[0, 0, .067]}>
          <planeGeometry args={[1.06, 2.16]} />
          <meshBasicMaterial color="#05070a" transparent opacity={0} />
        </mesh>
        <mesh ref={pick} position={[0, 0, -.02]}>
          <ringGeometry args={[1.5, 1.6, 64]} />
          <meshBasicMaterial color={brand} transparent opacity={0} toneMapped={false} depthWrite={false} />
        </mesh>
        <mesh ref={ring}>
          <torusGeometry args={[1.55, .018, 8, 96]} />
          <meshBasicMaterial color={pass} transparent opacity={0} toneMapped={false} />
        </mesh>
      </group>

      <mesh ref={beam} position={[0, .45, .14]}>
        <planeGeometry args={[1.5, .045]} />
        <meshBasicMaterial color={pass} transparent opacity={0} toneMapped={false} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh ref={sweep} position={[0, .45, .13]}>
        <planeGeometry args={[1.2, .5]} />
        <meshBasicMaterial color={pass} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>

      {Array.from({ length: 6 }, (_, i) => <group key={i} ref={node => { tiles.current[i] = node; }} position={[1.65 + (i % 2) * .6, 1.35 - Math.floor(i / 2) * .62, .1]}>
        <mesh geometry={tileGeo}><meshStandardMaterial color="#3a3a44" metalness={.3} roughness={.4} /></mesh>
        <mesh position={[0, 0, .05]}><planeGeometry args={[.4, .4]} /><meshBasicMaterial map={smallCheck} transparent opacity={0} toneMapped={false} /></mesh>
      </group>)}

      <group ref={shield} position={[0, .5, .6]}>
        <mesh geometry={shieldGeo}><meshStandardMaterial color={pass} metalness={.55} roughness={.28} emissive={pass} emissiveIntensity={.25} /></mesh>
        <mesh position={[0, .02, .17]}><planeGeometry args={[1.5, 1.5]} /><meshBasicMaterial map={checkTex} transparent toneMapped={false} /></mesh>
      </group>
      <mesh ref={wave} rotation-x={-Math.PI / 2} position={[.9, -1.03, .4]}>
        <ringGeometry args={[.9, 1, 72]} />
        <meshBasicMaterial color={pass} transparent opacity={0} toneMapped={false} depthWrite={false} />
      </mesh>
      <instancedMesh ref={sparks} args={[undefined, undefined, SPARKS]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color={pass} toneMapped={false} />
      </instancedMesh>
    </group>
  </>;
}

export default function FairPlayFilmStage(props: FairPlayFilmStageProps) {
  return <div className="adp-stage-canvas">
    <Canvas frameloop={props.paused || props.still ? 'demand' : 'always'} dpr={props.lite ? [1, 1.5] : [1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ fov: 36, near: .1, far: 60, position: [0, .55, 7.4] }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}>
      <Scene {...props} />
    </Canvas>
  </div>;
}
