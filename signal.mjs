// 26/12 : prévient le widget du téléphone que de nouveaux chiffres sont en ligne (ntfy.sh, service libre et gratuit). Lancé par site.yml après la mise en ligne.
// Le message est vide de sens (« 1 ») : ni chiffre, ni nom. Le canal est tiré de la clé (même calcul que Direct.java dans l'application) et n'est jamais écrit dans le journal.
// Un échec est sans conséquence : le widget se relit aussi tout seul toutes les 30 minutes.
import { pbkdf2Sync, createHmac } from 'node:crypto'; import { readFileSync, existsSync } from 'node:fs'; import { pathToFileURL } from 'node:url';
export const cleBrute = (mdp, sel) => pbkdf2Sync(mdp, Buffer.from(sel.sel, 'base64'), sel.iter, 32, 'sha256');
export const canal = cle => 'c' + createHmac('sha256', cle).update('carnet:signal').digest('hex').slice(0, 32);
export async function signaler(cle, serveur = 'https://ntfy.sh/'){ const r = await fetch(serveur + canal(cle), { method: 'POST', body: '1', headers: { Priority: 'min' }, signal: AbortSignal.timeout(15000) }); return r.status; }
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){ const D = process.argv[2] || '.', SITE = process.argv[3], M = process.env.MOT_DE_PASSE;
  try{ if(!M || !existsSync(D + '/widget.enc')){ console.log('signal : rien à annoncer'); process.exit(0); }
    // GitHub met parfois un peu de temps à servir le nouveau fichier partout : on attend de le voir en ligne avant de sonner
    const neuf = readFileSync(D + '/widget.enc', 'utf8'); let la = !SITE; for(let i = 0; i < 12 && !la; i++){ const r = await fetch(SITE + 'widget.enc?t=' + Date.now(), { signal: AbortSignal.timeout(15000) }).catch(() => null); la = !!r && r.ok && await r.text() === neuf; if(!la) await new Promise(o => setTimeout(o, 5000)); }
    if(!la){ console.log('signal : nouveaux chiffres pas encore visibles, le widget les lira tout seul'); process.exit(0); }
    const s = await signaler(cleBrute(M, JSON.parse(readFileSync(D + '/sel.json', 'utf8')))); console.log(s === 200 ? 'signal envoyé au widget' : 'signal non accepté (' + s + ')');
  }catch(e){ console.log('signal non envoyé'); } }
