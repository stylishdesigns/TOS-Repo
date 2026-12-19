// Batch 941: the crash page gains the insertBefore probe's report. The New
// mock crash page showed only React's internal NotFoundError with no
// component stack (production drops it), so four identical crashes gave
// nothing to point at. This batch wraps the DOM's insertBefore in a silent
// probe: when the call throws, it records the insert parent, the node being
// inserted and the intended sibling, each with its React fiber chain
// (component names and host class names), and the crash page renders that
// report under the normal details. Normal commits pay one try/catch and
// nothing more; the probe stays completely silent unless insertBefore throws.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const probePath = join(root, 'src/lib/insertBeforeProbe.ts');
ok(existsSync(probePath), 'probe module exists');
const probe = readFileSync(probePath, 'utf8');

// the wrapper is real and wraps the DOM method itself
ok(probe.includes('Node.prototype.insertBefore'), 'wraps Node.prototype.insertBefore');
ok(probe.includes('nativeInsertBefore.call(this, node, child)'), 'delegates to the native method');
ok(probe.includes('catch (err)'), 'catches the throw');
ok(probe.includes('throw err;'), 're-throws so React still surfaces the error');
ok(probe.includes('(window as any).__insertBeforeProbe = describeInsertFailure(this, node, child, err)'), 'records the report on window');

// the report carries the parts that point at the JSX
ok(probe.includes('fiberChainOf'), 'fiber chain helper present');
ok(probe.includes('__reactFiber$'), 'reads the React fiber off the DOM node');
ok(probe.includes('f.memoizedProps?.className'), 'carries host class names');
ok(probe.includes("parts.join(' <- ')"), 'chain is a readable sequence');
ok(probe.includes('parentIsInsertParent: beforeParent === parent'), 'flags whether the sibling still lives under the insert parent');
ok(probe.includes('actualParent: describeEl(beforeParent)'), 'records where the sibling actually lives');
ok(probe.includes('inDoc: e.isConnected'), 'records whether each node is still connected');
ok(probe.includes('depth < 40'), 'chain walk is bounded');
ok(probe.includes('Never mask the real error'), 'probe failure never masks the real error');
ok(!probe.includes('console.'), 'probe logs nothing on its own');

// App.tsx wires it in and the crash page renders it
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
ok(app.includes("import './lib/insertBeforeProbe';"), 'App imports the probe for its side effect');
ok(app.includes("(typeof window !== 'undefined' && (window as any).__insertBeforeProbe) ? `insertBefore probe:"), 'crash details include the probe report when it fired');
ok(app.includes('JSON.stringify((window as any).__insertBeforeProbe, null, 1)'), 'report renders as formatted JSON');

console.log(`batch941: ${passed} checks passed`);
process.exit(0);
