// Batch 303: the API origin guard reads x-forwarded-host as a comma list.
// Since the batch 190 cutover the browser never talks to the API host
// directly: /api is proxied to the tosApi Cloud Run function, and the proxy
// chain hands x-forwarded-host over as a comma list. The old guard compared
// the Origin host against the whole header string, so every mutating,
// tokenless request from a real browser (the public form posts: trial
// signup, username reservation, the facility email-confirmation OTP and the
// platform forgot-password flow) was refused with 403. The guard now
// compares the Origin host against every listed host, the way proposalPage
// already reads the same header.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const server = readFileSync('server.ts', 'utf8');

// --- the guard still only gates mutating, tokenless requests ---
ok(server.includes('method !== "GET"') && server.includes('method !== "HEAD"') && server.includes('method !== "OPTIONS"'), 'guard: GET, HEAD and OPTIONS still pass untouched');
ok(server.includes('startsWith("Bearer ")'), 'guard: requests riding a Bearer token are still exempt');
ok(server.includes('if (origin && !bearer)'), 'guard: a request without an Origin header is still exempt');

// --- the comma-list fix ---
ok(server.includes('// batch 303: behind the cutover proxy chain'), 'guard: the batch 303 note sits on the fix');
ok(server.includes('forwardedRaw') && server.includes('.split(",")'), 'guard: x-forwarded-host is split on commas');
ok(server.includes('hostCandidates.push(String(req.headers.host || ""))'), 'guard: the direct Host header stays a candidate');
ok(server.includes('hostCandidates.includes(originHost)'), 'guard: the Origin host is matched against every listed host');
ok(!server.includes('originHost !== host'), 'guard: the whole-string equality is gone');

// --- the refusal copy is unchanged ---
ok(server.includes('Cross-origin requests are not allowed on the API.'), 'guard: the refusal message is unchanged');

// --- the facility page reader keeps its own split (the convention) ---
const proposal = readFileSync('src/server/proposalPage.ts', 'utf8');
ok(proposal.includes("split(',')[0]"), 'guard: proposalPage keeps reading the header the same way');

// 6. No batch number beyond 312 exists yet.
ok(!Array.from({ length: 24 }, (_, i) => 313 + i).some((n) => {
  try {
    return readFileSync(`src/components/tos/batch${n}.test.ts`, 'utf8').length > 0;
  } catch {
    return false;
  }
}), 'no batch number beyond 312 exists yet');

if (fails.length) {
  console.log(`batch303: ${pass} passed, ${fails.length} failed`);
  fails.forEach((f) => console.log('FAIL:', f));
  process.exit(1);
}
console.log(`batch303: ${pass} passed, 0 failed`);
