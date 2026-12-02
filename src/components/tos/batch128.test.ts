/**
 * Batch 128: resilient section loading (the SubjectsManager crash), the ID
 * card reading bold white and the student's live registration, and the
 * branded date pickers on the admin payment screens.
 */
import * as fs from 'fs';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const read = (p: string) => fs.readFileSync(p, 'utf8');

const app = read('src/App.tsx');
const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const fin = read('src/components/finance/FinanceManager.tsx');
const sdm = read('src/components/modals/StudentDetailModal.tsx');
const pkg = read('package.json');

// 1. Resilient section loading: no bare lazy imports left; every section goes
// through the retry-then-fallback loader.
check('app: no bare lazy(() => import) left', !app.includes('= lazy(() => import('));
check('app: 25 sections use lazySection', (app.match(/= lazySection\(\(\) => import\(/g) || []).length === 25);
check('app: lazySection helper present', app.includes('const lazySection = (load'));
check('app: branded SectionLoadError fallback', app.includes('This section could not load'));
check('app: fallback offers Reload Application', app.includes('Reload Application'));

// 2. ID card preview matches the download: facility name and footer bold white.
check('card: preview facility name font-black white', more.includes('text-[15px] font-black text-white tracking-wide leading-tight break-words">{centreName}'));
check('card: preview footer bold white', more.includes('text-[10px] font-bold text-white tracking-wide">Issued by the facility'));
check('card: preview footer no longer grey', !more.includes('text-slate-500">Issued by the facility'));
check('card: svg name texts weight 900', (more.match(/font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0\.7"/g) || []).length === 3);
check('card: svg footer weight 900', more.includes('font-size="10" font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.5"'));

// 3. Card is dynamic: programme and subjects come from the live saved picks.
check('card: cardProgrammeOf helper exists', more.includes('function cardProgrammeOf('));
check('card: download uses live picks', more.includes('programme: cardInfo.programme,') && more.includes('subjects: cardInfo.subjects,'));
check('card: preview uses live picks', more.includes('const chips = cardInfo.subjects;'));
check('card: preview programme from live picks', more.includes("{cardInfo.programme || '\\u2014'}"));
check('card: legacy single-programme fallback kept', more.includes("programme || String(student?.programmeName || '').trim()"));
check('card: deleted-programme picks filtered', more.includes('names.includes(String(p?.programmeName'));

// 4. Admin payment screens: branded date pickers, visible text.
check('finance: BrandDatePicker imported', fin.includes("import { BrandDatePicker } from '../ui/BrandDatePicker';"));
check('finance: no native date inputs left', !fin.includes('type="date"'));
check('finance: review window pickers', fin.includes('ariaLabel="Review takes effect from"') && fin.includes('ariaLabel="Review expires on"'));
check('finance: manual window pickers', fin.includes('ariaLabel="Payment takes effect from"') && fin.includes('ariaLabel="Payment expires on"'));
check('finance: pickers carry the facility accent', fin.includes("accent={brandAccent || '#ea580c'}"));
const declineIdx = fin.indexOf('Reason for declining (optional, shown to the student)');
check('finance: decline reason text visible', declineIdx >= 0 && fin.slice(declineIdx, declineIdx + 500).includes('text-slate-900'));
check('sdm: BrandDatePicker imported', sdm.includes("import { BrandDatePicker } from '../ui/BrandDatePicker';"));
check('sdm: no native date inputs left', !sdm.includes('type="date"'));
check('sdm: manual window pickers', sdm.includes('ariaLabel="Manual payment takes effect from"') && sdm.includes('ariaLabel="Manual payment expires on"'));

check('pkg: batch128.test.ts in the chain', pkg.includes('batch128.test.ts'));

if (failures > 0) { console.log(`batch128: ${failures} checks failed`); process.exit(1); }
console.log('batch128: all checks passed');
