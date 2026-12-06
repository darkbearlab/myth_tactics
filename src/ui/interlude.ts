import { button, el } from './dom';
import type { InterludeDef, MapPoint, PlaceId } from './story';
import { FORESTS, LAKE, LAND, PLACES } from './story';
import { TEXT } from './text';

/** 過場的節奏（秒）【暫定】：鏡頭縮放多久、第一行何時出現、之後每行間隔 */
const TIMING = { zoom: 2.6, firstLine: 0.9, lineGap: 1.8 } as const;

const MAP_SIZE = { w: 100, h: 70 } as const;

const COLORS = {
  sea: '#141b1f',
  land: '#3a3f33',
  coast: '#6d7461',
  lake: '#1d2a30',
  forest: '#2a3226',
  traveled: '#8b8a78',
  route: '#d8c48a',
  place: '#c9c3a8',
  label: '#d9d4bf',
} as const;

const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

interface ViewBox {
  readonly cx: number;
  readonly cy: number;
  /** 畫面上 1 個地圖格子是幾個像素 */
  readonly scale: number;
}

function fit(points: readonly MapPoint[], w: number, h: number, pad: number): ViewBox {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs) - pad;
  const maxX = Math.max(...xs) + pad;
  const minY = Math.min(...ys) - pad;
  const maxY = Math.max(...ys) + pad;
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, scale: Math.min(w / (maxX - minX), h / (maxY - minY)) };
}

/**
 * 戰鬥之間的過場（SPEC §18.1）：世界地圖從全圖縮放到接下來的路線，旁白一行一行出現。
 * 按「跳過」或 Esc 立刻結束；文字全部出現後按「繼續」、Enter 或空白鍵結束。
 */
export function playInterlude(root: HTMLElement, scene: InterludeDef, traveled: readonly (readonly PlaceId[])[], onDone: () => void): void {
  const T = TEXT.interlude;
  const canvas = el('canvas', 'interlude-map');
  const lines = el('div', 'interlude-lines');
  const next = button('interlude-next', T.next, () => finish(), 'primary');
  const skip = button('interlude-skip', T.skip, () => finish());
  next.hidden = true;
  const box = el('section', 'interlude', canvas, el('aside', 'interlude-text', el('h1', '', scene.title), lines, el('div', 'buttons', skip, next)));
  root.append(box);
  const ctx = canvas.getContext('2d');
  const route = scene.route.map((id) => PLACES[id].at);
  const start = performance.now();
  let shown = 0;
  let done = false;
  let frame = 0;

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && shown >= scene.lines.length)) {
      e.preventDefault();
      e.stopPropagation();
      finish();
    }
  };
  window.addEventListener('keydown', onKey, true);

  function finish(): void {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', onKey, true);
    box.remove();
    onDone();
  }

  function draw(now: number): void {
    if (done) return;
    const t = (now - start) / 1000;
    while (shown < scene.lines.length && t >= TIMING.firstLine + shown * TIMING.lineGap) {
      lines.append(el('p', 'interlude-line', scene.lines[shown]!));
      shown++;
    }
    if (shown >= scene.lines.length && next.hidden) {
      next.hidden = false;
      skip.hidden = true;
    }
    if (ctx) render(ctx, Math.min(1, t / TIMING.zoom));
    frame = requestAnimationFrame(draw);
  }

  function render(g: CanvasRenderingContext2D, k: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const whole = fit([{ x: 0, y: 0 }, { x: MAP_SIZE.w, y: MAP_SIZE.h }], w, h, 0);
    const close = fit(route, w, h, 18);
    const e = ease(k);
    const view: ViewBox = {
      cx: whole.cx + (close.cx - whole.cx) * e,
      cy: whole.cy + (close.cy - whole.cy) * e,
      scale: whole.scale + (close.scale - whole.scale) * e,
    };
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = COLORS.sea;
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(view.scale, view.scale);
    g.translate(-view.cx, -view.cy);
    const px = 1 / view.scale;
    const shape = (pts: readonly MapPoint[]): void => {
      g.beginPath();
      pts.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      g.closePath();
    };
    shape(LAND);
    g.fillStyle = COLORS.land;
    g.fill();
    g.strokeStyle = COLORS.coast;
    g.lineWidth = 2 * px;
    g.stroke();
    for (const f of FORESTS) {
      g.beginPath();
      g.arc(f.at.x, f.at.y, f.r, 0, Math.PI * 2);
      g.fillStyle = COLORS.forest;
      g.fill();
    }
    shape(LAKE);
    g.fillStyle = COLORS.lake;
    g.fill();
    const path = (pts: readonly MapPoint[]): void => {
      g.beginPath();
      pts.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
    };
    // 走過的路
    g.strokeStyle = COLORS.traveled;
    g.lineWidth = 2 * px;
    g.setLineDash([]);
    for (const r of traveled) {
      path(r.map((id) => PLACES[id].at));
      g.stroke();
    }
    // 接下來的路：隨鏡頭縮放一路畫出來
    const drawn = partial(route, Math.min(1, k * 1.2));
    path(drawn);
    g.strokeStyle = COLORS.route;
    g.lineWidth = 3 * px;
    g.setLineDash([8 * px, 6 * px]);
    g.stroke();
    g.setLineDash([]);
    const head = drawn[drawn.length - 1];
    if (head) {
      g.beginPath();
      g.arc(head.x, head.y, 5 * px, 0, Math.PI * 2);
      g.fillStyle = COLORS.route;
      g.fill();
    }
    // 地點
    const visible = new Set<PlaceId>([...traveled.flat(), ...scene.route]);
    g.font = `${14 * px}px sans-serif`;
    g.textBaseline = 'middle';
    for (const id of visible) {
      const { at, name } = PLACES[id];
      g.beginPath();
      g.arc(at.x, at.y, 3.5 * px, 0, Math.PI * 2);
      g.fillStyle = COLORS.place;
      g.fill();
      g.fillStyle = COLORS.label;
      g.fillText(name, at.x + 7 * px, at.y);
    }
    g.restore();
  }

  frame = requestAnimationFrame(draw);
}

/** 路線從頭畫到 k（0～1）的位置 */
function partial(pts: readonly MapPoint[], k: number): MapPoint[] {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
  let rest = seg.reduce((a, b) => a + b, 0) * k;
  const out: MapPoint[] = [pts[0]!];
  for (let i = 0; i < seg.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (rest >= seg[i]!) {
      out.push(b);
      rest -= seg[i]!;
      continue;
    }
    const f = seg[i]! > 0 ? rest / seg[i]! : 0;
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    break;
  }
  return out;
}
