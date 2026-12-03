// Client-side twin of the server's subjectPhotoFor: the same emoji on a white
// tile, drawn locally when a subject channel has no stored profile picture yet
// (channels created before channel photos existed pick their icon up the next
// time the registry touches them; students should never wait for that).
// Batch 154: the tile background is white for every subject, one uniform look.
const SUBJECT_EMOJI: [RegExp, string][] = [
  [/christian|crs\b/i, '\u271d\ufe0f'],
  [/islamic|irs\b|arabic/i, '\ud83d\udd4c'],
  [/math|further|additional/i, '\ud83e\uddee'],
  [/english|language/i, '\ud83d\udcd6'],
  [/physic/i, '\u269b\ufe0f'],
  [/chemis/i, '\ud83e\uddea'],
  [/biolog/i, '\ud83e\uddec'],
  [/econom/i, '\ud83d\udcca'],
  [/government|civic|political|law/i, '\ud83c\udfdb\ufe0f'],
  [/geograph/i, '\ud83c\udf0d'],
  [/literat/i, '\ud83d\udcda'],
  [/commerce|business|market|entrepreneur|office/i, '\ud83d\udcbc'],
  [/account|finance|bookkeep|commerce/i, '\ud83e\uddfe'],
  [/computer|data process|ict|informat/i, '\ud83d\udcbb'],
  [/french|yoruba|hausa|igbo/i, '\ud83d\udde3\ufe0f'],
  [/histor/i, '\ud83c\udffa'],
  [/home econ|food|cater|nutrition|hospital/i, '\ud83c\udf73'],
  [/agric|plant|crop|fisher|animal/i, '\ud83c\udf31'],
  [/music/i, '\ud83c\udfb5'],
  [/art|design|paint|draft/i, '\ud83c\udfa8'],
  [/technical|wood|metal|machine/i, '\ud83d\ude9c'],
  [/physical|health|sport|pest/i, '\ud83c\udfc3'],
  [/pharmac/i, '\ud83d\udc8a'],
];
/** The subject channel's tile: a WHITE square with the subject's emoji
 *  (batch 154: one background colour for every subject icon). The emoji keeps
 *  its own colours, so it stays visible on the white. */
export function subjectTileFor(name: string): string {
  const subject = String(name || '');
  const emoji = SUBJECT_EMOJI.find(([re]) => re.test(subject))?.[1] || '\ud83c\udf93';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect x="2" y="2" width="92" height="92" rx="18" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="4"/><text x="48" y="63" font-size="44" text-anchor="middle">${emoji}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Batch 154: subject channels whose stored photoUrl is one of the old
 *  coloured generated tiles draw the new white tile instead. A real uploaded
 *  picture (any non-generated URL or data URI from the console slide-in)
 *  always wins. */
export function channelPhotoOrTile(subject: string | null | undefined, photoUrl: string | null | undefined): string | null {
  const tile = subject ? subjectTileFor(String(subject)) : null;
  if (!photoUrl) return tile;
  return /^data:image\/svg\+xml,/.test(photoUrl) ? tile : photoUrl;
}
