import type { BattleView } from '../sim/battle';
import type { FogStyle } from '../sim/data/levelLayouts';
import type { Zone } from '../sim/data/objectives';
import type { Vec2 } from '../sim/math';
import { el } from './dom';
import { TEXT } from './text';

/** 小地圖的最大寬度和高度（像素） */
const MAX_WIDTH = 252;
const MAX_HEIGHT = 168;

const STYLE = {
  low: [70, 92, 64],
  high: [190, 172, 126],
  river: [63, 111, 154],
  riverShallows: [134, 173, 196],
  swamp: [75, 74, 44],
  swampShallows: [138, 136, 88],
  rubble: [92, 86, 78],
  deepWater: [31, 63, 102],
  bridge: [138, 106, 68],
  obstacle: '#2b2d2a',
  player: '#5b8fc8',
  selected: '#ffffff',
  enemy: '#a8503f',
  alerted: '#ff8a2a',
  zone: '#ffe27a',
  taken: '#7fe08f',
  camera: '#ffffff',
  /** 迷霧的不透明度（0～255）：沒去過、去過但現在看不到、看得到 */
  fogAlpha: [153, 90, 0],
  fogAlphaBlack: [255, 90, 0],
} as const;

/** 整張地圖的縮圖：顯示地形、雙方單位、目標和鏡頭位置；點擊或拖曳可以移動鏡頭 */
export class Minimap {
  readonly root = el('section', 'minimap');
  private readonly canvas = el('canvas');
  /** 地形和障礙物不會改變，只在換地圖時畫一次 */
  private readonly background = document.createElement('canvas');
  /** 迷霧小圖：每個格子一個像素 */
  private readonly fogCanvas = document.createElement('canvas');
  private scale = 1;
  private height = 1;

  constructor(private readonly onPick: (p: Vec2) => void) {
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', TEXT.minimap);
    this.canvas.title = TEXT.minimap;
    this.root.append(this.canvas);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.pick(e);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.canvas.hasPointerCapture(e.pointerId)) this.pick(e);
    });
  }

  private pick(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    // 畫布可能被縮小顯示（分組試驗時放進下方面板），先換算回畫布像素
    const kx = r.width > 0 ? this.canvas.width / r.width : 1;
    const ky = r.height > 0 ? this.canvas.height / r.height : 1;
    this.onPick({ x: ((e.clientX - r.left) * kx) / this.scale, y: this.height - ((e.clientY - r.top) * ky) / this.scale });
  }

  /** 全黑迷霧時，沒去過的地方完全不透明 */
  private fogAlpha: readonly number[] = STYLE.fogAlpha;

  load(view: BattleView, fogStyle: FogStyle = 'dim'): void {
    this.fogAlpha = fogStyle === 'black' ? STYLE.fogAlphaBlack : STYLE.fogAlpha;
    const { terrain, obstacles } = view;
    this.height = terrain.height;
    this.scale = Math.min(MAX_WIDTH / terrain.width, MAX_HEIGHT / terrain.height);
    const w = Math.round(terrain.width * this.scale);
    const h = Math.round(terrain.height * this.scale);
    for (const c of [this.canvas, this.background]) {
      c.width = w;
      c.height = h;
    }
    const ctx = this.background.getContext('2d')!;
    const levels: number[] = [];
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        levels.push(terrain.heightAt((px + 0.5) / this.scale, this.height - (py + 0.5) / this.scale));
      }
    }
    const min = levels.reduce((a, b) => Math.min(a, b), Infinity);
    const span = Math.max(levels.reduce((a, b) => Math.max(a, b), -Infinity) - min, 1e-6);
    const image = ctx.createImageData(w, h);
    levels.forEach((z, i) => {
      const t = (z - min) / span;
      // 沼澤、河流和淺灘用自己的顏色（SPEC §3.8）
      const px = i % w;
      const py = Math.floor(i / w);
      const s = view.surface.lookAt((px + 0.5) / this.scale, this.height - (py + 0.5) / this.scale);
      const key = !s ? null : s.kind === 'deep' ? 'deepWater' : s.kind === 'bridge' ? 'bridge' : (`${s.look}${s.kind === 'shallows' ? 'Shallows' : ''}` as const);
      const water = key ? STYLE[key as 'river' | 'riverShallows' | 'swamp' | 'swampShallows' | 'rubble' | 'deepWater' | 'bridge'] : null;
      for (let k = 0; k < 3; k++) image.data[i * 4 + k] = water ? water[k]! : STYLE.low[k]! + (STYLE.high[k]! - STYLE.low[k]!) * t;
      image.data[i * 4 + 3] = 255;
    });
    ctx.putImageData(image, 0, 0);
    ctx.fillStyle = STYLE.obstacle;
    for (const o of obstacles) {
      const p = this.toPixel({ x: o.x, y: o.y + o.h });
      ctx.fillRect(p.x, p.y, Math.max(1, o.w * this.scale), Math.max(1, o.h * this.scale));
    }
  }

  private toPixel(p: Vec2): Vec2 {
    return { x: p.x * this.scale, y: (this.height - p.y) * this.scale };
  }

  /** camera 是鏡頭中心對準的位置 */
  draw(view: BattleView, camera: Vec2, selected: readonly number[]): void {
    const ctx = this.canvas.getContext('2d')!;
    ctx.drawImage(this.background, 0, 0);
    this.drawFog(ctx, view);
    const targets = new Set<number>();
    for (const o of view.objectives) {
      if (o.def.type === 'capture') o.def.zones.forEach((z, i) => this.zone(ctx, z, o.zones[i]! >= 1));
      else if (o.def.type === 'escape') this.zone(ctx, o.def.zone, o.done);
      else for (const id of o.targets) targets.add(id);
    }
    const chosen = new Set(selected);
    // 我方最後畫，重疊時才看得到
    for (const team of ['enemy', 'player'] as const) {
      for (const u of view.units) {
        // 戰爭迷霧中的敵人不畫
        if (u.team !== team || !view.visible(u.id)) continue;
        const p = this.toPixel(u.pos);
        const alerted = team === 'enemy' && view.awareness(u.id)?.alerted === true;
        ctx.fillStyle = chosen.has(u.id) ? STYLE.selected : alerted ? STYLE.alerted : STYLE[team];
        // 警戒中的敵人比較大，不只用顏色區分
        const size = alerted || team === 'player' ? 4 : 2.5;
        ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
        if (targets.has(u.id)) {
          ctx.strokeStyle = STYLE.zone;
          ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7);
        }
      }
    }
    const c = this.toPixel(camera);
    ctx.strokeStyle = STYLE.camera;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(c.x - 7, c.y);
    ctx.lineTo(c.x + 7, c.y);
    ctx.moveTo(c.x, c.y - 7);
    ctx.lineTo(c.x, c.y + 7);
    ctx.stroke();
  }

  /**
   * 戰爭迷霧：沒去過的地方很暗，去過但現在看不到的地方稍暗。
   * 每個格子畫成小圖的一個像素，再平滑放大，邊緣就不會一格一格的。
   */
  private drawFog(ctx: CanvasRenderingContext2D, view: BattleView): void {
    const fog = view.fog;
    if (!fog) return;
    const small = this.fogCanvas;
    if (small.width !== fog.cols || small.height !== fog.rows) {
      small.width = fog.cols;
      small.height = fog.rows;
    }
    const sctx = small.getContext('2d')!;
    const image = sctx.createImageData(fog.cols, fog.rows);
    for (let r = 0; r < fog.rows; r++) {
      for (let c = 0; c < fog.cols; c++) {
        const state = fog.stateAt((c + 0.5) * fog.cell, (r + 0.5) * fog.cell);
        // 小圖的第一列是地圖的北邊
        image.data[((fog.rows - 1 - r) * fog.cols + c) * 4 + 3] = this.fogAlpha[state]!;
      }
    }
    sctx.putImageData(image, 0, 0);
    const top = this.toPixel({ x: 0, y: fog.rows * fog.cell });
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, top.x, top.y, fog.cols * fog.cell * this.scale, fog.rows * fog.cell * this.scale);
  }

  private zone(ctx: CanvasRenderingContext2D, zone: Zone, done: boolean): void {
    const p = this.toPixel(zone.center);
    ctx.strokeStyle = done ? STYLE.taken : STYLE.zone;
    ctx.lineWidth = 2;
    ctx.setLineDash(done ? [] : [4, 3]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(5, zone.radius * this.scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
  }
}
