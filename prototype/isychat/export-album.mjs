// Run with Bun and a trusted local checkout of ISyMCP. No server is bundled.
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

const root = resolve(process.argv[2]);
const { renderPlayer } = await import(resolve(root, 'src/music/view.ts'));
const license = await readFile(resolve(root, 'LICENSE'), 'utf8');
const raw = renderPlayer();
const poll = raw.lastIndexOf('setInterval(()=>{');
if (poll < 0 || !raw.slice(poll).includes('run(()=>view())'))
  throw Error('Check the upstream refresh loop before exporting.');
// Static demo. Drop background polling and hide controls that require the live server.
const card = raw.slice(0, poll) + '</script></body></html>';
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
process.stdout.write(card.replace('<head>', `<head>
<!-- ISyMCP src/music/view.ts, exported by prototype/isychat/export-album.mjs
${license.trim()}
-->
<meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace('<style>', '<style>\n:where(html,body,body *){touch-action:manipulation}')
  .replace('</style>', `
header,#panel>small,.track button{display:none}
.dest button{min-height:44px}
.dest button[aria-pressed="true"]:hover{background:var(--ink)}
</style>`).replace(/[ \t]+$/gm,'') + '\n');
