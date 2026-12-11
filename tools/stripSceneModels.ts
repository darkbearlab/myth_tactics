/**
 * 把素材工作階段交的場景模型（local-assets/models/scene_v1/<類別>/*.glb）複製到 public/models/scene/，
 * 拿掉每個檔案裡重複的材質圖集，圖集只另外存一張 atlas.jpg（SPEC §10.5）。
 * 用法：npx tsx tools/stripSceneModels.ts
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = 'local-assets/models/scene_v1';
const OUT = 'public/models/scene';

interface View { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }
interface Gltf {
  buffers: { byteLength: number }[];
  bufferViews: View[];
  accessors: { bufferView?: number }[];
  images?: { bufferView?: number }[];
  textures?: unknown[];
  samplers?: unknown[];
  materials?: { pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
  [key: string]: unknown;
}

const pad4 = (n: number): number => (n + 3) & ~3;

function strip(glb: Buffer): { out: Buffer; image: Buffer | null } {
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8')) as Gltf;
  const bin = glb.subarray(20 + jsonLen + 8);
  let image: Buffer | null = null;
  const imageViews = new Set((json.images ?? []).map((i) => i.bufferView).filter((v): v is number => v !== undefined));
  for (const v of imageViews) {
    const view = json.bufferViews[v]!;
    image ??= Buffer.from(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
  }
  // 重新排列剩下的 bufferView
  const remap = new Map<number, number>();
  const views: View[] = [];
  const chunks: Buffer[] = [];
  let offset = 0;
  json.bufferViews.forEach((view, i) => {
    if (imageViews.has(i)) return;
    const data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    remap.set(i, views.length);
    views.push({ ...view, byteOffset: offset });
    chunks.push(data, Buffer.alloc(pad4(data.length) - data.length));
    offset += pad4(data.length);
  });
  for (const a of json.accessors) if (a.bufferView !== undefined) a.bufferView = remap.get(a.bufferView)!;
  json.bufferViews = views;
  json.buffers = [{ byteLength: offset }];
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) delete m.pbrMetallicRoughness?.baseColorTexture;
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonChunk = Buffer.concat([text, Buffer.alloc(pad4(text.length) - text.length, 0x20)]);
  const binChunk = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonChunk.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binChunk.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return { out: Buffer.concat([header, jh, jsonChunk, bh, binChunk]), image };
}

mkdirSync(OUT, { recursive: true });
let atlas: Buffer | null = null;
let count = 0;
for (const dir of readdirSync(SRC)) {
  const path = join(SRC, dir);
  if (dir.startsWith('_') || !statSync(path).isDirectory()) continue;
  for (const file of readdirSync(path).filter((f) => f.endsWith('.glb'))) {
    const { out, image } = strip(readFileSync(join(path, file)));
    atlas ??= image;
    writeFileSync(join(OUT, file), out);
    count++;
  }
}
if (atlas) writeFileSync(join(OUT, 'atlas.jpg'), atlas);
console.log(`${count} 個模型，圖集 ${atlas ? atlas.length : 0} bytes`);
