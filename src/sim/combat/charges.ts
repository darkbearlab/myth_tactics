import type { BlastDef, Team } from '../data/units';
import type { Vec2, Vec3 } from '../math';
import type { StateHasher } from '../stateHash';

/** 外部可讀的定時炸藥狀態 */
export interface ChargeView {
  readonly id: number;
  readonly ownerId: number;
  readonly team: Team;
  readonly pos: Vec3;
  readonly blast: BlastDef;
  readonly ticksLeft: number;
  readonly ticksTotal: number;
}

interface ChargeState extends ChargeView {
  ticksLeft: number;
  readonly damage: number;
}

export interface ChargeBlast {
  readonly ownerId: number;
  readonly pos: Vec3;
  readonly blast: BlastDef;
  readonly damage: number;
}

/** 地上的定時炸藥。放好後固定不動，放置者陣亡也照樣會爆炸。 */
export class Charges {
  private list: ChargeState[] = [];
  private nextId = 1;

  constructor(private readonly onBlast: (b: ChargeBlast) => void) {}

  get all(): readonly ChargeView[] {
    return this.list;
  }

  /** 回傳炸藥編號 */
  place(ownerId: number, team: Team, pos: Vec3, blast: BlastDef, damage: number, fuseTicks: number): number {
    const id = this.nextId++;
    this.list.push({ id, ownerId, team, pos, blast, damage, ticksLeft: fuseTicks, ticksTotal: fuseTicks });
    return id;
  }

  update(): void {
    for (const c of this.list) c.ticksLeft--;
    const due = this.list.filter((c) => c.ticksLeft <= 0);
    if (due.length === 0) return;
    this.list = this.list.filter((c) => c.ticksLeft > 0);
    for (const c of due) this.onBlast(c);
  }

  /** 找出會炸到這個位置、而且已經放了至少 noticeTicks 拍的炸藥；有多個時選最快爆炸的 */
  threatening(pos: Vec2, bodyRadius: number, noticeTicks: number): ChargeView | null {
    let best: ChargeView | null = null;
    for (const c of this.list) {
      if (c.ticksTotal - c.ticksLeft < noticeTicks) continue;
      const d = Math.sqrt((c.pos.x - pos.x) ** 2 + (c.pos.y - pos.y) ** 2) - bodyRadius;
      if (d <= c.blast.radius && (!best || c.ticksLeft < best.ticksLeft)) best = c;
    }
    return best;
  }

  hashInto(h: StateHasher): void {
    h.num(this.nextId).num(this.list.length);
    for (const c of this.list) {
      h.num(c.id).num(c.ownerId).str(c.team).num(c.pos.x).num(c.pos.y).num(c.pos.z);
      h.num(c.blast.radius).num(c.blast.edge).num(c.damage).num(c.ticksLeft).num(c.ticksTotal);
    }
  }
}
