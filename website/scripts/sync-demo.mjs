import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../web/', import.meta.url);
const [shell, styles, boardStyles, songStyles, bundle] = await Promise.all([
  readFile(new URL('shell.html', root),'utf8'),
  readFile(new URL('recorder/recorder.css',root),'utf8'),
  readFile(new URL('recorder/board.css',root),'utf8'),
  readFile(new URL('game/song.css',root),'utf8'),
  build({entryPoints:[fileURLToPath(new URL('main.mjs',root))],bundle:true,write:false,format:'iife',target:'es2022',charset:'utf8',absWorkingDir:fileURLToPath(root)})
]);
const script=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
await writeFile(new URL('../public/index.html',import.meta.url),shell.replace('{{styles}}',()=>[styles,boardStyles,songStyles].join('\n')).replace('{{script}}',()=>script));
