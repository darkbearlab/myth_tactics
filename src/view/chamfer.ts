import { BufferAttribute, BufferGeometry } from 'three';

/**
 * 有導角的方塊（SPEC §10.5）：八個角各自切掉一塊，每個角沿三個方向切多少都不一樣，
 * 邊緣看起來像手工砌的石頭和木頭，不是整齊的方塊。只是外觀，碰撞仍是地圖上的長方體。
 * 形狀：6 個面、12 條導角的斜邊、8 個角的小三角形，共 44 個三角形；中心在原點。
 * inset(corner, axis) 傳回那個角沿那個方向切多少（公尺），會被限制在該邊長的一部分以內。
 */
export function chamferBox(sx: number, sy: number, sz: number, inset: (corner: number, axis: number) => number, maxFrac = 0.4): BufferGeometry {
  const h = [sx / 2, sy / 2, sz / 2];
  // 每個角（編號 = x 位元 + y 位元×2 + z 位元×4）在三個面上的點
  const pts: number[][][] = [];
  for (let c = 0; c < 8; c++) {
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    const b = [0, 1, 2].map((a) => Math.min(Math.max(0, inset(c, a)), h[a]! * 2 * maxFrac));
    pts.push(
      [0, 1, 2].map((face) => [0, 1, 2].map((a) => s[a]! * (a === face ? h[a]! : h[a]! - b[a]!))),
    );
  }
  const tris: number[][][] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
    tris.push([a, b, c], [a, c, d]);
  };
  const corner = (bits: number[]): number => bits[0]! + bits[1]! * 2 + bits[2]! * 4;
  // 六個面：同一面的四個角，依順序繞一圈
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3;
    const v = (a + 2) % 3;
    for (const side of [0, 1]) {
      const ring = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([bu, bv]) => {
        const bits = [0, 0, 0];
        bits[a] = side;
        bits[u] = bu!;
        bits[v] = bv!;
        return pts[corner(bits)]![a]!;
      });
      quad(ring[0]!, ring[1]!, ring[2]!, ring[3]!);
    }
  }
  // 十二條斜邊：沿 a 方向的邊，兩端的角在另外兩個面上的點
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3;
    const v = (a + 2) % 3;
    for (const bu of [0, 1]) {
      for (const bv of [0, 1]) {
        const end = (ba: number): number[][] => {
          const bits = [0, 0, 0];
          bits[a] = ba;
          bits[u] = bu;
          bits[v] = bv;
          return pts[corner(bits)]!;
        };
        quad(end(0)[u]!, end(1)[u]!, end(1)[v]!, end(0)[v]!);
      }
    }
  }
  // 八個角的小三角形
  for (const p of pts) tris.push([p[0]!, p[1]!, p[2]!]);
  // 方塊是凸的：法線背向中心的三角形翻過來
  const pos = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => {
    const [p, q, r] = t as [number[], number[], number[]];
    const e1 = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!];
    const e2 = [r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!];
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const centre = [0, 1, 2].map((k) => (p[k]! + q[k]! + r[k]!) / 3);
    const flip = n[0]! * centre[0]! + n[1]! * centre[1]! + n[2]! * centre[2]! < 0;
    pos.set([...p, ...(flip ? r : q), ...(flip ? q : r)], i * 9);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
