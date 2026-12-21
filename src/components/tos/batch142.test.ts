import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const spec = read('../../../e2e/fill-subjects-backfill.spec.ts');
ok(spec.includes("test.skip(true, 'obsolete: the registry subject lists were filled manually"),
  'the backfill spec skips unconditionally');
ok(!spec.includes('test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD'),
  'the credentials-conditional skip is gone');
ok(spec.includes('RETIRED (batch 142'), 'the spec header records the retirement');
ok(!/test\((?!.*test\.skip)/.exec(spec) || spec.indexOf('test.skip(true') < spec.indexOf('await fetch'),
  'the skip runs before any network call in the spec');

const pkg = JSON.parse(read('../../../package.json'));

console.log(`batch142: ${passed} passed, 0 failed`);
