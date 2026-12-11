// Batch 304: the origin guard trusts sec-fetch-site for real browser posts.
// Batch 303's comma-list read was the right hardening but the wrong theory:
// through the cutover proxy chain the browser's own site host never reaches
// the guard at all (the Netlify proxy re-hosts the request and the Cloud Run
// front end rebuilds x-forwarded-host from the re-hosted Host), so a browser
// post from the site itself was still refused with 403. Browsers send
// sec-fetch-site with every request and web pages cannot fake it, so the
// guard now reads it first: same-origin, none and same-site pass, cross-site
// is refused, and only a request without the header (a non-browser client)
// falls back to the batch 303 host-candidate match.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const server = readFileSync('server.ts', 'utf8');

// --- the guard still only gates mutating, tokenless requests ---
ok(server.includes('method !== "GET"') && server.includes('method !== "HEAD"') && server.includes('method !== "OPTIONS"'), 'guard: GET, HEAD and OPTIONS still pass untouched');
ok(server.includes('startsWith("Bearer ")'), 'guard: requests riding a Bearer token are still exempt');
ok(server.includes('if (origin && !bearer)'), 'guard: a request without an Origin header is still exempt');

// --- the sec-fetch-site signal ---
ok(server.includes('sec-fetch-site'), 'guard: sec-fetch-site is read');
ok(server.includes('siteHint === "cross-site"'), 'guard: a cross-site browser post is refused outright');
ok(server.includes('if (!siteHint)'), 'guard: a request without the header falls back to the host match');

// --- the batch 303 host-candidate match survives as the fallback ---
ok(server.includes('// batch 303: behind the cutover proxy chain'), 'guard: the batch 303 note still sits on the fallback');
ok(server.includes('forwardedRaw') && server.includes('.split(",")'), 'guard: x-forwarded-host is still split on commas in the fallback');
ok(server.includes('hostCandidates.includes(originHost)'), 'guard: the Origin host is still matched against every listed host in the fallback');
ok(!server.includes('originHost !== host'), 'guard: the whole-string equality stays gone');

// --- the refusal copy is unchanged ---
ok(server.includes('Cross-origin requests are not allowed on the API.'), 'guard: the refusal message is unchanged');

// 6. No batch number beyond 305 exists yet.
ok(!Array.from({ length: 24 }, (_, i) => 306 + i).some((n) => {
  try {
    return readFileSync(`src/components/tos/batch${n}.test.ts`, 'utf8').length > 0;
  } catch {
    return false;
  }
}), 'no batch number beyond 305 exists yet');

if (fails.length) {
  console.log(`batch304: ${pass} passed, ${fails.length} failed`);
  fails.forEach((f) => console.log('FAIL:', f));
  process.exit(1);
}
console.log(`batch304: ${pass} passed, 0 failed`);
