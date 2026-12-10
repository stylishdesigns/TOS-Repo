// Batch 276: the student video and shorts feeds lose the 300-video cap. The
// cap sat between the subject scope and the subject query filter, so once a
// student's scoped library outgrew 300 (the English/accounting packs pushed
// this centre's past it), everything beyond the newest 300 fell off the list
// before the subject filter ever ran. The oldest subjects returned zero rows
// while their videos sat in the registry, and the console (uncapped) showed
// them all - the exact split the owner saw with Mathematics. The cap was
// never load-bearing: the lessons feed paginates 10 per page server-side, so
// the payload never grows with the library, and both routes already read the
// whole collection either way, so Firestore reads are unchanged.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');

// Segment helpers: a route's body runs from its app.get marker to the next
// app.get (or the next 200 lines when it is the last route in the file).
const body = (marker: string) => {
  const at = routes.indexOf(marker);
  if (at < 0) return '';
  const next = routes.indexOf("app.get('/", at + 10);
  return routes.slice(at, next < 0 ? at + 6000 : next);
};
const lessons = body("app.get('/api/student/video-resources'");
const shorts = body("app.get('/api/student/short-resources'");

// 1. The cap is gone from both student feeds.
ok(lessons.includes('slice(0, 300)') === false, 'the student video feed carries no 300-video cap');
ok(shorts.includes('slice(0, 300)') === false, 'the student shorts feed carries no 300-video cap');
ok(routes.includes('// Batch 276: the old 300-video cap is gone.'), 'the lessons cap removal carries its reason');
ok(routes.includes('// Batch 276: the shorts cap is gone with the lessons cap'), 'the shorts cap removal carries its reason');

// 2. The cap was the silent cut: the subject scope filter still runs, and
// pagination is still enforced on the server, so the payload stays page-sized.
ok(lessons.includes('const sv = subjectKey(v.subject);') && lessons.includes('if (!hit) hidden += 1;'), 'the subject scope filter still runs and still counts hidden');
ok(lessons.includes('const page = Math.max(1, Number.parseInt'), 'pagination is still parsed on the server');
ok(lessons.includes('.slice((page - 1) * limit, page * limit)'), 'the page is still cut server-side (10 per page), so unbounded scope never grows the payload');
ok(lessons.includes("const topics = Array.from(new Set(rows.map((v) => String(v.topic || '').trim()).filter(Boolean)))"), 'the topic dropdown is still built from the rows the student can watch');
ok(shorts.includes('return subjects.some((s) => s.toLowerCase() === subj.toLowerCase());\n      });'), 'the shorts subject scope still ends the filter chain');
ok(shorts.includes('res.json({ ok: true, shorts });'), 'the shorts feed still answers in one response');

// 3. The exam scope still precedes the subject scope (batch 241 order kept).
const examAt = lessons.indexOf('const examScoped = videoClassesOff ? [] : all.filter((v) => {');
const subjAt = lessons.indexOf('const videos = (subjectStrings.length');
ok(examAt >= 0 && subjAt > examAt, 'the exam filter still runs before the subject scope');

// 4. The string clamps that legitimately use slice(0, 300) elsewhere stay put.
ok((routes.match(/\.slice\(0, 300\)/g) || []).length === 5, 'only the five string clamps keep a slice(0, 300) (user-agent and decline reasons)');

// 5. The prior tests that asserted the cap string were re-anchored, not lost.
const b44 = readFileSync('src/components/tos/batch44.test.ts', 'utf8');
const b242 = readFileSync('src/components/tos/batch242.test.ts', 'utf8');
ok(b44.includes("server.includes(': examScoped\\n      );')"), 'batch44 re-anchored to the cap-free shape');
ok(b242.includes("route.includes(': examScoped\\n      );')"), 'batch242 re-anchored to the cap-free shape');
ok(!b44.includes('slice(0, 300)') && !b242.includes('slice(0, 300)'), 'no prior test still demands the cap');

// 6. Centralised guard: neither student feed may ever regain a blind cap.
ok(!/\.\s*slice\s*\(\s*0\s*,\s*\d+\s*\)/.test(lessons), 'the lessons route may never slice its scoped list again');
ok(!/\.\s*slice\s*\(\s*0\s*,\s*\d+\s*\)/.test(shorts), 'the shorts route may never slice its scoped list again');

// 7. Chain placement: batch 278 (status/chat fixes) is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 279 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 278 exists yet');

console.log(`batch276: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
