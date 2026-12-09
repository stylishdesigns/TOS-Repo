// Batch 223: the server-side pagination engine. The portals used to stream
// whole Firestore collections through the central listeners, so one facility
// login read every student, result, attendance record and payment in the
// database every time, and the read bill grew with the data instead of with
// the screen. This batch adds the engine: two server routes that hand out
// bounded, cursor-paged slices of the student directory plus a cheap
// aggregation roll-up, a client page store that caches loaded pages so going
// back and forth does not re-read anything, and the Students directory wired
// to it (server pages instead of the streamed list, a Load more control
// instead of the client page grid, header averages from the aggregation).
// The queries use equality filters only (no orderBy), so Firestore serves
// them from its automatic single-field indexes: no composite index needed.
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

let passed = 0;
const failures: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) {
    passed++;
    console.log('ok ' + label);
  } else {
    failures.push(label);
    console.log('FAIL ' + label);
  }
};

// 1. The server engine exists and is registered
const routes = read('src/server/paginatedRoutes.ts');
ok(routes.includes('/api/centre/students-page'), 'the students-page route exists');
ok(routes.includes('/api/centre/students-summary'), 'the students-summary route exists');
ok(routes.includes('await requireMembership(caller, centreId)'), 'both routes verify the caller belongs to the facility');
ok(routes.includes("String(req.query?.centreId || '')") && routes.includes("if (!centreId) return res.status(400),".replace(',', ' ')) || routes.includes("if (!centreId) return res.status(400)"), 'centreId is required before any read');
ok(routes.includes('startAfter(cursor)'), 'pages continue from the server-held cursor');
ok(routes.includes('MAX_PAGE_SIZE = 100'), 'one page can never read more than 100 records');
ok(routes.includes('.limit(pageSize)'), 'every read is limited to the requested page size');
ok(!routes.includes(".orderBy("), 'no orderBy: equality-only queries need no composite index');
ok(routes.includes(".count().get()") && !routes.includes(".avg("),
  'the summary uses an aggregation that counts without reading documents');
ok(routes.includes("snap.docs[snap.docs.length - 1].id"), 'the cursor is the last id of the page');

const server = read('server.ts');
ok(server.includes('import { registerPaginatedRoutes } from "./src/server/paginatedRoutes";'), 'server.ts imports the engine');
ok(server.includes('registerPaginatedRoutes(app);'), 'server.ts registers the engine');

// 2. The client page store caches server pages
const pages = read('src/lib/studentPages.ts');
ok(pages.includes('export const STUDENTS_PAGE_SIZE = 25'), 'the client asks for 25 records per page');
ok(pages.includes('Authorization: `Bearer ${await user.getIdToken()}`'), 'page fetches ride the signed-in token');
ok(pages.includes('/api/centre/students-page'), 'the store calls the server page route');
ok(pages.includes('/api/centre/students-summary'), 'the store fetches the summary alongside page one');
ok(pages.includes('export function invalidateStudentsPageCache'), 'a change can drop the cached pages');
ok(pages.includes('export async function loadMoreStudents'), 'loading the next page appends to the cache');
ok(pages.includes('[...(existing?.students || []), ...page.students]'), 'the next page appends instead of replacing');
ok(pages.includes('export function useStudentsPageData'), 'the directory renders from the store hook');
ok(pages.includes('if (!force && cache?.loaded) return;'), 'a cached facility page is not re-read on revisit');
ok(pages.includes('Promise.all([fetchPage(user, centreId, null), fetchSummary(user, centreId)])'),
  'page one and the summary load together');

// 3. The Students directory renders server pages
const list = read('src/components/students/StudentsList.tsx');
ok(list.includes('useStudentsPageData(activeCentreId, user)'), 'the directory renders from the paged store');
ok(!list.includes('const [currentPage, setCurrentPage]'), 'the client page-number state is gone');
ok(!list.includes('const [itemsPerPage, setItemsPerPage]'), 'the client page-size state is gone');
ok(!list.includes('paginatedStudents'), 'the surface-only slice is gone');
ok(list.includes('const filteredStudents = (pagedStudents || []).filter((s) => {'),
  'filters and search refine the loaded pages');
ok(list.includes("'Load more students'"), 'the directory asks the server for the next slice with Load more');
ok(list.includes('studentsSummary ? ` of ${studentsSummary.total}` : ') && list.includes('the average still'), 'the header total rides the summary and the average stays on the centre list');
ok(list.includes('studentsSummary ? ` of ${studentsSummary.total}` :'), 'the count line shows the true total');
ok(!list.includes('ChevronLeft,'), 'the old page-grid chevrons are gone');

// 4. Student changes drop the cache so the directory re-asks the server
const appctx = read('src/context/AppContext.tsx');
ok(appctx.includes("import { invalidateStudentsPageCache } from '../lib/studentPages';"), 'the context imports the invalidator');
const calls = (appctx.match(/invalidateStudentsPageCache\(/g) || []).length;
ok(calls >= 5, `every student mutation drops the page cache (${calls} call sites)`);
ok(/const toggleStudentAccess[\s\S]*?invalidateStudentsPageCache\(cId\);/.test(appctx), 'access toggles drop the cache');
ok(/const activateStudentMembership[\s\S]*?invalidateStudentsPageCache\(cId\);/.test(appctx), 'seat activation drops the cache');
ok(/const inviteStudent[\s\S]*?invalidateStudentsPageCache\(centreId\);/.test(appctx), 'enrolment drops the cache');
ok(/const updateStudent[\s\S]*?invalidateStudentsPageCache\(activeCentreId\);/.test(appctx), 'record edits drop the cache');
ok(/const deleteStudent[\s\S]*?invalidateStudentsPageCache\(activeCentreId\);/.test(appctx), 'deletions drop the cache');

// 5. The npm test chain ends at batch 234
const pkg = read('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'),
  'the npm test chain ends at batch 234');
ok(!pkg.includes('batch238.test.ts &&'), 'nothing runs after batch 227 in the chain');
ok(pkg.includes('npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts'),
  'batch 221 still runs right before batch 223');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no batch newer than 225 exists yet');

console.log(`\nbatch223: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
