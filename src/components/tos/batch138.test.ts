/**
 * Batch 138 checks: payment evidence images have NO size restriction.
 * The user's rule (2 Dec 2026): any image file size is allowed as payment
 * evidence. Every image is downscaled in the browser before it is saved, so
 * a huge camera snap still submits as a light data URL; only non-images
 * (PDFs) keep the 15MB cap because they are stored as-is.
 * Run: npx tsx src/components/tos/batch138.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const moreTab = read('../student-portal/tabs/MoreTab.tsx');

ok(moreTab.includes("if (!file.type.startsWith('image/') && file.size > 15 * 1024 * 1024"),
  'the size gate skips every image (only non-images keep the 15MB cap)');
ok(moreTab.includes('images of ANY size are accepted'),
  'the code comment states the user rule: any image size, no restriction');
ok(moreTab.includes('setEvidenceDataUrl(await downscaleEvidenceImage(raw));'),
  'every attached image still flows through the browser downscaler before it is saved');
ok(moreTab.includes('(any image size)'),
  'the uploader copy tells the student any image size works');
ok(!moreTab.includes('Please upload a receipt image up to'),
  'the old image size refusal toast is gone');
ok(moreTab.includes('Please upload a PDF receipt up to 15MB.'),
  'PDFs (stored as-is) keep a size cap with an honest message');

console.log(`--- batch138: ALL ${passed} CHECKS PASSED ---`);
