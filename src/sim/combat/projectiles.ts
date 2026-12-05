import { DT } from '../constants';
import { PROJECTILE_RULES } from '../data/combat';
import type { BlastDef, Team } from '../data/units';
import { MAX_BODY_RADIUS } from '../data/units';
import type { Vec3 } from '../math';
import type { StateHasher } from '../stateHash';
import type { UnitState } from '../unit';
import { segmentBox, segmentCapsule } from './geometry';
import type { CombatWorld } from './world';
import { bodyPoint } from './world';

/** 外部可讀的投射物狀態 */
export interface ProjectileView {
  readonly id: number;
  readonly shooterId: number;
  readonly team: Team;
  readonly pos: Vec3;
  readonly prevPos: Vec3;
  readonly velocity: Vec3;
  /** 碰到東西就爆炸；一般的箭是 null */
  readonly blast: BlastDef | null;
}

interface ProjectileState extends ProjectileView {
  pos: Vec3;
  prevPos: Vec3;
  velocity: Vec3;
  readonly origin: Vec3;
  readonly damage: number;
  /** 離手的一小段距離內不會碰到的人；發射時就固定 */
  readonly protectedIds: readonly number[];
  /** 閃過這支箭的人；之後不再碰到他們（SPEC §7.8） */
  readonly passed: number[];
  travelled: number;
  age: number;
}

export interface ProjectileHit {
  readonly shooterId: number;
  readonly target: UnitState;
  readonly damage: number;
  readonly point: Vec3;
  readonly velocity: Vec3;
  readonly origin: Vec3;
}

export interface ProjectileBlast {
  readonly shooterId: number;
  readonly damage: number;
  readonly blast: BlastDef;
  readonly point: Vec3;
  readonly velocity: Vec3;
  readonly origin: Vec3;
}

type Contact = { readonly t: number; readonly unit: UnitState | null };

/** 會飛的箭（SPEC §7.3）：不追蹤目標，只看實際先碰到什麼 */
export class Projectiles {
  private list: ProjectileState[] = [];
  private nextId = 1;

  constructor(
    private readonly world: CombatWorld,
    /** 回傳 false 代表目標閃過了，箭繼續飛 */
    private readonly onHit: (hit: ProjectileHit) => boolean,
    private readonly onBlast: (blast: ProjectileBlast) => void,
  ) {}

  get all(): readonly ProjectileView[] {
    return this.list;
  }

  launch(shooter: UnitState, from: Vec3, velocity: Vec3, damage: number, blast: BlastDef | null): void {
    const id = this.nextId++;
    const protectedIds = this.world.active
      .filter((u) => {
        const d2 = (u.pos.x - shooter.pos.x) ** 2 + (u.pos.y - shooter.pos.y) ** 2;
        return u === shooter || (u.team === shooter.team && d2 <= PROJECTILE_RULES.neighborDistance ** 2);
      })
      .map((u) => u.id);
    this.list.push({
      id,
      shooterId: shooter.id,
      team: shooter.team,
      pos: from,
      prevPos: from,
      velocity,
      origin: from,
      damage,
      blast,
      protectedIds,
      passed: [],
      travelled: 0,
      age: 0,
    });
    this.world.emit({ type: 'shot', unitId: shooter.id, projectileId: id });
  }

  update(): void {
    this.list = this.list.filter((p) => this.step(p));
  }

  /** 推進一拍；碰到東西、離開地圖或飛太久時回傳 false */
  private step(p: ProjectileState): boolean {
    p.prevPos = p.pos;
    if (++p.age > PROJECTILE_RULES.maxAge) return false;
    const dt = DT / PROJECTILE_RULES.substeps;
    for (let k = 0; k < PROJECTILE_RULES.substeps; k++) {
      const v = p.velocity;
      const g = PROJECTILE_RULES.gravity;
      const next = { x: p.pos.x + v.x * dt, y: p.pos.y + v.y * dt, z: p.pos.z + v.z * dt - 0.5 * g * dt * dt };
      const length = Math.sqrt((next.x - p.pos.x) ** 2 + (next.y - p.pos.y) ** 2 + (next.z - p.pos.z) ** 2);
      const at = (t: number): Vec3 => ({ x: p.pos.x + (next.x - p.pos.x) * t, y: p.pos.y + (next.y - p.pos.y) * t, z: p.pos.z + (next.z - p.pos.z) * t });
      let contact = this.firstContact(p, next, length);
      // 被閃過的箭照原本的路線繼續飛，可能打到後面的人（SPEC §7.8）
      while (contact?.unit && !p.blast) {
        const point = at(contact.t);
        if (this.onHit({ shooterId: p.shooterId, target: contact.unit, damage: p.damage, point, velocity: v, origin: p.origin })) {
          p.pos = point;
          return false;
        }
        p.passed.push(contact.unit.id);
        contact = this.firstContact(p, next, length);
      }
      if (contact) {
        const point = at(contact.t);
        p.pos = point;
        if (p.blast) this.onBlast({ shooterId: p.shooterId, damage: p.damage, blast: p.blast, point, velocity: v, origin: p.origin });
        else this.world.emit({ type: 'arrowLanded', projectileId: p.id, point, velocity: v });
        return false;
      }
      p.pos = next;
      p.velocity = { x: v.x, y: v.y, z: v.z - g * dt };
      p.travelled += length;
      if (!this.world.terrain.contains(next.x, next.y)) return false;
    }
    return true;
  }

  /** 這一小段最先碰到的東西；同時碰到時，依地形、障礙物、單位編號決定 */
  private firstContact(p: ProjectileState, next: Vec3, length: number): Contact | null {
    const w = this.world;
    let best: Contact | null = null;
    const keep = (t: number | null | undefined, unit: UnitState | null): void => {
      if (t !== null && t !== undefined && (!best || t < best.t)) best = { t, unit };
    };
    keep(w.terrain.raycast(p.pos, next)?.t, null);
    for (const o of w.obstacles) keep(segmentBox(p.pos, next, o), null);
    const midX = (p.pos.x + next.x) / 2;
    const midY = (p.pos.y + next.y) / 2;
    const near = w.index.near(midX, midY, length / 2 + MAX_BODY_RADIUS).sort((a, b) => a.id - b.id);
    for (const u of near) {
      if (u.status !== 'active' || p.passed.includes(u.id)) continue;
      const t = segmentCapsule(p.pos, next, { foot: bodyPoint(w, u.pos, 0), radius: u.def.radius, height: u.def.bodyHeight });
      if (t === null) continue;
      const safe = p.travelled + length * t <= PROJECTILE_RULES.safeDistance && p.protectedIds.includes(u.id);
      if (!safe) keep(t, u);
    }
    return best;
  }

  hashInto(h: StateHasher): void {
    h.num(this.nextId).num(this.list.length);
    for (const p of this.list) {
      h.num(p.id).num(p.shooterId).str(p.team).num(p.damage).num(p.travelled).num(p.age);
      h.num(p.blast?.radius ?? -1).num(p.blast?.edge ?? -1);
      for (const v of [p.pos, p.prevPos, p.velocity, p.origin]) h.num(v.x).num(v.y).num(v.z);
      for (const id of p.protectedIds) h.num(id);
      h.num(p.passed.length);
      for (const id of p.passed) h.num(id);
    }
  }
}
