// Batch 1063: the question bank gains qb-edit-item - one existing question's
// content fields can be corrected by id. Content-only (text, options, correct,
// explanation, imageLink), dry run by default, confirm:"EDIT-ITEM" writes,
// unknown fields refused, the answer key must sit among the resulting options.
// Reason (user-approved, 2026-12-24): the 1997 Newton question's option B
// prints 1, 2, -2 while the book's own working gives 1, 1, -2, and no door
// could patch a stored question, so the only fix would have been a duplicate
// re-insert.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const srv = readFileSync('src/server/foDbProxy.ts', 'utf8');

ok(srv.includes('app.post("/api/internal/fs/qb-edit-item"'), 'the edit door is registered');
ok(srv.includes('confirm === "EDIT-ITEM"'), 'the edit door writes only on the confirm word');
ok(srv.includes('Only text, options, correct, explanation and imageLink may be edited.'), 'the edit door holds a content-only whitelist');
ok(srv.includes('No question document with this id.'), 'the edit door refuses a missing question');
ok(srv.includes('Each option needs a key from A to H and non-empty text.'), 'option keys are validated');
ok(srv.includes('Option key " + o.key + " appears twice.'), 'duplicate option keys are refused');
ok(srv.includes("The answer key must be one of the question's option keys."), 'the answer key must sit among the options');
ok(srv.includes('imageLink must be an https URL (or empty to clear it).'), 'imageLink stays an https link');
ok(srv.includes('updatedBy: "fo-db-proxy"'), 'the edit stamps who wrote it');
ok(srv.includes('await ref.update(write);'), 'the edit writes through a single update, never a set');
ok(!/\bdelete\(\)/.test(srv.slice(srv.indexOf('qb-edit-item'))), 'the edit door never deletes');
ok(srv.includes('Dry run: nothing written. Call again with confirm:"EDIT-ITEM"'), 'the dry run tells the caller how to confirm');

console.log(`batch1063: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
