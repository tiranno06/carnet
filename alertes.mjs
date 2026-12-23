// Historique quotidien (températures, probabilités, valeur de ton stock) et notifications du robot.
// Tout ce qui est écrit est chiffré avec ton mot de passe ; les notifications sont chiffrées de bout en
// bout (Web Push). Le journal public n'affiche que des nombres, jamais de contenu.
import { createHash, createECDH, pbkdf2Sync } from 'node:crypto';

const b64u = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Clés « VAPID » (identité du robot auprès des services de notification), déduites du mot de passe :
// toujours les mêmes, sans nouveau secret à configurer. La clé publique est fournie à la page.
// 16/10 : calcul lent (600 000 tours, comme le chiffrement) : la clé publique, vue par les services de notification,
// ne permet plus de deviner rapidement le mot de passe. L'ancienne clé (calcul rapide) reste utilisée en secours
// pour les appareils pas encore réabonnés (ils se réabonnent tout seuls à leur prochaine ouverture).
const paire = d => { const ec = createECDH('prime256v1'); ec.setPrivateKey(d); return { publicKey: b64u(ec.getPublicKey()), privateKey: b64u(d) }; };
export function vapidKeys(motDePasse){
  const k = paire(pbkdf2Sync(motDePasse, 'carnet-vapid-v2', 600000, 32, 'sha256'));
  // 17/10 : secours retiré automatiquement après le 15/11/2026 (tous les appareils ouverts d'ici là se seront réabonnés)
  if(Date.now() < Date.UTC(2026, 10, 15)) k.ancienne = paire(createHash('sha256').update('carnet-vapid|' + motDePasse).digest());
  return k;
}
export const empreinte = endpoint => createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 16);

const LAB = { traditional:'📈 Actions', crypto:'◈ Crypto', metals:'🥇 Or & métaux', france:'🇫🇷 France', cross:'🔀 Risque combiné' };
const ZW = ['🟢 vert (favorable)', '🟡 jaune (rien de spécial)', '🔴 rouge (prudence)'];
const VERDICT = { bon:"🟢 plutôt favorable (d'après le passé)", neutre:'🟡 rien de spécial', prudence:"🔴 n'en rachète pas plus" };
const zoneOf = t => t >= 66 ? 2 : (t >= 33 ? 1 : 0);
// changement de zone seulement si la limite est franchie d'au moins 3 points (évite les allers-retours)
function zoneWithMargin(t, prevZ){
  const z = zoneOf(t); if(prevZ == null || z === prevZ) return z;
  const limit = z > prevZ ? (z === 2 ? 66 : 33) : (z === 1 ? 66 : 33);
  return Math.abs(t - limit) >= 3 ? z : prevZ;
}
const parisDate = t => new Date(t).toLocaleString('sv-SE', { timeZone:'Europe/Paris' }).slice(0, 10);
export function parisNow(){ const s = new Date().toLocaleString('sv-SE', { timeZone:'Europe/Paris' }); return { date: s.slice(0, 10), hour: +s.slice(11, 13), day: new Date(s.replace(' ', 'T')).getDay() }; }

// st = { t:{traditional,…}, pv:{ id:{ label, b, u, sb, su, nb, nu, baseB, baseU, relB, relU, phase, dd } }, fails:[noms], mv:{value,cost}|null }
export function enregistrer(H, st){
  H.v = 1; H.days = H.days || {}; H.alerts = H.alerts || {};
  const { date } = parisNow();
  const pv = {}; Object.entries(st.pv || {}).forEach(([id, x]) => { pv[id] = { b: x.b, u: x.u, sb: x.sb, su: x.su }; });
  H.days[date] = Object.assign(H.days[date] || {}, { t: st.t, pv }, st.mv ? { mv: st.mv } : {}, st.raw ? { raw: st.raw } : {});
  // 09/10 (n°8) : suivi réel de la règle de DCA — 1er relevé du mois gardé tel quel, dernier relevé mis à jour
  if(st.dca && st.dca.world){ const mo = date.slice(0, 7); H.dca = H.dca || {}; if(!H.dca[mo]) H.dca[mo] = { d: date, m: st.dca.m, rule: st.dca.rule, world: st.dca.world }; H.dcaLast = { d: date, world: st.dca.world }; }
  // 09/10 (n°10) : bulletin du matin, préparé au premier passage après 6 h (heure de Paris)
  if(st.matin && st.matin.length && parisNow().hour >= 6 && (!H.matin || H.matin.date !== date)) H.matin = { date, at: Date.now(), lines: st.matin };
  if(st.bul){ H.bul = { date, notes: st.bul }; H.bulHist = H.bulHist || {}; H.bulHist[date.slice(0, 7)] = st.bul; } // dernier bulletin de notes (n°10) + 09/10 : notes de chaque mois
  // 09/10 (n°9) : santé des sources — par jour, nombre de passages et échecs de chaque source (95 derniers jours depuis le 16/11 : page d'état sur 90 jours)
  if(st.allSrc && st.allSrc.length){
    const S = H.sante = H.sante || { jours:{}, vu:{} }; S.der = S.der || {}; const j = S.jours[date] = S.jours[date] || { n: 0, f: {} };
    j.n++; (st.fails || []).forEach(n => { j.f[n] = (j.f[n] || 0) + 1; });
    st.allSrc.forEach(n => { if(!S.vu[n]) S.vu[n] = date; S.der[n] = date; });
    const lim = new Date(Date.now() - 95*86400000).toISOString().slice(0, 10); Object.keys(S.jours).forEach(d => { if(d < lim) delete S.jours[d]; });
  }
  // 17/10 : journal des verdicts « Que faire ? » de la liste de suivi (un relevé à chaque changement, avec le prix du jour),
  // pour le bulletin de notes du Carnet ; st.wl absent = mesure impossible ce passage-ci, on ne note rien
  if(Array.isArray(st.wl)){ H.wlv = H.wlv || []; const der = {}; H.wlv.forEach(x => { der[x.s] = x; });
    st.wl.forEach(x => { if(!x || !x.s || !x.v || x.v === 'na' || !(x.p > 0)) return; if(!der[x.s] || der[x.s].v !== x.v) H.wlv.push({ d: date, s: x.s, n: x.n, v: x.v, p: x.p }); });
    if(H.wlv.length > 400) H.wlv = H.wlv.slice(-400); }
  // 17/10 : intégrité des fichiers du site (lue par la Santé du Carnet)
  if(Array.isArray(st.integrite)) H.integrite = { at: Date.now(), ko: st.integrite.slice(0, 20) };
  // scores de chaque indicateur, jour par jour (les 60 derniers jours de l'appareil du robot, puis l'historique s'allonge)
  Object.entries(st.sv || {}).forEach(([d, v]) => { if(/^\d{4}-\d{2}-\d{2}$/.test(d) && v) (H.days[d] = H.days[d] || {}).sv = v; });
  return H;
}

const AVIS = { publication: ["🛠️ Carnet : une mise à jour n'a pas pu être publiée", "L'ancienne version reste en ligne et fonctionne : rien à faire."],
  audit: ["🩺 Carnet : la vérification de Claude a trouvé quelque chose", 'Ouvre Claude pour lire le bilan.'], action: ['💬 Carnet : Claude a besoin de ta réponse', 'Une tâche programmée attend ta décision : ouvre Claude.'],
  checkup: ['🩺 Carnet : le contrôle de la semaine a trouvé un problème', 'Rien à faire : le robot continue ses réparations automatiques. Le détail est dans la Santé du Carnet.'],
  test: ['🔔 Carnet : test des avis de Claude réussi', 'Les avis de Claude arrivent bien sur cet appareil. Rien à faire.'] };
export function alertes(H, st, subs){
  const A = H.alerts = H.alerts || {}; const now = parisNow();
  const msgs = { zones: [], prevision: [], hebdo: [], pannes: [], agenda: [], matin: [], xc: [], susp: [], wl: [], wlv: [], liens: [] };
  // 11/11 (soir) : nouvel appareil qui synchronise le Carnet (le 1er passage apprend les appareils déjà connus, sans prévenir)
  msgs.appareil = [];
  if(Array.isArray(st.appareils)){ const ids = st.appareils.map(x => x.id);
    if(!Array.isArray(A.app)) A.app = ids;
    else { st.appareils.filter(x => !A.app.includes(x.id)).forEach(x => msgs.appareil.push(`${x.nom}${x.premier ? ', ouvert pour la première fois le ' + new Date(x.premier).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : ''}`)); A.app = [...new Set([...A.app, ...ids])].slice(-50); } }
  // 1. zones des températures
  A.z = A.z || {};
  Object.entries(st.t || {}).forEach(([k, t]) => {
    if(t == null) return; const prevZ = A.z[k]; const z = zoneWithMargin(t, prevZ);
    if(prevZ != null && z !== prevZ) msgs.zones.push(`${LAB[k] || k} passe en ${ZW[z]} : ${Math.round(t)}/100`);
    A.z[k] = z;
  });
  // 2. prévision : seuil de 3 signaux franchi (marchés jugés fiables), début / fin d'un marché baissier
  A.pv = A.pv || {};
  Object.entries(st.pv || {}).forEach(([id, x]) => {
    const p = A.pv[id] || {};
    if(x.relB && p.sb != null){
      if(x.sb >= 3 && p.sb < 3) msgs.prevision.push(`🐻 ${x.label} : ${x.sb} signaux de baisse allumés — risque de forte baisse ${x.b} % sur 12 mois (d'habitude ${x.baseB} %)`);
      else if(x.sb < 3 && p.sb >= 3) msgs.prevision.push(`${x.label} : les signaux de baisse retombent (${x.sb}) — risque ${x.b} %`);
    }
    if(x.relU && p.su != null && x.su >= 3 && p.su < 3) msgs.prevision.push(`🐂 ${x.label} : ${x.su} signaux de hausse allumés — chance de forte hausse ${x.u} % (d'habitude ${x.baseU} %)`);
    if(p.phase && x.phase && p.phase !== x.phase){
      if(x.phase === 'bear') msgs.prevision.push(`🐻 ${x.label} : marché baissier en cours (${x.dd} % sous le plus haut d'un an)`);
      else if(p.phase === 'bear' && (x.phase === 'rec' || x.phase === 'bull')) msgs.prevision.push(`🌱 ${x.label} : sortie du marché baissier, la tendance redevient haussière`);
    }
    A.pv[id] = { sb: x.sb, su: x.su, phase: x.phase };
  });
  // 3. sources en panne depuis 3 passages de suite
  A.f = A.f || {}; const cur = new Set(st.fails || []);
  Object.keys(A.f).forEach(n => { if(!cur.has(n)) delete A.f[n]; });
  cur.forEach(n => { A.f[n] = (A.f[n] || 0) + 1; if(A.f[n] === 3) msgs.pannes.push(n); });
  // 3 bis (09/10, n°13). contrôles de cohérence : deux sources en désaccord 3 passages de suite
  A.xc = A.xc || {}; const curX = new Set(st.xc || []);
  Object.keys(A.xc).forEach(n => { if(!curX.has(n)) delete A.xc[n]; });
  curX.forEach(n => { A.xc[n] = (A.xc[n] || 0) + 1; if(A.xc[n] === 3) msgs.xc.push(n); });
  // 3 ter (09/10, n°3). annonces importantes de demain : un rappel le soir (premier passage après 18 h)
  if(now.hour >= 18 && A.agenda !== now.date && (st.eco || []).some(e => e.imp >= 2)){
    A.agenda = now.date;
    msgs.agenda.push((st.eco || []).filter(e => e.imp >= 2).map(e => `${e.i || '📅'} ${e.h ? e.h + ' : ' : ''}${e.n}. ${e.w || ''}`).join('\n'));
  }
  // 3 quater (09/10, n°10). bulletin du matin : notification une fois par jour (si tu l'as activée)
  if(H.matin && H.matin.date === now.date && A.matin !== now.date){ A.matin = now.date; msgs.matin.push(H.matin.lines.join('\n')); }
  // 3 quinquies (09/10, n°5). valeurs suspectes : variation du jour > 3 fois la plus grosse variation relevée (≥ 20 jours)
  A.susp = A.susp || {};
  (st.rupt || []).forEach(n => { const id = 'rupt|' + n; if(!A.susp[id] || A.susp[id] < parisDate(Date.now() - 7*86400000)){ A.susp[id] = now.date; msgs.susp.push(n); } }); // 23/12 : détecteur de rupture, la relecture n'a rien changé
  try{ const days = Object.keys(H.days || {}).filter(d => d < now.date && H.days[d] && H.days[d].raw).sort();
    Object.entries(st.raw || {}).forEach(([k, R]) => Object.entries(R || {}).forEach(([n, x]) => {
      const s = days.map(d => H.days[d].raw[k] ? H.days[d].raw[k][n] : null).filter(v => v != null && isFinite(v)); if(s.length < 20) return;
      let mx = 0; for(let i = 1; i < s.length; i++) mx = Math.max(mx, Math.abs(s[i] - s[i-1])); const last = s[s.length-1], j = Math.abs(x - last);
      if(mx > 0 && j > 3*mx && j > 0.02*Math.abs(last)){ const id = k + '|' + n; if(!A.susp[id] || A.susp[id] < parisDate(Date.now() - 7*86400000)){ A.susp[id] = now.date; msgs.susp.push(n); } }
    })); }catch(e){}
  // 3 sexies (09/10, n°10). liste de suivi : alerte quand un élément PASSE sous ton seuil (pas à chaque passage)
  // 17/10 : st.wl absent = mesure impossible ce passage-ci → on ne touche pas à la mémoire (sinon tout repartirait en double)
  A.wl = A.wl || {};
  if(Array.isArray(st.wl)){ const vusWl = new Set();
    st.wl.forEach(x => { vusWl.add(x.s); const on = (x.al || []).length > 0; if(on && !A.wl[x.s]) msgs.wl.push(`${x.n} : ${x.al.join(' ; ')}`); A.wl[x.s] = on; });
    Object.keys(A.wl).forEach(s => { if(!vusWl.has(s)) delete A.wl[s]; });
    // 17/10 : verdict « Que faire ? » qui change (🟡 → 🟢…) : prévenu une fois, au changement
    A.wlv = A.wlv || {};
    st.wl.forEach(x => { if(!x.v || x.v === 'na') return; const avant = A.wlv[x.s]; if(avant && avant !== x.v) msgs.wlv.push(`${x.n} : ${VERDICT[avant] || avant} → ${VERDICT[x.v] || x.v}`); A.wlv[x.s] = x.v; });
    Object.keys(A.wlv).forEach(s => { if(!vusWl.has(s)) delete A.wlv[s]; }); }
  // 3 octies (16/10). sites dont la présentation a changé : prévenu une fois par page (et quand elle revient)
  A.fmt = A.fmt || {}; msgs.format = [];
  if(Array.isArray(st.fmt)){ const fNow = new Set(st.fmt);
    fNow.forEach(k => { if(!A.fmt[k]){ A.fmt[k] = now.date; msgs.format.push(k); } });
    Object.keys(A.fmt).forEach(k => { if(!fNow.has(k)) delete A.fmt[k]; }); }
  // 3 nonies (17/10). série toujours en retard après 1 jour de réparations automatiques : prévenu une fois (et quand c'est réglé)
  msgs.retard = []; msgs.repare = [];
  if(Array.isArray(st.retard)){ A.retard = A.retard || {}; const R = new Set(st.retard);
    R.forEach(n => { const e = A.retard[n] || (A.retard[n] = { d: Date.now() }); if(!e.dit && Date.now() - e.d > 24*3600000){ e.dit = 1; msgs.retard.push(n); } });
    Object.keys(A.retard).forEach(n => { if(!R.has(n)){ if(A.retard[n].dit) msgs.repare.push(n); delete A.retard[n]; } }); }
  // 22/12 : série arrêtée remplacée automatiquement : prévenu une fois, avec le nom de la remplaçante (1er passage : simple relevé)
  msgs.rempl = []; if(Array.isArray(st.rempl)){ const c = new Set(st.rempl); if(A.rempl) msgs.rempl = st.rempl.filter(x => !A.rempl.includes(x)); A.rempl = [...c]; }
  // 22/12 : la publication mensuelle automatique n'est plus passée depuis 75 jours → prévenu une fois par mois (l'appli marche toujours) ; note de la France changée
  msgs.publi = 0; if(st.publieLe && Date.now() - st.publieLe > 75*86400000){ if(!A.publi || Date.now() - A.publi > 30*86400000){ A.publi = Date.now(); msgs.publi = Math.floor((Date.now() - st.publieLe) / 86400000); } } else if(st.publieLe) delete A.publi;
  msgs.notesFr = []; if(Array.isArray(st.notesFr) && st.notesFr.length){ if(A.notesFr) msgs.notesFr = st.notesFr.filter(x => !A.notesFr.includes(x)); A.notesFr = st.notesFr.slice(); }
  // 3 decies (17/10). désaccord entre le prix et les indicateurs : prévenu quand il apparaît (ou change de sens)
  msgs.div = [];
  if(st.div && typeof st.div === 'object'){ A.div = A.div || {}; const NOMS = { traditional:'📈 Actions', france:'🇫🇷 France', metals:'🥇 Or', crypto:'◈ Bitcoin' };
    const pc = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',') + ' %';
    Object.entries(st.div).forEach(([k, r]) => { if(!r) return; const s = r.sens || null;
      if(s && s !== A.div[k]) msgs.div.push(`${NOMS[k] || k} : ${s === 'baisse' ? `le prix monte (${pc(r.evo)} en ${r.jours} j) mais ${r.pires.length} indicateurs sur ${r.n} se dégradent` : `le prix baisse (${pc(r.evo)} en ${r.jours} j) mais ${r.mieux.length} indicateurs sur ${r.n} s'améliorent`}`);
      A.div[k] = s; }); }
  // 3 terdecies (20/10). analyse pro : changement du feu de tendance (10 mois) d'une ligne suivie ; tes lignes tracées
  // franchies ; retour dans un bloc d'ordres acheteur. Chaque événement n'est envoyé qu'une fois.
  msgs.pro = [];
  if(st.pro && typeof st.pro === 'object'){ A.proFeu = A.proFeu || {}; A.proEv = A.proEv || {};
    Object.entries(st.pro.feu || {}).forEach(([s, x]) => { if(!x || !x.e) return; const av = A.proFeu[s]; if(av && av !== x.e) msgs.pro.push(`${x.nom} : feu de tendance ${x.e > 0 ? '🟢 repassé au vert (au-dessus de sa moyenne des 10 mois)' : '🔴 passé au rouge (sous sa moyenne des 10 mois)'}`); A.proFeu[s] = x.e; });
    (st.pro.evts || []).forEach(e => { if(!e || !e.cle || A.proEv[e.cle]) return; A.proEv[e.cle] = Date.now(); msgs.pro.push(e.txt); });
    Object.keys(A.proEv).forEach(k => { if(Date.now() - A.proEv[k] > 30*86400000) delete A.proEv[k]; }); }
  // 3 undecies (17/10). bonne affaire sur une pièce d'or : prévenu quand elle apparaît (à nouveau après 7 jours au plus tôt)
  // 22/11 (soir) : baisses de prix des annonces suivies (une notification par nouvelle baisse ; la même annonce au plus une fois par jour)
  msgs.baisses = [];
  if(Array.isArray(st.baisses)){ A.bx = A.bx || {}; Object.keys(A.bx).forEach(u => { if(Date.now() - A.bx[u] > 14*86400000) delete A.bx[u]; });
    st.baisses.forEach(x => { if(!x || !x.u || (A.bx[x.u] && Date.now() - A.bx[x.u] < 86400000)) return; A.bx[x.u] = Date.now();
      const e = v => String(Math.round(v * 100) / 100).replace('.', ',') + ' €';
      msgs.baisses.push(`${x.nom} chez ${x.m} : ${e(x.avant)} → ${e(x.apres)} (${x.liv === false ? 'prix seul' : 'livraison comprise'})`); }); }
  // 24/11 : taux officiel de la taxe sur les métaux précieux changé : prévenu une fois
  msgs.taxes = []; if(st.taxes && st.taxes.at && st.taxes.at !== A.taxesVu){ A.taxesVu = st.taxes.at; msgs.taxes.push(`Taxe sur la vente d'or et d'argent : ${String(st.taxes.taxe).replace('.', ',')} % + ${String(st.taxes.crds).replace('.', ',')} % (avant : ${String(st.taxes.avant[0]).replace('.', ',')} % + ${String(st.taxes.avant[1]).replace('.', ',')} %). Le Carnet utilise déjà le nouveau taux.`); }
  // 23/12 : faillites de banques américaines (FDIC) : une grosse (10 milliards de dollars ou plus) ou 3 en 30 jours. 1er passage : apprend sans prévenir ;
  // ensuite chaque banque ne sert qu'une fois, et les petites sont regroupées (une alerte par quinzaine au plus)
  msgs.fdic = []; if(st.fdic){ const F = st.fdic.alerte, ids = F ? F.L.map(x => x.d + ' ' + x.nom) : [], vu = A.fdicVu; if(!vu) A.fdicVu = { ids, at: 0 }; else if(F && ids.some(i => !vu.ids.includes(i)) && (F.grosse || Date.now() - vu.at > 14*86400000)){ A.fdicVu = { ids: [...new Set(vu.ids.concat(ids))].slice(-60), at: Date.now() };
      const md = a => a == null ? 'taille inconnue' : a >= 1e6 ? (a/1e6).toFixed(1).replace('.', ',') + ' milliards de dollars' : Math.round(a/1e3) + ' millions de dollars'; msgs.fdic.push((F.grosse ? 'Une grande banque américaine a fait faillite.' : `${F.L.length} banques américaines ont fait faillite en 30 jours.`) + '\n' + F.L.slice(-4).map(x => `${x.nom} : ${md(x.a)}`).join('\n')); } }
  msgs.affaires = [];
  if(Array.isArray(st.affaires)){ A.aff = A.aff || {}; const vus = new Set();
    st.affaires.forEach(x => { if(!x || !x.id) return; vus.add(x.id); if(!A.aff[x.id] || Date.now() - A.aff[x.id] > 7*86400000){ A.aff[x.id] = Date.now(); msgs.affaires.push(`${x.nom} chez ${x.m} : prime ${String(x.prime.toFixed(1)).replace('.', ',')} % (d'habitude ${String(x.med.toFixed(1)).replace('.', ',')} %)`); } });
    Object.keys(A.aff).forEach(id => { if(!vus.has(id) && Date.now() - A.aff[id] > 7*86400000) delete A.aff[id]; }); }
  // 3 terdecies (23/10). prix cible atteint sur une de tes pièces : prévenu une fois, puis à nouveau après 3 jours si c'est toujours le cas
  msgs.cibles = [];
  if(Array.isArray(st.cibles)){ A.cib = A.cib || {}; const vus = new Set();
    st.cibles.forEach(x => { if(!x || !x.id) return; vus.add(x.id); if(!A.cib[x.id] || Date.now() - A.cib[x.id] > 3*86400000){ A.cib[x.id] = Date.now(); msgs.cibles.push(`${x.nom} chez ${x.m} : ${String(x.prix.toFixed(2)).replace('.', ',')} € (ton prix cible : ${String(x.cible.toFixed(2)).replace('.', ',')} €)`); } });
    Object.keys(A.cib).forEach(id => { if(!vus.has(id)) delete A.cib[id]; }); }
  // 19/11 : zones d'or MENSUELLES (leçon des Cours appliquée) : prévenu quand un placement ENTRE dans une zone (achat, achat fort, mouvement
  // cassé, vente, récupération du capital) ; une seule fois par entrée, de nouveau seulement s'il change de zone
  msgs.zonesOr = [];
  if(Array.isArray(st.zonesOr)){ A.zo = A.zo || {}; const vus = new Set();
    st.zonesOr.forEach(x => { if(!x || !x.id || !x.e) return; vus.add(x.id); if(A.zo[x.id] !== x.e){ A.zo[x.id] = x.e; msgs.zonesOr.push(`${x.nom} : ${x.etat}${x.fiable ? ' (zone fiable sur le passé)' : ' (pour information)'}`); } });
    Object.keys(A.zo).forEach(id => { if(!vus.has(id)) delete A.zo[id]; }); }
  // 3 duodecies (17/10). fichiers du site différents de la publication : prévenu après 3 passages de suite (évite une fausse
  // alerte pendant les quelques minutes où une mise à jour du robot précède la nouvelle publication)
  msgs.integrite = [];
  if(Array.isArray(st.integrite)){ const sig = st.integrite.slice().sort().join(','); A.integ = A.integ || { n: 0, sig: '', dit: '' };
    if(!sig){ A.integ = { n: 0, sig: '', dit: '' }; }
    else { A.integ.n = A.integ.sig === sig ? A.integ.n + 1 : 1; A.integ.sig = sig; if(A.integ.n >= 3 && A.integ.dit !== sig){ A.integ.dit = sig; msgs.integrite.push(st.integrite.slice(0, 6).join(', ')); } } }
  // 3 septies (09/10, n°12). nouveaux liens de vérification cassés
  if((st.liensNouv || []).length) msgs.liens.push(st.liensNouv.join(', '));
  // 4. résumé du dimanche matin (une fois par semaine)
  if(now.day === 0 && now.hour >= 9 && A.weekly !== now.date){
    A.weekly = now.date;
    const d7 = Object.keys(H.days || {}).filter(d => d <= parisDate(Date.now() - 6.5*86400000)).sort().pop();
    const old = d7 ? H.days[d7] : null;
    const lines = Object.entries(st.t || {}).filter(([, t]) => t != null).map(([k, t]) => { const o = old?.t?.[k]; const d = o != null ? Math.round(t - o) : null; return `${LAB[k] || k} ${Math.round(t)}${d != null ? (d === 0 ? ' (=)' : ` (${d > 0 ? '+' : ''}${d})`) : ''}`; });
    const pvl = Object.values(st.pv || {}).filter(x => x.relB).map(x => `${x.label} : baisse ${x.b} %, hausse ${x.u} %`);
    msgs.hebdo.push('Températures : ' + lines.join(' · ') + (pvl.length ? '\nPrévision 12 mois : ' + pvl.join(' · ') : ''));
  }
  // 4 bis (16/10). « Que faire ce mois-ci ? » : le 1er du mois, à partir de 9 h
  msgs.mois = [];
  if(now.date.slice(8) === '01' && now.hour >= 9 && A.mois !== now.date.slice(0, 7) && (st.mois || []).length){ A.mois = now.date.slice(0, 7); msgs.mois.push(st.mois.join('\n')); }
  // 5. bulletin de notes de la Prévision : une fois par mois (au premier passage du mois, à partir de 9 h)
  msgs.bulletin = [];
  const mois = now.date.slice(0, 7);
  if(st.bul && Object.keys(st.bul).length && A.bul !== mois && now.hour >= 9){
    A.bul = mois;
    const n = v => v==null ? '—' : v + '/20';
    const lines = Object.values(st.bul).map(x => `${x.l} : baisse ${n(x.b)}, hausse ${n(x.u)}${x.lb!=null ? ` (vraies prévisions : ${n(x.lb)} / ${n(x.lu)})` : ''}`);
    msgs.bulletin.push('10/20 = pas mieux que la moyenne, 20/20 = parfait.\n' + lines.join('\n'));
  }
  // 24/10 : sources de secours en panne (testées chaque semaine par le robot) : prévenu quand la liste change, et quand tout revient
  // 22/11 : cadres « creux du marché » de l'accueil : prévenu quand un cadre s'allume, de nouveau après 14 jours s'il reste allumé
  msgs.creux = [];
  if(st.creux){ A.creux = A.creux || {};
    [['bourse', `Bourse : ${st.creux.nb} signaux de creux sur 5 allumés. Selon la leçon Bourse, le creux est probablement atteint.`], ['or', "Or : les 4 signaux de reprise sont allumés. Selon la leçon sur l'or, le creux de l'or est probablement passé."]].forEach(([k, t]) => {
      if(st.creux[k]){ if(!A.creux[k] || Date.now() - A.creux[k] > 14*86400000){ A.creux[k] = Date.now(); msgs.creux.push(t); } } else delete A.creux[k]; }); }
  // 21/11 : clé de l'API d'eBay refusée (secret EBAY_CLE) : prévenu une fois, de nouveau après 3 jours si c'est toujours le cas
  msgs.ebayCle = [];
  if(st.ebayCle && st.ebayCle.ko){ if(!A.ebayCle || Date.now() - A.ebayCle > 3*86400000){ A.ebayCle = Date.now(); msgs.ebayCle.push(String(st.ebayCle.msg || 'refusée').slice(0, 80)); } } else if(st.ebayCle) delete A.ebayCle;
  msgs.secours = []; msgs.secoursOk = [];
  if(Array.isArray(st.secours)){ const sig = st.secours.slice().sort().join(', ');
    if(sig && sig !== A.secours){ msgs.secours.push(sig); } else if(!sig && A.secours){ msgs.secoursOk.push(A.secours); }
    A.secours = sig; }
  // 24/10 : le robot ralentit ? (3 passages de suite deux fois plus longs que d'habitude, ou lente dérive sur un mois)
  msgs.lent = [];
  if(st.duree && st.duree.tot){
    const L = (H.durees || []).slice(-60), med = (k, l = L) => { const v = l.map(x => x[k]).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; };
    const m = L.length >= 12 ? med('tot') : null, mn = s => s >= 90 ? `${Math.round(s/60)} min` : `${s} s`;
    A.lent = A.lent || { n: 0, dit: 0, ditT: 0 };
    if(m && st.duree.tot > Math.max(2*m, m + 120)) A.lent.n++; else A.lent.n = 0;
    if(A.lent.n >= 3 && Date.now() - (A.lent.dit || 0) > 24*3600000){ A.lent.dit = Date.now();
      const rel = x => x.tot - (x.act || 0) - (x.pv || 0), cand = [['l\'actualisation des données', st.duree.act, med('act')], ['la visite des onglets et les prévisions', st.duree.pv, med('pv')], ['les relevés et l\'enregistrement', rel(st.duree), (() => { const v = L.map(rel).sort((a, b) => a - b); return v[v.length >> 1]; })()]].filter(c => c[1] != null && c[2] != null).sort((a, b) => (b[1] - b[2]) - (a[1] - a[2]));
      msgs.lent.push(`passages de ${mn(st.duree.tot)} au lieu de ${mn(m)} d'habitude${cand[0] ? ` (surtout ${cand[0][0]} : ${mn(cand[0][1])} au lieu de ${mn(cand[0][2])})` : ''}`); }
    L.push({ at: Date.now(), ...st.duree }); H.durees = L.slice(-60);
    // lente dérive : médiane du jour, gardée 40 jours ; cette semaine contre il y a 3 à 4 semaines
    const J = H.dureesJ = H.dureesJ || {}, auj = now.date; J[auj] = med('tot', H.durees.filter(x => x.at > Date.now() - 86400000));
    Object.keys(J).sort().slice(0, -40).forEach(d => delete J[d]);
    const jours = Object.keys(J).sort(), mJ = l => { const v = l.map(d => J[d]).filter(x => x != null).sort((a, b) => a - b); return v.length >= 4 ? v[v.length >> 1] : null; };
    const recent = mJ(jours.slice(-7)), ancien = mJ(jours.filter(d => d < jours[Math.max(0, jours.length - 21)]).slice(-7));
    if(recent && ancien && recent > 1.5*ancien && recent - ancien > 60 && Date.now() - (A.lent.ditT || 0) > 7*86400000){ A.lent.ditT = Date.now(); msgs.lent.push(`le robot ralentit petit à petit : ${mn(recent)} par passage cette semaine, contre ${mn(ancien)} il y a un mois`); } }
  // 24/10 : avis de la publication (échec) ou de Claude (tâches programmées) : un seul envoi par avis, s'il a moins de 2 jours
  msgs.avis = [];
  if(st.avis && AVIS[st.avis.code] && st.avis.at > (A.avisVu || 0) && Date.now() - st.avis.at < 2*86400000){ A.avisVu = st.avis.at; msgs.avis.push(st.avis.code); }
  // 05/12 (demande du propriétaire) : saisons de Charles Gave par zone. Une zone qui change de saison n'est annoncée que si la
  // nouvelle saison tient au moins 12 h (le mois en cours n'est pas fini : pas d'allers-retours). Le 1er relevé apprend sans prévenir.
  msgs.gave = [];
  if(Array.isArray(st.gave) && st.gave.length){ const G = A.gave = A.gave || {};
    st.gave.forEach(x => { if(!x || !x.id || !x.s) return; const g = G[x.id];
      if(!g){ G[x.id] = { s: x.s, txt: x.txt }; return; }
      if(x.s === g.s){ delete g.cand; delete g.candAt; return; }
      if(g.cand !== x.s){ g.cand = x.s; g.candAt = Date.now(); return; }
      if(Date.now() - g.candAt < 12*3600000) return;
      const lisse = !x.lisse ? '' : (x.lisse === x.s ? ' La mesure lissée sur 12 mois dit la même chose : changement confirmé.' : ` La mesure lissée sur 12 mois dit encore ${x.lisseTxt} : pas encore confirmé.`);
      msgs.gave.push(`${x.nom} : ${g.txt || x.avantTxt || g.s} → ${x.txt} (saison de ${x.mois}).${lisse}`); G[x.id] = { s: x.s, txt: x.txt }; }); }
  // 05/12 : notification d'essai demandée depuis Réglages (bouton « 📨 Essai complet par le robot ») : une seule fois par demande, à cet appareil seulement
  A.essaiVu = A.essaiVu || {}; msgs.essai = [];
  // préparation des notifications, par appareil et selon ses préférences
  A.seen = A.seen || [];
  const out = [];
  // 16/10 : abonnements expirés (appareil réinitialisé, navigateur désinstallé…) mis de côté, sauf s'ils ont été refaits depuis
  const morts = (H.subMorts && !Array.isArray(H.subMorts)) ? H.subMorts : {};
  for(const s of subs || []){
    if(!s || !s.endpoint || !s.keys) continue;
    const mort = morts[empreinte(s.endpoint)]; if(mort && !((s.at || 0) > mort)) continue;
    const pr = Object.assign({ zones:true, prevision:true, hebdo:true, pannes:true, agenda:true, matin:false, suivi:true, gave:true }, s.prefs || {});
    if(s.essai && s.essai > (A.essaiVu[s.id] || 0) && Date.now() - s.essai < 2*86400000){ A.essaiVu[s.id] = s.essai; msgs.essai.push(s.id);
      out.push({ s, title:'🧪 Carnet : notification d\'essai', body:`Si tu lis ce message sur ton ${s.label || 'appareil'}, les notifications du robot arrivent bien. Demandé le ${new Date(s.essai).toLocaleString('fr-FR', { timeZone:'Europe/Paris', day:'numeric', month:'long', hour:'2-digit', minute:'2-digit' })}.`, url:'./', tag:'carnet-essai' }); }
    if(!A.seen.includes(s.id)){ out.push({ s, title:'✅ Carnet : notifications activées', body:`Ce ${s.label || 'appareil'} recevra les alertes importantes, même quand le Carnet est fermé.`, url:'./', tag:'carnet-bienvenue' }); }
    const parts = [];
    if(pr.zones && msgs.zones.length) parts.push(...msgs.zones);
    if(pr.prevision && msgs.prevision.length) parts.push(...msgs.prevision);
    if(parts.length) out.push({ s, title: parts.length === 1 ? 'Carnet : un changement' : `Carnet : ${parts.length} changements`, body: parts.join('\n'), url: msgs.prevision.length && pr.prevision ? './?vue=prevision' : './', tag:'carnet-alerte' });
    if(msgs.integrite.length) out.push({ s, title:'🛡️ Carnet : fichiers du site modifiés', body: 'Différents de la dernière publication : ' + msgs.integrite[0] + ". Si ce n'est pas une mise à jour de ta part ou de Claude, ne saisis pas ton mot de passe : sur GitHub, dépôt carnet, regarde qui a fait la dernière modification (Commits) et change ton mot de passe GitHub si ce n'est pas toi.", url:'./', tag:'carnet-integrite' });
    if(pr.prevision && msgs.fdic.length) out.push({ s, title: '🏦 Carnet : faillites de banques aux États-Unis', body: msgs.fdic[0] + '\nInformation officielle ; elle ne change pas les températures.', url: './?vue=traditional', tag: 'carnet-fdic' });
    if(msgs.taxes.length) out.push({ s, title: '🧾 Carnet : l\'impôt sur les métaux a changé', body: msgs.taxes[0], url: './?vue=mymetals', tag: 'carnet-taxes' });
    if(pr.zones && msgs.baisses.length) out.push({ s, title: msgs.baisses.length === 1 ? '📉 Carnet : un prix a baissé' : `📉 Carnet : ${msgs.baisses.length} prix ont baissé`, body: msgs.baisses.slice(0, 6).join('\n') + '\nVérifie l\'annonce avant d\'acheter.', url:'./?vue=mymetals', tag:'carnet-baisse' });
    if(pr.zones && msgs.affaires.length) out.push({ s, title:'🔥 Carnet : bonne affaire sur une pièce d\'or', body: msgs.affaires.join('\n') + '\nPrix affiché hors livraison ; vérifie sur le site avant d\'acheter.', url:'./?vue=mymetals', tag:'carnet-affaire' });
    if(pr.pannes && msgs.secours.length) out.push({ s, title:'🧯 Carnet : une source de secours ne répond plus', body: msgs.secours[0] + ' — en échec à 2 tests de suite. Tant que la source principale marche, rien ne change ; si elle tombe aussi, ces données ne se mettraient plus à jour. Le robot reteste chaque jour.', url:'./', tag:'carnet-secours' });
    if(msgs.creux.length) out.push({ s, title:'🚨 Carnet : signaux de creux du marché', body: msgs.creux.join('\n') + "\nRègle des cours BREIZH TRADE, pas testée sur le passé par le Carnet : regarde le cadre rouge de l'accueil et 🛒 Mes achats.", url:'./', tag:'carnet-creux' });
    if(msgs.ebayCle.length) out.push({ s, title:'🛍️ Carnet : clé eBay refusée', body:'eBay refuse la clé de son API (' + msgs.ebayCle[0] + '). Les offres eBay ne sont plus mises à jour. Vérifie le secret EBAY_CLE du dépôt carnet.', url:'./?vue=mymetals', tag:'carnet-ebay' });
    if(pr.pannes && msgs.secoursOk.length) out.push({ s, title:'✅ Carnet : sources de secours de nouveau en état', body: msgs.secoursOk[0] + ' répond de nouveau.', url:'./', tag:'carnet-secours' });
    if(pr.pannes && msgs.lent.length) out.push({ s, title:'⏱️ Carnet : le robot ralentit', body: msgs.lent.join('\n') + '. Rien n\'est cassé : si un jour il échoue, il redémarre tout seul en version allégée.', url:'./', tag:'carnet-lent' });
    msgs.avis.forEach(c => out.push({ s, title: AVIS[c][0], body: AVIS[c][1], url:'./', tag:'carnet-avis-' + c }));
    if(msgs.appareil.length) out.push({ s, title:'📱 Carnet : nouvel appareil', body:'Ton Carnet vient d\'être synchronisé sur un nouvel appareil : ' + msgs.appareil.join(' ; ') + '. Si ce n\'est pas toi, change ton mot de passe tout de suite.', url:'./', tag:'carnet-appareil' });
    if(pr.gave && msgs.gave.length) out.push({ s, title: msgs.gave.length === 1 ? '🧭 Carnet : changement de saison (Charles Gave)' : `🧭 Carnet : ${msgs.gave.length} changements de saison (Charles Gave)`, body: msgs.gave.join('\n') + '\nDétail : onglet Cours, « Les 4 saisons de Charles Gave ».', url:'./', tag:'carnet-gave' });
    if(msgs.zonesOr.length) out.push({ s, title:"📐 Carnet : zone d'or mensuelle", body: msgs.zonesOr.join('\n') + '\nDétail et test sur le passé : onglet Cours, « Les zones d\'or ».', url:'./', tag:'carnet-zones-or' });
    if(msgs.cibles.length) out.push({ s, title:'🔔 Carnet : prix cible atteint', body: msgs.cibles.join('\n') + '\nPrix affiché hors livraison ; vérifie sur le site avant d\'acheter.', url:'./?vue=mymetals', tag:'carnet-cible' });
    if(pr.zones && msgs.div.length) out.push({ s, title:"🔀 Carnet : le prix et les indicateurs ne sont pas d'accord", body: msgs.div.join('\n') + '\nPas un signal d\'achat ou de vente : un moment pour ne rien décider sur un coup de tête.', url:'./', tag:'carnet-desaccord' });
    if(pr.hebdo && msgs.hebdo.length) out.push({ s, title:'📅 Carnet : résumé de la semaine', body: msgs.hebdo[0], url:'./', tag:'carnet-hebdo' });
    if(pr.hebdo && msgs.mois.length) out.push({ s, title:'🗓️ Carnet : que faire ce mois-ci ?', body: msgs.mois[0], url:'./', tag:'carnet-mois' });
    if(pr.hebdo && msgs.bulletin.length) out.push({ s, title:'📝 Carnet : bulletin de notes de la Prévision', body: msgs.bulletin[0], url:'./?vue=prevision', tag:'carnet-bulletin' });
    if(pr.pannes && msgs.pannes.length) out.push({ s, title:'⚠️ Carnet : source de données en panne', body: msgs.pannes.join(', ') + ' — en échec depuis 3 passages du robot.', url:'./', tag:'carnet-panne' });
    if(pr.pannes && msgs.xc.length) out.push({ s, title:'🔎 Carnet : deux sources ne sont pas d\'accord', body: msgs.xc.join(', ') + ' — écart anormal depuis 3 passages du robot. Détail : Réglages › Diagnostic › contrôle croisé.', url:'./', tag:'carnet-xc' });
    if(pr.pannes && msgs.susp.length) out.push({ s, title:'⚠️ Carnet : valeur à vérifier', body: msgs.susp.slice(0, 5).join(', ') + ' — variation du jour bien plus forte que tout ce qui a été relevé. Erreur de source ou vrai événement ?', url:'./', tag:'carnet-susp' });
    if(pr.suivi && msgs.wl.length) out.push({ s, title: msgs.wl.length === 1 ? '👀 Carnet : ta liste de suivi' : `👀 Carnet : ${msgs.wl.length} alertes de ta liste de suivi`, body: msgs.wl.join('\n'), url:'./', tag:'carnet-suivi' });
    if(pr.suivi && msgs.pro.length) out.push({ s, title: msgs.pro.length === 1 ? '📐 Carnet : analyse pro' : `📐 Carnet : ${msgs.pro.length} alertes de l'analyse pro`, body: msgs.pro.slice(0, 6).join('\n') + '\nÀ regarder dans l\'onglet 📐 Analyse pro : ce n\'est pas un ordre d\'achat ou de vente.', url: './?vue=pro', tag: 'carnet-pro' });
    if(pr.suivi && msgs.wlv.length) out.push({ s, title: msgs.wlv.length === 1 ? '👀 Carnet : un verdict de ta liste de suivi a changé' : `👀 Carnet : ${msgs.wlv.length} verdicts de ta liste de suivi ont changé`, body: msgs.wlv.join('\n') + '\nCe que disait le passé, pas une garantie.', url:'./', tag:'carnet-wlv' });
    if(pr.pannes && msgs.retard.length) out.push({ s, title:'🕰️ Carnet : donnée toujours en retard', body: msgs.retard.join(', ') + " — pas de nouvelle publication depuis bien plus longtemps que d'habitude, et aucune source de remplacement trouvée depuis 1 jour. La dernière valeur connue reste affichée avec sa date et le Carnet continue de chercher tout seul : rien à faire.", url:'./', tag:'carnet-retard' });
    if(pr.pannes && msgs.repare.length) out.push({ s, title:'✅ Carnet : donnée de nouveau à jour', body: msgs.repare.join(', '), url:'./', tag:'carnet-retard' });
    if(pr.pannes && msgs.publi) out.push({ s, title:'🛠️ Carnet : la mise à jour mensuelle ne passe plus', body: `Dernière publication il y a ${msgs.publi} jours. L'appli et les données continuent de fonctionner. Pour relancer : GitHub › atelier › Actions › Publier › Run workflow.`, url:'./', tag:'carnet-publi' });
    if(pr.agenda && msgs.notesFr.length) out.push({ s, title:'🇫🇷 Carnet : la note de la dette de la France a changé', body: msgs.notesFr.join('\n') + '\nCela secoue parfois la Bourse de Paris quelques jours, rarement plus : pas une raison de changer tes achats.', url:'./', tag:'carnet-note-fr' });
    if(pr.pannes && msgs.rempl.length) out.push({ s, title:'🔁 Carnet : série arrêtée remplacée', body: msgs.rempl.slice(0, 4).join('\n') + '\nLa nouvelle série officielle a été comparée à l\'ancienne avant d\'être adoptée. Rien à faire.', url:'./', tag:'carnet-rempl' });
    if(pr.pannes && msgs.format.length) out.push({ s, title:'🧩 Carnet : un site a changé sa présentation', body: msgs.format.join(', ') + ' — le Carnet ne reconnaît plus la page : il utilise la source de secours (ou la dernière valeur connue) et réessaie toutes les 6 h.', url:'./', tag:'carnet-format' });
    if(pr.pannes && msgs.liens.length) out.push({ s, title:'🔗 Carnet : lien de vérification cassé', body: msgs.liens[0] + ' — détail dans Réglages › Avancé › Liens de vérification.', url:'./', tag:'carnet-liens' });
    if(pr.agenda && msgs.agenda.length) out.push({ s, title:'📅 Carnet : demain, annonce importante', body: msgs.agenda[0], url:'./', tag:'carnet-agenda' });
    if(pr.matin && msgs.matin.length) out.push({ s, title:'☀️ Carnet : le bulletin du matin', body: msgs.matin[0], url:'./', tag:'carnet-matin' });
  }
  // 16/10 : pastille de l'icône = lignes de la liste de suivi dont le seuil est atteint
  const badge = (st.wl || []).filter(x => (x.al || []).length || x.v === 'bon').length; out.forEach(o => { o.badge = badge; });
  if((subs || []).length) A.seen = subs.map(s => s && s.id).filter(Boolean); // 17/10 : abonnements illisibles ce passage-ci → mémoire gardée
  return { out, counts: Object.fromEntries(Object.entries(msgs).map(([k, v]) => [k, v.length])) };
}

export async function envoyer(liste, vapid){
  if(!liste.length) return { ok: 0, ko: 0, morts: [], par: [] };
  // 05/12 : web-push 4 n'a plus d'export par défaut (fonctions exportées une par une) : marche avec la 3 et la 4
  const wp = await import('web-push'), webpush = wp.default || wp;
  const det = k => ({ subject: 'https://tiranno06.github.io/carnet/', publicKey: k.publicKey, privateKey: k.privateKey });
  let ok = 0, ko = 0; const morts = [], par = []; // 05/12 : par = résultat de chaque envoi (appareil, accepté ou non), noté dans l'historique
  for(const n of liste){
    const sub = { endpoint: n.s.endpoint, keys: n.s.keys }, msg = JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag, ...(typeof n.badge === 'number' ? { badge: n.badge } : {}) });
    const go = k => webpush.sendNotification(sub, msg, { TTL: 12*3600, urgency: 'normal', vapidDetails: det(k) });
    const note = (bon, code) => { if(n.s.id) par.push({ id: n.s.id, ok: bon, code: code || null, essai: n.tag === 'carnet-essai' }); };
    try{ await go(vapid); ok++; note(true); }
    catch(e){
      let err = e;
      if(vapid.ancienne && (e.statusCode === 401 || e.statusCode === 403)){ try{ await go(vapid.ancienne); ok++; note(true); continue; }catch(e2){ err = e2; } }
      ko++; note(false, err.statusCode || 'réseau'); if(err.statusCode === 404 || err.statusCode === 410) morts.push(empreinte(n.s.endpoint));
    }
  }
  return { ok, ko, morts, par };
}
