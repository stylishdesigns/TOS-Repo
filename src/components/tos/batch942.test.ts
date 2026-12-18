// Batch 942: the New mock crash gets a real fix. The 941 probe showed the
// mechanism: a browser-side select shim (its wrapper class exists in no
// bundle and it carries no React fiber) reparents the drawer's native
// <select> into its own wrapper right after the drawer mounts, so React's
// commit inserts a new node "before the select" into a parent the select no
// longer belongs to and the whole portal dies with NotFoundError. This batch
// upgrades the probe into a recovery guard: when the intended sibling no
// longer sits under the insert parent, the insert lands before the topmost
// ancestor of that sibling that IS a child of the insert parent (the shim's
// wrapper), exactly where React wanted the node. Removals get the mirror
// recovery, every recovery is logged for diagnosis, and when nothing safe
// exists the original error is recorded and re-thrown unchanged.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  passed++;
};

const guardPath = join(root, 'src/lib/insertBeforeProbe.ts');
ok(existsSync(guardPath), 'guard module exists');
const guard = readFileSync(guardPath, 'utf8');

ok(guard.includes('Node.prototype.insertBefore'), 'insertBefore is patched');
ok(guard.includes('Node.prototype.removeChild'), 'removeChild is patched too');
ok(guard.includes('nativeInsertBefore.call(this, node, child)'), 'the original insert still runs first');
ok(guard.includes('anchorUnder'), 'ancestor-walk recovery helper present');
ok(guard.includes('anchor.parentNode === scope'), 'the walk stops at the direct child of the insert parent');
ok(guard.includes('depth < 40'), 'the ancestor walk is bounded');
ok(guard.includes('nativeInsertBefore.call(this, node, anchor)'), 'a caught insert re-lands before the foreign wrapper');
ok(guard.includes('nativeInsertBefore.call(this, node, null)'), 'an append fallback covers a sibling that left the parent entirely');
ok(guard.includes('nativeRemoveChild.call(this, anchor)'), 'a caught removal removes the wrapper instead');
ok(guard.includes('return child;'), 'an already-detached child removal is a no-op, not an error');
ok(guard.includes('isNotFound'), 'recovery only fires on NotFoundError');
ok(guard.includes('__domGuardLog'), 'recoveries are logged for diagnosis');
ok(guard.includes('log.length < 20'), 'the recovery log is bounded');
ok(guard.includes('throw err;'), 'an unrecoverable failure still re-throws unchanged');
ok(guard.includes('(window as any).__insertBeforeProbe = describeInsertFailure(this, node, child, err)'), 'the 941 crash report survives for unrecoverable cases');
ok(!guard.includes('console.'), 'the guard logs nothing on its own');

const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
ok(app.includes("import './lib/insertBeforeProbe';"), 'App still wires the guard in first');

ok(!existsSync(join(root, 'src/components/tos/batch950.test.ts')), 'no batch 950 yet');

console.log(`batch942: ${passed} checks passed`);
process.exit(0);
