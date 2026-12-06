import type { DoorState, ObjectDef } from './data/script';
import type { Vec2 } from './math';
import type { NavGrid } from './nav/grid';
import type { StateHasher } from './stateHash';
import type { TerrainQuery } from './terrain/heightfield';
import type { Obstacle } from './terrain/mapData';

/** 門的狀態 */
export interface DoorView {
  readonly state: DoorState;
  readonly locked: boolean;
  readonly hp: number;
  readonly maxHp: number;
}

/** 外部可讀的物件狀態（SPEC §22） */
export interface ObjectView {
  readonly def: ObjectDef;
  /** 物件的範圍；門關著時就是擋路的方塊 */
  readonly box: Obstacle;
  readonly enabled: boolean;
  /** 只能互動一次的物件已經用過 */
  readonly used: boolean;
  readonly door: DoorView | null;
}

interface DoorMut {
  state: DoorState;
  locked: boolean;
  hp: number;
  readonly maxHp: number;
}

interface ObjectMut extends ObjectView {
  enabled: boolean;
  used: boolean;
  readonly door: DoorMut | null;
}

/** 門的開關結果：成功、狀態沒變、門口有人所以關不上、門已經破了 */
export type DoorChange = 'ok' | 'same' | 'occupied' | 'broken';

/** 點到方塊邊緣的水平距離；在裡面是 0 */
export function boxDistance(p: Vec2, o: Obstacle): number {
  return Math.hypot(Math.max(o.x - p.x, 0, p.x - o.x - o.w), Math.max(o.y - p.y, 0, p.y - o.y - o.h));
}

/**
 * 關卡裡可以互動的物件和門（SPEC §22）。
 * 關著的門擋路、擋視線也擋箭：放進共用的障礙物清單，並更新尋路格。
 */
export class WorldObjects {
  readonly list: readonly ObjectMut[];
  private readonly baseCount: number;

  constructor(
    defs: readonly ObjectDef[],
    terrain: TerrainQuery,
    /** 和戰鬥、視線共用的障礙物清單；這裡會加入或移除關著的門 */
    private readonly blockers: Obstacle[],
    private readonly grid: NavGrid,
    /** 地形改變後要做的事（例如讓失敗的尋路馬上可以重試） */
    private readonly changed: () => void,
  ) {
    this.baseCount = blockers.length;
    this.list = defs.map((def) => {
      const ground = terrain.heightAt(def.pos.x, def.pos.y);
      const box = { x: def.pos.x - def.w / 2, y: def.pos.y - def.h / 2, w: def.w, h: def.h, bottom: ground - 0.5, top: ground + def.height };
      const door = def.door ? { state: def.door.open ? ('open' as const) : ('closed' as const), locked: def.door.locked ?? false, hp: def.door.hp, maxHp: def.door.hp } : null;
      return { def, box, enabled: !def.disabled, used: false, door };
    });
    if (this.list.some((o) => o.door?.state === 'closed')) this.sync();
  }

  find(id: string): ObjectMut | undefined {
    return this.list.find((o) => o.def.id === id);
  }

  /** 關著的門 */
  get closedDoors(): readonly ObjectMut[] {
    return this.list.filter((o) => o.door?.state === 'closed');
  }

  /** 現在能不能和這個物件互動；上鎖或破掉的門不行 */
  usable(o: ObjectView): boolean {
    if (!o.enabled) return false;
    if (o.door) return o.door.state !== 'broken' && !o.door.locked;
    return !(o.def.once && o.used);
  }

  /** 開門或關門；occupants 是現在在場的人的位置和半徑，門口有人時關不上 */
  setOpen(o: ObjectMut, open: boolean, occupants: readonly { pos: Vec2; radius: number }[]): DoorChange {
    const d = o.door;
    if (!d) return 'same';
    if (d.state === 'broken') return 'broken';
    const want = open ? 'open' : 'closed';
    if (d.state === want) return 'same';
    if (!open && occupants.some((u) => boxDistance(u.pos, o.box) < u.radius)) return 'occupied';
    d.state = want;
    this.sync();
    return 'ok';
  }

  setLocked(o: ObjectMut, locked: boolean): void {
    if (o.door) o.door.locked = locked;
  }

  /** 打門；回傳 true 代表這一下把門打破 */
  damage(o: ObjectMut, amount: number): boolean {
    const d = o.door;
    if (!d || d.state !== 'closed') return false;
    d.hp = Math.max(0, d.hp - amount);
    if (d.hp > 0) return false;
    d.state = 'broken';
    this.sync();
    return true;
  }

  /** 把關著的門放進障礙物清單，並重新計算尋路格 */
  private sync(): void {
    const closed = this.closedDoors.map((o) => o.box);
    this.blockers.length = this.baseCount;
    this.blockers.push(...closed);
    this.grid.setDynamic(closed);
    this.changed();
  }

  hashInto(h: StateHasher): void {
    h.num(this.list.length);
    for (const o of this.list) {
      h.str(o.def.id).bool(o.enabled).bool(o.used);
      if (o.door) h.str(o.door.state).bool(o.door.locked).num(o.door.hp);
    }
  }
}
