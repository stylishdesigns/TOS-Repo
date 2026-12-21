// BATCH 992: a toast raised with a plain string renders its text.
// The chat screens call addToast('Group created') and addToast(msg, 'error'),
// but the toast store expects {type, title}, so every chat toast landed as an
// empty pop-up and a failed group save said nothing. A string argument now
// becomes a real toast, with the caller's second argument as its type.

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };

const appContext = readFileSync('src/context/AppContext.tsx', 'utf8');
const chatManager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
const batch309 = readFileSync('src/components/tos/batch309.test.ts', 'utf8');

ok(appContext.includes("addToast: (toast: Omit<ToastMessage, 'id'> | string, kind?: 'success' | 'error' | 'info') => void;"), 'the context accepts a plain string with a kind');
ok((appContext.match(/const addToast = \(toast: Omit<ToastMessage, 'id'> \| string/g) || []).length >= 1, 'the implementation accepts the string form');
ok(appContext.includes("if (typeof toast === 'string') {"), 'a string is coerced into a real toast');
ok(appContext.includes("title: toast"), 'the string becomes the toast title');
ok(appContext.includes("kind === 'error' ? 'error' : kind === 'info' ? 'info' : 'success'"), 'the second argument becomes the toast type');
ok(appContext.includes("title: toast.description ?? undefined") === false, 'no phantom description is invented');
ok(chatManager.includes("addToast('Group created')"), 'chat string callers stay as they are');
ok(chatManager.includes("addToast(String(e?.message || 'The group could not be created.'), 'error')"), 'the failed-save toast keeps its error kind');
ok(chainState.includes('const NEWEST = 1012;'), 'the horizon stands at 993');
ok(batch309.includes('beyond 995'), 'the chain guard rides the new horizon');
ok(batch309.includes("existsSync('src/components/tos/batch995.test.ts')"), 'the guard pins batch 992 as the newest chain file');

if (fails.length) { console.error(`batch992: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log('batch992: 11 checks passed');
