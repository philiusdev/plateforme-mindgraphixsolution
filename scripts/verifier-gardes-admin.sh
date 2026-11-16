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
// Le debit modere de la console vit dans la garde unique : si ce cablage
// disparait, chaque route "protegee" ci-dessus perd sa seule defense en debit.
const cablageLimite=[['lib/rate-limit-admin.ts',/PROFIL_STRICT|PROFIL_MODEREE/],['lib/platform-admin-auth.ts',/PROFIL_MODEREE/],['lib/agency-requests.ts',/PROFIL_MODEREE/],['lib/admin-step-up-http.ts',/consommerLimiteConnexion/]];
for(const [fichier, motif] of cablageLimite){const src=fs.readFileSync(path.join(root,fichier),'utf8'); if(!motif.test(src)){console.error('Cablage de la limitation de debit absent : '+fichier); process.exit(1);}}
for(const file of walk(adminDir)){const r=rel(file); const src=fs.readFileSync(file,'utf8'); const ok=GARDES.some(g=>src.includes(g)); if(ok){verifiees.push(r); continue;} if(EXCEPTIONS.has(r)){verifiees.push(r+' (exception documentee)'); continue;} manquantes.push(r);}
console.log('Routes admin verifiees: '+verifiees.length);
if(manquantes.length){console.error('Routes admin sans garde approuvee detectee:'); for(const m of manquantes) console.error(' - '+m); process.exit(1);}
console.log('OK: aucune route admin sans garde approuvee detectee.');
"
