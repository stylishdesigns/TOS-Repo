// Client-side twin of the server's subjectPhotoFor: the same emoji and colour
// scheme, drawn locally when a subject channel has no stored profile picture
// yet (channels created before channel photos existed pick their icon up the
// next time the registry touches them; students should never wait for that).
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
const SUBJECT_TILE_COLOURS = ['#EA580C', '#0E7490', '#7C3AED', '#15803D', '#B45309', '#BE185D', '#4338CA', '#0F766E'];

/** The subject channel's tile: a coloured square with the subject's emoji,
 *  hashed to a colour the same way the server hashes it. */
export function subjectTileFor(name: string): string {
  const subject = String(name || '');
  const emoji = SUBJECT_EMOJI.find(([re]) => re.test(subject))?.[1] || '\ud83c\udf93';
  let h = 0;
  for (let i = 0; i < subject.length; i++) h = (h * 31 + subject.charCodeAt(i)) >>> 0;
  const colour = SUBJECT_TILE_COLOURS[h % SUBJECT_TILE_COLOURS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="${colour}"/><text x="48" y="63" font-size="44" text-anchor="middle">${emoji}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
