// Batch 208: the assessment paste parser reads AI-generated pastes again.
// The AI the user copies the platform prompt guide to wraps its output in
// markdown, so every question arrives as ONE line with an escaped dot
// ("1\. What is ...") and the options inline. The centre parsers' line-based
// state machine could not read that shape: the escaped dot broke the numbered
// block split, so the whole paste collapsed into a single question with no
// options. normalizeQuestionPaste (shared with the bank engine) repairs both:
// markdown punctuation escapes are stripped (never before a letter, bracket,
// brace or underscore, so LaTeX like \frac and \{ survive) and a line carrying
// a whole question inline is split into the line-per-part shape the parsers
// already read. The paste fields on both portals also pin their ink via the
// batch-205 tos-note-field rule so the dark admin canvas shows what is typed.
import { readFileSync } from 'fs';
import { normalizeQuestionPaste } from '../../utils/questionParsing';

const ok = (cond: boolean, msg: string) => { if (!cond) { console.error('FAIL ' + msg); process.exit(1); } };

const ECLOGY = "1\\. What is the primary meaning of ecology? A: The study of human anatomy B: The study of organisms and their interactions with the environment C: The study of the earth's physical structure D: The study of weather conditions Answer: B Explanation: Ecology is the branch of biology that studies how living organisms interact with one another and their physical environment.\n2\\. Which of the following best describes an ecosystem? A: A group of animals living in isolation B: All the plants in a particular region C: A community of organisms interacting with their non-living environment D: The geographical location of a particular species Answer: C Explanation: An ecosystem consists of living organisms and non-living components interacting within a particular environment.\n3\\. Which of the following is an example of a biotic component of the environment? A: Temperature B: Sunlight C: Soil D: Bacteria Answer: D Explanation: Biotic components are the living parts of an ecosystem, including plants, animals and microorganisms such as bacteria.\n4\\. The term 'habitat' refers to the A: Natural home or environment of an organism B: Feeding relationship among organisms C: Total number of organisms in a population D: Process by which organisms produce offspring Answer: A Explanation: A habitat is the natural place where an organism lives, obtains food and meets its survival needs.\n5\\. Which of the following organisms is a primary producer in an ecosystem? A: Lion B: Green plant C: Mushroom D: Goat Answer: B Explanation: Green plants are primary producers because they manufacture their own food through photosynthesis.\n6\\. What is the main role of decomposers in an ecosystem? A: To produce oxygen through respiration B: To hunt other organisms for food C: To break down dead organic matter and recycle nutrients D: To prevent plants from carrying out photosynthesis Answer: C Explanation: Decomposers such as fungi and bacteria break down dead organisms and return nutrients to the environment.\n7\\. Which of the following correctly represents a food chain? A: Grass B: Snake eats grass C: Frog jumps D: Soil answers Answer: A Explanation: A food chain shows the transfer of energy from one organism to another.\n8\\. The gradual replacement of one biological community by another in an ecosystem is known as A: Migration B: Adaptation C: Competition D: Ecological succession Answer: D Explanation: Ecological succession is the gradual and natural process through which one community of organisms replaces another over time.\n9\\. Which of the following human activities is most likely to cause environmental degradation? A: Afforestation B: Deforestation C: Wildlife conservation D: Soil conservation Answer: B Explanation: Deforestation destroys natural habitats, reduces biodiversity and can increase soil erosion and climate-related problems.\n10\\. In ecology, the term 'population' refers to A: All the different species in a forest B: All the organisms living on Earth C: Individuals of the same species living in a particular area at a given time D: All the non-living components of an ecosystem Answer: C Explanation: A population consists of members of the same species occupying a particular geographical area at a specific time.";

const norm = normalizeQuestionPaste(ECLOGY);
const blocks = norm.split(/(?:\n|^)\s*(?=(?:Question\s*\d+|Q\d+|Q:|\d+)(?![a-z])[\.\):]?\s+)/im).filter(b => b.trim());
ok(blocks.length === 10, `the escaped one-line-per-question paste blocks into 10 questions (got ${blocks.length})`);
ok((norm.match(/^Answer: [A-D]$/gm) || []).length === 10, 'all ten answer letters land on their own line');
ok((norm.match(/^[A-D]: /gm) || []).length >= 40, 'the inline options become their own option lines');
ok(!norm.includes('\\.'), 'no escaped question dots survive normalization');
ok(norm.includes("1. What is the primary meaning of ecology?\nA: The study of human anatomy"), 'question one reads as stem then options');

// A classic multi-line paste must come through unchanged.
const classic = "1. What is the capital of Nigeria?\nA: Lagos\nB: Abuja\nC: Kano\nD: Ibadan\nAnswer: B\nExplanation: Abuja became the capital of Nigeria in 1991.";
ok(normalizeQuestionPaste(classic) === classic, 'the classic multi-line paste is untouched by normalization');

// Math safety: LaTeX commands, braces and underscores survive.
ok(normalizeQuestionPaste("1\\. Simplify $\\frac{3}{5}$ fully. A: $\\frac{1}{2}$ B: $\\frac{3}{4}$ C: $\\frac{2}{3}$ D: $\\frac{5}{3}$ Answer: C Explanation: Reduce the fraction.")!.includes('$\\frac{3}{5}$'), 'LaTeX fractions survive normalization');
ok(normalizeQuestionPaste("1\\. Which set is empty? A: $\\{1, 2\\}$ B: $\\{0\\}$ C: $\\{\\}$ D: none Answer: C Explanation: The empty set.")!.includes('$\\{\\}$'), 'LaTeX braces survive normalization');

// Both centre parsers normalize before their line-based machine reads the paste.
const cbt = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
ok(cbt.includes("import { normalizeQuestionPaste } from '../../utils/questionParsing';") && cbt.includes('const text = normalizeQuestionPaste(pasteInput);'), 'the admin CBT parser normalizes markdown-wrapped pastes');
ok(tutor.includes("import { normalizeQuestionPaste } from '../../../utils/questionParsing';") && tutor.includes('const text = normalizeQuestionPaste(pasteInput);'), 'the tutor assessment parser normalizes markdown-wrapped pastes');

// The paste fields pin their ink: the dark admin canvas flips the root ink to
// near-white, so an unstyled field hides what is typed; tos-note-field keeps
// dark ink on light and goes dark with light ink on the dark canvas.
ok(cbt.includes('className="tos-note-field w-full bg-white border border-slate-200 rounded-xl p-4 text-xs font-medium outline-none focus:border-orange-500 h-48 resize-none"'), 'the admin paste field carries tos-note-field');
ok(tutor.includes('className="tos-note-field w-full bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs font-medium outline-none focus:border-orange-500 h-48 resize-none"'), 'the tutor paste field carries tos-note-field');
ok(readFileSync('src/index.css', 'utf8').includes('.tos-canvas-dark .tos-note-field { background-color: #0f172a; color: #f1f5f9; border-color: #334155; }'), 'the dark-canvas field rule from batch 205 is still on file');

// The AI prompt guide now forbids markdown wrapping at the source.
const promptBuilder = readFileSync('src/utils/aiPromptBuilder.ts', 'utf8');
ok((promptBuilder.match(/- Return plain text only: no markdown formatting, no bold, and no backslash escapes\./g) || []).length === 3, 'all three prompt formats forbid markdown wrapping and backslash escapes');

// Chain registration.
const pkg = readFileSync('package.json', 'utf8');
ok(pkg.includes('batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');

console.log('batch208: checks done');
