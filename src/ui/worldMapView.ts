import { button, el } from './dom';
import type { MapPoint } from './story';
import { FORESTS, LAKE, LAND } from './story';

/**
 * 世界地圖原型的畫面（SPEC §23）：左邊是地圖，右邊是目前選的地點。
 * 只負責畫和回報點擊；規則和文字由 app 層算好傳進來。
 */

export interface MapNodeView {
  readonly id: string;
  readonly name: string;
  readonly at: MapPoint;
  readonly here: boolean;
  readonly blocked: boolean;
  /** 聽到傳聞的地點畫一個記號 */
  readonly rumor: boolean;
  /** 選到這個地點時，右邊顯示的說明 */
  readonly lines: readonly string[];
  /** 城鎮：陷落（郊外是難民營）或已收復；不是城鎮是 null */
  readonly town: 'fallen' | 'retaken' | null;
  /** 選到這個地點時可以做的事（前往、打通道路、收復、進城…） */
  readonly actions: readonly MapAction[];
  /** 收復的城鎮裡有還沒聽過的酒館傳聞：畫紅點 */
  readonly news?: boolean;
}

export interface MapAction {
  readonly id: string;
  readonly text: string;
  readonly primary?: boolean;
  readonly disabled?: boolean;
  /** 按鈕右上角的紅點（例如酒館有新的傳聞） */
  readonly badge?: boolean;
  readonly run: () => void;
}

export interface MapRoadView {
  readonly a: MapPoint;
  readonly b: MapPoint;
  readonly fog: boolean;
  readonly locked: boolean;
  readonly days: number;
}

export interface WorldMapModel {
  readonly title: string;
  readonly status: readonly string[];
  readonly nodes: readonly MapNodeView[];
  readonly roads: readonly MapRoadView[];
  /** 霧心的位置：畫成一團霧 */
  readonly fogHeart: MapPoint | null;
}

export interface WorldMapHandlers {
  onPrep(): void;
  onQuit(): void;
  prepText: string;
  quitText: string;
}

const MAP = { w: 100, h: 70 } as const;

const COLORS = {
  sea: '#11161a',
  land: '#353a2f',
  coast: '#5d6353',
  lake: '#1a252b',
  forest: '#262d22',
  road: '#b9a77a',
  fogRoad: 'rgb(150 156 150 / 45%)',
  locked: '#8a4a3c',
  node: '#c9c3a8',
  here: '#e8c77c',
  rumor: '#e8a060',
  badge: '#e0402e',
  selected: '#f4ead2',
  label: '#d9d4bf',
  fallen: '#7a3a30',
  retaken: '#d8b56a',
  camp: '#c9b48a',
} as const;

export class WorldMapView {
  private readonly canvas = el('canvas', 'world-canvas');
  private readonly side = el('aside', 'world-side');
  private readonly root = el('section', 'world-map', this.canvas, this.side);
  private model: WorldMapModel | null = null;
  private handlers: WorldMapHandlers | null = null;
  private selected: string | null = null;
  private readonly onResize = (): void => this.draw();

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    // 放在對話視窗前面：戰鬥介面的標示被地圖蓋住，事件和結算的視窗蓋在地圖上
    parent.insertBefore(this.root, parent.querySelector(':scope > .backdrop'));
    this.canvas.addEventListener('click', (e) => this.click(e));
  }

  show(model: WorldMapModel, handlers: WorldMapHandlers): void {
    this.model = model;
    this.handlers = handlers;
    if (!this.selected || !model.nodes.some((n) => n.id === this.selected)) this.selected = model.nodes.find((n) => n.here)?.id ?? null;
    if (this.root.hidden) window.addEventListener('resize', this.onResize);
    this.root.hidden = false;
    this.renderSide();
    this.draw();
  }

  hide(): void {
    if (!this.root.hidden) window.removeEventListener('resize', this.onResize);
    this.root.hidden = true;
  }

  private renderSide(): void {
    const m = this.model;
    const h = this.handlers;
    if (!m || !h) return;
    const node = m.nodes.find((n) => n.id === this.selected);
    const acts = (node?.actions ?? []).map((a) => {
      const b = button(a.id, a.text, a.run, a.primary ? 'primary' : '');
      b.disabled = a.disabled === true;
      if (a.badge) b.classList.add('badge');
      return b;
    });
    this.side.replaceChildren(
      el('h1', '', m.title),
      ...m.status.map((s) => el('p', 'world-status', s)),
      el('div', 'world-place', ...(node ? [el('h2', '', node.name), ...node.lines.map((l) => el('p', '', l))] : [])),
      el('div', 'buttons', ...acts),
      el('div', 'buttons', button('world-prep', h.prepText, () => h.onPrep()), button('world-quit', h.quitText, () => h.onQuit())),
    );
  }

  /** 點地圖：選最近的地點 */
  private click(e: MouseEvent): void {
    const m = this.model;
    if (!m) return;
    const rect = this.canvas.getBoundingClientRect();
    const view = this.view(rect.width, rect.height);
    let best: { id: string; d: number } | null = null;
    for (const n of m.nodes) {
      const x = (n.at.x - view.cx) * view.scale + rect.width / 2;
      const y = (n.at.y - view.cy) * view.scale + rect.height / 2;
      const d = Math.hypot(x - (e.clientX - rect.left), y - (e.clientY - rect.top));
      if (d < 28 && (!best || d < best.d)) best = { id: n.id, d };
    }
    if (!best) return;
    this.selected = best.id;
    this.renderSide();
    this.draw();
  }

  private view(w: number, h: number): { cx: number; cy: number; scale: number } {
    return { cx: MAP.w / 2 + 3.5, cy: MAP.h / 2 + 3, scale: Math.min(w / 72, h / 58) };
  }

  private draw(): void {
    const m = this.model;
    const g = this.canvas.getContext('2d');
    if (!m || !g) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const v = this.view(w, h);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = COLORS.sea;
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(v.scale, v.scale);
    g.translate(-v.cx, -v.cy);
    const px = 1 / v.scale;
    const shape = (pts: readonly MapPoint[]): void => {
      g.beginPath();
      pts.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      g.closePath();
    };
    shape(LAND);
    g.fillStyle = COLORS.land;
    g.fill();
    g.strokeStyle = COLORS.coast;
    g.lineWidth = 1.5 * px;
    g.stroke();
    g.fillStyle = COLORS.forest;
    for (const f of FORESTS) {
      g.beginPath();
      g.arc(f.at.x, f.at.y, f.r, 0, Math.PI * 2);
      g.fill();
    }
    shape(LAKE);
    g.fillStyle = COLORS.lake;
    g.fill();
    // 霧心：一團越往外越淡的灰霧
    if (m.fogHeart) {
      const r = 16;
      const grad = g.createRadialGradient(m.fogHeart.x, m.fogHeart.y, 0, m.fogHeart.x, m.fogHeart.y, r);
      grad.addColorStop(0, 'rgb(170 176 176 / 75%)');
      grad.addColorStop(0.45, 'rgb(150 158 160 / 35%)');
      grad.addColorStop(1, 'rgb(150 158 160 / 0%)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(m.fogHeart.x, m.fogHeart.y, r, 0, Math.PI * 2);
      g.fill();
    }
    // 道路：散開霧的是實線，在霧裡的是淡淡的虛線，要聲望的是暗紅色
    for (const r of m.roads) {
      g.beginPath();
      g.moveTo(r.a.x, r.a.y);
      g.lineTo(r.b.x, r.b.y);
      g.setLineDash(r.fog ? [1.2, 1] : []);
      g.strokeStyle = r.locked ? COLORS.locked : r.fog ? COLORS.fogRoad : COLORS.road;
      g.lineWidth = (r.fog ? 1.6 : 2.4) * px;
      g.stroke();
      g.setLineDash([]);
      const mx = (r.a.x + r.b.x) / 2;
      const my = (r.a.y + r.b.y) / 2;
      g.fillStyle = 'rgb(17 22 26 / 85%)';
      g.beginPath();
      g.arc(mx, my, 8 * px, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = r.fog ? '#a9aca4' : COLORS.label;
      g.font = `${11 * px}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(r.days), mx, my + 0.5 * px);
    }
    for (const n of m.nodes) {
      const sel = n.id === this.selected;
      if (n.town) {
        // 城鎮畫成方塊：陷落是暗紅色，旁邊有難民營的小帳篷；收復是金色
        const r = (n.here ? 7 : 6) * px;
        g.fillStyle = n.town === 'retaken' ? COLORS.retaken : COLORS.fallen;
        g.fillRect(n.at.x - r, n.at.y - r, 2 * r, 2 * r);
        g.strokeStyle = n.here ? COLORS.here : '#1b1a18';
        g.lineWidth = 1.5 * px;
        g.strokeRect(n.at.x - r, n.at.y - r, 2 * r, 2 * r);
        if (n.news) {
          g.beginPath();
          g.arc(n.at.x + r, n.at.y - r, 3.5 * px, 0, Math.PI * 2);
          g.fillStyle = COLORS.badge;
          g.fill();
        }
        if (n.town === 'fallen') {
          const tx = n.at.x - r - 7 * px;
          const ty = n.at.y + r;
          g.beginPath();
          g.moveTo(tx - 5 * px, ty);
          g.lineTo(tx, ty - 8 * px);
          g.lineTo(tx + 5 * px, ty);
          g.closePath();
          g.fillStyle = COLORS.camp;
          g.fill();
        }
      } else {
        g.beginPath();
        g.arc(n.at.x, n.at.y, (n.here ? 7 : 5) * px, 0, Math.PI * 2);
        g.fillStyle = n.blocked ? '#555b5c' : n.here ? COLORS.here : COLORS.node;
        g.fill();
      }
      if (sel) {
        g.strokeStyle = COLORS.selected;
        g.lineWidth = 2 * px;
        g.beginPath();
        g.arc(n.at.x, n.at.y, 11 * px, 0, Math.PI * 2);
        g.stroke();
      }
      if (n.rumor) {
        g.fillStyle = COLORS.rumor;
        g.font = `bold ${14 * px}px sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'bottom';
        g.fillText('!', n.at.x + 9 * px, n.at.y - 4 * px);
      }
      g.fillStyle = n.blocked ? '#e4e6e0' : COLORS.label;
      g.font = `${13 * px}px 'Noto Serif TC', serif`;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillText(n.name, n.at.x, n.at.y + 9 * px);
    }
    g.restore();
  }
}
