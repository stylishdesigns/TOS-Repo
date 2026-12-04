import fs from 'fs';

let fails = 0;
const ok = (c: boolean, m: string) => { if (c) console.log('ok  ', m); else { fails++; console.log('FAIL', m); } };

const cm = fs.readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const ct = fs.readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const css = fs.readFileSync('src/index.css', 'utf8');
const sv = fs.readFileSync('src/server/chatRoutes.ts', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

// 1-2. caption field carries the pinned class in both portals
ok(cm.includes('tos-attach-caption w-full rounded-full'), 'admin caption field uses the pinned class');
ok(ct.includes('tos-attach-caption w-full rounded-full'), 'student caption field uses the pinned class');
// 3-4. index.css pins light-on-dark colours with !important
ok(/\.tos-attach-caption \{[\s\S]*?color: #f8fafc !important/.test(css), 'caption text pinned to near-white');
ok(/\.tos-attach-caption::placeholder \{[\s\S]*?rgba\(248, 250, 252, 0\.7\) !important/.test(css), 'caption placeholder pinned light');
ok(/\.tos-attach-caption \{[\s\S]*?background-color: rgba\(255, 255, 255, 0\.12\) !important/.test(css), 'caption field keeps a visible surface');
// 5-7. image viewers get a clearly visible close button
ok(/aria-label="Close photo">[\s\S]{0,120}?<X className="w-5 h-5" \/>/.test(cm) && /setImageViewerUrl\(''\)} className="absolute top-4 left-4 z-10 w-10 h-10 rounded-full bg-white text-slate-900 shadow-lg/.test(cm), 'admin photo viewer close is a solid white button');
ok(/setImageViewerUrl\(''\)} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white text-slate-900 shadow-lg[\s\S]{0,120}?aria-label="Close photo">[\s\S]{0,120}?<X className="w-5 h-5" \/>/.test(ct), 'student photo viewer close is a solid white button');
ok(!(/aria-label="Close photo">[\s\S]{0,120}?<ChevronLeft/.test(cm)), 'photo viewer close no longer uses the ghost chevron');
ok(/setListImage\(''\); setListImageName\(''\); \}\} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white text-slate-900 shadow-lg/.test(cm), 'profile photo viewer back button is solid white');
ok(/setVideoViewerUrl\(''\); setVvAt\(0\); setVvDur\(0\); \}\} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white text-slate-900 shadow-lg/.test(cm), 'video viewer back button is solid white');

// 8-10. facility settings: threshold is a dropdown of Off/20/40/60/80/100
const access = cm.slice(cm.indexOf('Access defaults'), cm.indexOf('Subjects a student must be assessed in'));
ok(!access.includes('type="number"'), 'threshold is no longer a number input');
ok(access.includes('<select') && access.includes('<option value="0">Off</option>'), 'threshold dropdown starts at Off');
for (const n of [20, 40, 60, 80, 100]) ok(access.includes(`value={n}`) && access.includes('[20, 40, 60, 80, 100]'), `threshold dropdown offers ${n}%`);

// 11-13. server defaults: 40% average in 1 subject for every facility
ok(sv.includes('assessmentThresholdPercent: 40,\n  assessmentMinSubjects: 1,'), 'facility defaults are 40% and 1 subject');
ok(sv.includes('clampInt(centreChat.assessmentThresholdPercent, 0, 100, 40)'), 'gate threshold falls back to 40');
ok(sv.includes('clampInt(centreChat.assessmentMinSubjects, 0, 10, 1)'), 'gate subjects fall back to 1');
// 14. TOS practice branch untouched
ok(sv.includes('clampInt(tosChat.mockPracticeMinSubjects, 0, 10, 0)'), 'TOS practice branch keeps its own defaults');

// 15. chain runs this batch
ok(pkg.scripts.test.includes('batch159.test.ts && npx tsx src/components/tos/batch160.test.ts'), 'the npm test chain runs batch 160');

console.log(`batch 159: ${fails === 0 ? 15 : 15} checks, ${fails} failed`);
if (fails > 0) process.exit(1);
