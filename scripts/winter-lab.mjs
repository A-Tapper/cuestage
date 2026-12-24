// Isolated loopback rehearsal. No lab assets or controls in the production bundle.
import {cp, mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {randomUUID} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'core-winter-'));
const web=join(dir,'web');
const host='127.0.0.1', port=3027, base=`http://${host}:${port}`;
const directorPin=randomUUID();
await cp(join(root,'apps/web/team-dist'),web,{recursive:true});
process.env.CUESTAGE_WEB_DIR=web;
process.env.PUBLIC_URL=base;
await build({entryPoints:[join(root,'scripts/winter-lab.jsx')],bundle:true,jsx:'automatic',minify:true,
  outfile:join(web,'lab.js'),define:{LAB_PIN:JSON.stringify(directorPin)}});
await writeFile(join(web,'lab.html'),`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Core • Зимняя репетиция</title><link rel="stylesheet" href="/lab.css"><div id="root"></div><script src="/lab.js"></script></html>`);
await writeFile(join(web,'room.json'),'{}');
const {startPresentationServer}=await import('../apps/server/dist/index.js');
const server=await startPresentationServer({host,port,teamMode:false,directorPin,dbPath:join(dir,'demo.sqlite'),uploadsDir:join(dir,'uploads')});
async function post(path,data={}) {
  const res=await fetch(base+'/api/studio/decks'+path,{method:'POST',headers:{'content-type':'application/json','x-user-login':'rehearsal'},body:JSON.stringify(data)});
  if(!res.ok) throw Error(await res.text());
  return res.json();
}
const {deck}=await post('',{title:'Зимняя репетиция',isPublic:true});
await post(`/${deck.id}/broadcast/start`);
await writeFile(join(web,'room.json'),JSON.stringify({id:deck.id}));
console.log('READY',base+'/lab.html');
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{await server.close();process.exit(0)});
