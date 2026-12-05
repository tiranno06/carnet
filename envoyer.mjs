// 17/10 : envoi des notifications préparées par le robot (envoi.enc), lancé APRÈS l'enregistrement de l'état sur
// la branche site. Si l'enregistrement a échoué, cette étape ne tourne pas : rien n'est envoyé, et le passage suivant
// recalcule les mêmes alertes (pas de notification perdue, pas de doublon).
// Abonnements expirés : notés dans out/historique.enc (le workflow le renvoie alors sur la branche site).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { cle, chiffre, dechiffre } from './chiffre.mjs';
import { vapidKeys, envoyer } from './alertes.mjs';
const say = m => console.log(m);
const MDP = process.env.MOT_DE_PASSE;
if(!existsSync('envoi.enc') || !MDP){ say('aucune notification à envoyer'); process.exit(0); }
const key = await cle(MDP, JSON.parse(readFileSync('sel.json', 'utf8')));
const liste = JSON.parse(await dechiffre(key, readFileSync('envoi.enc', 'utf8')));
const r = await envoyer(liste, vapidKeys(MDP));
say(`notifications : ${r.ok} envoyée(s), ${r.ko} en échec`);
// 05/12 : le dernier envoi vers chaque appareil (accepté ou refusé par le service de notification) est noté dans l'historique,
// pour la liste des appareils de Réglages ; morts.flag = l'historique a changé et doit être renvoyé sur la branche site
if((r.morts.length || r.par.length) && existsSync('out/historique.enc')){
  const H = JSON.parse(await dechiffre(key, readFileSync('out/historique.enc', 'utf8')));
  const M = (H.subMorts && !Array.isArray(H.subMorts)) ? H.subMorts : {}; r.morts.forEach(e => { M[e] = Date.now(); });
  H.subMorts = Object.fromEntries(Object.entries(M).slice(-50));
  const V = (H.envois && typeof H.envois === 'object') ? H.envois : {};
  r.par.forEach(p => { const v = V[p.id] = V[p.id] || {}; v.at = Date.now(); v.ok = p.ok; v.code = p.code; if(p.essai) v.essai = { at: Date.now(), ok: p.ok }; });
  H.envois = Object.fromEntries(Object.entries(V).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 20));
  writeFileSync('out/historique.enc', await chiffre(key, JSON.stringify(H)));
  writeFileSync('morts.flag', '1');
  if(r.morts.length) say(`${r.morts.length} abonnement(s) expiré(s) mis de côté`);
}
