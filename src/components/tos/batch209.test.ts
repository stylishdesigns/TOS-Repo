// Batch 209: staff payments get seen and heard inside the app. (1) A payment
// proof no longer jumps out to the media host: both the admin portal's pay
// records and the tutor portal's My Pay history open the stored proof in a
// full-screen in-app viewer instead of an external link. (2) Recording a
// payment for a staff member (tutor or admin) now reaches them on every
// channel the platform has: an in-app notification addressed to them alone,
// a device push, an email when a mail provider is connected, and an
// automated personal-chat message in the app's chat, sent as the recording
// admin. Each step catches its own failure so a notification problem can
// never fail a payment that was already recorded. (3) The tutor home
// next-pay card puts white text on the facility's brand colour (pinned
// inline so no canvas sweep can flip it) and becomes the way in: tapping it
// opens the next-pay details splash that used to sit behind the More tab's
// My Pay, whose own tap-for-details line is gone, leaving only the payment
// history there.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const at = (p: string) => readFileSync(join(...p.split('/')), 'utf8');

const more = at('src/components/tutor-portal/tabs/MoreTab.tsx');
const home = at('src/components/tutor-portal/tabs/HomeTab.tsx');
const staff = at('src/components/staff/StaffPayManager.tsx');
const viewer = at('src/components/ui/ProofViewer.tsx');
const chatRoutes = at('src/server/chatRoutes.ts');
const ext = at('src/server/extendedRoutes.ts');
const pkg = readFileSync('package.json', 'utf8');

// (1) the in-app proof viewer exists and both portals use it
ok('the proof viewer renders the image in the app', viewer.includes('<img src={url}') && viewer.includes('Proof of payment'));
ok('the proof viewer never links out', !viewer.includes('target="_blank"'));
ok('the tutor portal opens proofs in the app', more.includes("import { ProofViewer } from '../../ui/ProofViewer';") && more.includes('<ProofViewer url={proofUrl}'));
ok('the tutor proof button no longer jumps out', more.includes('onClick={() => setProofUrl(String(p.evidenceUrl))}') && !more.includes('href={p.evidenceUrl}'));
ok('the admin portal opens proofs in the app', staff.includes("import { ProofViewer } from '../ui/ProofViewer';") && staff.includes('<ProofViewer url={proofUrl}'));
ok('the admin proof button no longer jumps out', staff.includes('onClick={() => setProofUrl(String(p.evidenceUrl))}') && !staff.includes('href={p.evidenceUrl}'));

// (2) the payment fan-out: bell, push, email, chat
ok('the fan-out rides on the recording route', (ext.indexOf("collection('staffPayments').add") < ext.indexOf('[staff payment fanout]')));
ok('the in-app notification reaches only the person paid', ext.includes("type: 'payment'") && ext.includes('audienceUid: staffId,'));
ok('the device push carries the payment', ext.includes('sendPushNow({ centreId, uids: [staffId]'));
ok('the email lands when a provider is connected', ext.includes('emailProviderConfigured()') && ext.includes('fromName: centreName'));
ok('a mail failure cannot fail the payment', (ext.match(/catch \(e: any\) \{ fanout\.email = e\?\.message \|\| 'failed'; \}/g) || []).length >= 1);
ok('the automated chat message reuses the personal thread', chatRoutes.includes('export async function postStaffPaymentDM') && chatRoutes.includes("kind: 'personal',") && chatRoutes.includes('await writeMessage('));
ok('the chat message is sent as the recording admin', chatRoutes.includes('fromUid: caller.uid') && chatRoutes.includes("role: 'staff',"));
ok('a chat miss cannot fail the payment', ext.includes("fanout.chat = dm.ok ? 'sent' : (dm.skipped || 'skipped');"));

// (3) the home next-pay card: white on brand, and the way in
ok('the card is the way in', home.includes('onClick={() => setNextPayOpen(true)}') && home.includes("<NextPayDetails open={nextPayOpen}"));
ok('the white text is pinned on the brand fill', home.includes("style={{ color: '#FFFFFF' }}") && home.includes('bg-[var(--brand,#EA580C)] border-black/10 text-white'));
ok('the More tab loses tap-for-details', !more.includes('Tap for details') && !more.includes('NextPayDetails'));
ok('the More tab keeps the payment history', more.includes('Payment History'));
ok('the chat escape in the viewer closes cleanly', viewer.includes('onClick={onClose}'));

// (4) the chain carries this batch
ok('batch 209 is registered in the npm chain', pkg.includes('batch209.test.ts &&') || pkg.includes('batch209.test.ts'));
ok('no newer batch claims the chain', !pkg.includes('batch237.test.ts &&'));
console.log('batch209: checks done');
