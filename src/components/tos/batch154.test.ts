/**
 * Batch 154: channels polish round. (1) Subject channel icons get ONE uniform
 * white background everywhere - the generated tile is white with a light
 * border, the subject emoji keeps its own colours so it stays visible on the
 * white, and any stored OLD coloured generated tile is ignored in favour of
 * the white tile (a real uploaded picture always wins). (2) The channel Follow
 * button and its follow machinery are gone: channels are visible and open to
 * every student with no following step, and the follow sorting is gone with
 * it. (3) TOS posts carry the Admin label, not TOS. (4) Reaction chips on
 * posts and comments have a white background for everyone; your own reaction
 * keeps an orange ring so it still reads as yours.
 */
import { readFileSync } from 'fs';
import { channelPhotoOrTile, subjectTileFor } from '../../lib/subjectTile';

let pass = 0, fail = 0;
function ok(label: string, cond: boolean) {
  if (cond) { pass += 1; } else { fail += 1; console.log(`FAILED: ${label}`); }
}

const tile = readFileSync('src/lib/subjectTile.ts', 'utf8');
const routes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const chatTab = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const tosChat = readFileSync('src/components/tos/TosChat.tsx', 'utf8');
const actions = readFileSync('src/components/communications/chatActions.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// 1. White subject tiles, both twins.
ok('subjectTileFor draws a white tile', /fill="#FFFFFF"/.test(decodeURIComponent(subjectTileFor('Chemistry'))) && /stroke="#E2E8F0"/.test(decodeURIComponent(subjectTileFor('Chemistry'))));
ok('subjectTileFor keeps the emoji matcher', /SUBJECT_EMOJI/.test(tile) && /math\|further/.test(tile));
ok('coloured tile palette is gone from the client', !/SUBJECT_TILE_COLOURS/.test(tile));
ok('server subjectPhotoFor draws a white tile', /fill="#FFFFFF"/.test(routes.slice(routes.indexOf('subjectPhotoFor') - 400, routes.indexOf('subjectPhotoFor') + 700)));
ok('coloured tile palette is gone from the server', !/SUBJECT_TILE_COLOURS/.test(routes));

// 2. Old generated tiles lose to the white tile; real uploads win.
const svgUri = subjectTileFor('Physics');
ok('generated svg tile is replaced by the white tile', channelPhotoOrTile('Physics', 'data:image/svg+xml,' + encodeURIComponent('<svg><rect fill="#EA580C"/></svg>')) === svgUri);
ok('a real uploaded picture wins over the tile', channelPhotoOrTile('Physics', 'https://res.cloudinary.com/demo/photo.png') === 'https://res.cloudinary.com/demo/photo.png');
ok('a real uploaded data uri wins too', channelPhotoOrTile('Physics', 'data:image/png;base64,AAAA') === 'data:image/png;base64,AAAA');
ok('no photo falls back to the tile', channelPhotoOrTile('Physics', null) === svgUri);
ok('no subject and no photo gives null', channelPhotoOrTile(null, null) === null);

// 3. Follow machinery gone, client and server.
ok('follows state is gone from ChatTab', !/const \[follows, setFollows\]/.test(chatTab));
ok('the follow fetch is gone from ChatTab', !/channel-follows/.test(chatTab));
ok('toggleFollow is gone from ChatTab', !/toggleFollow/.test(chatTab));
ok('the Follow button is gone from ChatTab', !/Follow \$\{g\.name\}/.test(chatTab) && !/Following/.test(chatTab));
ok('unfollowed dashed row styling is gone', !/bg-orange-50\/50 border border-dashed border-orange-300/.test(chatTab));
ok('channel rows render the plain white card', /bg-white border border-slate-200\/90/.test(chatTab));
ok('server follow routes are gone', !/channel-follows/.test(routes) && !/chatFollows/.test(routes));
ok('followed-channels sorting is gone', !/Followed channels rise to the top/.test(chatTab));

// 4. TOS label -> Admin.
ok('message chip says Admin for TOS posters', /m\.role === 'tos' \? 'Admin'/.test(chatTab));
ok('comment chip says Admin for TOS posters', /c\.role === 'tos' \? 'Admin'/.test(chatTab));
ok("the bare 'TOS' chip is gone from ChatTab", !/'TOS'/.test(chatTab));

// 5. Rows and header use the tile-first helper.
ok('channel rows use channelPhotoOrTile', /channelPhotoOrTile\(g\.subject, g\.photoUrl\)/.test(chatTab));
ok('the channel header uses channelPhotoOrTile', /channelPhotoOrTile\(String\(\(group as any\)\.subject\), \(group as any\)\?\.photoUrl\)/.test(chatTab));
ok('the console channel rows use it too', /channelPhotoOrTile\(c\.subject, c\.photoUrl\)/.test(tosChat) && /import \{ channelPhotoOrTile \} from '\.\.\/\.\.\/lib\/subjectTile';/.test(tosChat));

// 6. Reaction chips: white background for everyone.
ok("reaction chips never sit on the old orange fill", !/bg-orange-500\/90/.test(actions));
ok('my reaction chip is white with an orange ring', /bg-white text-slate-900 ring-2 ring-orange-500/.test(actions));
ok('other reactions are white with the grey ring', /bg-white text-slate-700 ring-1 ring-slate-200/.test(actions));

// 7. The batch 152 test follows the renamed helper.
const t152 = readFileSync('src/components/tos/batch152.test.ts', 'utf8');
ok('batch152 test tracks the renamed helper', /channelPhotoOrTile/.test(t152) && !/subjectTileFor\(g\.subject\)/.test(t152));

// 8. This file is registered in the npm test chain.
ok('batch154 test is registered in the chain', /batch154\.test\.ts/.test(pkg));

console.log(`batch154: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
