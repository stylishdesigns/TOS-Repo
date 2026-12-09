// Batch 165: the practice bank publishes end to end through the proxy (same
// flow as the console publish route) and a student's picked subjects can be
// renamed to the bank's registry names, dry run first on both.
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- qb-publish-practice op ---
ok(proxy.includes('app.post("/api/internal/fs/qb-publish-practice"'), 'the publish op is registered on the proxy');
ok(proxy.includes('confirm === "PUBLISH-PRACTICE"'), 'publish commits only on confirm:"PUBLISH-PRACTICE"');
ok(/const confirmed = body\.confirm === "PUBLISH-PRACTICE";/.test(proxy), 'publish defaults to a dry run');
ok(proxy.includes('"tos-questionbank"'), 'the file payload carries the tos-questionbank format marker');
ok(proxy.includes('questionbank_practice_v${version}'), 'the upload targets the versioned practice public id');
ok(proxy.includes('questionbank_practice_v${version}r'), 'a dead earlier upload moves the retry to the r-suffixed name');
ok(proxy.includes('9.5 * 1024 * 1024'), 'publish refuses a file past the 9.5 MB Cloudinary cap');
ok(proxy.includes('verifyBody.version !== version || verifyBody.count !== questionsOut.length'), 'publish verifies the served file round-trips before recording');
ok(proxy.includes('status: "published", publishedVersion: version, publishedAt'), 'stamping marks questions published with their version');
ok(proxy.includes('adminDb.collection("qbPublishes").doc()'), 'the publish record lands in qbPublishes');
ok(proxy.includes('adminDb.collection("qbMeta").doc("practice")'), 'qbMeta practice carries the new version and file url');
ok(proxy.includes('currentFileUrl: fileUrl'), 'qbMeta stores currentFileUrl');
ok(proxy.includes('currentPublicId: publicId'), 'qbMeta stores currentPublicId');
ok(proxy.includes('liveCount: questionsOut.length'), 'qbMeta stores the live count');
ok(proxy.includes('await buildCounters("practice")'), 'the practice stream is recounted after stamping');
ok(proxy.includes('publishedByUid: "fo-db-proxy"'), 'the publish record names the proxy as publisher');
// Same change semantics as the console route: draft adds after the last
// publish, published edits after it, removed only against a live version.
ok(proxy.includes('if (status === "draft")'), 'drafts count as added');
ok(proxy.includes('if (status === "published")'), 'published questions count as edited when touched');
ok(proxy.includes('pv <= m.currentVersion && after'), 'removed questions only count against a live version');
ok(routes.includes('computeChanges'), 'the console publish route still owns its own computeChanges');
ok(/CHUNK = 450/.test(proxy), 'stamping walks Firestore batches of 450');
ok(proxy.includes('Nothing to publish: no practice question was added'), 'publish refuses a no-change publish');

// --- student-rename-picks op ---
ok(proxy.includes('app.post("/api/internal/fs/student-rename-picks"'), 'the pick-rename op is registered on the proxy');
ok(proxy.includes('confirm === "RENAME-PICKS"'), 'pick renames commit only on confirm:"RENAME-PICKS"');
ok(/r\.from\.toLowerCase\(\) === s\.trim\(\)\.toLowerCase\(\)/.test(proxy), 'pick matching is case-insensitive on the stored string');
ok(proxy.includes('String(data?.centreId || "") !== centreId'), 'the rename refuses a student from another centre');
ok(proxy.includes('!name.toLowerCase().includes(programmeScope)'), 'renames scope to the named programme when one is given');
ok(proxy.includes('Dry run: nothing written. Call again with confirm:"RENAME-PICKS"'), 'the rename dry run writes nothing');

// --- chain ---
ok(pkg.includes('batch165.test.ts && npx tsx src/components/tos/batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts && npx tsx src/components/tos/batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
console.log(`batch 165: ${pass} checks, ${fail} failed`);
if (fail > 0) process.exit(1);
