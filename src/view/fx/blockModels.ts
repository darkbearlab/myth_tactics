import { BoxGeometry, BufferAttribute, Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GEAR, PAINT } from '../figures/figureSpec';

/** 一塊方塊：中心、大小、旋轉（依序繞 x、y、z，弧度）和顏色 */
interface Block {
  readonly at: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly turn?: readonly [number, number, number];
  readonly color: number;
}

/** 幾塊方塊合成一個模型，顏色存在頂點上（材質要開 vertexColors） */
export function blockModel(blocks: readonly Block[]): BufferGeometry {
  const m = new Matrix4();
  const c = new Color();
  const parts = blocks.map((b) => {
    const g = new BoxGeometry(...b.size);
    const q = new Quaternion().setFromEuler(new Euler(...(b.turn ?? [0, 0, 0])));
    g.applyMatrix4(m.compose(new Vector3(...b.at), q, new Vector3(1, 1, 1)));
    c.set(b.color);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new BufferAttribute(colors, 3));
    return g;
  });
  return mergeGeometries(parts)!;
}

/** 箭頭、引信燒著的那一點、羽毛的顏色【暫定】 */
const COLOR = { head: 0x4a4f53, ember: 0xffa53a, fuse: 0x2a2622, fletch: 0xe8e2d0, cock: 0xa8342a } as const;

/**
 * 箭：箭尖在原點、沿 +x 飛，箭桿往 -x 延伸；尖的箭頭、三片羽毛（一片是紅的）。
 * 長度接近長弓的拉距（GEAR.longbow.draw）；箭桿比實物粗一點，遠看才看得到
 */
export function arrowModel(): BufferGeometry {
  const L = GEAR.longbow.draw + 0.06;
  const vanes: Block[] = [0, 1, 2].map((i) => ({
    at: [-L + 0.1, 0, 0], size: [0.15, 0.06, 0.006], turn: [(i * Math.PI * 2) / 3, 0, 0], color: i === 0 ? COLOR.cock : COLOR.fletch,
  }));
  return blockModel([
    { at: [-L / 2, 0, 0], size: [L, 0.026, 0.026], color: PAINT.wood },
    { at: [-0.05, 0, 0], size: [0.07, 0.038, 0.038], turn: [Math.PI / 4, 0, 0], color: COLOR.head },
    { at: [-0.008, 0, 0], size: [0.03, 0.022, 0.022], turn: [Math.PI / 4, 0, 0], color: COLOR.head },
    ...vanes,
  ]);
}

/** 飛行中的榴彈畫大一點，遠看才看得到【暫定】 */
const GRENADE_SHOWN = 1.5;

/** 陶罐榴彈（和擲彈兵手上的一樣，GEAR.grenade）：球形的身體、尖底、罐口和點著的引信 */
export function grenadeModel(): BufferGeometry {
  const d = GEAR.grenade.diameter * GRENADE_SHOWN;
  const h = GEAR.grenade.height * GRENADE_SHOWN;
  return blockModel([
    { at: [0, 0, 0], size: [d, d * 0.8, d], color: PAINT.clay },
    { at: [0, 0, 0], size: [d * 0.8, d, d * 0.8], turn: [0, Math.PI / 4, 0], color: PAINT.clay },
    { at: [0, -d / 2 - (h - d) / 2, 0], size: [d * 0.35, h - d, d * 0.35], turn: [0, Math.PI / 4, 0], color: PAINT.clay },
    { at: [0, d / 2 + 0.015, 0], size: [d * 0.3, 0.03, d * 0.3], color: COLOR.fuse },
    { at: [0, d / 2 + 0.05, 0], size: [0.02, 0.05, 0.02], color: COLOR.fuse },
    { at: [0, d / 2 + 0.08, 0], size: [0.035, 0.035, 0.035], color: COLOR.ember },
  ]);
}

/** 炸藥桶的大小：底在原點 */
export const KEG = { width: 0.36, height: 0.42 } as const;

/** 爆破兵放下的炸藥：木桶、兩道鐵箍，頂上的引信正在燒 */
export function chargeModel(): BufferGeometry {
  const { width: w, height: h } = KEG;
  return blockModel([
    { at: [0, h / 2, 0], size: [w, h, w * 0.8], color: PAINT.wood },
    { at: [0, h / 2, 0], size: [w * 0.8, h, w], color: PAINT.wood },
    { at: [0, h / 2, 0], size: [w * 0.8, h * 0.9, w * 0.8], turn: [0, Math.PI / 4, 0], color: PAINT.wood },
    { at: [0, h * 0.22, 0], size: [w + 0.02, 0.04, w + 0.02], color: PAINT.dark },
    { at: [0, h * 0.78, 0], size: [w + 0.02, 0.04, w + 0.02], color: PAINT.dark },
    { at: [0, h + 0.06, 0], size: [0.025, 0.12, 0.025], turn: [0, 0, 0.3], color: COLOR.fuse },
    { at: [-0.02, h + 0.12, 0], size: [0.045, 0.045, 0.045], color: COLOR.ember },
  ]);
}

/** 引信燒著的那一點離炸藥桶底部多高 */
export const FUSE_TOP = KEG.height + 0.12;
