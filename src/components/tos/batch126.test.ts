/**
 * Batch 126 checks: the student payment form behaves for real payments.
 * The amount field starts empty (the student types what they are paying,
 * part or full; the Pay Full Balance chip fills it on tap), the minimum is
 * enforced with an app toast instead of a native browser bubble, receipt
 * images of ANY size are accepted (batch 138 removed the 15MB ceiling) and
 * downscaled in the browser before they
 * are submitted, both bank transfer and cash receipts preview as a thumbnail
 * the moment they are attached, and the Confirm & Submit Payment button
 * shows a loading spinner while the payment is going through.
 * Run: npx tsx src/components/tos/batch126.test.ts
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

// Amount to Pay: empty by default, typed by the student, chip fills it.
ok(moreTab.includes("const [payAmount, setPayAmount] = useState<string>('')"),
  'the amount to pay starts empty');
ok(!moreTab.includes('liveBalance > 0 ? String(liveBalance)'),
  'the amount field is no longer auto-populated with the balance');
ok(moreTab.includes('Pay Full Balance ('),
  'the Pay Full Balance chip still fills the amount on tap');
ok(!moreTab.includes('min="1000"'),
  'the native min bubble is gone from the amount field');
ok(moreTab.includes('placeholder="Enter the amount you are paying"'),
  'the empty amount field tells the student what to do');
ok(moreTab.includes("title: 'Amount Too Small'"),
  'the minimum is enforced with an app toast, not a browser bubble');
ok(moreTab.includes("payNum > 0 ? ` (${settings.currencySymbol}${payNum.toLocaleString()})`"),
  'the submit label shows the amount only when one is entered');

// Evidence: 15MB accepted, downscaled in the browser.
// BATCH 138 re-anchor: images of any size are accepted; only PDFs keep a cap.
ok(moreTab.includes("if (!file.type.startsWith('image/') && file.size > 15 * 1024 * 1024"),
  'images of any size are accepted; only non-images keep the 15MB cap');
ok(moreTab.includes('(any image size)') && !moreTab.includes('Max 15MB'),
  'the uploader copy says any image size, not a 15MB ceiling');
ok(moreTab.includes('downscaleEvidenceImage') && moreTab.includes("canvas.toDataURL('image/jpeg', 0.85)"),
  'camera photos are downscaled in the browser before submission');

// Preview: both bank transfer and cash receipts show what was attached.
ok(moreTab.includes('alt="Cash receipt thumbnail"'),
  'the cash receipt shows an image preview');
ok(moreTab.split('src={evidenceDataUrl}').length - 1 >= 2,
  'both payment modes preview the attached evidence image');

// Submit button: real loading state.
ok(moreTab.includes('border-2 border-white/40 border-t-white rounded-full animate-spin'),
  'the submit button shows a spinner while the payment goes through');
ok(moreTab.includes('Submitting your payment...'),
  'the submit button says it is submitting');
ok(moreTab.includes('disabled={isSubmittingPayment}'),
  'the submit button cannot be double-tapped while submitting');

console.log(`batch126: ${passed} checks passed`);
