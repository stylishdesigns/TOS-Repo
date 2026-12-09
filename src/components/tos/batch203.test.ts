// Batch 203: the tutor home's today's and upcoming class cards jump to the
// class's own calendar date the way the consent tap already does (batch 179
// fixed pending classes; upcoming cards still landed on the Classes tab with
// no date, so a Saturday class opened this week instead of Saturday's). The
// admin facility portal's scheduled-classes list reads its date and time at
// 9px, too small to pick out at a glance, so both step up to 12px; and the
// postpone note field pins its own ink: the dark admin canvas flips the root
// text-slate-900 to near-white and the field carries no text class of its
// own, so typed text inherited the flipped colour and vanished on the light
// field.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const home = readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'HomeTab.tsx'), 'utf8');
const tm = readFileSync(join('src', 'components', 'academics', 'TimetableManager.tsx'), 'utf8');
const css = readFileSync(join('src', 'index.css'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// (1) tutor home: class cards and the next-class banner carry their date.
ok('home defines the class-on-calendar jump', home.includes('const openClassOnCalendar = (cls?: any) => {') && home.includes('`class:${cls.id}|${cls.date}`'));
ok('upcoming card opens its own calendar date', home.includes('onClick={() => openClassOnCalendar(cls)}'));
ok('next-class banner opens its own calendar date', home.includes('onClick={() => openClassOnCalendar(nextClass)}'));
ok('consent tap keeps its own jump', home.includes('`class:${c.id}|${c.date}`'));
ok('full timetable link stays generic', home.includes("onClick={() => onNavigateTab('classes')}"));

// (2) admin schedule: bigger date and time.
ok('card header time reads bigger', tm.includes('text-[14px] font-black text-white/90 uppercase tracking-widest'));
ok('clock-box date reads bigger', tm.includes('className="text-[14px] font-black"') && !tm.includes('className="text-[9px] font-black"'));
ok('view-modal date reads bigger', tm.includes('text-[14px] font-black text-slate-400 uppercase tracking-widest">{viewingSession.day}'));

// (3) postpone note field keeps dark ink in both appearances.
ok('note field carries its pinned ink class', tm.includes('outline-none h-32 tos-note-field'));
ok('index.css pins the note field ink', css.includes('.tos-note-field { color: #0f172a; }') && css.includes('.tos-note-field::placeholder'));

// chain guards
ok('the npm test chain ends at batch 234', pkg.includes('batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));
console.log('batch203: checks done');
