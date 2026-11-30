// Batch 85: the already-installed check must match THIS facility's app only.
// A phone with one facility app installed made every other facility's install
// page report itself as installed (the "App installed" card), because
// getInstalledRelatedApps returned the same-origin app no matter which
// facility it belongs to. The check now names this facility's manifest id
// (/pwa/<facility>) and the /app install page passes it.

import { readFileSync } from 'fs';
const root = process.cwd();

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures++; };

const hook = readFileSync(`${root}/src/hooks/usePWAInstall.ts`, 'utf8');
check('detectInstalledApp takes the facility app id', hook.includes('detectInstalledApp(expectedId?: string)'));
check('the check matches this facility app id only', hook.includes('id === expectedId') && hook.includes('url.includes(expectedId)'));
check('a page with no facility keeps the plain check', hook.includes('if (!expectedId) return apps.length > 0;'));

const page = readFileSync(`${root}/src/components/public/AppInstallPage.tsx`, 'utf8');
check('the install page passes this facility app id', page.includes('detectInstalledApp(manifestCentre ? `/pwa/${manifestCentre}` : undefined)'));
check('no unfiltered installed check remains on the install page', !page.includes('detectInstalledApp().then'));

const routes = readFileSync(`${root}/src/server/extendedRoutes.ts`, 'utf8');
check('each facility manifest has its own app id', routes.includes('id: `/pwa/${slug}`'));
check('each facility manifest has its own start_url', routes.includes('start_url: `/?centre=${encodeURIComponent(slug)}#access`'));
check('each manifest declares only its own related app', routes.includes("related_applications: [{ platform: 'webapp', url: `/api/public/pwa-manifest?centre=${slug}`, id: `/pwa/${slug}` }]"));

if (failures) { console.log('BATCH85 FAILED'); process.exit(1); }
console.log('BATCH85 OK');
