// Batch 937: the Resources tab switch no longer crashes the console. The
// Study materials and Shorts tabs threw "NotFoundError: Failed to execute
// 'removeChild'" the moment the view flipped, inside React's deletion pass,
// on every attempt including an empty video list and a one-card list. The
// switch used to unmount the videos-only toolbar row (the starter-pack
// subject select and its two buttons) one node at a time out of the
// surviving toolbar; leaving Resources unmounts the whole toolbar in one
// piece and was always clean, so the row now stays mounted on every view
// and hides with CSS instead of leaving the DOM. The crash page also prints
// its full details (error, stack, component stack) instead of only the
// message, so any future crash is diagnosable straight off the screen.
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0; const failed: string[] = [];
const ok = (cond: unknown, name: string) => { try { assert.ok(cond, name); passed += 1; } catch (e) { failed.push(String((e as Error).message).split('\n')[0]); } };

const tos = readFileSync(join(root, 'src/components/tos/TosVideos.tsx'), 'utf8');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');

// 1. the videos-only toolbar row is always mounted and hides with CSS
const WRAP = "<div className={view === 'videos' ? 'contents' : 'hidden'}>";
ok(tos.includes(WRAP), 'the starter-pack row stays mounted on every view and hides with CSS');
ok(!tos.includes("{view === 'videos' && (\n          <>"), 'the row no longer unmounts on a view switch');
const wrapAt = tos.indexOf(WRAP);
ok(wrapAt !== -1
  && tos.indexOf('<select', wrapAt) !== -1
  && tos.indexOf('Import math starter pack', wrapAt) !== -1
  && tos.indexOf('Add video durations', wrapAt) !== -1, 'the select and both starter-pack buttons live inside the persistent wrapper');
ok(tos.includes('</button>\n        </div>\n        <p className="text-xs text-slate-500 ml-auto">'), 'the wrapper closes right before the shared counter');

// 2. the crash page prints the full details, not just the message
const preAt = app.indexOf('whitespace-pre-wrap break-words');
ok(preAt !== -1, 'the crash pre block is still there');
ok(preAt !== -1 && app.slice(preAt, preAt + 400).includes('{details}'), 'the crash pre renders the full details');
ok(app.includes('Component stack:') && app.includes('crashInfo?.componentStack'), 'the details still carry the component stack');

// 3. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch949.test.ts')), 'no batch 949 yet');

if (failed.length) { console.error(`batch937: ${failed.length} failed\n- ` + failed.join('\n- ')); process.exit(1); }
console.log(`batch937: ${passed} passed`);
process.exit(0);
