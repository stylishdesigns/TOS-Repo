// Batch 216: hide the collaboration drawer Netlify injects into deploy-preview
// URLs (the "Collaborate on this Deploy Preview" bar at the bottom). The old
// site carried the hide rule as a dashboard snippet; the migration did not
// copy it, so the rule now ships in the repo's index.html instead.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const check = (label: string, cond: any) => {
  if (cond) { pass += 1; console.log(` ok ${label}`); }
  else { fail += 1; console.log(` FAIL ${label}`); }
};

const html = readFileSync('index.html', 'utf8');
check('index.html hides the Netlify deploy drawer', html.includes('[data-netlify-deploy-id]{display:none !important;}'));
check('the hide rule sits in the head', html.indexOf('[data-netlify-deploy-id]') < html.indexOf('</head>'));
check('the batch note explains where the rule came from', html.includes('Batch 216'));

const pkg = readFileSync('package.json', 'utf8');
const pkgJson = JSON.parse(pkg);
check('the npm test chain ends at batch 227', pkgJson.scripts.test.trim().endsWith('batch226.test.ts') || pkgJson.scripts.test.trim().endsWith('batch227.test.ts'));
check('no newer batch claims the chain', !pkg.includes('batch227.test.ts &&'));

console.log(` batch216: ${pass} passed, ${fail} failed`);
if (fail > 0) throw new Error(`FAIL: batch216 has ${fail} failing checks`);
