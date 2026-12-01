/**
 * 狀態雜湊：逐位元組計算兩組 32 位元 FNV-1a，用來比對兩次模擬是否完全相同。
 * 浮點數取完整的 64 位元，所以極小的差異也會被發現。只用來測試，不是安全用途。
 */
export class StateHasher {
  private a = 0x811c9dc5;
  private b = 0x1b873593;
  private readonly buf = new DataView(new ArrayBuffer(8));

  private byte(v: number): void {
    this.a = Math.imul(this.a ^ v, 0x01000193) >>> 0;
    this.b = Math.imul(this.b ^ v, 0x01000197) >>> 0;
  }

  num(v: number): this {
    this.buf.setFloat64(0, v);
    for (let i = 0; i < 8; i++) this.byte(this.buf.getUint8(i));
    return this;
  }

  bool(v: boolean): this {
    this.byte(v ? 1 : 0);
    return this;
  }

  str(v: string): this {
    this.num(v.length);
    for (let i = 0; i < v.length; i++) this.num(v.charCodeAt(i));
    return this;
  }

  digest(): string {
    return this.a.toString(16).padStart(8, '0') + this.b.toString(16).padStart(8, '0');
  }
}
