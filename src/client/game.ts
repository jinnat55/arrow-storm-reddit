import * as THREE from 'three';
import {
  aliveCount,
  canEscape,
  generateDaily,
  initialState,
  isStuck,
  isWon,
  starsFor,
  stoneCount,
  tap,
  type Dir,
  type Puzzle,
  type State,
} from '../shared/engine';
import type { DailyResponse, SubmitResponse } from '../shared/api';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const COLOR_HEX: Record<Dir, number> = { U: 0x00d4a6, D: 0xff4d8d, L: 0xffd23f, R: 0x7b5cff };
const COLORS: Record<Dir, string> = { U: '#00d4a6', D: '#ff4d8d', L: '#ffd23f', R: '#7b5cff' };
const ROT: Record<Dir, number> = { U: 0, R: 90, D: 180, L: 270 };
const VEC: Record<Dir, [number, number]> = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };

type Anim = { t: number; dur: number; step: (k: number) => void; done?: () => void };

const arrowTexture = (dir: Dir): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = COLORS[dir];
    g.fillRect(0, 0, 128, 128);
    g.translate(64, 64);
    g.rotate((ROT[dir] * Math.PI) / 180);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(0, -44);
    g.lineTo(34, -2);
    g.lineTo(14, -2);
    g.lineTo(14, 42);
    g.lineTo(-14, 42);
    g.lineTo(-14, -2);
    g.lineTo(-34, -2);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

let audio: AudioContext | null = null;
const blip = (freq: number, dur: number, type: OscillatorType, vol: number, slide = 0): void => {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, audio.currentTime);
    if (slide !== 0) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), audio.currentTime + dur);
    g.gain.setValueAtTime(vol, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + dur);
  } catch {
    /* audio is optional */
  }
};

const canvas = $<HTMLCanvasElement>('bg');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const sky = document.createElement('canvas');
sky.width = 2;
sky.height = 256;
{
  const g = sky.getContext('2d');
  if (g) {
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#6a5cff');
    grd.addColorStop(0.55, '#ff6b6b');
    grd.addColorStop(1, '#ffb347');
    g.fillStyle = grd;
    g.fillRect(0, 0, 2, 256);
  }
}
const skyTex = new THREE.CanvasTexture(sky);
skyTex.colorSpace = THREE.SRGBColorSpace;
scene.background = skyTex;
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
scene.add(new THREE.HemisphereLight(0xfff1d6, 0x7a5cff, 0.85));
const sun = new THREE.DirectionalLight(0xffe2a8, 1.7);
sun.position.set(-5, 9, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -6;
sun.shadow.camera.right = 6;
sun.shadow.camera.top = 6;
sun.shadow.camera.bottom = -6;
scene.add(sun);

const world = new THREE.Group();
scene.add(world);
const tileGeo = new THREE.BoxGeometry(0.86, 0.24, 0.86);
const floorGeoA = new THREE.BoxGeometry(0.96, 0.16, 0.96);
const tilePattern = (base: string, mid: string, accent: string): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = base;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = accent;
    g.lineWidth = 5;
    g.strokeRect(6, 6, 116, 116);
    g.strokeStyle = mid;
    g.lineWidth = 3;
    g.strokeRect(16, 16, 96, 96);
    g.fillStyle = mid;
    g.beginPath();
    g.moveTo(64, 26);
    g.lineTo(102, 64);
    g.lineTo(64, 102);
    g.lineTo(26, 64);
    g.closePath();
    g.globalAlpha = 0.35;
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = accent;
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = accent;
    for (const [x, y] of [[20, 20], [108, 20], [20, 108], [108, 108]] as const) {
      g.beginPath();
      g.arc(x, y, 4, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
const patA = tilePattern('#18a0ff', '#6fd4ff', '#ffffff');
const patB = tilePattern('#0a6cff', '#3fb0ff', '#bfe9ff');
const floorMatA = new THREE.MeshStandardMaterial({ map: patA, emissive: 0xffffff, emissiveMap: patA, emissiveIntensity: 0.55, roughness: 0.5 });
const floorMatB = new THREE.MeshStandardMaterial({ map: patB, emissive: 0xffffff, emissiveMap: patB, emissiveIntensity: 0.55, roughness: 0.5 });
const rockGeo = new THREE.IcosahedronGeometry(0.4, 0);
const rockMat = new THREE.MeshStandardMaterial({ color: 0xff6a00, emissive: 0xff3d00, emissiveIntensity: 0.45, roughness: 0.55, flatShading: true });
const markGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.03, 28);
const markMat = new THREE.MeshBasicMaterial({ color: 0x2a0a3d, transparent: true, opacity: 0.55 });
const ringGeo = new THREE.TorusGeometry(0.42, 0.04, 8, 28);
const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
const textures: Record<Dir, THREE.CanvasTexture> = {
  U: arrowTexture('U'),
  D: arrowTexture('D'),
  L: arrowTexture('L'),
  R: arrowTexture('R'),
};

let puzzle: Puzzle;
let state: State;
let parStones = 0;
let parTaps = 0;
let dateStr = '';
let moves: number[] = [];
let outcomes: string[] = [];
let busy = false;
let finished = false;

const tileMeshes = new Map<number, THREE.Mesh>();
const stoneMeshes = new Map<number, THREE.Mesh>();
let markers: THREE.Object3D[] = [];
type Floater = { m: THREE.Object3D; baseY: number; speed: number; phase: number; drift: number };
let floaters: Floater[] = [];
const anims: Anim[] = [];

const cellPos = (x: number, y: number): THREE.Vector3 => {
  const o = (puzzle.size - 1) / 2;
  return new THREE.Vector3(x - o, 0, y - o);
};

const addAnim = (dur: number, step: (k: number) => void, done?: () => void): void => {
  const a: Anim = { t: 0, dur, step };
  if (done) a.done = done;
  anims.push(a);
};

const clearWorld = (): void => {
  while (world.children.length > 0) {
    const c = world.children[0];
    if (c) world.remove(c);
  }
  tileMeshes.clear();
  stoneMeshes.clear();
  markers = [];
  floaters = [];
};

const fitCamera = (): void => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const n = puzzle ? puzzle.size : 6;
  const need = n * 1.12;
  const vFov = (camera.fov * Math.PI) / 180;
  const dist = Math.max(need / (2 * Math.tan(vFov / 2)), need / (2 * Math.tan(vFov / 2) * camera.aspect));
  camera.position.set(0, dist * 0.93, dist * 0.52 + 0.8);
  camera.lookAt(0, 0, 0.5);
  camera.updateProjectionMatrix();
};

const buildBoard = (): void => {
  clearWorld();
  for (let y = 0; y < puzzle.size; y++) {
    for (let x = 0; x < puzzle.size; x++) {
      const f = new THREE.Mesh(floorGeoA, (x + y) % 2 === 0 ? floorMatA : floorMatB);
      f.position.copy(cellPos(x, y));
      f.position.y = -0.1;
      f.receiveShadow = true;
      world.add(f);
    }
  }
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(puzzle.size + 0.5, 0.5, puzzle.size + 0.5),
    new THREE.MeshStandardMaterial({ color: 0x0a5bff, roughness: 0.5 }),
  );
  slab.position.y = -0.43;
  slab.receiveShadow = true;
  world.add(slab);
  const n = puzzle.size;
  const half = n / 2 + 0.25;
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.3, metalness: 0.4, emissive: 0xffa800, emissiveIntensity: 0.25 });
  const railLong = new THREE.BoxGeometry(n + 0.7, 0.14, 0.14);
  for (const [x, z, rot] of [[0, -half, 0], [0, half, 0], [-half, 0, Math.PI / 2], [half, 0, Math.PI / 2]] as const) {
    const r = new THREE.Mesh(railLong, goldMat);
    r.position.set(x, -0.08, z);
    r.rotation.y = rot;
    r.castShadow = true;
    world.add(r);
  }
  const orbMat = new THREE.MeshStandardMaterial({ color: 0xff4d8d, emissive: 0xff2a78, emissiveIntensity: 0.9, roughness: 0.2 });
  for (const [x, z] of [[-half, -half], [half, -half], [-half, half], [half, half]] as const) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.55, 12), goldMat);
    post.position.set(x, 0.02, z);
    post.castShadow = true;
    world.add(post);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), orbMat);
    orb.position.set(x, 0.42, z);
    world.add(orb);
    floaters.push({ m: orb, baseY: 0.42, speed: 2, phase: x + z, drift: 0.05 });
  }
  const crystal = new THREE.Mesh(
    new THREE.ConeGeometry(n * 0.52, n * 0.9, 6),
    new THREE.MeshStandardMaterial({ color: 0x7b5cff, emissive: 0x4a2cff, emissiveIntensity: 0.35, roughness: 0.4, flatShading: true }),
  );
  crystal.rotation.x = Math.PI;
  crystal.position.y = -0.7 - (n * 0.9) / 2;
  world.add(crystal);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffd6f0, emissiveIntensity: 0.35 });
  const cloudSpots: [number, number, number, number][] = [
    [-n * 1.05, -2.1, -n * 0.3, 1.0],
    [n * 1.1, -2.8, n * 0.1, 1.25],
    [-n * 0.9, -3.6, n * 0.9, 0.9],
    [n * 0.8, -1.9, -n * 0.95, 0.8],
    [0, -4.4, n * 0.2, 1.4],
  ];
  for (const [x, y, z, sc] of cloudSpots) {
    const cl = new THREE.Group();
    for (const [dx, dy, r] of [[0, 0, 0.7], [0.7, -0.1, 0.55], [-0.7, -0.1, 0.5], [0.2, 0.3, 0.5]] as const) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), cloudMat);
      b.position.set(dx, dy, 0);
      cl.add(b);
    }
    cl.scale.setScalar(sc);
    cl.position.set(x, y, z);
    world.add(cl);
    floaters.push({ m: cl, baseY: y, speed: 0.5 + sc * 0.2, phase: x, drift: 0.2 });
  }
  const sparkGeo = new THREE.BufferGeometry();
  const sp: number[] = [];
  for (let i = 0; i < 70; i++) sp.push((Math.random() - 0.5) * n * 3, Math.random() * 5 - 1, (Math.random() - 0.5) * n * 3);
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: 0xfff2a8, size: 0.09, transparent: true, opacity: 0.9 }));
  world.add(sparks);
  floaters.push({ m: sparks, baseY: 0, speed: 0.4, phase: 0, drift: 0.15 });
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 48),
    new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.9, fog: false }),
  );
  sunDisc.position.set(-4, 7, -16);
  sunDisc.lookAt(camera.position);
  world.add(sunDisc);
  for (const a of puzzle.arrows) {
    const mats = [0, 1, 2, 3, 4, 5].map(
      (i) =>
        new THREE.MeshStandardMaterial(
          i === 2
            ? { map: textures[a.dir], emissive: new THREE.Color(0xffffff), emissiveMap: textures[a.dir], emissiveIntensity: 0.45, roughness: 0.45 }
            : { color: new THREE.Color(COLORS[a.dir]).multiplyScalar(0.8), roughness: 0.5 },
        ),
    );
    const m = new THREE.Mesh(tileGeo, mats);
    m.position.copy(cellPos(a.x, a.y));
    m.position.y = 0.12;
    m.castShadow = true;
    m.userData['id'] = a.id;
    world.add(m);
    tileMeshes.set(a.id, m);
  }
};

const showTelegraph = (): void => {
  for (const m of markers) world.remove(m);
  markers = [];
  const cells = puzzle.storm[state.beat] ?? [];
  for (const c of cells) {
    const p = cellPos(c % puzzle.size, Math.floor(c / puzzle.size));
    const d = new THREE.Mesh(markGeo, markMat);
    d.position.set(p.x, 0.0, p.z);
    const r = new THREE.Mesh(ringGeo, ringMat);
    r.rotation.x = Math.PI / 2;
    r.position.set(p.x, 0.03, p.z);
    world.add(d);
    world.add(r);
    markers.push(d, r);
  }
};

const updateHud = (): void => {
  $('chip-beat').textContent = `Beat ${state.beat + 1}`;
  $('chip-left').textContent = `Left ${aliveCount(state)}`;
  $('chip-stones').textContent = `Stones ${stoneCount(state)}`;
};

let toastTimer = 0;
const toast = (msg: string): void => {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 1300);
};

const shareText = (): string => {
  const rows: string[] = [];
  for (let i = 0; i < outcomes.length; i += 6) rows.push(outcomes.slice(i, i + 6).join(''));
  return rows.join('\n');
};

const showResult = async (): Promise<void> => {
  finished = true;
  for (const m of markers) world.remove(m);
  markers = [];
  if (isWon(state)) for (const c of [0xffd23f, 0xff4d8d, 0x00d4a6, 0x7b5cff]) burst(0, 1.5, 0, c, 14, 2.6);
  if (isWon(state)) [660, 830, 990].forEach((f, i) => window.setTimeout(() => blip(f, 0.25, 'triangle', 0.16), i * 140));
  const out = { stones: stoneCount(state), taps: state.taps, won: isWon(state), stuck: isStuck(puzzle, state) };
  const stars = starsFor(out, { stones: parStones, taps: parTaps, moves: [] });
  $('res-title').textContent = out.won ? (out.stones === 0 ? 'Storm cleared!' : 'Terrace cleared') : 'Terrace jammed';
  $('res-stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('res-grid').textContent = shareText();
  $('res-meta').textContent = `${out.stones} stones · ${out.taps} taps · par ${parStones}/${parTaps}`;
  $('result').hidden = false;
  $('hint').style.display = 'none';
  if (!out.won) return;
  try {
    const res = await fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: dateStr, moves }),
    });
    if (res.ok) {
      const r = (await res.json()) as SubmitResponse;
      if (r.accepted) {
        $('res-meta').textContent += ` · streak ${r.streak} · ${r.cleanToday}/${r.playersToday} clean today`;
        const lead = r.top[0];
        if (lead) $('res-meta').textContent += ` · 🥇 ${lead.user} ${lead.stones}🪨`;
      }
    }
  } catch {
    /* offline play still works */
  }
};

const burst = (x: number, y: number, z: number, color: number, count: number, power: number): void => {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
  const geo = new THREE.SphereGeometry(0.07, 6, 5);
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, mat.clone());
    const ang = Math.random() * Math.PI * 2;
    const sp = (0.4 + Math.random()) * power;
    const vx = Math.cos(ang) * sp;
    const vz = Math.sin(ang) * sp;
    const vy = (0.8 + Math.random()) * power;
    m.position.set(x, y, z);
    world.add(m);
    addAnim(
      520,
      (k) => {
        m.position.set(x + vx * k, y + vy * k - 3.2 * k * k, z + vz * k);
        const mm = m.material;
        if (mm instanceof THREE.MeshBasicMaterial) mm.opacity = 1 - k;
      },
      () => world.remove(m),
    );
  }
};

const shake = (amp: number): void => {
  addAnim(260, (k) => {
    world.position.x = Math.sin(k * 40) * amp * (1 - k);
    world.position.z = Math.cos(k * 33) * amp * (1 - k);
  }, () => world.position.set(0, 0, 0));
};

const dropRock = (cell: number, hit: boolean, id: number | undefined): void => {
  const p = cellPos(cell % puzzle.size, Math.floor(cell / puzzle.size));
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.castShadow = true;
  rock.scale.setScalar(hit ? 1 : 0.7);
  world.add(rock);
  addAnim(
    320,
    (k) => {
      rock.position.set(p.x, 0.25 + (1 - k * k) * 6, p.z);
      rock.rotation.set(k * 4, k * 3, 0);
    },
    () => {
      burst(p.x, 0.2, p.z, hit ? 0xff8a1f : 0xffe45e, hit ? 16 : 8, hit ? 1.6 : 0.9);
      if (hit) shake(0.09);
      if (hit && id !== undefined) {
        const tile = tileMeshes.get(id);
        if (tile) {
          world.remove(tile);
          tileMeshes.delete(id);
        }
        stoneMeshes.set(id, rock);
        rock.position.set(p.x, 0.25, p.z);
      } else {
        addAnim(
          300,
          (k) => rock.scale.setScalar(0.7 * (1 - k)),
          () => world.remove(rock),
        );
      }
    },
  );
};

const onTap = (id: number): void => {
  if (busy || finished) return;
  const free = canEscape(puzzle, state, id);
  const r = tap(puzzle, state, id);
  if (!r) return;
  busy = true;
  moves.push(id);
  if (r.kind === 'escaped') blip(520, 0.22, 'triangle', 0.18, 700);
  else blip(180, 0.12, 'square', 0.12, -60);
  const mesh = tileMeshes.get(id);
  const a = puzzle.arrows[id];
  if (r.kind === 'escaped' && mesh && a) {
    const [vx, vz] = VEC[a.dir];
    const x0 = mesh.position.x;
    const z0 = mesh.position.z;
    addAnim(
      380,
      (k) => {
        mesh.position.x = x0 + vx * k * k * 9;
        mesh.position.z = z0 + vz * k * k * 9;
        mesh.position.y = 0.12 + Math.sin(k * Math.PI) * 0.5;
        if (Math.random() < 0.5) burst(mesh.position.x, mesh.position.y, mesh.position.z, COLOR_HEX[a.dir], 1, 0.25);
      },
      () => {
        world.remove(mesh);
        tileMeshes.delete(id);
      },
    );
  } else if (mesh) {
    const x0 = mesh.position.x;
    addAnim(240, (k) => (mesh.position.x = x0 + Math.sin(k * Math.PI * 6) * 0.07 * (1 - k)));
    toast(free ? '' : 'Blocked! The beat still passes.');
  }
  for (const c of r.struck) {
    const hitId = r.stoned.find((sid) => {
      const q = puzzle.arrows[sid];
      return q !== undefined && q.y * puzzle.size + q.x === c;
    });
    window.setTimeout(() => {
      dropRock(c, hitId !== undefined, hitId);
      window.setTimeout(() => blip(hitId !== undefined ? 90 : 140, 0.2, 'sawtooth', hitId !== undefined ? 0.2 : 0.07, -40), 300);
    }, 380);
  }
  if (r.kind === 'escaped') outcomes.push('🟩');
  for (let i = 0; i < r.stoned.length; i++) outcomes.push('⬛');
  state = r.state;
  window.setTimeout(() => {
    updateHud();
    busy = false;
    if (isWon(state) || isStuck(puzzle, state)) {
      void showResult();
    } else {
      showTelegraph();
    }
  }, 900);
};

const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
canvas.addEventListener('pointerdown', (e) => {
  if (!puzzle) return;
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects([...tileMeshes.values()], false);
  const first = hits[0];
  if (first) {
    const id = first.object.userData['id'];
    if (typeof id === 'number') onTap(id);
  }
});

const start = (): void => {
  state = initialState(puzzle);
  moves = [];
  outcomes = [];
  busy = false;
  finished = false;
  $('result').hidden = true;
  $('hint').style.display = '';
  buildBoard();
  fitCamera();
  updateHud();
  showTelegraph();
};

$('btn-again').addEventListener('click', start);
$('btn-copy').addEventListener('click', () => {
  const text = `Arrow Storm ${dateStr}\n${shareText()}\n${stoneCount(state)} stones`;
  void navigator.clipboard.writeText(text).then(
    () => toast('Copied!'),
    () => toast('Copy not allowed here'),
  );
});
window.addEventListener('resize', fitCamera);

let last = performance.now();
const loop = (now: number): void => {
  const dt = now - last;
  last = now;
  for (let i = anims.length - 1; i >= 0; i--) {
    const a = anims[i];
    if (!a) continue;
    a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    a.step(k);
    if (k >= 1) {
      anims.splice(i, 1);
      a.done?.();
    }
  }
  for (const f of floaters) f.m.position.y = f.baseY + Math.sin(now / 1000 * f.speed + f.phase) * f.drift;
  const pulse = 1 + Math.sin(now / 160) * 0.08;
  for (const m of markers) m.scale.set(pulse, 1, pulse);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
};

const boot = async (): Promise<void> => {
  try {
    const res = await fetch('/api/daily');
    if (!res.ok) throw new Error(String(res.status));
    const d = (await res.json()) as DailyResponse;
    puzzle = d.puzzle;
    parStones = d.parStones;
    parTaps = d.parTaps;
    dateStr = d.date;
  } catch {
    dateStr = new Date().toISOString().slice(0, 10);
    const d = generateDaily(dateStr);
    puzzle = d.puzzle;
    parStones = d.par.stones;
    parTaps = d.par.taps;
  }
  start();
  requestAnimationFrame(loop);
};
void boot();
