/**
 * 把本機的 Mixamo 動作檔（local-assets/mixamo/*.fbx，不進 git）轉成方塊人用的動作資料
 * src/view/figures/motionData.json。
 *
 * 只留下每一節骨頭的「方向」：長度仍用方塊人的身高比例，所以資料只能驅動方塊人，
 * 不是 Mixamo 的原始檔。執行：npx tsx tools/bakeMotion.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, Quaternion, Vector3 } from 'three';
import type { AnimationClip, Object3D } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { BODY } from '../src/view/figures/figureSpec';
import { SAMPLE_SIZE, SLOT } from '../src/view/figures/motionFormat';
import type { ClipId, MotionClip, MotionData } from '../src/view/figures/motionFormat';

const DIR = 'local-assets/mixamo/';
const FPS = 30;
/**
 * 動作的名字、檔名、要不要循環。
 * gait：走路類，量一個循環前進多遠；hit：出手的時間點怎麼找（reach 右手往前最快、swing 任一手最快、draw 拉滿、chop 雙手劍從背後劈到前方）；
 * inPlace：去掉水平位移（撲擊時移動由 sim 決定）
 */
interface Source {
  file: string;
  loop: boolean;
  label: string;
  fps?: number;
  gait?: boolean;
  hit?: 'reach' | 'swing' | 'draw' | 'chop';
  inPlace?: boolean;
}
const SOURCES: Record<ClipId, Source> = {
  // 呼吸很慢，每秒 10 格就夠
  idle: { file: 'idle.fbx', loop: true, label: 'Breathing Idle', fps: 10 },
  walk: { file: 'walk.fbx', loop: true, label: 'Walking (in place)', gait: true },
  jog: { file: 'jog.fbx', loop: true, label: 'Jog Forward (in place)', gait: true },
  run: { file: 'run.fbx', loop: true, label: 'Running (in place)', gait: true },
  guardReady: { file: 'guardReady.fbx', loop: true, label: 'Sword And Shield Idle' },
  slash: { file: 'slash.fbx', loop: false, label: 'Sword And Shield Slash', hit: 'chop' },
  thrust: { file: 'thrust.fbx', loop: false, label: 'Bayonet Stab', hit: 'chop' },
  draw: { file: 'draw.fbx', loop: false, label: 'Standing Draw Arrow', hit: 'draw' },
  death: { file: 'death.fbx', loop: false, label: 'Falling Back Death' },
  deathFwd: { file: 'deathFwd.fbx', loop: false, label: 'Standing React Death Forward' },
  deathBack: { file: 'deathBack.fbx', loop: false, label: 'Standing React Death Backward' },
  deathLeft: { file: 'deathLeft.fbx', loop: false, label: 'Standing React Death Left' },
  deathRight: { file: 'deathRight.fbx', loop: false, label: 'Standing React Death Right' },
  deathFly: { file: 'deathFly.fbx', loop: false, label: 'Flying Back Death' },
  kneel: { file: 'kneel.fbx', loop: false, label: 'Kneeling Down' },
  toss: { file: 'toss.fbx', loop: false, label: 'Toss Grenade', hit: 'swing' },
  overhead: { file: 'overhead.fbx', loop: false, label: 'Standing Melee Attack Downward', hit: 'swing' },
  mIdle: { file: 'mutantIdle.fbx', loop: true, label: 'Mutant Breathing Idle', fps: 10 },
  mWalk: { file: 'mutantWalk.fbx', loop: true, label: 'Mutant Walking (in place)', gait: true },
  mRun: { file: 'mutantRun.fbx', loop: true, label: 'Mutant Run (in place)', gait: true },
  mSwipe: { file: 'mutantSwipe.fbx', loop: false, label: 'Mutant Swiping', hit: 'swing' },
  mPunch: { file: 'mutantPunch.fbx', loop: false, label: 'Mutant Punch', hit: 'chop' },
  mLeap: { file: 'mutantLeap.fbx', loop: false, label: 'Mutant Jump Attack', inPlace: true },
  mDeath: { file: 'mutantDeath.fbx', loop: false, label: 'Mutant Dying' },
  // 大劍士（Mixamo 的 Great Sword 系列，雙手握劍）
  gsIdle: { file: 'gsIdle.fbx', loop: true, label: 'Great Sword Idle', fps: 15 },
  gsWalk: { file: 'gsWalk.fbx', loop: true, label: 'Great Sword Walk (in place)', gait: true },
  gsRun: { file: 'gsRun.fbx', loop: true, label: 'Great Sword Run (in place)', gait: true },
  gsBlock: { file: 'gsBlock.fbx', loop: true, label: 'Great Sword Blocking Idle', fps: 15 },
  gsSlash: { file: 'gsSlash.fbx', loop: false, label: 'Great Sword Downward Slash', hit: 'chop' },
  gsImpact: { file: 'gsImpact.fbx', loop: false, label: 'Great Sword Unblocked Impact' },
};

const JOINTS = [
  'Hips', 'Spine', 'Spine1', 'Neck', 'Head',
  'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftHandMiddle1', 'LeftHandThumb1',
  'RightArm', 'RightForeArm', 'RightHand', 'RightHandMiddle1', 'RightHandThumb1',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot',
] as const;
type Joint = (typeof JOINTS)[number];

/** Mixamo 面向 +Z、角色右手在 -X；方塊人面向 +x、右手在 +z */
const conv = (v: Vector3): Vector3 => v.set(v.z, v.y, -v.x);

interface Pose {
  pos: Record<Joint, Vector3>;
  quat: Record<Joint, Quaternion>;
}

function joints(root: Object3D): Map<Joint, Object3D> {
  const out = new Map<Joint, Object3D>();
  root.traverse((o) => {
    const name = o.name.replace(/^mixamorig\d*:?/, '');
    if ((JOINTS as readonly string[]).includes(name) && !out.has(name as Joint)) out.set(name as Joint, o);
  });
  const missing = JOINTS.filter((j) => !out.has(j));
  if (missing.length) throw new Error(`骨架缺少：${missing.join(', ')}`);
  return out;
}

function read(root: Object3D, nodes: Map<Joint, Object3D>): Pose {
  root.updateMatrixWorld(true);
  const pos = {} as Record<Joint, Vector3>;
  const quat = {} as Record<Joint, Quaternion>;
  for (const j of JOINTS) {
    pos[j] = nodes.get(j)!.getWorldPosition(new Vector3());
    quat[j] = nodes.get(j)!.getWorldQuaternion(new Quaternion());
  }
  return { pos, quat };
}

/** 一個姿勢換成方塊人的方向資料 */
function measure(S: Pose, R: Pose): number[] {
  const out = new Array<number>(SAMPLE_SIZE).fill(0);
  const put = (slot: number, v: Vector3): void => {
    out[slot] = v.x;
    out[slot + 1] = v.y;
    out[slot + 2] = v.z;
  };
  const P = (j: Joint): Vector3 => conv(S.pos[j].clone());
  const dir = (a: Joint, b: Joint): Vector3 => P(b).sub(P(a)).normalize();
  const turned = (j: Joint, v: Vector3): Vector3 =>
    conv(v.applyQuaternion(S.quat[j].clone().multiply(R.quat[j].clone().invert())));
  // 骨盆：高度依髖部高度的比例，水平位移依腿長比例
  const restLeg = R.pos.LeftUpLeg.distanceTo(R.pos.LeftLeg) + R.pos.LeftLeg.distanceTo(R.pos.LeftFoot);
  const k = (BODY.thigh + BODY.shin) / restLeg;
  const hips = S.pos.Hips.clone().sub(R.pos.Hips);
  put(SLOT.pelvisAt, conv(new Vector3(hips.x * k, 0, hips.z * k)).setY(BODY.hipY * (S.pos.Hips.y / R.pos.Hips.y)));
  const fwd = (up: Vector3, right: Vector3): Vector3 => new Vector3().crossVectors(up, right).normalize();
  const pelvisUp = dir('Hips', 'Spine');
  put(SLOT.pelvisUp, pelvisUp);
  put(SLOT.pelvisFwd, fwd(pelvisUp, dir('LeftUpLeg', 'RightUpLeg')));
  const chestUp = dir('Spine1', 'Neck');
  put(SLOT.chestUp, chestUp);
  put(SLOT.chestFwd, fwd(chestUp, dir('LeftArm', 'RightArm')));
  put(SLOT.headUp, turned('Head', new Vector3(0, 1, 0)));
  put(SLOT.headFwd, turned('Head', new Vector3(0, 0, 1)));
  for (const [side, s] of [['Left', SLOT.armL], ['Right', SLOT.armR]] as const) {
    put(s, dir(`${side}Arm`, `${side}ForeArm`));
    put(s + 3, dir(`${side}ForeArm`, `${side}Hand`));
    put(s + 6, dir(`${side}Hand`, `${side}HandMiddle1`));
    put(s + 9, dir(`${side}Hand`, `${side}HandThumb1`));
  }
  for (const [side, s] of [['Left', SLOT.legL], ['Right', SLOT.legR]] as const) {
    put(s, dir(`${side}UpLeg`, `${side}Leg`));
    put(s + 3, dir(`${side}Leg`, `${side}Foot`));
    put(s + 6, turned(`${side}Foot`, new Vector3(0, 1, 0)));
    put(s + 9, turned(`${side}Foot`, new Vector3(0, 0, 1)));
  }
  // 位置留到 mm，方向留兩位小數（誤差約 0.5°）
  return out.map((v, i) => (i < 3 ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100));
}

const v3 = (f: readonly number[], slot: number): Vector3 => new Vector3(f[slot], f[slot + 1], f[slot + 2]);
/** 腳踝相對骨盆的前後位置（用方塊人的腿長） */
function ankleX(f: readonly number[], leg: number): number {
  return v3(f, leg).multiplyScalar(BODY.thigh).add(v3(f, leg + 3).multiplyScalar(BODY.shin)).x;
}
/** 手腕相對肩膀（用方塊人的手臂長度） */
function wrist(f: readonly number[], arm: number): Vector3 {
  return v3(f, arm).multiplyScalar(BODY.upperArm).add(v3(f, arm + 3).multiplyScalar(BODY.forearm));
}

const loader = new FBXLoader();
const load = (file: string): Object3D & { animations: AnimationClip[] } => {
  const buf = readFileSync(DIR + file);
  return loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '') as Object3D & { animations: AnimationClip[] };
};

const clips = {} as Record<ClipId, MotionClip>;
for (const [id, src] of Object.entries(SOURCES) as [ClipId, Source][]) {
  const root = load(src.file);
  const nodes = joints(root);
  const rest = read(root, nodes);
  const clip = root.animations[0]!;
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip);
  if (!src.loop) {
    // 不循環的動作停在最後一格，不要繞回開頭
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
  }
  action.play();
  const count = Math.max(2, Math.round(clip.duration * (src.fps ?? FPS)));
  let frames: number[][] = [];
  for (let i = 0; i < count; i++) {
    mixer.setTime(src.loop ? (i / count) * clip.duration : Math.min(clip.duration - 1e-4, (i / (count - 1)) * clip.duration));
    const f = measure(read(root, nodes), rest);
    if (src.inPlace) f[0] = f[2] = 0;
    frames.push(f);
  }
  const out: MotionClip = { source: `Mixamo: ${src.label}`, loop: src.loop, duration: Math.round(clip.duration * 1000) / 1000, frames };
  if (src.gait) {
    // 讓第 0 格是左腳在最前面，走路和小跑才能用同一個步伐相位混合
    const lead = frames.map((f) => ankleX(f, SLOT.legL) - ankleX(f, SLOT.legR));
    const start = lead.indexOf(Math.max(...lead));
    frames = [...frames.slice(start), ...frames.slice(0, start)];
    out.frames = frames;
    // 一個循環（兩步）前進的距離：著地的腳相對骨盆往後移的速度，就是身體往前走的速度
    const dt = out.duration / frames.length;
    const ankleY = (f: readonly number[], leg: number): number =>
      v3(f, leg).multiplyScalar(BODY.thigh).add(v3(f, leg + 3).multiplyScalar(BODY.shin)).y;
    // 腳踝離地的高度（骨盆高度加上腿往下的距離）；最低的 3 cm 內當成著地
    const height = (f: readonly number[], leg: number): number => f[1]! + ankleY(f, leg);
    let sum = 0;
    let n = 0;
    for (const leg of [SLOT.legL, SLOT.legR]) {
      const low = Math.min(...frames.map((f) => height(f, leg)));
      frames.forEach((f, i) => {
        if (height(f, leg) > low + 0.03) return;
        const next = frames[(i + 1) % frames.length]!;
        const prev = frames[(i - 1 + frames.length) % frames.length]!;
        sum += -(ankleX(next, leg) - ankleX(prev, leg)) / (2 * dt);
        n++;
      });
    }
    out.cycle = Math.round((sum / n) * out.duration * 1000) / 1000;
  }
  if (src.hit === 'reach' || src.hit === 'swing') {
    // 出手瞬間：reach 是右手往前最快的那一格，swing 是任一隻手移動最快的那一格
    let best = 0;
    let hit = 0;
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      const v = src.hit === 'reach'
        ? wrist(b, SLOT.armR).x - wrist(a, SLOT.armR).x
        : Math.max(...[SLOT.armL, SLOT.armR].map((arm) => wrist(b, arm).add(v3(b, SLOT.chestUp)).distanceTo(wrist(a, arm).add(v3(a, SLOT.chestUp)))));
      if (v > best) {
        best = v;
        hit = i;
      }
    }
    out.hit = Math.round((hit / (frames.length - 1)) * 1000) / 1000;
  }
  if (src.hit === 'chop') {
    // 雙手劍：劍沿右手拇指方向。舉到最後面之後，劍越過頭頂、明顯指向前方（往前的分量超過 0.8）的那一格
    const ahead = frames.map((f) => v3(f, SLOT.armR + 9).normalize().x);
    const back = ahead.indexOf(Math.min(...ahead));
    const hit = ahead.findIndex((x, i) => i > back && x > 0.8);
    out.hit = Math.round(((hit < 0 ? frames.length - 1 : hit) / (frames.length - 1)) * 1000) / 1000;
  }
  if (src.hit === 'draw') {
    // 拉滿：先把兩手合在一起搭箭，之後兩手距離最大的那一格
    const span = frames.map((f) => wrist(f, SLOT.armL).add(new Vector3(0, 0, -BODY.shoulderHalf)).distanceTo(wrist(f, SLOT.armR).add(new Vector3(0, 0, BODY.shoulderHalf))));
    const nock = span.indexOf(Math.min(...span));
    const after = span.slice(nock);
    out.hit = Math.round(((nock + after.indexOf(Math.max(...after))) / (frames.length - 1)) * 1000) / 1000;
  }
  if (id === 'mLeap') {
    // 起跳：骨盆最高點之前最低（蹲最深）的那一格；落地：最高點之後第一次回到起跳的高度
    const y = frames.map((f) => f[1]!);
    const top = y.indexOf(Math.max(...y));
    const before = y.slice(0, top);
    const up = before.indexOf(Math.min(...before));
    let down = y.findIndex((h, i) => i > top && h <= y[up]! + 0.05);
    if (down < 0) down = frames.length - 1;
    const at = (i: number): number => Math.round((i / (frames.length - 1)) * 1000) / 1000;
    out.leap = [at(up), at(down)];
  }
  clips[id] = out;
  console.log(`${id}: ${frames.length} 格, ${out.duration} 秒${out.cycle ? `, 一循環 ${out.cycle} m（約 ${(out.cycle / out.duration).toFixed(2)} m/s）` : ''}${out.hit !== undefined ? `, 出手點 ${out.hit}` : ''}${out.leap ? `, 起跳 ${out.leap[0]}、落地 ${out.leap[1]}` : ''}`);
}

const data: MotionData = {
  note: '方塊人的動作：由 Mixamo（Adobe）的動作轉換，只保留各節骨頭的方向，長度用方塊人的身高比例。用 tools/bakeMotion.ts 產生，不要手改。',
  fps: FPS,
  clips,
};
writeFileSync('src/view/figures/motionData.json', JSON.stringify(data));
console.log('已寫入 src/view/figures/motionData.json');
