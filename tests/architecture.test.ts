/** 架構紅線（SPEC §2.1、AGENTS §5）：檢查完整的引用路徑，不只是單一檔案的 import。 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..', 'src');

/** sim 和 roster 不能使用的全域名稱（瀏覽器、時間、平台） */
const FORBIDDEN_GLOBALS = new Set([
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'globalThis', 'self',
  'performance', 'Date', 'requestAnimationFrame', 'setTimeout', 'setInterval', 'queueMicrotask',
  'fetch', 'WebSocket', 'XMLHttpRequest', 'process', 'crypto', 'Intl',
]);

function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

/** import、export from、import type、import()、require() 都算引用 */
function importsOf(source: string): string[] {
  return ts.preProcessFile(source, true, true).importedFiles.map((f) => f.fileName);
}

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  return [base, `${base}.ts`, join(base, 'index.ts')].find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
}

function isInside(file: string, dir: string): boolean {
  return file.startsWith(dir + sep);
}

/** 從 entry 開始走訪所有直接和間接引用，回傳離開允許範圍的路徑 */
function leaks(entries: string[], allowed: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const queue = entries.map((file) => ({ file, path: [file] }));
  while (queue.length > 0) {
    const { file, path } = queue.shift()!;
    if (seen.has(file) || !file.endsWith('.ts')) continue;
    seen.add(file);
    for (const spec of importsOf(readFileSync(file, 'utf8'))) {
      const target = resolveImport(file, spec);
      if (!target || !allowed.some((d) => isInside(target, d))) {
        out.push([...path.map((p) => relative(SRC, p)), spec].join(' → '));
      } else queue.push({ file: target, path: [...path, target] });
    }
  }
  return out;
}

/** 找出禁用的全域名稱和 Math.random；物件的同名屬性不算 */
function forbiddenUses(source: string, name = 'sample.ts'): string[] {
  const out: string[] = [];
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.ES2022, true);
  const visit = (node: ts.Node): void => {
    const p = node.parent;
    if (ts.isIdentifier(node) && FORBIDDEN_GLOBALS.has(node.text)) {
      const isPropertyName =
        (ts.isPropertyAccessExpression(p) && p.name === node) ||
        ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p)) && p.name === node);
      if (!isPropertyName) out.push(node.text);
    }
    const isMathRandom =
      (ts.isPropertyAccessExpression(node) && node.expression.getText(sf) === 'Math' && node.name.text === 'random') ||
      (ts.isElementAccessExpression(node) && node.expression.getText(sf) === 'Math') ||
      // const { random } = Math、const m = Math 這類寫法也不行
      (ts.isVariableDeclaration(node) && node.initializer?.getText(sf) === 'Math');
    if (isMathRandom) out.push('Math.random');
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const SIM = join(SRC, 'sim');
const ROSTER = join(SRC, 'roster');

describe('架構紅線', () => {
  it('sim 的直接和間接引用都留在 sim 內，也不使用任何套件', () => {
    expect(tsFiles(SIM).length).toBeGreaterThan(5);
    expect(leaks(tsFiles(SIM), [SIM])).toEqual([]);
  });

  it('roster 只能引用自己和 sim（P4 才會建立）', () => {
    expect(leaks(tsFiles(ROSTER), [ROSTER, SIM])).toEqual([]);
  });

  it('sim 和 roster 不使用瀏覽器、時間或非種子亂數', () => {
    for (const f of [...tsFiles(SIM), ...tsFiles(ROSTER)]) {
      expect(forbiddenUses(readFileSync(f, 'utf8'), f), relative(SRC, f)).toEqual([]);
    }
  });

  it('畫面、輸入和介面拿不到可以改變戰鬥的 Battle 類別（只能引用型別）', () => {
    for (const dir of ['view', 'input', 'ui']) {
      for (const f of tsFiles(join(SRC, dir))) {
        const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.ES2022, true);
        for (const st of sf.statements) {
          if (!ts.isImportDeclaration(st) || !/\/sim\/battle$/.test((st.moduleSpecifier as ts.StringLiteral).text)) continue;
          const names = st.importClause?.namedBindings;
          const list = names && ts.isNamedImports(names) ? names.elements.map((e) => (e.propertyName ?? e.name).text) : ['*'];
          expect(st.importClause?.isTypeOnly, relative(SRC, f)).toBe(true);
          expect(list, relative(SRC, f)).not.toContain('Battle');
          expect(list, relative(SRC, f)).not.toContain('*');
        }
      }
    }
  });
});

describe('檢查工具本身抓得到違規', () => {
  it('各種引用寫法都會被找到', () => {
    const src = `import a from 'three'; import type { B } from './b'; export * from './c'; const d = import('./d');`;
    expect(importsOf(src).sort()).toEqual(['./b', './c', './d', 'three']);
  });

  it('間接引用到範圍外會回報完整路徑', () => {
    // app 會引用 sim，但不在允許範圍內；用 app 的檔案當起點，確認追得到第二層
    const found = leaks([join(SRC, 'app', 'p2Scenarios.ts')], [join(SRC, 'app')]);
    expect(found.some((p) => p.includes('../sim/battle'))).toBe(true);
    const deep = leaks([join(SRC, 'app', 'p2Scenarios.ts')], [join(SRC, 'app'), join(SIM, 'terrain'), join(SIM, 'data')]);
    expect(deep.some((p) => p.includes('heightfield.ts → ../math'))).toBe(true);
  });

  it('全域名稱和 Math.random 的變形會被找到，同名屬性不會誤報', () => {
    expect(forbiddenUses('globalThis.localStorage')).toEqual(['globalThis']);
    expect(forbiddenUses('const t = Date.now()')).toEqual(['Date']);
    expect(forbiddenUses('Math.random()')).toEqual(['Math.random']);
    expect(forbiddenUses('const { random } = Math')).toEqual(['Math.random']);
    expect(forbiddenUses("Math['random']()")).toEqual(['Math.random']);
    expect(forbiddenUses('const x = { window: 1 }; x.window; Math.sqrt(2)')).toEqual([]);
  });
});
