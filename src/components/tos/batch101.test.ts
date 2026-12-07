// Batch 101: five fixes from the user's Tue 1 Dec report.
// 1. The award/"tie" icon button on the student greeting card is gone.
// 2. Portal switching no longer re-runs the full claims sync on every sign-in
//    (it is remembered for the browser session), which is what made the next
//    portal load slowly.
// 3. The student video player no longer allows YouTube's own fullscreen button
//    (the iframe cannot go fullscreen), and if the player ever grabs
//    fullscreen for itself the wrapper takes it back so the shield stays live.
// 4. The student and tutor portal headers step aside completely while the AI
//    screen is open, so they can never cover the AI's own top bar.
// 5. Chat photos sent to the AI carry a real data URL when served back, so
//    they no longer render as a broken image after the response.
import fs from 'fs';

const read = (p: string) => fs.readFileSync(p, 'utf8');
let fails = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { console.log(`FAIL ${name}`); fails += 1; }
  else console.log(`ok ${name}`);
};

const homeTab = read('src/components/student-portal/tabs/HomeTab.tsx');
check('greeting card: the award button is gone', !homeTab.includes('View Student Profile & More') && !homeTab.includes('<Award className="w-5 h-5 text-orange-400" />'));
check('greeting card: the Award import is gone', !homeTab.includes('Award'));

const video = read('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');
check('video player: no allowFullScreen left', !video.includes('allowFullScreen'));
check('video player: fullscreen swap-guard present', video.includes('wrapRef.current.contains(fsEl)'));

const student = read('src/components/student-portal/StudentPortal.tsx');
check('student portal: header hidden while the AI screen is open (batch 104 widened this to the whole chat tab; batch 112 also hides it while the status screen is open; batch 211 also stands it down while an assessment is running)', student.includes("{(!titoOpen && !statusScreenOpen && activeTab !== 'chat' && !hideTopBar) && (") && student.indexOf("{(!titoOpen && !statusScreenOpen && activeTab !== 'chat' && !hideTopBar) && (") < student.indexOf('<header className="bg-slate-950'));
const tutor = read('src/components/tutor-portal/TutorPortal.tsx');
check('tutor portal: header hidden while the AI screen is open (batch 104 widened this to the whole chat tab)', tutor.includes("{activeTab !== 'chat' && (") && tutor.indexOf("{activeTab !== 'chat' && (") < tutor.indexOf('<header className="bg-slate-950'));

const aiRoutes = read('src/server/tutorAiRoutes.ts');
check('tutor AI: serving helper exists', aiRoutes.includes('const titoMsgsForClient'));
check('tutor AI: chat reply messages are normalized', aiRoutes.includes('messages: titoMsgsForClient((after.data() as any)?.messages),'));
check('tutor AI: history messages are normalized', aiRoutes.includes('messages: titoMsgsForClient(messages),'));

const app = read('src/App.tsx');
check('claims: session cache key present', app.includes('tos:claims:'));
check('claims: cache is read before the retry loop', app.indexOf('tos:claims:') < app.indexOf('for (let attempt = 0; attempt < 3'));
check('claims: only clean settled answers are cached', app.includes("claims.tos !== true && claims.mustChangePassword !== true"));

if (fails) { console.log(`batch 101: ${fails} failed`); process.exit(1); }
console.log('batch 101: all checks pass');
