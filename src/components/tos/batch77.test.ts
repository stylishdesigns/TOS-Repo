/**
 * Batch 77: the landing template picker is removed.
 * The old presets all rendered the same page apart from their colour
 * arrangement, so the Template card left the design editor entirely. A new
 * template set arrives later; until then every facility keeps the look its
 * content already saved (templateId still loads and renders through
 * normalizeTemplateId), and the page colour stays in Settings where batch 75
 * moved the accent picker.
 */
import { readFileSync } from 'fs';

const repo = process.cwd();
const read = (p: string) => readFileSync(`${repo}/${p}`, 'utf-8');

const failures: string[] = [];
const check = (name: string, cond: unknown) => {
  if (cond) console.log(`  ok ${name}`);
  else { console.error(`  FAIL ${name}`); failures.push(name); }
};

const editor = read('src/components/landing/LandingEditor.tsx');
check('the Template card is gone from the design editor', !editor.includes('Card title="Template"'));
check('no template preset picker remains in the editor', !editor.includes('TEMPLATE_PRESETS'));
check('the editor still edits the page sections', editor.includes('CardBox title="Top of page"') && editor.includes('CardBox title="Testimonials"'));

const tabs = read('src/components/dashboard/WebsiteLanding.tsx');
check('the design tab still hosts the editor', tabs.includes("id: 'design'"));

const content = read('src/landing/landingContent.ts');
check('saved templateIds still render (normalizeTemplateId kept)', content.includes('normalizeTemplateId'));

if (failures.length) { console.error(`batch77: ${failures.length} check(s) failed`); process.exit(1); }
console.log('batch77: all checks passed');
