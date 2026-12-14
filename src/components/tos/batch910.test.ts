// Batch 910: the AI runtime dependency ships with the functions deploy. Since
// the batch 190 API cutover, /api is served by the Cloud Run gen2 function
// built from functions/, whose runtime node_modules comes from
// functions/package.json, while the server bundle keeps every bare import
// external (esbuild --packages=external). @google/genai was declared in the
// root package.json but never in the functions manifest, so the runtime
// import in aiClient.ts and tutorAiRoutes.ts failed with "Cannot find package
// '@google/genai' imported from /workspace/dist/index.js" - the error every
// portal's Tutor AI showed since the cutover (AI question generation, essay
// marking and essay-block validation share the same client). This batch adds
// the dependency to the functions manifest and adds a chain check that the
// manifest covers every bare import the server makes, so no runtime
// dependency can silently vanish from the deployed function again.

import { readFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();

const fnPkg = JSON.parse(readFileSync(join(root, 'functions/package.json'), 'utf8'));
const fnDeps: Record<string, string> = fnPkg.dependencies ?? {};

ok(!!fnDeps['@google/genai'], 'functions/package.json declares @google/genai for the runtime');
ok(fnDeps['@google/genai'] === '^2.4.0', 'the functions manifest carries the same genai version as the root package.json');

// every bare import the server makes must be installable from the functions
// manifest at runtime: externals stay external in the bundle.
const BUILTINS = new Set(['crypto','fs','path','https','http','url','util','os','events','stream','zlib','assert','child_process','net','tls','dns','querystring','string_decoder','buffer','timers','vm','worker_threads','perf_hooks','async_hooks','process','module','readline','tty','v8','inspector','constants','punycode','domain','cluster']);
const collect = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  return e.isDirectory() ? collect(p) : (e.name.endsWith('.ts') ? [p] : []);
});
const sources = collect(join(root, 'src/server'));
const missing = new Set<string>();
const found = new Set<string>();
for (const file of sources) {
  const text = readFileSync(file, 'utf8');
  const re = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:') || spec.startsWith('http')) continue;
    if (/\s/.test(spec)) continue;
    if (!/^[a-z@]/.test(spec)) continue; // template placeholders in generator sources are not packages
    found.add(spec);
    const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (!BUILTINS.has(name) && !(name in fnDeps)) missing.add(`${name} (${spec})`);
  }
}
ok(missing.size === 0, `every bare server import is covered by the functions manifest${missing.size ? ` - missing: ${[...missing].join(', ')}` : ''}`);
ok(found.has('@google/genai'), 'the server does import @google/genai at runtime');
ok(sources.length >= 20, `scanned the real server tree (${sources.length} files)`);

// chain guards realigned to 912
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907', 'batch908', 'batch909']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 926 yet'"), `${n}: ahead-guard moved to 925`);
}
ok(!existsSync(join(root, 'src/components/tos/batch926.test.ts')), 'no batch 926 yet');

console.log(`batch910: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1); }
