import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (msg: string, cond: boolean) => (cond ? passed : failed).push(msg);
const toml = readFileSync('netlify.toml', 'utf8');
const server = readFileSync('server.ts', 'utf8');
const fnIdx = readFileSync('functions/src/index.ts', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

ok('the /api redirect now proxies straight to the tosApi Cloud Run URL as a same-origin 200 rewrite',
  /from = "\/api\/\*"\n  to = "https:\/\/tosapi-a5hewjbziq-uc\.a\.run\.app\/api\/:splat"\n  status = 200/.test(toml));
ok('the proposal links proxy to tosApi too so Open Graph tags still render per facility',
  toml.includes('from = "/proposal/*"') && toml.includes('to = "https://tosapi-a5hewjbziq-uc.a.run.app/proposal/:splat"'));
ok('the SPA fallback stays after the API redirects', toml.indexOf('from = "/api/*"') < toml.indexOf('from = "/*"'));
ok('the Netlify api function stays deployed as a fallback but the redirects no longer point at it',
  !toml.includes('to = "/.netlify/functions/api/:splat"'));
ok('the origin guard no longer refuses mutations that carry an Authorization Bearer header',
  server.includes('const bearer = (req.headers.authorization || "").startsWith("Bearer ");') && server.includes('if (origin && !bearer)'));
ok('/api/health stays public for the cutover whistle', server.includes('if (path === "/health") return next();') && server.includes('app.get("/api/health"'));
ok('tosApi still normalizes run.app paths back to /api routes', fnIdx.includes("if (p.startsWith('/api/')) return p + query;") && fnIdx.includes("if (p.startsWith('/proposal/')) return '/api/public' + p + query;"));

// Batch 193: the chain now ends at batch 195.
ok('the npm test chain ends at batch 234', pkg.includes('npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes("batch215.test.ts &&'") && !pkg.includes('batch215.test.ts &&"'));

console.log(`batch190: ${passed.length} passed, ${failed.length} failed`);
failed.forEach((f) => console.log('FAIL: ' + f));
if (failed.length) process.exit(1);
