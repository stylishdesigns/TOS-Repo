// BATCH 1005: the practice-bank publish slims the published file. At ~21,000
// live questions the empty filler fields on every row (klass, imageLink,
// stemGroup always; explanation, markingGuide, marks, table, year when they
// carry nothing) added about 115 bytes of pure padding per row and pushed the
// bank past Cloudinary's 10 MB free-plan file cap, so the publish refused
// before writing anything. Both publish builders (the Fo door route and the
// console review route) now drop empty fields from every row and keep every
// real one; every reader of the bank file reads these with truthy checks or
// String(x || ''), so a missing key behaves exactly like an empty value. The
// door publish also gains the essay fields the console publish always wrote
// (type, markingGuide, marks), so essays keep their type, marking guide and
// marks in the student file.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let passed = 0;
const ok = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAIL ${msg}`);
  passed += 1;
};
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// --- 1. the door publish builder slims each row and keeps every real field ---
const door = read('src/server/foDbProxy.ts');
ok(door.includes('const row: any = {'), 'the door publish builds the row in a named object');
ok(door.includes('for (const k of ["klass", "explanation", "imageLink", "markingGuide", "stemGroup"]) {'), 'the door strip drops exactly the five empty-string fields');
ok(door.includes('if (row.year == null) delete row.year;'), 'an empty year no longer rides the file');
ok(door.includes('if (row.marks == null) delete row.marks;'), 'a marks field with no marks no longer rides the file');
ok(door.includes('if (row.table == null) delete row.table;'), 'a row with no data table no longer carries the empty table');
ok(door.includes('        return row;\n      });'), 'the door builder returns the slimmed row');

// --- 2. the essay fields ride the door publish exactly as the console one does ---
ok(door.includes('type: String(d.type || "mcq"),'), 'the door publish stamps the question type');
ok(door.includes('markingGuide: String(d.markingGuide || ""),'), 'the door publish carries the marking guide');
ok(door.includes('marks: d.marks ?? null,'), 'the door publish carries the marks');

// --- 3. the console publish slims identically ---
const consoleRoutes = read('src/server/questionBankRoutes.ts');
ok(consoleRoutes.includes("for (const k of ['klass', 'explanation', 'imageLink', 'markingGuide', 'stemGroup']) {"), 'the console publish drops the same five empty fields');
ok(consoleRoutes.includes('if (row.year == null) delete row.year;'), 'the console publish drops an empty year too');
ok(consoleRoutes.includes('if (row.marks == null) delete row.marks;'), 'the console publish drops empty marks too');
ok(consoleRoutes.includes('if (row.table == null) delete row.table;'), 'the console publish drops an empty table too');
ok(consoleRoutes.includes('        return row;\n      });'), 'the console builder returns the slimmed row');

// --- 4. real content is never stripped ---
const stripLine = door.split('\n').find((l) => l.includes('for (const k of [')) || '';
const strippedFields = ['"use"', '"subject"', '"correct"', '"type"', '"text"', '"options"', '"difficulty"', '"examType"', '"id"', '"topic"'];
ok(strippedFields.every((f) => !stripLine.includes(f)), 'the strip never touches a field that can carry real content');

// --- 5. the chain horizon ---
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1016;'), 'the chain horizon stands at 1006');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1005.test.ts')), 'batch1005.test.ts exists');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1017.test.ts')), 'no batch number beyond 1016 exists yet');

console.log(`batch1005: ${passed} checks passed`);
