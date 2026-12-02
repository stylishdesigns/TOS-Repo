// BATCH 123: deleted-programme ghosts must never break a student's academic
// details again. The Google sign-in handoff fix and the portal's adopt-by-email
// logic are covered by the build; these checks cover the two forgiving helpers
// that keep deleted programmes off both surfaces.
import { liveProgrammePicks, resolveLiveProgrammePicks } from '../../lib/programmeGate';

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const LIVE = ['Jamb', 'Science', 'Commercial'];

// liveProgrammePicks (the client seed prune)
{
  const picks = [
    { programmeId: '', programmeName: 'Ghost Programme', subjects: ['English'] },
    { programmeId: 'p2', programmeName: 'science', subjects: ['Biology', 'Chemistry'] },
  ];
  const out = liveProgrammePicks(picks as any, LIVE);
  ok(out.length === 1, 'prune: ghost dropped, live pick kept');
  ok(out[0].programmeName === 'science' && out[0].programmeId === 'p2', 'prune: case-insensitive name match');
  ok(out[0].subjects.join(',') === 'Biology,Chemistry', 'prune: subjects intact');
  ok(liveProgrammePicks([], LIVE).length === 0, 'prune: empty picks stay empty');
  ok(liveProgrammePicks(picks as any, []).length === 0, 'prune: no live names drops everything');
  ok(liveProgrammePicks([{ programmeName: 'Jamb', subjects: [] }] as any, LIVE).length === 1, 'prune: exact live match kept');
  ok(liveProgrammePicks([{ programmeName: '  jamb  ', subjects: [] }] as any, LIVE).length === 1, 'prune: trims whitespace');
}

// resolveLiveProgrammePicks (the server resolution)
{
  const docs = [
    { id: 'prog-1', name: 'Jamb', fee: 15000 },
    { id: 'prog-2', name: 'Science', fee: 50000 },
  ];
  const r = resolveLiveProgrammePicks(
    [
      { programmeId: '', programmeName: 'Deleted Programme', subjects: ['English'] },
      { programmeId: 'prog-2', programmeName: 'Old Label', subjects: ['Biology'] },
      { programmeName: 'jamb', subjects: ['English', 'Physics'] },
    ] as any,
    docs as any
  );
  ok(r.resolved.length === 2 && r.dropped === 1, 'server: ghost dropped, two live resolved');
  ok(r.resolved[0].programmeId === 'prog-2' && r.resolved[0].programmeName === 'Science', 'server: id match wins, canonical name');
  ok(r.resolved[0].subjects.join(',') === 'Biology', 'server: subjects carried through');
  ok(r.resolved[1].programmeId === 'prog-1' && r.resolved[1].programmeName === 'Jamb', 'server: name match canonicalises');
  ok(r.resolved[1].subjects.join(',') === 'English,Physics', 'server: subjects on name match carried');
  const none = resolveLiveProgrammePicks([{ programmeName: 'Ghost', subjects: [] }] as any, docs as any);
  ok(none.resolved.length === 0 && none.dropped === 1, 'server: all-ghost input resolves empty');
  ok(resolveLiveProgrammePicks([], docs as any).dropped === 0, 'server: empty input drops nothing');
  ok(resolveLiveProgrammePicks([{ programmeId: '', programmeName: '' }] as any, docs as any).resolved.length === 0, 'server: blank entries skipped');
  ok(resolveLiveProgrammePicks([{ programmeName: 'Jamb', subjects: ['Maths'] }] as any, []).resolved.length === 0, 'server: no live programmes drops the pick');
}

console.log(`batch123: ${passed} checks passed`);
