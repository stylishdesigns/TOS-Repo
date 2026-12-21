/**
 * Batch 153: the chat access gate becomes subjects-based and the facility's
 * own assessments gate facility groups. Nothing in a channel's info panel
 * speaks to facility owners or admins any more; the requirement itself is
 * surfaced; a locked student still reads the room (composer and comment
 * button locked, comment tap opens the lock splash); the gate is enforced
 * server-side on posting, commenting and reacting for new and existing
 * students alike. TOS chat settings gain the minimum-subjects dropdown beside
 * the percentage; facility chat settings gain the same pair keyed to
 * assessments.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0;
let fail = 0;
const ok = (label: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log('FAIL: ' + label); } };

const server = readFileSync(join(here, '../../server/chatRoutes.ts'), 'utf8');
const practice = readFileSync(join(here, '../../server/practiceStatsRoutes.ts'), 'utf8');
const types = readFileSync(join(here, '../../types.ts'), 'utf8');
const chatTab = readFileSync(join(here, '../student-portal/tabs/ChatTab.tsx'), 'utf8');
const tosChat = readFileSync(join(here, 'TosChat.tsx'), 'utf8');
const manager = readFileSync(join(here, '../communications/ChatManager.tsx'), 'utf8');

// Settings carry the new controls end to end.
ok('TosChatSettings gains the minimum subjects', types.includes('mockPracticeMinSubjects: number;'));
ok('CentreChatSettings gains the assessment pair', types.includes('assessmentThresholdPercent: number;') && types.includes('assessmentMinSubjects: number;'));
ok('the old practice fields are marked retired', /Retired/.test(types));
ok('START carries the new defaults', server.includes('mockPracticeMinSubjects: 0,') && server.includes('assessmentThresholdPercent: 40,') && server.includes('assessmentMinSubjects: 1,'));
ok('merge clamps the new fields', server.includes('s.mockPracticeMinSubjects = clampInt(raw.mockPracticeMinSubjects, 0, 10,') && server.includes('s.assessmentMinSubjects = clampInt(raw.assessmentMinSubjects, 0, 10,'));
ok('the TOS console has the subjects dropdown', tosChat.includes("value={s.mockPracticeMinSubjects}") && tosChat.includes('Subjects a student must practice'));
ok('facility settings speak of assessments', manager.includes('assessment average for new groups on facility default') && manager.includes('Subjects a student must be assessed in'));
ok('facility settings lost the old practice gate', !manager.includes('Minimum answers before a score counts') && !manager.includes('% practice over 7 days'));
ok('the group-access helper speaks of assessments', manager.includes('Opens at ${g.access.thresholdPercent ?? 0}% assessment average'));

// The gate itself: subjects plus average, keyed by group kind.
ok('gateFor returns the subjects requirement and a source', /source: 'practice' \| 'assessment' \| 'none'/.test(server) && /minSubjects: m, source: 'practice'/.test(server));
ok('facility groups key off the assessment settings', server.includes("const t = clampInt(centreChat.assessmentThresholdPercent, 0, 100, 40);") && server.includes("const m = clampInt(centreChat.assessmentMinSubjects, 0, 10, 1);"));
ok('TOS channels key off the TOS settings', server.includes("const m = clampInt(tosChat.mockPracticeMinSubjects, 0, 10, 0);"));
ok('lockState requires both the subjects and the average', server.includes('const subjectShort = gate.minSubjects > 0 && stats.subjects < gate.minSubjects;') && server.includes('const percentShort = gate.thresholdPercent > 0 && stats.percent < gate.thresholdPercent;'));
ok('the minimum-answers floor is gone', !server.includes('stats.answered < minAnswers') && !server.includes('treated as not locked'));

// Practice stats feed the subject count per day.
ok('practice stats record per-subject daily totals', practice.includes('const dailySubjects:') && practice.includes("bumpSubjectDay(e.subject, e.answered, e.correct)"));
ok("the 'All subjects' placeholder never counts", practice.includes("if (sName === 'All subjects') return;"));
ok('practice stats are pruned on the same window', practice.includes('if (k < cutoff) return;'));
ok('sevenDayStats counts distinct subjects', server.includes('const practicedSubjects = new Set<string>();') && server.includes('subjects: practicedSubjects.size'));

// Facility groups read the facility's own assessments.
ok('assessmentStats reads the results collection', server.includes("collection('results').where('studentId', '==', uid)"));
ok('assessmentStats averages the recorded percentages', server.includes('Number(v?.averagePercent)'));
ok('assessmentStats counts distinct subjects', server.includes('subjects: subjects.size'));
ok('assessment results skip other centres', server.includes("v.centreId !== centreId"));
ok('studentGroupContext picks the source by group kind', server.includes("gate.source === 'assessment' ? await assessmentStats(caller.uid, centreId) : await sevenDayStats(caller.uid, centreId)"));
ok('the overview shares one assessment read', server.includes('(assess || (assess = await assessmentStats(caller.uid, centreId)))'));

// Locked students still read; enforcement stays server-side everywhere.
ok('the messages read no longer hides the room', !server.includes('messages: [],\n        })'));
ok('the messages read carries the lock state', server.includes('locked: ctx.lock.locked,') && server.includes('useGate: ctx.lock.useGate,') && server.includes('minSubjects: ctx.lock.minSubjects,'));
ok('locked rooms show unread and the last message', !server.includes('const unread = lock.locked ? 0 :'));
ok('posting rejects the locked payload with subjects', server.includes('mySubjects: lock.mySubjects, minSubjects: lock.minSubjects'));
ok('comments reject the same locked payload', server.includes('mySubjects: ctx.lock.mySubjects, minSubjects: ctx.lock.minSubjects'));
ok('no locked payload still speaks of answers', !server.includes('myAnswers: lock.myAnswers') && !server.includes('myAnswers: ctx.lock.myAnswers'));

// The student side: room visible, composer and comments locked, requirement surfaced.
ok('the full-screen lock screen is gone', !chatTab.includes('is locked</h3>\n          <p className="text-xs text-slate-500 leading-relaxed font-medium max-w-xs mx-auto">\n            This group opens at'));
ok('a lock splash replaces it', chatTab.includes('lockSplash && resp?.locked') && chatTab.includes('Your subjects') && chatTab.includes('Needed'));
ok('the comment button opens the splash when locked', chatTab.includes('if (resp?.locked) { setLockSplash(true); return; }'));
ok('the composer is blocked for a locked student', chatTab.includes('canPost && !resp?.locked ? ('));
ok('the About sheet no longer speaks to admins', !chatTab.includes('Only channel admins can post here'));
ok('the About sheet carries the requirement', chatTab.includes('gateLine && (') && chatTab.includes('Practice at least ${subs} with an average of ${t}% to post or comment here.'));
ok('the requirement speaks of assessments in facility groups', chatTab.includes("Be assessed in at least ${subs} with an average of ${t}% to post here."));
ok('the About sheet shows where the student stands', chatTab.includes("Right now: {resp.mySubjects || 0}"));
ok('the old answered-questions lines are gone', !chatTab.includes('answered questions in the last 7 days') && !chatTab.includes('A score starts counting from'));
ok('the house-rules line stays off channels', chatTab.includes("resp?.kind !== 'tos_channel' && (\n                <p>• Your facility can remove messages"));

ok('every batch 153 check passed', fail === 0);
console.log(`batch153: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
