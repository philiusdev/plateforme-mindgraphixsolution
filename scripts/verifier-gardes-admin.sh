#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
node -e "
const fs=require('fs'), path=require('path');
const root=process.cwd();
const adminDir=path.join(root,'app','api','admin');
const EXCEPTIONS=new Set([
  'app/api/admin/connexion/route.ts',
  'app/api/admin/session/route.ts',
  'app/api/admin/deconnexion/route.ts',
  'app/api/admin/security-phrase/verify-login/route.ts',
]);
const GARDES=['requirePlatformAdmin','requirePlatformPermission','exigerEspaceAdmin','exigerReauthentification','exigerCodePersonnel'];
function* walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,e.name); if(e.isDirectory()) yield* walk(f); else if(e.isFile()&&e.name==='route.ts') yield f;}}
const rel=p=>path.relative(root,p).split(path.sep).join('/');
const manquantes=[], verifiees=[];
for(const file of walk(adminDir)){const r=rel(file); const src=fs.readFileSync(file,'utf8'); const ok=GARDES.some(g=>src.includes(g)); if(ok){verifiees.push(r); continue;} if(EXCEPTIONS.has(r)){verifiees.push(r+' (exception documentee)'); continue;} manquantes.push(r);}
console.log('Routes admin verifiees: '+verifiees.length);
if(manquantes.length){console.error('Routes admin sans garde approuvee detectee:'); for(const m of manquantes) console.error(' - '+m); process.exit(1);}
console.log('OK: aucune route admin sans garde approuvee detectee.');
"
