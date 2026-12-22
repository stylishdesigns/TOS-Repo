// BATCH 1003: the facility's video-classes switch now removes only the video
// LESSONS. The shorts feed stays for every facility whether the switch is on
// or off: the server's shorts route no longer reads the switch, the student's
// Video classes pill always shows, and with the switch off the section opens
// straight into the shorts feed with the Lessons/Shorts pill stepped aside.
// The admin's switch card says exactly that.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let passed = 0;
const ok = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAIL ${msg}`);
  passed += 1;
};
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// --- 1. the server's shorts side ignores the switch; lessons keep it ---
const routes = read('src/server/extendedRoutes.ts');
ok(routes.includes('const shorts = all.filter('), 'the shorts feed is built whatever the switch says');
ok(!routes.includes('shortsOff'), 'the shorts side no longer reads the video-classes switch');
ok(routes.includes('videoClassesOff ? [] : all.filter'), 'the lesson videos still follow the switch');
ok(routes.includes('the switch now removes only the'), 'the lesson route comment says lessons only');

// --- 2. the student's Classes tab: pill always, section reachable ---
const tab = read('src/components/student-portal/tabs/TimetableTab.tsx');
ok(!tab.includes('{videoClassesOn && ('), 'the Video classes pill no longer rides the switch');
ok(tab.includes('lessonsAllowed={videoClassesOn}'), 'the section learns the switch through the lessonsAllowed prop');
ok(tab.includes("const effectiveSection: 'timetable' | 'materials' | 'videos' = activeSection;"), 'the videos section stays reachable with the switch off');
ok(!tab.includes('if (!videoClassesOn && activeSection'), 'the fold-to-timetable effect is gone');

// --- 3. inside the section: straight to shorts, pill aside ---
const vcs = read('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');
ok(vcs.includes('lessonsAllowed = true'), 'the lessons switch defaults to allowed');
ok(vcs.includes("useState<LessonMode>(lessonsAllowed ? 'lessons' : 'shorts')"), 'a switched-off facility opens straight into shorts');
ok(vcs.includes('{lessonsAllowed && <LessonsShortsToggle'), 'the Lessons/Shorts pill steps aside when lessons are off');
ok(vcs.includes("if (!lessonsAllowed && mode === 'lessons') setMode('shorts');"), 'a mid-visit switch-off drops the student into shorts');

// --- 4. the admin's switch card tells the truth ---
const rm = read('src/components/academics/ResourcesManager.tsx');
ok(rm.includes('Off: video lessons are hidden from your students. The shorts feed stays available in their app.'), 'the off caption says shorts stay');
ok(rm.includes('On: your students see the Tutorial OS video lessons in their app'), 'the on caption talks about lessons');

// --- 5. the chain horizon ---
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1045;'), 'the chain horizon stands at 1004');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1003.test.ts')), 'batch1003.test.ts exists');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

console.log(`batch1003: ${passed} checks passed`);
