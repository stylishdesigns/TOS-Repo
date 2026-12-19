// Batch 232: a facility that switched its access code off signs in from the
// access-code gate without a code.
//
// The user's report: their centre does not use an access code ("I've been
// logging in without a code since"), yet entering through the landing login
// button still landed on the "Which facility?" gate demanding a 6-digit
// code. The door path already honours the toggle (a code-off facility goes
// straight from its own page address to sign-in), but the gate had no way
// to identify a facility without a code. The gate now offers a name path:
// the visitor types the facility's name, a new public lookup answers only
// for a facility whose access code is switched off, and a facility that
// still requires its code is sent back to the code box.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const server = p('src/server/extendedRoutes.ts');
const gate = p('src/components/auth/CentreCodeGate.tsx');
const app = p('src/App.tsx');
const appCtx = p('src/context/AppContext.tsx');

// ---- 1. the server lookup: name -> centre, only for code-off facilities
ok(server.includes("app.get('/api/public/centre-by-name'"), 'the public centre-by-name route exists');
const byName = server.slice(server.indexOf("app.get('/api/public/centre-by-name'"), server.indexOf('centre-by-name') > -1 ? server.indexOf('PUBLIC: current published question-bank pointer', server.indexOf("app.get('/api/public/centre-by-name'")) : -1);
ok(byName.includes('slugifyName(raw)'), 'the name lookup slugifies the typed name the same way the door does');
ok(byName.includes("countRateLimit(`code-lookup-"), 'the name lookup rides the same rate-limit bucket as code lookups');
ok(byName.includes('c.accessCodeRequired === true') && byName.includes('requiresCode: true'), 'a facility that requires its code answers requiresCode instead of opening');
ok(byName.includes('accessCodeRequired: false'), 'the code-off payload states the code is off');
ok(byName.includes('suspended: c.status'), 'the name lookup still flags a suspended facility');
ok(byName.includes('No facility found with that name'), 'an unknown name gets a spelling-nudge error');
ok(!byName.includes('accessCodes'), 'the name lookup never consults the accessCodes collection');

// ---- 2. the gate: the name path sits beside the code path
ok(gate.includes("My facility doesn't use a code"), 'the code form offers the no-code path');
ok(gate.includes('nameMode && !lockedCentre ? ('), 'the name form only opens outside a bound facility app');
ok(gate.includes('aria-label="Facility name"'), 'the name field is labelled for screen readers');
ok(gate.includes('/api/public/centre-by-name'), 'the name form calls the new lookup');
ok(gate.includes('data.requiresCode') && gate.includes('setNameMode(false)'), 'a requiresCode answer closes the name form');
ok(gate.includes("I have an access code instead"), 'the name form can go back to the code');
ok(gate.includes("Type your facility's name and we will take you straight to its sign-in page."), 'the helper text follows the active mode');
ok(gate.includes('Wrong facility? Change the name'), 'the reset line follows the active mode');
ok(gate.includes("setPendingCode('');"), 'the name path enters with an empty code, like a door that skipped the gate');
ok(!gate.slice(gate.indexOf('const handleNameLookup'), gate.indexOf('const reset =')).includes('lockedCentre'), 'the name lookup never claims a bound facility');

// ---- 3. nothing else moved
ok(app.includes('facility.accessCodeRequired === false'), 'the door still skips the gate for a code-off facility');
ok(appCtx.includes('centreId && !code.trim() ? { centreId } : { code }'), 'centre entry still accepts a centre-only call with no code');
ok(server.includes("app.get('/api/public/centre-by-code'"), 'the access-code lookup still stands');
ok(gate.includes('/api/public/centre-by-code'), 'the code form still uses the access-code lookup');

console.log(`batch232: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
