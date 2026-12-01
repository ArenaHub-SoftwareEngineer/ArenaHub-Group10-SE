// The bracket half of Bracket Studio's 3D preview (StudioPreviewStage). Built to read like a real bracket:
//   - each match is a card with two team rows; the team that wins lights its row
//   - round names float over each column (Quarterfinal, Semifinal, Final) and "Champion" over the trophy
//   - connectors are glowing rails; the winner's rail lights up as a comet with a trail runs the path
//   - when the comet reaches the trophy: a shockwave ring, a burst of sparks and a light beam
// The board is tilted a little for depth, floats over a reflective floor, and leans toward the pointer.
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const backOut = (t: number) => { const c = 1.7, x = clamp01(t) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const GOLD = '#f5c451';
const BUILD = 1.8;   // seconds for the board to assemble
const STEP = .6;     // seconds for the comet to cross one round
const CYCLE = 5.2;   // seconds per winner run
function rng(seed: number) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

interface Card { x: number; y: number; round: number; index: number }
interface Rail { from: Card; mesh: 'h1' | 'v' | 'h2'; x: number; y: number; w: number; h: number }

function layout(teams: number) {
  const leaves = Math.min(16, Math.max(4, 2 ** Math.ceil(Math.log2(Math.max(2, teams)))));
  const rounds = Math.log2(leaves);
  const width = 7.4, height = leaves >= 16 ? 5 : 4;
  const cardW = 1.15, cardH = Math.min(.5, (height / (leaves / 2)) * .72);
  const cards: Card[] = [];
  for (let r = 0; r < rounds; r++) {
    const count = leaves / 2 ** (r + 1);
    for (let i = 0; i < count; i++) cards.push({ x: -width / 2 + (r / rounds) * width, y: height / 2 - ((i + .5) / count) * height, round: r, index: i });
  }
  const trophy = new THREE.Vector3(width / 2 + .35, 0, 0);
  const next = (c: Card) => cards.find(n => n.round === c.round + 1 && n.index === Math.floor(c.index / 2));
  // Elbow rails: out of the card, down/up to the next card's row, into the next card (or the trophy).
  const rails: Rail[] = [];
  for (const c of cards) {
    const n = next(c);
    const toX = n ? n.x - cardW / 2 : trophy.x - .45, toY = n ? n.y : 0;
    const fromX = c.x + cardW / 2, midX = (fromX + toX) / 2;
    rails.push({ from: c, mesh: 'h1', x: (fromX + midX) / 2, y: c.y, w: midX - fromX, h: .035 });
    rails.push({ from: c, mesh: 'v', x: midX, y: (c.y + toY) / 2, w: .035, h: Math.abs(c.y - toY) + .035 });
    rails.push({ from: c, mesh: 'h2', x: (midX + toX) / 2, y: toY, w: toX - midX, h: .035 });
  }
  const names = ['Final', 'Semifinal', 'Quarterfinal', 'Round of 16'];
  const labels = Array.from({ length: rounds }, (_, r) => ({ text: names[rounds - 1 - r] ?? `Round ${r + 1}`, x: -width / 2 + (r / rounds) * width, y: height / 2 + .55 }));
  // 16-team brackets are taller; shrink the board so the round names stay in frame.
  return { cards, rails, rounds, trophy, cardW, cardH, labels, next, height, fit: leaves >= 16 ? .84 : 1 };
}

/** A text label as a texture, for round names over the columns. */
function useLabel(text: string, color: string) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '800 54px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text.toUpperCase(), 256, 50);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [text, color]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function Label({ text, x, y, color, scale = 1 }: { text: string; x: number; y: number; color: string; scale?: number }) {
  const map = useLabel(text, color);
  return <mesh position={[x, y, .05]} scale={[1.9 * scale, .36 * scale, 1]}>
    <planeGeometry args={[1, 1]} />
    <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
  </mesh>;
}

function Dot() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

export function BracketScene({ teams, primary, secondary, still, lite, start }: {
  teams: number; primary: string; secondary: string; still?: boolean; lite?: boolean; start: React.MutableRefObject<number>;
}) {
  const L = useMemo(() => layout(teams), [teams]);
  const dot = Dot();
  const board = useRef<THREE.Group>(null);
  const cardRefs = useRef<(THREE.Group | null)[]>([]);
  const rowRefs = useRef<(THREE.Mesh | null)[]>([]);       // two per card: top row, bottom row
  const railRefs = useRef<(THREE.Mesh | null)[]>([]);
  const comet = useRef<THREE.Group>(null);
  const trail = useRef<THREE.Points>(null);
  const trophy = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.Mesh>(null);
  const sparks = useRef<THREE.Points>(null);
  const C = useMemo(() => ({
    card: new THREE.Color('#1b1b22'), row: new THREE.Color('#34343f'), lit: new THREE.Color(primary),
    won: new THREE.Color(secondary).lerp(new THREE.Color('#ffffff'), .15), rail: new THREE.Color('#3b3b47'),
  }), [primary, secondary]);

  // Every cycle a new team runs to the title. Path = one card per round + which row (top/bottom) it holds there.
  const path = useRef<{ card: Card; row: number }[]>([]);
  const others = useRef(new Map<Card, number>()); // winners of matches off the path, shown dimmer
  const cycle = useRef(-1);
  const pick = (seed: number) => {
    const random = rng(seed * 131 + 17);
    const leafCount = L.cards.filter(c => c.round === 0).length;
    let index = Math.floor(random() * leafCount), row = random() < .5 ? 0 : 1;
    const chosen: { card: Card; row: number }[] = [];
    for (let r = 0; r < L.rounds; r++) {
      const card = L.cards.find(c => c.round === r && c.index === index)!;
      chosen.push({ card, row });
      row = index % 2; index = Math.floor(index / 2);
    }
    path.current = chosen;
    others.current = new Map(L.cards.filter(c => !chosen.some(p => p.card === c)).map(c => [c, random() < .5 ? 0 : 1]));
  };

  // The comet's trail: the last positions it passed, fading out.
  const TRAIL = lite ? 14 : 28;
  const trailGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    return g;
  }, [TRAIL]);
  const history = useRef<THREE.Vector3[]>([]);
  // Sparks that burst from the trophy when the comet arrives.
  const SPARKS = lite ? 60 : 140;
  const sparkGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    return g;
  }, [SPARKS]);
  const sparkDirs = useMemo(() => Array.from({ length: SPARKS }, () => new THREE.Vector3().randomDirection().multiplyScalar(.6 + Math.random() * .9)), [SPARKS]);
  // Dust drifting through the scene.
  const DUST = lite ? 40 : 90;
  const dust = useMemo(() => {
    const random = rng(7);
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) { p[i * 3] = (random() - .5) * 12; p[i * 3 + 1] = (random() - .5) * 7; p[i * 3 + 2] = -1.5 - random() * 3; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    return g;
  }, [DUST]);
  useEffect(() => () => { trailGeo.dispose(); sparkGeo.dispose(); dust.dispose(); }, [trailGeo, sparkGeo, dust]);
  const dustRef = useRef<THREE.Points>(null);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  useFrame(({ clock, pointer }) => {
    const t = still ? 30 : clock.elapsedTime - start.current;
    const loop = Math.max(0, t - BUILD);
    const n = Math.floor(loop / CYCLE);
    if (n !== cycle.current) { cycle.current = n; pick(n + L.cards.length); history.current = []; }
    const local = still ? L.rounds * STEP + .5 : loop - n * CYCLE;
    const reach = t < BUILD ? -1 : local / STEP; // rounds the comet has passed
    const arrived = reach >= L.rounds;

    // Board: tilted for depth, leans toward the pointer, breathes a little.
    const b = board.current;
    if (b) {
      b.rotation.y = THREE.MathUtils.lerp(b.rotation.y, -.22 + pointer.x * .12, still ? 1 : .05);
      b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, -.06 - pointer.y * .06, still ? 1 : .05);
      b.position.y = still ? 0 : Math.sin(t * .6) * .05;
    }

    // Cards pop in column by column; rows light for the winner.
    L.cards.forEach((card, i) => {
      const g = cardRefs.current[i];
      if (g) { const s = backOut((t - card.round * .3 - card.index * .03) / .55); g.scale.setScalar(Math.max(0, s)); }
      const onPath = path.current.findIndex(p => p.card === card);
      const decided = onPath >= 0 ? reach >= onPath + 1 : t > BUILD && card.round < Math.floor(Math.max(0, reach));
      const winnerRow = onPath >= 0 ? path.current[onPath].row : others.current.get(card) ?? 0;
      for (let row = 0; row < 2; row++) {
        const mesh = rowRefs.current[i * 2 + row]; if (!mesh) continue;
        const m = mesh.material as THREE.MeshStandardMaterial;
        const isWin = decided && row === winnerRow;
        if (isWin && onPath >= 0) { m.color.copy(C.lit); m.emissive.copy(C.lit); m.emissiveIntensity = .9; }
        else if (isWin) { m.color.copy(C.won); m.emissive.copy(C.won); m.emissiveIntensity = .18; }
        else { m.color.copy(C.row); m.emissive.set('#000'); m.emissiveIntensity = 0; }
        mesh.scale.x = isWin && onPath >= 0 ? 1.03 : 1;
      }
      if (g) g.position.z = onPath >= 0 && reach >= onPath ? .12 : 0;
    });

    // Rails draw in after their card, and light up behind the comet.
    L.rails.forEach((rail, i) => {
      const mesh = railRefs.current[i]; if (!mesh) return;
      const order = rail.mesh === 'h1' ? 0 : rail.mesh === 'v' ? 1 : 2;
      const grow = ease((t - .45 - rail.from.round * .3 - order * .08) / .35);
      mesh.scale.set(rail.mesh === 'v' ? 1 : grow, rail.mesh === 'v' ? grow : 1, 1);
      const m = mesh.material as THREE.MeshBasicMaterial;
      const onPath = path.current.findIndex(p => p.card === rail.from);
      const lit = onPath >= 0 && reach >= onPath + (order + 1) / 3;
      m.color.copy(lit ? C.lit : C.rail);
      m.opacity = lit ? 1 : .8;
    });

    // Comet: card centre to card centre, then into the trophy, along the elbows.
    const c = comet.current;
    if (c) {
      const stops: THREE.Vector3[] = [];
      path.current.forEach(({ card }) => {
        const nx = L.next(card);
        const toX = nx ? nx.x - L.cardW / 2 : L.trophy.x - .45, toY = nx ? nx.y : 0;
        const fromX = card.x + L.cardW / 2, midX = (fromX + toX) / 2;
        stops.push(new THREE.Vector3(fromX, card.y, .2), new THREE.Vector3(midX, card.y, .2), new THREE.Vector3(midX, toY, .2), new THREE.Vector3(toX, toY, .2));
      });
      const k = clamp01(reach / L.rounds) * (stops.length - 1);
      const a = stops[Math.floor(k)], z = stops[Math.min(stops.length - 1, Math.floor(k) + 1)];
      if (a && z) c.position.lerpVectors(a, z, k - Math.floor(k));
      c.visible = reach >= 0 && !arrived;
      if (c.visible) { history.current.unshift(c.position.clone()); if (history.current.length > TRAIL) history.current.length = TRAIL; }
      else if (history.current.length) history.current.pop();
    }
    const pos = trailGeo.attributes.position as THREE.BufferAttribute, col = trailGeo.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL; i++) {
      const p = history.current[i] ?? history.current[history.current.length - 1] ?? tmp.set(0, -99, 0);
      pos.setXYZ(i, p.x, p.y, p.z);
      tmpColor.copy(C.lit).multiplyScalar(history.current[i] ? 1 - i / TRAIL : 0);
      col.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true;

    // Trophy rises after the build; on arrival it jumps, a ring blasts out, sparks burst and a beam lights.
    const since = arrived ? (local - L.rounds * STEP) : -1;
    const tr = trophy.current;
    if (tr) {
      const rise = ease((t - BUILD + .5) / .8);
      tr.scale.setScalar(.2 + rise * .8 + (since >= 0 ? Math.max(0, .25 - since * .5) : 0));
      tr.rotation.y = t * .7;
    }
    if (ring.current) {
      const k = since >= 0 ? clamp01(since / 1) : 1;
      ring.current.scale.setScalar(.3 + ease(k) * 2.6);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = since >= 0 && k < 1 ? (1 - k) * .9 : 0;
    }
    if (beam.current) (beam.current.material as THREE.MeshBasicMaterial).opacity = since >= 0 ? Math.min(.12, since * .3) : 0;
    const sp = sparkGeo.attributes.position as THREE.BufferAttribute;
    const life = since >= 0 ? clamp01(since / 1.4) : 1;
    sparkDirs.forEach((d, i) => {
      const r = ease(life) * 1.6;
      sp.setXYZ(i, L.trophy.x + d.x * r, d.y * r - life * life * .8, d.z * r);
    });
    sp.needsUpdate = true;
    if (sparks.current) (sparks.current.material as THREE.PointsMaterial).opacity = since >= 0 ? (1 - life) : 0;
    if (dustRef.current) dustRef.current.rotation.z = t * .01;
  });

  return <group>
    <points ref={dustRef} geometry={dust}><pointsMaterial size={.07} map={dot} color={secondary} transparent opacity={.5} depthWrite={false} blending={THREE.AdditiveBlending} /></points>
    {/* Reflective floor under the board. */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -L.height / 2 - .75, 0]}>
      <planeGeometry args={[18, 9]} /><meshStandardMaterial color="#0c0c10" metalness={.85} roughness={.35} />
    </mesh>
    <gridHelper args={[18, 36, '#24242c', '#18181e']} position={[0, -L.height / 2 - .74, 0]} />

    <group ref={board} position={[-.2, .1, 0]} scale={L.fit}>
      {L.labels.map(label => <Label key={label.text} text={label.text} x={label.x} y={label.y} color="#9a9aa6" />)}
      <Label text="Champion" x={L.trophy.x} y={-.9} color={GOLD} scale={.9} />

      {L.cards.map((card, i) => <group key={`${card.round}-${card.index}`} ref={el => { cardRefs.current[i] = el; }} position={[card.x, card.y, 0]} scale={0}>
        <mesh><boxGeometry args={[L.cardW, L.cardH, .1]} /><meshStandardMaterial color={C.card} metalness={.5} roughness={.35} /></mesh>
        {[0, 1].map(row => <mesh key={row} ref={el => { rowRefs.current[i * 2 + row] = el; }} position={[0, (row === 0 ? 1 : -1) * L.cardH * .22, .056]}>
          <boxGeometry args={[L.cardW * .88, L.cardH * .34, .012]} />
          <meshStandardMaterial color={C.row} metalness={.2} roughness={.5} />
        </mesh>)}
      </group>)}

      {L.rails.map((rail, i) => <mesh key={i} ref={el => { railRefs.current[i] = el; }} position={[rail.x, rail.y, -.01]}>
        <boxGeometry args={[Math.max(.035, rail.w), Math.max(.035, rail.h), .02]} />
        <meshBasicMaterial color={C.rail} transparent toneMapped={false} />
      </mesh>)}

      <group ref={comet} visible={false}>
        <mesh><sphereGeometry args={[.08, 20, 14]} /><meshBasicMaterial color="#ffffff" toneMapped={false} /></mesh>
        <mesh scale={2.6}><sphereGeometry args={[.08, 16, 12]} /><meshBasicMaterial color={primary} transparent opacity={.35} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} /></mesh>
        <pointLight color={primary} intensity={6} distance={2.6} />
      </group>
      <points ref={trail} geometry={trailGeo}><pointsMaterial size={.16} map={dot} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} /></points>

      <group position={L.trophy}>
        <mesh ref={beam} position={[0, 2.4, -.35]}><cylinderGeometry args={[.08, .5, 4.4, 32, 1, true]} /><meshBasicMaterial color={GOLD} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} /></mesh>
        <mesh ref={ring} rotation={[0, 0, 0]}><ringGeometry args={[.42, .47, 64]} /><meshBasicMaterial color={GOLD} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} /></mesh>
        <group ref={trophy} scale={.2}><Cup /></group>
        <mesh position={[0, -.5, 0]}><cylinderGeometry args={[.36, .42, .14, 40]} /><meshStandardMaterial color="#17171c" metalness={.7} roughness={.3} /></mesh>
        <pointLight color={GOLD} intensity={3} distance={2.5} position={[0, .3, .6]} />
      </group>
      <points ref={sparks} geometry={sparkGeo}><pointsMaterial size={.09} map={dot} color={GOLD} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} /></points>
    </group>
  </group>;
}

function Cup() {
  const cup = useMemo(() => new THREE.LatheGeometry([[0, 0], [.22, 0], [.24, .03], [.12, .07], [.06, .14], [.05, .28], [.08, .33], [.22, .4], [.3, .58], [.33, .72], [.29, .73], [.26, .6], [.0, .52]].map(([x, y]) => new THREE.Vector2(x, y)), 48), []);
  useEffect(() => () => cup.dispose(), [cup]);
  const gold = { color: GOLD, metalness: 1, roughness: .2, emissive: '#3a2400', emissiveIntensity: .5 } as const;
  return <group position={[0, -.43, 0]} scale={1.15}>
    <mesh geometry={cup}><meshStandardMaterial {...gold} side={THREE.DoubleSide} /></mesh>
    {[-1, 1].map(side => <mesh key={side} position={[side * .33, .58, 0]} rotation={[0, 0, side * .3]}><torusGeometry args={[.1, .022, 8, 24, Math.PI * 1.1]} /><meshStandardMaterial {...gold} /></mesh>)}
  </group>;
}
