// Robot horaire : ouvre l'application chiffrée dans un navigateur sans écran, la laisse récupérer
// les données, puis enregistre l'état (chiffré) pour que la page s'ouvre déjà à jour.
// Rien de lisible n'est jamais écrit ni affiché : tout ce qui sort d'ici est chiffré.
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { cle, chiffre, dechiffre } from './chiffre.mjs';
import { vapidKeys, enregistrer, alertes, parisNow } from './alertes.mjs';
import { relevePieces, releveSitesUtilisateur, verifierLivraison, releveFraisComparateur, verifierOffres, cleSite, ebayActif, ebayTester, ebayMarche, ebayAppels, ebayQuotaRestant, ebayQuotaAtteint } from './pieces.mjs';
import { releveBourses, releveNuit, releveRecords, releveHorloge, releveEtfMonde, relevePanier, releveSecteurs, releveDepartements, releveCouloir, releveFievre, releveMoniteur, releveFlux, releveCoeur, releveBeige, releveTaux700, releveCimetiere, releveVotes, releveVoitures, releveIa, releveOrBanques, releveOrEtf, releveInitiesMarche, releveInitiesListe, releveDefaillances, releveEurope, releveNouveaux, releveImmo, releveAmpleur, releveBofa, releveRefMetaux, releveFomc, releveTaxeMetaux, releveShillerFichier, shillerLire, inseeArretees, appliquerRemplacements, releveLivrets, releveNotesFrance, releveElections, releveBanques, releveOfficiels, releveRevisions, releveFdic, releveNino, releveCreations, releveImprevu, releveMines, releveOrFed, releveElec, releveTauxMonde, releveMonnaies, releveSolidite } from './donnees-plus.mjs';
import { controler } from './controle.mjs'; // 25/12

const t0 = Date.now();
const say = m => console.log(`[${Math.round((Date.now()-t0)/1000)} s] ${m}`);
const MDP = process.env.MOT_DE_PASSE;
if(!existsSync('app.enc')){ say("aucune application publiée pour l'instant : rien à faire"); process.exit(0); }
if(!MDP){ say('secret MOT_DE_PASSE pas encore configuré : rien à faire'); process.exit(0); }

// mêmes familles de données que la page reprend (jamais de clé, jamais de donnée personnelle)
const KEEP_LS = /^mt_(sites_muets|sv_hist|history|learned_dates|etf_flows_hist|data_freshness|snapshot_temps|onchain_|halving_|yfull_|full_|resultcache_|france_result_cache|domcache_|sigmax_|guide_hyst|last_revision|oi_hist|fred_repl|autorepair|av_quota|bls_quota|tiingo_quota|dailyquota_|quota_usage_|fmp_blocked_until|jina_exhausted_until|key_issues|paid_service_health|format_ko|wl_deep|immo_stats|pieces_prix|pieces_baisse|pieces_hist|pieces_ebay|or_plus|inities|wl_inities|wl_projournal|wl_bpa|scan|secours|hasard|ruptures|controle|wg_courbes|wg_jours)/;
// 16/10 : les compteurs de quotas des services gratuits sont gardés d'un passage à l'autre (le robot passe bien plus souvent)

const key = await cle(MDP, JSON.parse(readFileSync('sel.json', 'utf8')));
let html;
try{ html = await dechiffre(key, readFileSync('app.enc', 'utf8')); }catch(e){ say('déchiffrement impossible (mot de passe différent de celui de la publication ?)'); process.exit(1); }
// 17/10 : intégrité des fichiers du site (empreintes calculées à la publication et rangées dans l'appli chiffrée)
let integrite = null;
try{ const m = html.match(/\(\/\*__EMPREINTES__\*\/(\{[^)]*\})\)/), E = m ? JSON.parse(m[1]) : {};
  if(Object.keys(E).length){ const { createHash } = await import('node:crypto'); integrite = Object.keys(E).filter(f => !existsSync(f) || createHash('sha256').update(readFileSync(f)).digest('hex') !== E[f]); }
}catch(e){}
let prev = null;
const SECOURS = +process.env.SECOURS || 0; // 22/12 : nombre d'échecs d'affilée (reparer.mjs) : à partir de 4, démarrage allégé
// 17/10 : un état présent mais illisible arrête le robot (avant, il repartait de zéro et écrasait tout l'historique)
if(existsSync('site/data.enc')){ try{ prev = JSON.parse(await dechiffre(key, readFileSync('site/data.enc', 'utf8'))); }catch(e){ say('état précédent illisible : passage arrêté pour ne rien effacer'); process.exit(1); } }
// 22/12 : réparation automatique (le 02/12, un état trop lourd avait bloqué le robot 2 jours) : après 4 échecs d'affilée, les copies de travail
// (relues ensuite à leur source) ne sont pas remises ; après 8, aucune mémoire provisoire. L'historique et les réglages sont toujours gardés.
if(SECOURS >= 4 && prev && prev.idb){ const n0 = Object.keys(prev.idb).length; prev.idb = SECOURS >= 8 ? {} : Object.fromEntries(Object.entries(prev.idb).filter(([k]) => !/^mt_(netcache|dailycache)_/.test(k))); say(`démarrage allégé après ${SECOURS} échecs : ${n0 - Object.keys(prev.idb).length} copies de travail écartées sur ${n0}`); }
// tes données personnelles (stock de métaux…) : lues seulement pour calculer la valeur du jour, jamais recopiées en clair
const PERSO = /^mt_(metals_(or|argent|cuivre)|metal_objectif_|dca_plan|fonds_euros|watchlist|trad_rule|temp_exclus|temp_util|pieces_choix|pieces_sites|pieces_cibles|pieces_perso|ebay_reglages|ebay_lien_demande|fisc_dates|pro_dessins|repl_demande|m2_budget)/; // 16/10 : + ta règle pour les actions, tes choix d'indicateurs comptés dans les températures
let perso = {};
if(existsSync('coffre.enc')){ try{ perso = JSON.parse(await dechiffre(key, readFileSync('coffre.enc', 'utf8'))).data || {}; }catch(e){ say('coffre illisible : passage arrêté'); process.exit(1); } }
let subs = [];
if(existsSync('abonnements.enc')){ try{ subs = JSON.parse(await dechiffre(key, readFileSync('abonnements.enc', 'utf8'))).subs || []; }catch(e){ say('abonnements illisibles'); } }
// 24/10 : avis déposé (chiffré, branche coffre) par la publication quand elle échoue, ou par Claude (tâches programmées) : envoyé en notification
let avis = null; if(existsSync('avis.enc')){ try{ avis = JSON.parse(await dechiffre(key, readFileSync('avis.enc', 'utf8'))); }catch(e){ say('avis illisible'); } }
let H = { v:1, days:{}, alerts:{} };
if(existsSync('site/historique.enc')){ try{ H = JSON.parse(await dechiffre(key, readFileSync('site/historique.enc', 'utf8'))); }catch(e){ say('historique illisible : passage arrêté pour ne rien effacer'); process.exit(1); } }
// 25/12 : valeurs reconnues fausses (taux à 10 ans décalés d'un pays, 23 et 24/12) : effacées, jamais remplacées par un chiffre inventé. Même liste dans l'appli (13e, FAUX_HIST)
[{ de: '2026-12-23', a: '2026-12-24', src: 'france', noms: ['Taux OAT 10 ans', 'Écart OAT – Bund', 'OAT vs taux italien', 'Spread Italie – Allemagne', '__temp__'] }].forEach(f => Object.keys(H.days || {}).forEach(d => {
  if(d >= f.de && d <= f.a) ['raw', 'sv'].forEach(t => { const x = H.days[d] && H.days[d][t] && H.days[d][t][f.src]; if(x) f.noms.forEach(k => delete x[k]); }); }));
const vapid = vapidKeys(MDP);

const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type':'text/html; charset=utf-8', 'cache-control':'no-store' });
  res.end(req.url.startsWith('/app') ? html : '<!doctype html><meta charset="utf-8"><title>-</title>');
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;

const UA_FRED = 'carnet-robot';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--disable-web-security', '--disable-features=IsolateOrigins,site-per-process', '--no-first-run'],
});
let code = 0;
// 06/11 : une demande réseau encore en route quand le navigateur se ferme faisait planter le passage APRÈS l'enregistrement
// de l'état (ProtocolError « closed ») : l'état n'était alors ni publié ni suivi des notifications. Cette erreur-là est ignorée.
const fermeture = e => /closed|crashed|Target page, context or browser has been closed/i.test(String(e && (e.message || e)) + ' ' + String(e && e.type || '')) || /ProtocolError/.test(String(e && e.name));
process.on('uncaughtException', e => { if(fermeture(e)){ console.log('(une demande interrompue par la fermeture du navigateur a été ignorée)'); return; } console.error(e); process.exit(1); });
process.on('unhandledRejection', e => { if(fermeture(e)){ console.log('(une demande interrompue par la fermeture du navigateur a été ignorée)'); return; } console.error(e); process.exit(1); });
try{
  const ctx = await browser.newContext({
    userAgent: UA,
    locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1300, height: 900 },
  });
  await ctx.addInitScript(() => { window.__GMS_ROBOT = true; try{ window.Notification = undefined; }catch(e){} });
  // 04/10 (n°5) : ici, pas besoin des intermédiaires gratuits (seep, allorigins, corsmirror…) : le robot lit
  // directement le site visé et rend la réponse à la page. Si le site refuse, on repasse par l'intermédiaire.
  const RELAIS = [
    [/^https:\/\/seep\.eu\.org\/(https?:\/\/.+)$/, m => m[1]],
    [/^https:\/\/api\.allorigins\.win\/raw\?url=([^&]+)/, m => decodeURIComponent(m[1])],
    [/^https:\/\/corsmirror\.com\/v1\?url=([^&]+)/, m => decodeURIComponent(m[1])],
    [/^https:\/\/cors-get-proxy\.sirjosh\.workers\.dev\/\?url=([^&]+)/, m => decodeURIComponent(m[1])],
    [/^https:\/\/corsmirror\.onrender\.com\/v1\/cors\?url=([^&]+)/, m => decodeURIComponent(m[1])],
  ];
  const direct = { ok: 0, repli: 0, h: {}, ko: {}, saute: 0 }; // 24/11 : h = sites publics qui obligent à repasser par un relais (nommés seulement s'ils sont dans SITES_PUBLICS)
  const repliNote = (u, pourquoi) => { try{ const h = new URL(u).hostname, m = h.match(SITES_PUBLICS); const k = (m ? m[1].toLowerCase() : 'autres') + ' ' + pourquoi; direct.h[k] = (direct.h[k] || 0) + 1; }catch(e){} };
  await ctx.route(/^https:\/\/(seep\.eu\.org|api\.allorigins\.win|corsmirror\.com|cors-get-proxy\.sirjosh\.workers\.dev|corsmirror\.onrender\.com)\//, async route => {
    const rq = route.request(); let cible = null;
    for(const [re, f] of RELAIS){ const m = rq.url().match(re); if(m){ try{ cible = f(m); }catch(e){} break; } }
    if(!cible || rq.method() !== 'GET') return route.continue().catch(() => {});
    // 24/11 : un site qui a échoué 3 fois en lecture directe pendant ce passage n'est plus essayé en direct (multpl : 61 essais perdus par passage)
    let hc = ''; try{ hc = new URL(cible).hostname; }catch(e){}
    if((direct.ko[hc] || 0) >= 3){ direct.saute++; return route.continue().catch(() => {}); }
    try{
      // 06/11 : depuis les serveurs de GitHub, la Fed (fred.stlouisfed.org) ne répond plus à un navigateur Chrome (attente sans fin),
      // mais répond tout de suite à un programme qui dit son nom : FRED est donc lu avec UA_FRED
      const r = await route.fetch({ url: cible, headers: { 'user-agent': /^https:\/\/(fred|api)\.stlouisfed\.org\//.test(cible) ? UA_FRED : UA, 'accept': '*/*', 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' }, timeout: 15000 });
      if(r.status() >= 400){ direct.repli++; direct.ko[hc] = (direct.ko[hc] || 0) + 1; repliNote(cible, r.status()); return route.continue().catch(() => {}); }
      direct.ok++; direct.ko[hc] = 0;
      return route.fulfill({ status: r.status(), body: await r.body(), headers: { 'content-type': r.headers()['content-type'] || 'text/plain; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
    }catch(e){ direct.repli++; direct.ko[hc] = (direct.ko[hc] || 0) + 1; repliNote(cible, /timeout/i.test(String(e && e.message)) ? 'délai' : 'erreur'); return route.continue().catch(() => {}); }
  });
  // 06/11 : lectures directes de la Fed par la page : même nom de programme que ci-dessus (sinon attente sans réponse)
  await ctx.route(/^https:\/\/fred\.stlouisfed\.org\//, async route => {
    try{ const r = await route.fetch({ headers: { 'user-agent': UA_FRED, 'accept': '*/*' }, timeout: 20000 });
      // 21/12 : le site de la Fed refuse maintenant ses fichiers CSV aux serveurs (« Access Denied », 403, aussi pour les relais) :
      // 13 courbes restaient sur une vieille valeur. Même série, lue par la porte officielle prévue pour les programmes (API de la Fed,
      // avec la clé du robot, jamais envoyée à un relais), remise au même format CSV
      if(r.status() === 403){ const csv = await fredApiCsv(route.request().url()); if(csv){ fredApi.n++; return route.fulfill({ status: 200, body: csv, headers: { 'content-type': 'text/csv; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' } }); } }
      return route.fulfill({ status: r.status(), body: await r.body(), headers: { 'content-type': r.headers()['content-type'] || 'text/plain; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' } }); }
    catch(e){ return route.continue().catch(() => {}); }
  });
  // 16/10 : fichiers que le site refuse à un navigateur mais accepte d'un serveur (FINRA : historique de la dette sur marge)
  await ctx.route(/^https:\/\/www\.finra\.org\/.*\.xlsx$/, async route => {
    try{ const r = await route.fetch({ headers: { 'user-agent': 'Mozilla/5.0', 'accept': '*/*' }, timeout: 20000 });
      return route.fulfill({ status: r.status(), body: await r.body(), headers: { 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-store' } }); }
    catch(e){ return route.continue().catch(() => {}); }
  });
  // 21/12 : fredgraph.csv?id=SERIE&cosd=AAAA-MM-JJ → API officielle de la Fed (series/observations), même contenu au format CSV
  const fredApi = { n: 0, ko: 0 };
  async function fredApiCsv(u){ try{ const q = new URL(u); if(q.pathname !== '/graph/fredgraph.csv') return null; const id = q.searchParams.get('id') || '';
      if(!/^[A-Z0-9_]{1,40}$/i.test(id)) return null; const cosd = q.searchParams.get('cosd'), coed = q.searchParams.get('coed');
      const cle = String(await page.evaluate(() => localStorage.getItem('mt_fred_api_key') || '')).trim(); if(!/^[a-z0-9]{32}$/i.test(cle)) return null;
      const a = new URL('https://api.stlouisfed.org/fred/series/observations'); a.searchParams.set('series_id', id); a.searchParams.set('file_type', 'json'); a.searchParams.set('api_key', cle);
      if(/^\d{4}-\d\d-\d\d$/.test(cosd || '')) a.searchParams.set('observation_start', cosd); if(/^\d{4}-\d\d-\d\d$/.test(coed || '')) a.searchParams.set('observation_end', coed);
      const r = await fetch(a, { headers: { 'user-agent': UA_FRED }, signal: AbortSignal.timeout(20000) }); if(!r.ok){ fredApi.ko++; return null; }
      const j = await r.json(), L = (j.observations || []).filter(o => o.value !== '.' && /^\d{4}-\d\d-\d\d$/.test(o.date));
      if(!L.length){ fredApi.ko++; return null; } return `observation_date,${id}\n` + L.map(o => `${o.date},${o.value}`).join('\n') + '\n'; }
    catch(e){ fredApi.ko++; return null; } }
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => {}));
  let inflight = 0, lastNet = Date.now();
  // 16/11 : mesure de chaque étape (durée, nombre de demandes, sites publics les plus appelés) pour voir ce qui ralentit le robot ;
  // seuls des sites de données publics connus sont nommés, jamais un site ajouté par le propriétaire
  const SITES_PUBLICS = /(yahoo|stlouisfed|treasury|workers\.dev|coingecko|alternative\.me|mempool|blockchain|llama|okx|deribit|coinbase|binance|ecb\.europa|insee|bundesbank|oecd|bis\.org|multpl|finra|cboe|cftc|polymarket|gdelt|githubusercontent|arcgis|imf\.org|energy-charts|wikimedia|tradingeconomics|nasa|cdnjs|jsdelivr|bgeometrics|colintalkscrypto|matteoiacoviello|westmetall|stooq|tiingo|financialmodelingprep|eodhd|twelvedata|allorigins|corsproxy|codetabs|jina)/i;
  let etape = {}; const hote = u => { try{ const h = new URL(u).hostname; const m = h.match(SITES_PUBLICS); return m ? m[1].toLowerCase() : 'autres'; }catch(e){ return 'autres'; } };
  const etapeBilan = () => { const L = Object.entries(etape).sort((a, b) => b[1] - a[1]), n = L.reduce((a, x) => a + x[1], 0); etape = {}; return `${n} demandes` + (L.length ? ' (' + L.slice(0, 4).map(([h, c]) => `${h} ${c}`).join(', ') + ')' : ''); };
  // 16/11 : chaque demande en cours est suivie une par une. Avant, un simple compteur : une seule demande qui ne finissait jamais
  // (flux continu, demande abandonnée par la page) le laissait au-dessus de zéro, et CHAQUE onglet attendait alors le maximum de 45 s
  // (5 × 45 s perdus par passage). Une demande en cours depuis plus de 20 s est maintenant considérée comme bloquée et ne retient plus le robot.
  const enCours = new Map(); let bloquees = {};
  page.on('request', q => { inflight++; lastNet = Date.now(); enCours.set(q, Date.now()); const h = hote(q.url()); etape[h] = (etape[h] || 0) + 1; });
  const done = q => { inflight = Math.max(0, inflight-1); lastNet = Date.now(); enCours.delete(q); };
  page.on('requestfinished', done); page.on('requestfailed', done);
  const actives = () => { const t = Date.now(); let n = 0; for(const [q, t0] of enCours){ if(t - t0 < 20000) n++; else { const h = hote(q.url()); bloquees[h] = (bloquees[h] || 0) + 1; enCours.delete(q); } } return n; };
  const idle = async (quiet, max) => { const s = Date.now(); while(Date.now()-s < max){ if(actives()===0 && Date.now()-lastNet > quiet) return; await page.waitForTimeout(500); } };

  // 1) on remet l'état de l'heure précédente (caches, historiques) avant d'ouvrir l'application
  await page.goto(base + '/vide');
  // 04/12 : l'état est remis EN PLUSIEURS FOIS (paquets de 8 Mo au plus). Avant, tout partait d'un seul bloc (87 Mo une fois ouvert) :
  // depuis le 02/12 le bloc était devenu trop gros et le navigateur du robot s'arrêtait au bout de 11 s, à chaque passage.
  await page.evaluate(ls => {
    localStorage.clear();
    localStorage.setItem('mt_anim', '0'); localStorage.setItem('mt_economy_mode', '0'); localStorage.setItem('mt_scheduler_off', '1'); localStorage.setItem('mt_ultra_simple', '0'); // 03/10 : vue complète, pour que chaque onglet charge ses données
    Object.entries(ls || {}).forEach(([k, v]) => { try{ localStorage.setItem(k, v); }catch(e){} });
  }, prev ? prev.ls : null);
  if(prev && prev.idb){ let lot = {}, taille = 0; const envoyer = async () => { if(!taille) return; const L = lot; lot = {}; taille = 0;
      await page.evaluate(async L => { await new Promise(res => { const rq = indexedDB.open('mt_cache_db', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('cache');
        rq.onsuccess = () => { const tx = rq.result.transaction('cache', 'readwrite'), st = tx.objectStore('cache'); Object.entries(L).forEach(([k, v]) => { try{ st.put(v, k); }catch(e){} }); tx.oncomplete = () => { rq.result.close(); res(); }; tx.onerror = () => { rq.result.close(); res(); }; };
        rq.onerror = res; }); }, L); };
    for(const [k, v] of Object.entries(prev.idb)){ const n = k.length + (v == null ? 4 : JSON.stringify(v).length); lot[k] = v; taille += n; if(taille > 8e6) await envoyer(); }
    await envoyer(); }
  await page.evaluate(({ perso, re }) => { const R = new RegExp(re); Object.entries(perso).forEach(([k, v]) => { if(R.test(k)) try{ localStorage.setItem(k, v); }catch(e){} }); }, { perso, re: PERSO.source });

  // 2) l'application se lance et récupère ce qui doit l'être (le calendrier de publication évite les requêtes inutiles)
  await page.goto(base + '/app', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => (window.__lastRefreshAllAt || 0) > 0, null, { timeout: 120000, polling: 1000 });
  await page.waitForFunction(() => typeof refreshing !== 'undefined' && !refreshing, null, { timeout: 360000, polling: 2000 });
  say('actualisation principale terminée'); const dureeAct = Math.round((Date.now() - t0)/1000); // 24/10 : temps de chaque étape, pour repérer un robot qui ralentit
  // 24/10 : les relevés hors de la page (pièces, or des banques centrales et des ETF, dirigeants, données en plus) tournent
  // pendant la visite des onglets et le calcul des prévisions, au lieu d'attendre la fin ; l'état n'est enregistré qu'une fois finis.
  // 21/11 : contrôle de la clé de l'API d'eBay (secret EBAY_CLE) : seulement « acceptée » ou la raison du refus, jamais la clé
  try{ say('clé eBay : ' + await ebayTester()); }catch(e){}
  const releves = (async () => {
  // 17/10 : prix des pièces d'or chez les marchands (toutes les 6 h), repris par la page (Mes Métaux)
  try{
    // 20/10 : + les sites ajoutés par le propriétaire (lus avec le navigateur, 3 min au plus par passage) ; relevé refait
    // tout de suite si la liste des pièces ou des sites a changé
    const avant = await page.evaluate(() => { try{ return JSON.parse(localStorage.getItem('mt_pieces_prix') || 'null'); }catch(e){ return null; } });
    const conf = await page.evaluate(() => { try{ return piecesConfigRobot(); }catch(e){ return null; } });
    // 17/11 : bouton « Relever les prix maintenant » de l'appli (mt_pieces_forcer, déposé chiffré dans le coffre) : relevé complet tout de suite
    const force = !!avant && +perso.mt_pieces_forcer > (avant.at || 0); if(force) say('prix des pièces : relevé demandé depuis l\'appli');
    const complet = !avant || force || Date.now() - (avant.at || 0) > 6*3600000 || (conf && avant.sig !== conf.sig);
    // sites personnels en échec (hors sites qui bloquent les robots) : nouvel essai au bout d'1 h, sans tout relever
    const hoteDe = x => cleSite(x.url);
    // 21/11 : annonces eBay lues par l'API AVANT le contrôle du vendeur (des annonces d'autres vendeurs) : jamais gardées
    const douteux = r => !!(r && r.cov && r.cov.mode === 'api' && (!r.cov.pseudo || !r.cov.mp || !r.cov.annonces)); // 18/11 : chaque boutique eBay a sa propre case
    const aRefaire = !complet && conf ? conf.sites.filter(x => { const r = (avant.sites || {})[hoteDe(x)]; return r && r.err && !/protégé|refuse les robots/.test(r.err) && Date.now() - (r.at || 0) > 3600000; }) : [];
    // 17/11 : beaucoup de sites (36 boutiques suivies par un comparateur ajoutées) : à chaque passage, en plus, le site le plus anciennement lu
    // s'il a plus de 8 h (une minute environ) ; ainsi chaque site est relu environ deux fois par jour sans allonger beaucoup le passage
    // 18/11 (relevé le plus rapide possible) : les 6 sites les plus anciennement lus (plus de 2 h), lus en même temps (environ 1 min 30)
    // 20/11 : clé de l'API d'eBay présente : une boutique eBay pas encore lue par l'API (donc lue en partie) est relue tout de suite
    if(!complet && conf && ebayActif()){ const deja = new Set(aRefaire.map(hoteDe)); conf.sites.filter(x => /ebay\.[a-z.]+\/str\//i.test(x.url) && !deja.has(hoteDe(x)) && (() => { const r = (avant.sites || {})[hoteDe(x)] || {}; return !(r.cov || {}).mp || (r.offres || []).some(o => !o.v); })()).forEach(x => aRefaire.push(x)); }
    if(!complet && conf){ const deja = new Set(aRefaire.map(hoteDe)); const vieux = conf.sites.filter(x => !deja.has(hoteDe(x))).map(x => [x, ((avant.sites || {})[hoteDe(x)] || {}).at || 0]).filter(([, t]) => Date.now() - t > 3600000).sort((a, b) => a[1] - b[1]); vieux.slice(0, Math.max(0, 10 - aRefaire.length)).forEach(([x]) => aRefaire.push(x)); } // 21/11 : 10 sites de plus d'1 h par passage (avant 6 de plus de 2 h)
    if(aRefaire.length){
      const P = avant; P.sites = P.sites || {}; let nS = 0;
      const R = await releveSitesUtilisateur(page.context(), { ...conf, sites: aRefaire }, P.sites, 100000, 6);
      for(const [h, r] of Object.entries(R)){ const offres = r.produits.length ? await page.evaluate(L => { try{ return piecesRapprocher(L); }catch(e){ return []; } }, r.produits) : [];
        P.sites[h] = { okAt: r.err ? ((P.sites[h] || {}).okAt || null) : Date.now(), nom: r.nom, url: r.url, at: Date.now(), err: r.err || (r.produits.length && !offres.length ? 'aucune de tes pièces reconnue' : null), n: r.produits.length, vide: r.produits.length ? null : (r.err && !/aucune annonce/.test(r.err) ? ((P.sites[h] || {}).vide || null) : ((P.sites[h] || {}).vide || Date.now())), /* 24/11 : depuis quand le site, lu correctement, ne montre plus aucune annonce */ cov: r.cov || null, offres: offres.length ? offres : (douteux(P.sites[h]) || (r.cov && r.cov.mode === 'api') ? [] : ((P.sites[h] || {}).offres || [])) }; nS++;
        say(`pièces — site personnel relu : ${r.err ? r.err : `${r.produits.length} annonce(s) lue(s), ${offres.length} pièce(s) reconnue(s)`}`); }
      await page.evaluate(v => { localStorage.setItem('mt_pieces_prix', v); try{ piecesHistNoter(); }catch(e){} }, JSON.stringify(P));
    }
    if(complet){
      const P = await relevePieces((conf && conf.off) || []), garde = new Set(((conf && conf.sites) || []).map(x => cleSite(x.url)));
      P.sites = Object.fromEntries(Object.entries((avant && avant.sites) || {}).filter(([h]) => garde.has(h)));
      let nS = 0;
      if(conf && conf.sites.length){
        const R = await releveSitesUtilisateur(page.context(), conf, P.sites, 240000, 6);
        for(const [h, r] of Object.entries(R)){
          const offres = r.produits.length ? await page.evaluate(L => { try{ return piecesRapprocher(L); }catch(e){ return []; } }, r.produits) : [];
          const ancien = P.sites[h] || {};
          P.sites[h] = { okAt: r.err ? ((P.sites[h] || {}).okAt || null) : Date.now(), nom: r.nom, url: r.url, at: Date.now(), err: r.err || (r.produits.length && !offres.length ? 'aucune de tes pièces reconnue' : null), n: r.produits.length, vide: r.produits.length ? null : (r.err && !/aucune annonce/.test(r.err) ? (ancien.vide || null) : (ancien.vide || Date.now())), cov: r.cov || null, offres: offres.length ? offres : (r.err && !douteux(ancien) && !(r.cov && r.cov.mode === 'api') ? (ancien.offres || []) : []) };
          nS++; say(`pièces — site personnel n°${nS} : ${r.err ? r.err : `${r.produits.length} annonce(s) lue(s), ${offres.length} pièce(s) reconnue(s)`}`); // jamais le nom du site : le journal est public
        }
      }
      P.sig = conf ? conf.sig : null; if(avant && avant.port) P.port = avant.port; if(avant && avant.portBs) P.portBs = avant.portBs; if(avant && avant.verif) P.verif = avant.verif;
      if(P.ok || nS){ await page.evaluate(v => { localStorage.setItem('mt_pieces_prix', v); try{ piecesHistNoter(); }catch(e){} }, JSON.stringify(P)); }
      say(`prix des pièces : ${P.ok} relevé(s) chez les marchands intégrés, ${P.ko} manquant(s), ${nS} site(s) personnel(s) lu(s)`);
    }
    // 18/11 : triple contrôle, contrôle n°1 : les offres les moins chères de chaque pièce suivie sont relues sur leur fiche (prix et disponibilité),
    // au plus 30 par passage, chacune environ toutes les 6 h ; gardé dans mt_pieces_prix.verif. Jamais le nom d'un site dans ce journal.
    try{ const P = await page.evaluate(() => { try{ return JSON.parse(localStorage.getItem('mt_pieces_prix') || 'null'); }catch(e){ return null; } });
      const L = P ? await page.evaluate(() => { try{ return piecesAVerifier(30); }catch(e){ return []; } }) : [];
      if(P && L.length){ const t0 = Date.now(), V = await verifierOffres(page.context(), L, P.verif || {}); P.verif = V.verif;
        await page.evaluate(v => localStorage.setItem('mt_pieces_prix', v), JSON.stringify(P));
        say(`prix des pièces : ${V.n} fiche(s) relue(s) pour contrôle en ${Math.round((Date.now() - t0)/1000)} s, ${V.ko} non confirmée(s)`); } }catch(e){ say('prix des pièces : contrôle des fiches impossible'); }
    // 17/11 : frais de livraison de chaque site vérifiés tout seuls (au plus 2 sites par passage, chacun environ tous les 14 jours) ;
    // gardés dans mt_pieces_prix.port (déjà conservé d'un passage à l'autre et envoyé aux appareils). Jamais le nom du site dans ce journal.
    try{ const P = await page.evaluate(() => { try{ return JSON.parse(localStorage.getItem('mt_pieces_prix') || 'null'); }catch(e){ return null; } });
      if(P && conf){ const t0 = Date.now(), R = await verifierLivraison([...(conf.integres || []), ...(conf.sites || [])], P.port || {}, 2);
        if(R.n){ P.port = R.port; await page.evaluate(v => localStorage.setItem('mt_pieces_prix', v), JSON.stringify(P)); const ch = Object.values(R.port).filter(x => x.change && Date.now() - x.at < 600000).length;
          say(`frais de livraison : ${R.n} site(s) vérifié(s) en ${Math.round((Date.now() - t0)/1000)} s${ch ? `, ${ch} changement(s)` : ''}`); } } }catch(e){ say('frais de livraison : vérification impossible'); }
    // 17/11 : frais relevés sur les pages publiques du comparateur (8 pages par passage, tournée environ toutes les 2 semaines)
    try{ const P = await page.evaluate(() => { try{ return JSON.parse(localStorage.getItem('mt_pieces_prix') || 'null'); }catch(e){ return null; } });
      if(P){ const t0 = Date.now(), R = await releveFraisComparateur(P.portBs, 8); if(R.n){ P.portBs = R.p; await page.evaluate(v => localStorage.setItem('mt_pieces_prix', v), JSON.stringify(P));
        say(`frais de livraison (comparateur) : ${R.n} page(s) lue(s) en ${Math.round((Date.now() - t0)/1000)} s${R.p.enCours ? '' : `, tournée terminée (${Object.keys(R.p.data || {}).length} boutiques)`}`); } } }catch(e){ say('frais de livraison (comparateur) : relevé impossible'); }
  }catch(e){ say('prix des pièces : relevé impossible'); }
  // 17/10 : or des banques centrales (FMI) et des ETF (GLD) une fois par jour ; achats des dirigeants toutes les 6 h
  try{
    const lit = k => page.evaluate(k => { try{ return JSON.parse(localStorage.getItem(k) || 'null'); }catch(e){ return null; } }, k);
    const ecrit = (k, v) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [k, JSON.stringify(v)]);
    const O = (await lit('mt_or_plus')) || {}; let neuf = false;
    // 22/12 : séries BCE / INSEE remplacées automatiquement (13c) : appliquées aux lectures du robot ; à chaque nouveau remplacement, relecture immédiate
    { const M = (await lit('mt_fred_repl_autres')) || {}, n = appliquerRemplacements(M), sig = Object.values(M).map(r => r.code + '>' + r.to).sort().join('|');
      if((O.remplSig || '') !== sig){ O.remplSig = sig; neuf = true; [O.eu, O.def, O.nv && O.nv.eu1a, O.nv && O.nv.insee].forEach(x => { if(x) x.at = 0; }); } if(n) say(`séries remplacées automatiquement (BCE, INSEE) : ${n}`); }
    if(!O.bc || Date.now() - O.bc.at > 20*3600000){ try{ O.bc = await releveOrBanques(); neuf = true; }catch(e){ say('or des banques centrales : ' + e.message); } }
    if(!O.etf || Date.now() - O.etf.at > 20*3600000){ try{ O.etf = await releveOrEtf(); neuf = true; }catch(e){ say('or des ETF : ' + e.message); } }
    if(!O.eu || Date.now() - O.eu.at > 20*3600000){ try{ const n = await releveEurope(); if(!n.ipc && O.eu && O.eu.ipc) n.ipc = O.eu.ipc; /* 28/11 : on garde l'ancien indice si l'INSEE ne répond pas */ if(n.errIpc) say('Europe : ' + n.errIpc); O.eu = n; neuf = true; }catch(e){ say('Europe (INSEE, BCE) : ' + e.message); } }
    if(!O.def || !O.def.cumul || Date.now() - O.def.at > 20*3600000){ try{ O.def = await releveDefaillances(); neuf = true; }catch(e){ say('défaillances d\'entreprises : ' + e.message); } }
    // 22/11 : signaux de capitulation du cours « Le marnage » (reprise générale des actions, liquidités des gérants), une fois par jour
    // 22/11 (vérification) : chaque signal à part ; reprise générale une fois par jour ; liquidités des gérants : nouvel essai toutes les 6 h
    // tant que le chiffre manque (ou après une erreur), sinon une fois par jour ; un chiffre trouvé est gardé 40 jours s'il n'y en a pas de nouveau
    { const C = { ...(O.creux || {}) };
      if(!C.ampleur || Date.now() - (C.ampleur.at || 0) > 20*3600000){ try{ C.ampleur = await releveAmpleur(); neuf = true; }catch(e){ say('reprise générale des actions : ' + String(e.message).slice(0, 70)); } }
      const b0 = C.bofa, dernier = b0 ? (b0.essai || b0.at || 0) : 0;
      // 22/11 (soir) : du 8 au 25 du mois (publication de l'enquête), relu toutes les heures tant que deux sources ne sont pas d'accord
      const jourMois = new Date().getUTCDate(), chasse = jourMois >= 8 && jourMois <= 25 && !(b0 && b0.confirme && b0.mois === new Date().toISOString().slice(0, 7));
      if(!b0 || !b0.sources || Date.now() - dernier > (chasse ? 1 : b0.cash == null || b0.err ? 6 : 20)*3600000){ // !sources : ancien format, relu tout de suite
        try{ const b = await releveBofa(b0); if(b.cash != null || !b0 || b0.cash == null || Date.now() - (b0.at || 0) > 40*86400000) C.bofa = b; else C.bofa = { ...b0, essai: Date.now(), err: null }; }
        catch(e){ C.bofa = { ...(b0 || { cash: null }), essai: Date.now(), err: String(e.message || e).slice(0, 80) }; say('liquidités des gérants (presse) : ' + String(e.message).slice(0, 70)); }
        neuf = true; }
      C.at = Date.now(); O.creux = C; }
    // 24/11 (demande du propriétaire : les mises à jour faites par le robot lui-même) : calendrier officiel des réunions de la Fed et taux
    // officiel de la taxe sur les métaux précieux (douanes), relus chaque semaine ; un taux qui change est noté (notification + Santé)
    const semaine = 7*86400000;
    // 22/12 (demande du propriétaire : tout doit marcher sans Claude) : collecte et taux des livrets (Caisse des Dépôts), note de la dette de la France : une fois par jour
    for(const [k, f, nom] of [['livrets', releveLivrets, 'livrets d\'épargne'], ['notes', releveNotesFrance, 'note de la France'], ['elections', releveElections, 'dates des élections'], ['banques', releveBanques, 'prévisions des banques'], ['officiels', releveOfficiels, 'chiffres officiels en plus']]) if(!O[k] || Date.now() - (O[k].at || 0) > (k === 'officiels' ? 2 : 20)*3600000 || (k === 'livrets' && !O[k].comm) || (k === 'notes' && O[k].esma === undefined) || (k === 'officiels' && (O[k].v !== 6 || ((O[k].err || []).length && Date.now() - O[k].at > 1800000)))){ try{ const N = await f(O[k]); if(k === 'notes' && O.notes) for(const [a, x] of Object.entries(O.notes.n || {})) if(!N.n[a] || N.n[a].d < x.d) N.n[a] = x; O[k] = N; neuf = true; say(`${nom} : relevé fait (${Object.keys(N.m || N.n || N.L || N.vu || N).length}${k === 'notes' ? ', registre européen : ' + N.esma : ''}${N.err && N.err.length ? ', sans réponse : ' + N.err.join(', ') : ''})`); }catch(e){ say(nom + ' : ' + String(e.message).slice(0, 70)); if(O[k]) O[k].at = Date.now() - 14*3600000; } }
    // 23/12 : chiffres révisés (première annonce comparée au chiffre d'aujourd'hui), une fois par jour ; un relevé incomplet est refait 3 h plus tard
    if(!O.revisions || O.revisions.v !== 1 || Date.now() - (O.revisions.at || 0) > ((O.revisions.err || []).length ? 3 : 20)*3600000){ try{ O.revisions = await releveRevisions(O.revisions, String(await page.evaluate(() => localStorage.getItem('mt_fred_api_key') || '')).trim()); neuf = true; const R = O.revisions; say(`chiffres révisés relus : ${['us', 'france', 'euro'].map(z => z + ' ' + Object.keys(R[z]).length).join(', ')}${R.err.length ? ' ; ' + R.err.join(', ') : ''}`); }
      catch(e){ say('chiffres révisés : ' + String(e.message).slice(0, 120)); O.revisions = { ...(O.revisions || {}), v: 1, at: Date.now(), err: ['relevé impossible'] }; neuf = true; } }
    // 23/12 : faillites de banques américaines (toutes les 6 h : alerte) et El Niño (une fois par jour, refait 3 h plus tard si incomplet)
    if(!O.fdic || Date.now() - (O.fdic.at || 0) > 6*3600000){ try{ O.fdic = { ...(await releveFdic()), at: Date.now() }; neuf = true; const y = Object.keys(O.fdic.ans).pop(); say(`faillites de banques américaines relues : ${O.fdic.ans[y].n} en ${y}${O.fdic.alerte ? ', alerte' : ''}`); }
      catch(e){ say('faillites de banques américaines : ' + String(e.message).slice(0, 70)); O.fdic = { ...(O.fdic || {}), at: Date.now() - 4*3600000, err: 'relevé impossible' }; neuf = true; } }
    if(!O.nino || O.nino.v !== 2 || Date.now() - (O.nino.at || 0) > ((O.nino.err || []).length ? 3 : 20)*3600000){ try{ O.nino = await releveNino(O.nino); neuf = true; const N = O.nino; say(`El Niño relu : mesure ${N.roni.v} (${N.roni.m}), ${(N.ep || []).length} épisodes, prix ${Object.keys(N.prix || {}).length}${N.err.length ? ' ; ' + N.err.join(', ') : ''}`); }
      catch(e){ say('El Niño : ' + String(e.message).slice(0, 120)); O.nino = { ...(O.nino || {}), v: 2, at: Date.now(), err: ['relevé impossible'] }; neuf = true; } }
    // 23/12 : électricité française (RTE) : le direct à chaque passage, les années une fois par jour ; en cas d'échec, l'ancien relevé reste (sa date est affichée)
    try{ O.elec = { ...(await releveElec(O.elec)), at: Date.now() }; neuf = true; say(`électricité (RTE) : relevé de ${new Date(O.elec.direct.t).toISOString().slice(11, 16)} UTC, ${Object.keys(O.elec.ans || {}).length} années`); }catch(e){ say('électricité (RTE) : ' + String(e.message).slice(0, 70)); }
    // 23/12 : créations d'entreprises (INSEE), ménages face à un imprévu (Eurostat), mines d'or et d'argent (USGS), or confié à la Fed : une fois par jour, refait 3 h après un échec
    await Promise.all([['crea', releveCreations, "créations d'entreprises"], ['imprevu', releveImprevu, 'ménages face à un imprévu'], ['mines', releveMines, "mines d'or et d'argent"], ['orfed', releveOrFed, 'or confié à la Fed'], ['tauxm', releveTauxMonde, 'taux des banques centrales (BRI)'], ['monn', releveMonnaies, 'monnaies du monde (BRI)'], ['solid', releveSolidite, 'solidité des banques (BCE)'], ['ve', releveVoitures, 'voitures électriques'], ['votes', releveVotes, 'votes des députés'], ['cimet', releveCimetiere, 'cimetière des cryptos'], ['beige', releveBeige, 'carnet beige de la Fed'], ['tx700', releveTaux700, 'taux du Trésor américain'], ['flux', releveFlux, "rivières d'argent (fonds iShares)"], ['coeur', releveCoeur, 'cœur du marché (VIX)'], ['fievre', releveFievre, 'fièvre des prix (OCDE)'], ['couloir', releveCouloir, 'plus bas et plus haut (Yahoo)'], ['sect', releveSecteurs, 'secteurs de la Bourse américaine (State Street, Yahoo)'], ['dep', releveDepartements, 'France par département (carburants, logements, loyers)'], ['bours', releveBourses, 'Bourses du monde (Yahoo)'], ['nuit', releveNuit, "l'or séance par séance (Yahoo)"], ['rec', releveRecords, 'records des placements (Yahoo)'], ['horl', releveHorloge, 'horloge des pays (OCDE)'], ['etfm', releveEtfMonde, 'pays d\'un fonds Monde (BlackRock)'], ['panier', relevePanier, 'panier de courses (Eurostat)'], ['monit', async p => releveMoniteur(p, String(await page.evaluate(() => localStorage.getItem('mt_fred_api_key') || '')).trim()), "moniteur de l'économie (Fed)"]].map(async ([k, f, nom]) => { if(O[k] && Date.now() - (O[k].at || 0) < (['couloir', 'sect', 'bours', 'nuit'].includes(k) ? 0.8 : O[k].err || (O[k].ko || []).length || k === 'coeur' ? 3 : k === 'flux' || k === 'monit' || k === 'fievre' || k === 'dep' ? 6 : k === 'rec' ? 144 : 20)*3600000) return;
      try{ O[k] = { ...(await f(O[k])), at: Date.now() }; delete O[k].err; say(nom + ' : relu' + ((O[k].ko || []).length ? ' ; ' + O[k].ko.slice(0, 6).join(', ') : '')); }catch(e){ say(nom + ' : ' + String(e.message).slice(0, 70)); O[k] = { ...(O[k] || {}), at: Date.now(), err: 'relevé impossible' }; } neuf = true; }));
    // 23/12 : intelligence artificielle, révolution ou bulle ? (une fois par jour, refait 3 h après un relevé incomplet ; les parties non relues gardent leur ancien chiffre daté)
    if(!O.ia || Date.now() - (O.ia.at || 0) > (O.ia.err || (O.ia.ko || []).length ? 3 : 20)*3600000){ try{ O.ia = { ...(await releveIa(O.ia, String(await page.evaluate(() => localStorage.getItem('mt_fred_api_key') || '')).trim())), at: Date.now() }; say('intelligence artificielle : relu' + (O.ia.ko.length ? ' ; ' + O.ia.ko.join(', ') : '')); }
      catch(e){ say('intelligence artificielle : ' + String(e.message).slice(0, 120)); O.ia = { ...(O.ia || {}), at: Date.now(), err: 'relevé impossible' }; } neuf = true; }
    if(!O.fomc || Date.now() - (O.fomc.at || 0) > semaine){ try{ O.fomc = await releveFomc(); neuf = true; say(`calendrier de la Fed relu : ${(O.fomc.r || []).length} réunion(s)`); }catch(e){ say('calendrier de la Fed : ' + String(e.message).slice(0, 70)); O.fomc = { ...(O.fomc || {}), at: Date.now() - 6*86400000, err: String(e.message).slice(0, 80) }; neuf = true; } }
    if(!O.taxes || Date.now() - (O.taxes.at || 0) > semaine){ try{ const T = await releveTaxeMetaux(), a = O.taxes; O.taxes = { ...T, change: a && a.taxe != null && (a.taxe !== T.taxe || a.crds !== T.crds) ? { avant: [a.taxe, a.crds], at: Date.now() } : (a && a.change) || null }; neuf = true; say(`taxe sur les métaux relue : ${T.taxe} % + CRDS ${T.crds} %`); }
      catch(e){ say('taxe sur les métaux précieux : ' + String(e.message).slice(0, 70)); O.taxes = { ...(O.taxes || {}), at: Date.now() - 6*86400000, err: String(e.message).slice(0, 80) }; neuf = true; } }
    // 04/12 : données mensuelles du professeur Shiller (cours, dividendes, bénéfices, CAPE du S&P 500 depuis 1871), une fois par jour : source
    // d'origine de la cherté de la Bourse américaine (multpl.com, qui les recopiait, ne répond plus au robot)
    if(!O.shiller || Date.now() - (O.shiller.at || 0) > 20*3600000){ try{ const b64 = await releveShillerFichier();
        const rows = await page.evaluate(async b => { await ensureXlsx(); const wb = XLSX.read(b, { type: 'base64' }); return XLSX.utils.sheet_to_json(wb.Sheets['Data'] || wb.Sheets[wb.SheetNames[1]], { header: 1, raw: true }); }, b64);
        O.shiller = shillerLire(rows); neuf = true; const x = O.shiller.m[O.shiller.dernier]; say(`données de Shiller : jusqu'à ${O.shiller.dernier} (CAPE ${x && x[4] != null ? x[4].toFixed(1) : '?'})`); }
      catch(e){ say('données de Shiller : ' + String(e.message).slice(0, 70)); O.shiller = { ...(O.shiller || {}), at: Date.now() - 14*3600000 }; neuf = true; } }
    // 22/11 (soir) : prix officiels de l'or et de l'argent publiés par deux banques centrales (Pologne, Russie), une fois par jour :
    // référence du contrôle croisé des cours dans l'appli
    if(!O.refm || Date.now() - (O.refm.at || 0) > 20*3600000){ try{ O.refm = await releveRefMetaux(); neuf = true; if(O.refm.err) say('prix officiels des métaux : ' + O.refm.err); }
      catch(e){ say('prix officiels des métaux : ' + String(e.message).slice(0, 70)); O.refm = { ...(O.refm || {}), at: Date.now() - 14*3600000 }; neuf = true; } }
    // 23/10 : nouvelles données (taux, INSEE, carburants, or de Shanghai et de Londres, crypto), chacune une fois par jour
    try{ const N = await releveNouveaux(O.nv); if(JSON.stringify(N.o) !== JSON.stringify(O.nv || {})){ O.nv = N.o; neuf = true; } if(N.err.length) say('nouvelles données : ' + N.err.join(' ; ')); }catch(e){ say('nouvelles données : relevé impossible'); }
    if(Object.keys(inseeArretees).length){ O.arret = { ...(O.arret || {}), ...inseeArretees }; delete O.arret['001656092']; neuf = true; const L = Object.keys(O.arret).filter(k => O.arret[k]); if(L.length) say('séries arrêtées par l\'INSEE : ' + L.join(', ')); }
    // 23/12 : détecteur de rupture : chaque série relevée est comparée au relevé d'avant (unité, base, valeurs folles) et réparée avant d'être gardée
    if(neuf) try{ const r = await page.evaluate(O => { let a = null; try{ a = JSON.parse(localStorage.getItem('mt_or_plus') || 'null'); }catch(e){} const n = ruptReleve('plus', a, O); return { O, n }; }, O); if(r.n){ Object.assign(O, r.O); say(`détecteur de rupture : ${r.n} série(s) des relevés réparée(s)`); } }catch(e){}
    if(neuf) await ecrit('mt_or_plus', O);
    // 11/11 : prix de l'immobilier dans la commune choisie (donnée personnelle : jamais nommée dans ce journal public)
    try{ const lieu = perso.mt_immo_lieu ? JSON.parse(perso.mt_immo_lieu) : null; if(lieu && lieu.code){ const avant = await lit('mt_immo_stats'), forcer = avant && +perso.mt_immo_forcer > (avant.at || 0); if(forcer) say('immobilier : relecture demandée depuis l\'appli'); const S = await releveImmo(lieu.code, avant && avant.code === lieu.code && !forcer ? avant : null); if(S !== avant){ await ecrit('mt_immo_stats', S); say('immobilier : ventes relues'); } } }catch(e){ say('immobilier : relevé impossible (' + String(e.message || '').replace(/\d{5}/g, '…').slice(0, 60) + ')'); }
    const I = await lit('mt_inities');
    if(!I || Date.now() - I.at > 6*3600000){
      try{ await ecrit('mt_inities', await releveInitiesMarche(I)); }catch(e){ say('dirigeants (marché) : ' + e.message); }
      try{ const syms = await page.evaluate(() => { try{ return wlLoad().map(x => x.s); }catch(e){ return []; } }); await ecrit('mt_wl_inities', await releveInitiesListe(syms)); }catch(e){ say('dirigeants (liste de suivi) : relevé impossible'); }
    }
  }catch(e){ say('or et dirigeants : relevé impossible'); }
  })().catch(e => say('relevés : ' + String(e && e.message || e).slice(0, 80)));
  await page.evaluate(() => { try{ if(localStorage.getItem('mt_ultra_simple')==='1') applyUltraSimpleView(false); }catch(e){} }); // sinon switchTab ne fait rien
  etape = {}; const durees = [];
  for(const tab of ['crypto', 'cross', 'mymetals', 'france', 'traditional']){
    const d0 = Date.now(); await page.evaluate(t => { try{ switchTab(t); }catch(e){} }, tab);
    await page.waitForTimeout(4000); // 16/11 : le temps que l'onglet lance ses demandes (sinon il était quitté aussitôt)
    await idle(5000, 45000);
    await page.evaluate(() => { try{ window.__svHistLast = {}; renderSimpleViews(true); }catch(e){} });
    durees.push(`${tab} ${Math.round((Date.now() - d0)/1000)} s, ${etapeBilan()}`);
  }
  say('onglets : ' + durees.join(' · ') + (Object.keys(bloquees).length ? ' · demandes restées sans réponse plus de 20 s : ' + Object.entries(bloquees).map(([h, c]) => `${h} ${c}`).join(', ') : '')); const dPv = Date.now();
  // onglet Prévision : probabilités calculées ici pour que la page s'ouvre déjà avec
  await page.evaluate(() => { try{ if(typeof pvCompute==='function') pvCompute(false); }catch(e){} });
  await page.waitForFunction(() => !window.__pv || window.__pv.done, null, { timeout: 240000, polling: 2000 }).catch(() => say('prévision : pas finie à temps'));
  say(`prévision calculée en ${Math.round((Date.now() - dPv)/1000)} s, ${etapeBilan()}`); const dureePv = Math.round((Date.now() - t0)/1000);
  // 16/10 : tests sur le passé recalculés ici une fois par semaine (le plus ancien d'abord, un seul par passage,
  // 3 min au plus) : les appareils les reçoivent tout prêts au lieu de les refaire eux-mêmes
  try{
    const bt = await page.evaluate(async () => {
      const L = typeof BT_TESTS === 'undefined' ? [] : BT_TESTS; // la liste de l'appli (18)
      const age = []; for(const [k, f] of L){ if(typeof window[f] !== 'function') continue; let c = null; try{ c = await idbGet('mt_dailycache_'+k); }catch(e){} const a = c ? Date.now() - c.ts : Infinity; if(a > 6*86400000) age.push([a, k, f]); }
      if(!age.length) return null; age.sort((x, y) => y[0] - x[0]); const [, k, f] = age[0];
      try{ await Promise.race([window[f](true), new Promise(r => setTimeout(r, 180000))]); }catch(e){ return k + ' : échec'; }
      return k;
    });
    if(bt) say('test sur le passé recalculé : ' + bt);
  }catch(e){}
  if(fredApi.n || fredApi.ko) say(`Fed : ${fredApi.n} fichier(s) lu(s) par l'API officielle (site refusé)${fredApi.ko ? `, ${fredApi.ko} échec(s)` : ''}`);
  say(`lectures directes sans intermédiaire : ${direct.ok} (repli sur l'intermédiaire : ${direct.repli}${direct.repli ? ' : ' + Object.entries(direct.h).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => k + ' ×' + n).join(', ') : ''}${direct.saute ? ' ; ' + direct.saute + ' envoyée(s) au relais sans réessayer en direct' : ''})`);
  // 21/12 : sources servies avec une ancienne valeur (« N sources injoignables » de l'appli) : nombre, et nom des seules sources publiques
  // (Fed, sites officiels, indices, matières premières) ; un cours d'action ou d'ETF peut venir de ta liste de suivi : seulement compté
  try{ const st = await page.evaluate(() => Object.entries(window.__servedStale || {}).map(([k, v]) => [String(k), String(v.label || ''), Math.round((Date.now() - v.ts) / 3600000)]));
    if(st.length){ const pub = st.filter(([k, l]) => !/finance\/chart\/|^yq-|query[12]\.finance\.yahoo/i.test(k) || /chart\/(%5E|\^|[A-Z]{1,3}%3DF|[A-Z]{1,3}=F|[A-Z]{6}%3DX|[A-Z]{6}=X|[A-Z]{3}-USD)/i.test(k));
      say(`sources servies avec une ancienne valeur : ${st.length} — ${pub.map(([k, l, h]) => `${(l || "source sans nom").replace(/[?&].*/, "").slice(0, 50)} (${h} h)`).join(', ')}${st.length > pub.length ? ` ; + ${st.length - pub.length} cours non détaillé(s)` : ''}`); } }catch(e){}
  // 09/10 : données du Guide (indice Monde) et contrôles de cohérence, utilisés par le relevé ci-dessous
  await page.evaluate(async () => { try{ if(!window.__coursLastD && typeof coursLiveData==='function') window.__coursLastD = await coursLiveData(); }catch(e){} try{ if(!window.__xcheckAt && typeof runCrossChecks==='function') await runCrossChecks(); }catch(e){} }).catch(() => {});
  // 09/10 (n°10) : ta liste de suivi — mesures du jour et alertes (le contenu reste chiffré, seul un nombre va au journal)
  let wl = null; // 17/10 : null = mesure impossible (les alertes de la liste ne sont alors pas remises à zéro)
  try{ wl = await page.evaluate(async () => { try{ return typeof wlComputeAll==='function' ? await wlComputeAll() : null; }catch(e){ return null; } }); }catch(e){}
  // relevé du jour : températures, probabilités, sources en panne, valeur de ton stock
  const relever = () => page.evaluate(() => {
    const o = { t:{}, pv:{}, fails:[], mv:null };
    try{ o.sv = JSON.parse(localStorage.getItem('mt_sv_hist')||'{}'); }catch(e){}
    for(const k of ['traditional','crypto','metals','france','cross']){ try{ const v = svModel(k).temp; if(v!=null && isFinite(v)) o.t[k] = Math.round(v*10)/10; }catch(e){} }
    try{ const R = window.__pv && window.__pv.res; if(R) Object.values(R).forEach(x => { if(!x || x.missing || !x.bear) return; const rel = s => s && s.auc!=null && s.auc >= 0.65;
      o.pv[x.id] = { label: x.label, b: Math.round(x.bear.now.p*100), u: Math.round(x.bull.now.p*100), sb: x.bear.now.sc, su: x.bull.now.sc, baseB: Math.round(x.bear.st.base*100), baseU: Math.round(x.bull.st.base*100), relB: rel(x.bear.st), relU: rel(x.bull.st), phase: x.phase ? x.phase.k : null, dd: x.phase ? Math.round(x.phase.dd) : null }; }); }catch(e){}
    // 09/10 (n°9) : toutes les sources suivies (en échec ou non), pour la santé des sources sur 30 jours
    try{ o.allSrc = [...new Set([...document.querySelectorAll('.fresh-dot.ok, .fresh-dot.fail')].map(el => { const c = el.closest('.card, .gauge-card, [class*=card]'); const k = c && c.querySelector('.k, h3, .title-row'); return ((k && k.textContent) || el.id).replace(/\s+/g,' ').trim().slice(0, 50); }))]; }catch(e){}
    try{ const dots = [...document.querySelectorAll('.fresh-dot.fail')]; o.fails = [...new Set(dots.map(el => { const c = el.closest('.card, .gauge-card, [class*=card]'); const k = c && c.querySelector('.k, h3, .title-row'); return ((k && k.textContent) || el.id).replace(/\s+/g,' ').trim().slice(0, 50); }))]; }catch(e){}
    // 09/10 (n°6) : valeur brute de chaque indicateur (historique « maison », pour pouvoir un jour tester ceux qui n'ont pas d'historique gratuit)
    try{ o.raw = {}; for(const k of ['traditional','crypto','france']){ const R = {}; svModel(k, true).rows.filter(r => !r.info).forEach(r => { const m = String(r.value||'').replace(/\s/g,'').replace(',', '.').match(/[-+−]?\d+(\.\d+)?/); if(m){ const v = parseFloat(m[0].replace('−','-')); if(isFinite(v)) R[r.name] = v; } }); o.raw[k] = R; } }catch(e){}
    // 09/10 (n°8) : de quoi suivre ta règle de DCA en vrai (multiplicateur du jour + cours des ETF)
    try{ const D = window.__coursLastD || {}; const lastV = a => a && a.length ? a[a.length-1].value : null; o.dca = { m: typeof dcaMultiplier==='function' ? dcaMultiplier() : null, rule: typeof dcaRule==='function' ? dcaRule() : null, world: lastV(D.world), spx: lastV(D.spx), btc: window.__marketData?.btc?.price ?? null, gold: window.__marketData?.gold?.price ?? null }; }catch(e){}
    // 09/10 (n°3) : annonces importantes de demain
    try{ const dm = new Date(); dm.setHours(0,0,0,0); dm.setDate(dm.getDate()+1); o.eco = ecoEvents(2).filter(e => +e.date === +dm).map(e => { const K = ECO_KINDS[e.kind] || {}; return { k: e.kind, n: K.name, i: K.ico, imp: typeof ecoImp === 'function' ? ecoImp(e) : K.imp, h: e.h || ecoParisTime(e.date, K.et || [8,30]), w: typeof ecoNotifTexte === 'function' ? ecoNotifTexte(e) : K.why }; }); }catch(e){}
    // 16/10 : résumé « Que faire ce mois-ci ? » (envoyé le 1er du mois)
    try{ o.mois = typeof moisLines==='function' ? moisLines() : null; }catch(e){}
    // 16/10 : pages dont la présentation a changé (mises de côté, source de secours utilisée)
    try{ o.fmt = Object.entries(JSON.parse(localStorage.getItem('mt_format_ko')||'{}')).filter(([, e]) => e && e.n >= 3).map(([k]) => k.split('?')[0].slice(0, 70)); }catch(e){}
    // 17/10 : séries encore anormalement anciennes après les essais de réparation (source d'origine, remplaçante FRED, relais de marché)
    try{ o.retard = typeof getStaleDataList==='function' ? getStaleDataList().map(x => (x.label || x.key).slice(0, 60)) : null; const A = (JSON.parse(localStorage.getItem('mt_or_plus') || '{}') || {}).arret || {}; const RP = Object.values(typeof srcReplMap === 'function' ? srcReplMap() : {}); o.rempl = RP.map(r => (r.nom || r.de || r.code) + ' : ' + (r.titre || r.to)).concat(Object.entries(typeof fredReplMap === 'function' ? fredReplMap() : {}).filter(([, r]) => r && r.auto).map(([id, r]) => 'Fed ' + id + ' : ' + r.to)); if(o.retard) Object.keys(A).filter(k => A[k] && !RP.some(r => r.code === k)).forEach(k => o.retard.push('INSEE : série ' + k + ' arrêtée par l\'INSEE')); }catch(e){}
    // 09/10 (n°13) : contrôles de cohérence en désaccord
    try{ o.xc = (window.__xcheck || []).filter(x => x && x.ok === false).map(x => x.name.replace(/\s*\(\d{2}\/\d{2}\/\d{4}\)/, '')); }catch(e){}
    // 09/10 (n°10) : bulletin du matin (5 lignes)
    try{ o.matin = typeof matinLines==='function' ? matinLines() : null; }catch(e){}
    try{ if(typeof renderMyMetals==='function') renderMyMetals(); const h = JSON.parse(localStorage.getItem('mt_metals_value_history')||'[]'); const last = h[h.length-1]; if(last && last.date === (typeof parisDay==='function' ? parisDay() : new Date().toISOString().slice(0,10)) && last.value > 0) o.mv = { value: Math.round(last.value*100)/100, cost: last.cost!=null ? Math.round(last.cost*100)/100 : null }; }catch(e){}
    return o;
  });
  try{ const r = await page.evaluate(() => ruptAmorcer()); say(`détecteur de rupture : ${r.total} série(s) surveillée(s)${r.n ? `, dont ${r.n} nouvelle(s)` : ''}`); }catch(e){} // 23/12 : toutes les séries déjà enregistrées sont suivies
  let jour = await relever();
  // 23/12 : dernier filet du détecteur de rupture : une valeur affichée multipliée par 10, 100, 1 000… → tout est relu à la source, puis relevé de nouveau ;
  // si elle ne change pas, elle n'entre pas dans l'historique et la notification « valeur à vérifier » part (au plus une relecture par semaine et par valeur)
  try{ const dj = parisNow().date, V = H.rupt = H.rupt || {}, voir = J => page.evaluate(([D, R, d]) => ruptAffichees(D, R, d), [H.days || {}, J.raw || {}, dj]), cle = x => x.onglet + '|' + x.nom; let L = await voir(jour);
    if(L.length){ const neufs = L.filter(x => !(Date.now() - (V[cle(x)] || 0) < 7*86400000));
      if(neufs.length && Date.now() - t0 < 400000){ await page.evaluate(() => { refreshAll(true); }); await page.waitForTimeout(3000); await page.waitForFunction(() => !refreshing, null, { timeout: 150000, polling: 2000 }).catch(() => {}); await page.evaluate(() => { try{ renderSimpleViews(true); }catch(e){} }); const av = L.length; jour = await relever(); L = await voir(jour); neufs.forEach(x => { V[cle(x)] = Date.now(); }); say(`détecteur de rupture : ${av} valeur(s) affichée(s) suspecte(s) relue(s), ${av - L.length} réparée(s)`); }
      L.forEach(x => { delete jour.raw[x.onglet][x.nom]; }); jour.rupt = L.map(x => x.nom); } }catch(e){ say('détecteur de rupture : ' + String(e.message).slice(0, 60)); }
  // 04/10 (n°10) : bulletin de notes de la Prévision (test honnête + vraies prévisions relevées par le robot)
  try{
    const pvDays = {}; Object.entries(H.days || {}).forEach(([d, x]) => { if(x && x.pv) pvDays[d] = { pv: x.pv }; });
    jour.bul = await page.evaluate(days => { try{ const B = pvBulletin(null, { days }); const o = {}; Object.entries(B).forEach(([id, x]) => { o[id] = { l: x.label, b: x.test.bear ? x.test.bear.note : null, u: x.test.bull ? x.test.bull.note : null, lb: x.live.bear && x.live.bear.note!=null ? x.live.bear.note : null, lu: x.live.bull && x.live.bull.note!=null ? x.live.bull.note : null }; }); return o; }catch(e){ return null; } }, pvDays);
  }catch(e){}
  jour.wl = wl;
  // 25/12 (demande du propriétaire) : contrôle automatique des chiffres (controle.mjs) : une fois par jour, et à chaque passage tant qu'une donnée est écartée
  try{ const C = await page.evaluate(() => { try{ return JSON.parse(localStorage.getItem('mt_controle') || 'null'); }catch(e){ return null; } }) || {}, attente = Object.keys(C.ecartes || {});
    if((!(Date.now() - (C.at || 0) < 20*3600000) || attente.length) && Date.now() - t0 < 330000){ const complet = !(Date.now() - (C.at || 0) < 20*3600000), t1 = Date.now();
      const lignes = () => page.evaluate(() => ctrlLignes()), lireFred = async id => await fredApiCsv(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${new Date(Date.now() - 900*86400000).toISOString().slice(0, 10)}`);
      const passer = async cles => { const L = await lignes(); return await Promise.race([controler(cles ? L.filter(x => cles.includes(x.k + '|' + x.name)) : L, lireFred), new Promise((_, ko) => setTimeout(() => ko(new Error('trop long')), 75000))]); };
      let R = await passer(complet ? null : attente), faux = R.filter(x => x.etat === 2);
      if(faux.some(x => !attente.includes(x.cle))){ await page.evaluate(() => { refreshAll(true); }); await page.waitForTimeout(3000); await page.waitForFunction(() => !refreshing, null, { timeout: 100000, polling: 2000 }).catch(() => {}); await page.evaluate(() => { try{ renderSimpleViews(true); }catch(e){} }); faux = (await passer(faux.map(x => x.cle))).filter(x => x.etat === 2); }
      const O = await page.evaluate(([R, F, c]) => ctrlEnregistrer(R, F, c), [R, faux, complet]);
      if(faux.length) jour = Object.assign(await relever(), { wl, bul: jour.bul, rupt: jour.rupt }); faux.forEach(x => { const [o, n] = x.cle.split('|'); if(jour.raw && jour.raw[o]) delete jour.raw[o][n]; });
      if(faux.length) jour.rupt = [...(jour.rupt || []), ...faux.map(x => x.cle.split('|')[1])];
      say(`contrôle des chiffres : ${O.ok} juste(s), ${O.legers} petit(s) écart(s), ${faux.length} écartée(s)${faux.length ? ' (' + faux.map(x => x.cle.split('|')[1]).join(', ') + ')' : ''}, ${O.nc} sans 2e source ; ${Math.round((Date.now() - t1)/1000)} s`); } }catch(e){ say('contrôle des chiffres : ' + String(e.message).slice(0, 80)); }
  // 17/10 : désaccords entre le prix et les indicateurs (prix sur 3 mois chargés à la demande)
  try{ jour.div = await page.evaluate(async () => { try{ await divCharger(); return divTous(); }catch(e){ return null; } }); }catch(e){}
  // 09/10 (n°12) : liens « Vérifier sur… » contrôlés une fois par semaine (4 à la fois, sans rafale)
  try{
    const L = await page.evaluate(() => { const o = {}; document.querySelectorAll('a[href^="http"]').forEach(a => { if(!/v[ée]rifier/i.test(a.textContent)) return; const c = a.closest('.card, .gauge-card, [class*=card]'); const k = c && c.querySelector('.k, h3, .title-row'); const n = ((k && k.textContent) || a.textContent).replace(/\s+/g,' ').trim().slice(0, 60); if(!o[a.href]) o[a.href] = n; }); return Object.entries(o).map(([u, n]) => ({ u, n: n.split('·')[0].trim() })); });
    // une fois par semaine, ou tout de suite si un lien signalé cassé a été corrigé entre-temps
    if(!H.liens || Date.now() - H.liens.at > 6.5*86400000 || (H.liens.pb || []).some(x => x.c === 'casse' && !L.some(y => y.u === x.u))){
      const pb = []; let i = 0;
      const one = async ({ u, n }) => { try{ const r = await fetch(u, { headers: { 'user-agent': UA, 'accept': 'text/html,*/*', 'accept-language': 'fr-FR,fr;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
          if(r.status >= 400) pb.push({ n, u, c: [401, 403, 429, 999].includes(r.status) || (r.status === 503 && /cloudflare/i.test(r.headers.get('server')||'')) ? 'bloque' : 'casse', h: 'HTTP ' + r.status });
          try{ await r.body?.cancel(); }catch(e){}
        }catch(e){ const m = String(e && (e.cause && e.cause.code || e.name) || e); pb.push({ n, u, c: /ENOTFOUND|EAI_AGAIN|CERT|ECONNREFUSED/.test(m) ? 'casse' : 'injoignable', h: m.slice(0, 30) }); } };
      await Promise.all([0, 1, 2, 3].map(async () => { while(i < L.length){ const x = L[i++]; await one(x); await new Promise(r => setTimeout(r, 400)); } }));
      const avant = new Set(((H.liens && H.liens.pb) || []).filter(x => x.c === 'casse').map(x => x.u));
      jour.liensNouv = pb.filter(x => x.c === 'casse' && !avant.has(x.u)).map(x => x.n);
      H.liens = { at: Date.now(), n: L.length, pb };
      say(`liens de vérification : ${L.length} contrôlés, ${pb.filter(x => x.c==='casse').length} cassés, ${pb.filter(x => x.c!=='casse').length} refusent les robots ou ne répondent pas`);
    }
  }catch(e){ say('contrôle des liens impossible'); }
  jour.integrite = integrite; jour.avis = avis;
  // 22/12 : date de la dernière publication de l'appli (la mise à jour mensuelle en fait au moins une par mois) et note de la France
  { const m = html.match(/\(\/\*__PUBLIE_LE__\*\/(\d+)\)/); jour.publieLe = m ? +m[1] : null; } try{ jour.notesFr = await page.evaluate(() => { try{ autonomieAppliquer(); }catch(e){} return Object.entries(NOTE_FR).map(([a, x]) => `${a} : ${x.note}, perspective ${x.persp}`); }); }catch(e){}
  // 11/11 (soir) : appareils qui synchronisent ton Carnet (un relevé par appareil dans le coffre) : notification si un nouveau apparaît
  try{ jour.appareils = Object.entries(perso).filter(([k, v]) => /^mt_appareil_[a-z0-9]{8,}$/.test(k) && v && v !== 'null').map(([k, v]) => { const x = JSON.parse(v); return { id: k.slice(12), nom: String(x.nom || 'appareil').slice(0, 60), premier: x.premier || null }; }); }catch(e){}
  // 24/10 : sources de secours (Stooq, Tiingo, relais) testées chaque semaine, chaque jour si l'une était en échec
  try{ const S = await page.evaluate(async () => { try{ if(!secoursDu()) return { fait: false, R: secoursResume() }; await Promise.race([secoursTester(), new Promise(r => setTimeout(r, 90000))]); return { fait: true, R: secoursResume() }; }catch(e){ return null; } });
    if(S && S.R){ jour.secours = S.R.alerte; if(S.fait) say(`sources de secours : ${S.R.ok}/${S.R.n} répondent`); } }catch(e){}
  // 21/11 : section « Offres eBay » (API officielle d'eBay) : recherche sur tout eBay toutes les 6 h, meilleures offres relues à chaque passage,
  // liens collés dans l'appli lus ; jamais un nom de vendeur ou de pièce dans ce journal (public)
  try{ if(ebayActif()){ const t0e = Date.now(), conf = await page.evaluate(() => { try{ return ebayConfRobot(); }catch(e){ return null; } });
      if(conf){ const avantE = await page.evaluate(() => { try{ return JSON.parse(localStorage.getItem('mt_pieces_ebay') || 'null'); }catch(e){ return null; } }) || {};
        conf.force = +perso.mt_pieces_forcer > (avantE.brutAt || 0); // bouton « Relever les prix maintenant » / « Chercher maintenant »
        conf.quota = await ebayQuotaRestant(); // demandes restantes aujourd'hui (outil officiel d'eBay)
        const RE = await ebayMarche(conf, avantE); RE.appels = ebayAppels(); /* toutes les demandes de ce passage (boutiques suivies comprises) */ if(conf.quota) RE.etat.quota = conf.quota; if(ebayQuotaAtteint()) RE.etat.note = 'quota du jour atteint : reprise demain'; const n = await page.evaluate(R => { try{ return ebayEnregistrer(R); }catch(e){ return 'erreur ' + String(e.message).slice(0, 60); } }, RE);
        say(`offres eBay : ${RE.brut ? RE.brut.length + ' annonce(s) lue(s) (' + RE.finies + '/' + RE.taches + ' recherches), ' : ''}${RE.nouveaux ? RE.nouveaux.length + ' annonce(s) récente(s) (' + RE.balaye + ' recherches), ' : ''}${Object.keys(RE.verif || {}).length} relue(s), ${RE.appels} demande(s) en ${Math.round((Date.now() - t0e)/1000)} s${RE.etat.ok ? '' : ' — ' + RE.etat.msg}${typeof n === 'string' ? ' — ' + n : ''}`); } }
    else await page.evaluate(() => { try{ ebayEnregistrer({ etat: { at: Date.now(), ok: false, msg: 'clé absente' }, appels: 0 }); }catch(e){} }); }catch(e){ say('offres eBay : ' + String(e.message || e).slice(0, 80)); }
  // 22/11 (soir) : baisses de prix des annonces suivies (boutiques eBay de « Mes sites », offres sûres des pièces suivies) : notification
  try{ jour.baisses = await page.evaluate(() => { try{ return ebayBaisses(true); }catch(e){ return null; } }); if(jour.baisses && jour.baisses.length) say(`baisses de prix : ${jour.baisses.length} annonce(s)`); }catch(e){}
  try{ jour.ebayCle = await page.evaluate(() => { try{ const e = ebayDonnees().etat; return e ? { ko: !e.ok && e.msg !== 'clé absente', msg: e.msg } : null; }catch(x){ return null; } }); }catch(e){}
  // 24/11 : taux officiel de la taxe sur les métaux précieux changé (relu par le robot sur la page des douanes) : notification
  try{ jour.fdic = await page.evaluate(() => { try{ const F = (JSON.parse(localStorage.getItem('mt_or_plus') || 'null') || {}).fdic; return F && F.ans ? { alerte: F.alerte || null } : null; }catch(e){ return null; } }); }catch(e){}
  try{ jour.taxes = await page.evaluate(() => { try{ const T = (JSON.parse(localStorage.getItem('mt_or_plus') || 'null') || {}).taxes; return T && T.change ? { taxe: T.taxe, crds: T.crds, avant: T.change.avant, at: T.change.at } : null; }catch(e){ return null; } }); }catch(e){}
  // 22/11 : cadres « creux du marché » de l'accueil (21k) : état envoyé aux alertes (notification quand un cadre s'allume)
  try{ jour.creux = await page.evaluate(async () => { try{ creuxCharger(); for(let i = 0; i < 60 && !(window.__creux && window.__creux.at); i++) await new Promise(r => setTimeout(r, 500));
    const B = creuxBourse(), O = creuxOr(); return { bourse: !!(B && B.alerte), nb: B ? B.n : 0, or: !!(O && O.alerte), nbOr: O ? O.n : null }; }catch(e){ return null; } });
    if(jour.creux) say(`creux du marché : Bourse ${jour.creux.nb}/5, or ${jour.creux.nbOr == null ? '?' : jour.creux.nbOr}/4`); }catch(e){}
  // 17/10 : pièces dont la prime est anormalement basse (d'après l'historique des relevés précédents) ; 21/11 : + bonnes affaires sur eBay
  try{ jour.affaires = await page.evaluate(() => { let A = []; try{ A = piecesAffaires() || []; }catch(e){} try{ A = A.concat(ebayAffaires() || []); }catch(e){} return A; }); }catch(e){}
  try{ jour.cibles = await page.evaluate(() => { try{ return piecesCiblesAtteintes(); }catch(e){ return null; } }); }catch(e){} // 23/10 : tes prix cibles par pièce
  try{ const t0 = Date.now(); jour.zonesOr = await page.evaluate(async () => { try{ return await zoAlertes(); }catch(e){ return null; } }); say(`zones d'or : ${jour.zonesOr ? jour.zonesOr.length + ' placement(s) dans une zone mensuelle' : 'calcul impossible'} (${Math.round((Date.now() - t0)/1000)} s)`); }catch(e){} // 19/11 : zones d'or mensuelles
  // 05/12 : saison de Charles Gave de chaque zone (notification quand une zone change de saison)
  try{ jour.gave = await page.evaluate(async () => { try{ return await Promise.race([gsAlertes(), new Promise(ok => setTimeout(() => ok(null), 90000))]); }catch(e){ return null; } });
    say(`saisons de Gave : ${jour.gave ? jour.gave.map(x => x.id + ' ' + x.s).join(', ') : 'calcul impossible'}`); }catch(e){}
  // 20/10 : analyse pro : feu de tendance des lignes suivies, tes lignes tracées franchies, retour dans un bloc d'ordres
  try{ jour.pro = await page.evaluate(async () => { try{ return await proAlertesRobot(); }catch(e){ return null; } }); }catch(e){}
  // 24/10 : scanner de marchés et rotation (une fois par jour, une soixantaine de marchés publics, rien de personnel)
  if(Date.now() - t0 < 200000) try{ const r = await page.evaluate(async () => { try{ return await Promise.race([scanLancer(), new Promise(ok => setTimeout(() => ok({ err: 'trop long, repris au prochain passage' }), 180000))]); }catch(e){ return { err: e.message }; } }); if(r && !r.deja) say(`scanner de marchés : ${r.err ? r.err : `${r.ok} marchés lus, ${r.ko} manquants`}`); }catch(e){}
  enregistrer(H, jour);
  await releves.catch(() => {}); jour.duree = { tot: Math.round((Date.now() - t0)/1000), act: dureeAct, pv: dureePv - dureeAct }; // 24/10 : relevés finis, la durée compte tout le passage
  const al = alertes(H, jour, subs);
  say(`relevé du jour enregistré (${Object.keys(H.days).length} jours) ; alertes : ${Object.entries(al.counts).map(([k, n]) => k + ' ' + n).join(', ')}`);
  // 16/10 : les notifications partent à la fin, une fois l'état enregistré (plus de doublons si le passage échoue avant)
  const aEnvoyer = al.out.length && !process.env.DIAG ? al.out : [];
  // 26/12 : les 15 dernières notifications sont gardées (historique chiffré) pour la donnée « Dernières alertes » du widget
  { const vus = new Set((H.avis || []).slice(-15).map(x => x.t + x.b)); for(const o of aEnvoyer){ if(/^carnet-(essai|bienvenue|matin|hebdo|mois)$/.test(o.tag) || vus.has(o.title + o.body)) continue; vus.add(o.title + o.body); (H.avis = H.avis || []).push({ at: Date.now(), t: o.title, b: String(o.body).slice(0, 300) }); } if(H.avis) H.avis = H.avis.slice(-15); }
  await page.evaluate(() => { try{ snapshotHistory(); }catch(e){} });
  await idle(6000, 30000);
  await page.waitForTimeout(3000); // écritures différées (fraîcheur, historiques)

  // diagnostic détaillé : UNIQUEMENT dans le dépôt privé (variable DIAG), jamais dans le dépôt public
  if(process.env.DIAG){
    const d = await page.evaluate(() => {
      const dots = [...document.querySelectorAll('.fresh-dot')];
      const name = el => { const c = el.closest('.card, .gauge-card, [class*=card]'); const k = c && c.querySelector('.k, h3, .title-row'); return ((k && k.textContent) || el.id).replace(/\s+/g,' ').trim().slice(0, 60); };
      const bad = dots.filter(e => e.classList.contains('fail')).map(e => name(e) + ' → ' + (e.title||'').replace(/^.*?\)\s*:?\s*/, '').slice(0, 90));
      const pend = dots.filter(e => e.classList.contains('pending')).map(name);
      return { ok: dots.filter(e => e.classList.contains('ok')).length, bad, pend, etf: (document.getElementById('etfflow-value')?.textContent||'') + ' | ' + (document.getElementById('etfflow-detail')?.textContent||'') };
    });
    const esc = t => String(t).replace(/%/g,'%25').replace(/\r/g,'').replace(/\n/g,'%0A');
    console.log('::notice title=Bilan::' + esc(`${d.ok} indicateurs à jour, ${d.bad.length} en échec, ${d.pend.length} en attente\nFlux ETF : ${d.etf}`));
    console.log('::notice title=Echecs::' + esc(d.bad.join('\n') || 'aucun'));
    console.log('::notice title=En attente::' + esc(d.pend.join('\n') || 'aucun'));
    const soso = await page.evaluate(async () => {
      const k = (localStorage.getItem('mt_sosovalue_key')||'').trim(); if(!k) return 'pas de clé SoSoValue';
      try{ const r = await fetch('https://openapi.sosovalue.com/openapi/v1/etfs/summary-history?symbol=BTC&country_code=US', { headers:{ 'x-soso-api-key': k } }); const t = await r.text(); return r.status + ' ' + t.slice(0, 600); }catch(e){ return 'erreur ' + e.message; }
    });
    console.log('::notice title=SoSoValue::' + esc(soso));
    const pv = await page.evaluate(() => { const P = window.__pv; if(!P || !P.res) return 'non calculée'; return (P.err && P.err.length ? 'manquant : ' + P.err.join(', ') + '\n' : '') + Object.values(P.res).filter(R => R && (R.bear || R.missing)).map(R => R.missing ? R.label + ' : indisponible ' + (R.why||'') : `${R.label} : baisse ${Math.round(R.bear.now.p*100)} % (fiab. ${Math.round((R.bear.st.auc||0)*100)}) · hausse ${Math.round(R.bull.now.p*100)} % (fiab. ${Math.round((R.bull.st.auc||0)*100)}) · ${R.phase ? R.phase.t : ''}`).join('\n'); });
    console.log('::notice title=Prevision::' + esc(pv));
    const fed = await page.evaluate(() => JSON.stringify(window.__fedOutlook || window.__fedProbs || null));
    console.log('::notice title=Fed::' + esc(fed));
    const bp = await page.evaluate(() => { const b = window.__pv && window.__pv.res && window.__pv.res.bonprix; return b ? JSON.stringify({ now: b.now && Math.round(b.now.s), zones: b.zones.map(z => z.k+' '+z.n+' '+Math.round(z.g*10)/10), alerte: Math.round((b.alert.g||0)*10)/10 }) : 'absent'; });
    console.log('::notice title=BonPrix::' + esc(bp));
    const noms = await page.evaluate(() => ['traditional','crypto','metals','france','cross'].map(k => { try{ const M = svModel(k); return k + ' : ' + M.fams.map(f => '[' + f.name + '] ' + f.rows.map(r => r.name).join(' | ')).join(' ; '); }catch(e){ return k + ' : ' + e.message; } }).join('\n'));
    console.log('::notice title=Indicateurs::' + esc(noms));
    const repl = await page.evaluate(async () => { const out = []; for(const id of ['TWEXBMTH','DEXUSEU']){ try{ out.push(id + ' → ' + JSON.stringify(await fredFindReplacement(id, true))); }catch(e){ out.push(id + ' : ' + e.message); } } return out.join('\n'); });
    console.log('::notice title=Remplacements FRED::' + esc(repl));
    const bul = (jour && jour.bul) ? Object.values(jour.bul).map(x => `${x.l} ${x.b}/${x.u}`).join(' · ') : 'absent';
    console.log('::notice title=Direct::' + esc(`lectures directes sans intermédiaire : ${direct.ok}, repli : ${direct.repli}\nBulletin : ${bul}`));
  }
  // 16/10 : séries anormalement anciennes → recherche automatique d'une remplaçante (au plus 1 fois/semaine par série ;
  // le résultat, gardé dans mt_fred_repl, est repris par la page) — ici les sites répondent sans passerelle
  // 24/10 : + veille active : fiches FRED relues (toutes les 3 h par série) ; une série retirée ou plus mise à jour par la Fed
  // est recherchée tout de suite, sans attendre le seuil de retard
  etape = {}; const dVeille = Date.now();
  try{ const R = await page.evaluate(async () => { let n = 0, v = null; try{ v = await fredVeille(); }catch(e){} try{ getStaleDataList(); for(const p of Object.values(window.__fredReplBusy || {})){ try{ if(await Promise.race([p, new Promise(r => setTimeout(r, 60000))])) n++; }catch(e){} } }catch(e){} return { n, lus: v ? v.lus : 0, sus: v ? v.suspectes : [], rat: window.__fredRattrapageBilan || null, src: window.__srcVeilleBilan || null }; });
    if(R.sus.length) say(`veille FRED : ${R.lus} fiche(s) relue(s), série(s) retirée(s) ou plus mise(s) à jour par la Fed : ${R.sus.join(', ')}`);
    if(R.src && (R.src.lues || R.src.ko.length)) say(`veille BCE / INSEE / Bundesbank : ${R.src.lues} série(s) relue(s)${R.src.arretees.length ? `, arrêtée(s) : ${R.src.arretees.join(', ')}` : ''}${R.src.trouvees.length ? `, remplacée(s) : ${R.src.trouvees.join(', ')}` : ''}${R.src.ko.length ? `, sans réponse : ${R.src.ko.join(', ')}` : ''}`);
    if(R.rat && (R.rat.relues.length || R.rat.restent.length)) say(`séries de la Fed plus vieilles que la dernière publication : ${R.rat.relues.length} remise(s) à jour (${R.rat.relues.join(', ')})${R.rat.restent.length ? `, encore en attente : ${R.rat.restent.join(', ')}` : ''}`);
    if(R.n) say(`${R.n} série(s) retirée(s) remplacée(s) automatiquement`); }catch(e){}
  say(`veille de la Fed et courbes préparées en ${Math.round((Date.now() - dVeille)/1000)} s, ${etapeBilan()}`);
  // 25/12 : courbes du widget qui manquent, un peu à chaque passage (45 s au plus)
  if(Date.now() - t0 < 420000) try{ const r = await page.evaluate(async J => { if(!window.__gmsHist) window.__gmsHist = { days: J }; return typeof wgCourbes === 'function' ? await Promise.race([wgCourbes(), new Promise(ok => setTimeout(() => ok(null), 70000))]) : null; }, Object.fromEntries(Object.entries(H.days || {}).filter(([, x]) => x && x.raw).map(([d, x]) => [d, { raw: x.raw }]))); if(r) say(`courbes du widget : ${r.faits} préparée(s), ${r.total} en tout, ${r.restent} au prochain passage${r.ko.length ? `, sans courbe : ${r.ko.length}` : ''}`); }catch(e){ say('courbes du widget : ' + String(e.message).slice(0, 80)); }
  await releves; // 24/10 : relevés lancés en parallèle plus haut (pièces, or, dirigeants, données en plus)
  // 3) on récupère l'état (filtré) et on le chiffre
  // 04/12 : relu en plusieurs fois (paquets de 300 entrées) pour ne jamais faire un seul énorme bloc ; les copies brutes des réponses
  // des sites (mt_netcache_) ne sont gardées que 4 jours (12 pour le reste) : elles servent seulement à éviter de redemander tout de suite
  // 22/12 : registre des dates (dernière date de chaque donnée) enregistré exprès avant la photo finale : il restait vieux de plusieurs jours
  try{ const r = await page.evaluate(() => { const lire = () => { try{ return JSON.parse(localStorage.getItem('mt_data_freshness') || '{}'); }catch(e){ return {}; } }, F = window.__dataFreshness || {}, A = lire(), diff = Object.keys(F).filter(k => !A[k] || A[k].last !== F[k].last).length; let err = ''; try{ localStorage.setItem('mt_data_freshness', JSON.stringify(F)); }catch(e){ err = e.name; if(typeof safeSetItem === 'function' && safeSetItem('mt_data_freshness', JSON.stringify(F))) err += ' (réglé)'; } let n = 0; for(let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } return { t: Object.keys(F).length, diff, err, n }; });
    say(`registre des dates : ${r.t} données, ${r.diff} pas encore enregistrée(s)${r.err ? ', erreur ' + r.err : ''} · petit stockage ${(r.n / 1e6).toFixed(1)} sur 5,2 millions de caractères`); }catch(e){ say('registre des dates : ' + String(e.message).slice(0, 80)); }
  const st = { ls: await page.evaluate(reSrc => { const re = new RegExp(reSrc), ls = {}; for(let i=0;i<localStorage.length;i++){ const k = localStorage.key(i); if(re.test(k)) ls[k] = localStorage.getItem(k); } return ls; }, KEEP_LS.source), idb: {} };
  await page.evaluate(() => { window.__robotDb = () => new Promise(res => { const rq = indexedDB.open('mt_cache_db', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('cache'); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); }); });
  const cles = await page.evaluate(async () => { const db = await window.__robotDb(); if(!db) return []; return await new Promise(res => { const r = db.transaction('cache', 'readonly').objectStore('cache').getAllKeys(); r.onsuccess = () => { db.close(); res(r.result.map(String)); }; r.onerror = () => { db.close(); res([]); }; }); });
  for(let i = 0; i < cles.length; i += 300){
    Object.assign(st.idb, await page.evaluate(async K => { const db = await window.__robotDb(); if(!db) return {}; const st = db.transaction('cache', 'readonly').objectStore('cache'), out = {}, lim = Date.now() - 12*86400000, limNet = Date.now() - 4*86400000;
      await Promise.all(K.map(k => new Promise(res => { const r = st.get(k); r.onsuccess = () => { const v = r.result, net = k.startsWith('mt_netcache_');
        if(v && !(v.ts && v.ts < (net ? limNet : lim)) && !(net && typeof v.text === 'string' && v.text.length > 40000)) out[k] = v; /* pages brutes volumineuses : déjà lues, inutile de les envoyer au téléphone */ res(); }; r.onerror = () => res(); })));
      db.close(); return out; }, cles.slice(i, i + 300))); }
  const snap = { v: 1, at: Date.now(), ls: st.ls, idb: st.idb, vapid: vapid.publicKey };
  mkdirSync('out', { recursive: true });
  { const txt = JSON.stringify(snap), enc = await chiffre(key, txt); writeFileSync('out/data.enc', enc);
    // 04/12 : taille du paquet notée à chaque passage (87 Mo ouvert le 02/12 avait fait planter le navigateur du robot) ; alerte dans le journal au-delà de 60 Mo
    const mo = txt.length / 1048576; say(`paquet de données : ${mo.toFixed(1)} Mo ouvert, ${(enc.length / 1048576).toFixed(1)} Mo à télécharger (${Object.keys(snap.idb || {}).length} données en cache)`);
    if(mo > 60) console.log('::warning::paquet de données très gros : ' + mo.toFixed(0) + ' Mo'); }
  // 17/10 : les notifications sont seulement PRÉPARÉES ici (fichier chiffré envoi.enc, hors du site) ; elles partent
  // dans l'étape suivante du workflow (envoyer.mjs), une fois l'état réellement enregistré sur la branche site.
  if(aEnvoyer.length){ writeFileSync('envoi.enc', await chiffre(key, JSON.stringify(aEnvoyer))); say(`notifications préparées : ${aEnvoyer.length}`); }
  writeFileSync('out/historique.enc', await chiffre(key, JSON.stringify(H)));
  // 25/12 : widget du téléphone (application Android) : toutes les données affichées, préparées par l'appli (wgListe), chiffrées avec le même mot de passe. Le journal ne donne qu'un nombre.
  try{ const W = await page.evaluate(avis => { if(typeof wgListe !== 'function') return null; if(window.__gmsHist) window.__gmsHist.avis = avis; return typeof wgCompleter === 'function' ? wgCompleter(wgListe()) : wgListe(); }, H.avis || []); if(W && W.L.length){ writeFileSync('out/widget.enc', await chiffre(key, JSON.stringify({ v: 1, at: snap.at, ...W, rate: undefined, bloque: undefined }))); say(`widget du téléphone : ${W.L.length} données préparées, ${W.L.filter(x => x.h || x.B || x.b || x.l != null).length} avec graphique${W.rate.length ? ', rubriques en erreur : ' + W.rate.join(' ; ') : ''}${W.bloque && W.bloque.length ? `, ${W.bloque.length} bloquée(s) à l'entrée (${[...new Set(W.bloque)].slice(0, 6).join(' ; ')})` : ''}`); } else if(existsSync('site/widget.enc')) copyFileSync('site/widget.enc', 'out/widget.enc'); }catch(e){ say('widget du téléphone : ' + String(e.message).slice(0, 80)); }
  // 17/10 : accès invité (second mot de passe choisi dans Réglages). Fichiers chiffrés avec le mot de passe invité, en lecture
  // seule, sans tes clés d'accès aux sites, avec seulement ce que tu as choisi de montrer. Accès coupé = fichiers non écrits.
  try{
    const I = perso.mt_invite ? JSON.parse(perso.mt_invite) : null;
    if(I && I.actif && typeof I.pw === 'string' && I.pw.length >= 8){
      const sansCles = html.replace(/\(\/\*__CLES_API__\*\/\{[^)]*\}\)/, '(/*__CLES_API__*/{})');
      if(sansCles === html && !html.includes('(/*__CLES_API__*/{})')){ say('accès invité : en attente de la prochaine publication de l\'appli'); }
      else {
        const kg = await cle(I.pw, JSON.parse(readFileSync('sel.json', 'utf8'))), voir = Object.assign({ metaux:false, plan:false, suivi:false }, I.voir || {});
        const montre = k => /^mt_(temp_exclus|temp_util|ind_hidden)$/.test(k) || (voir.metaux && /^mt_(metals_(or|argent|cuivre)|metal_objectif_|metals_value_history|pieces_choix|pieces_cibles|pieces_perso)/.test(k))
          || (voir.plan && /^mt_(dca_plan|fonds_euros|trad_rule)$/.test(k)) || (voir.suivi && /^mt_(watchlist|pro_dessins)$/.test(k));
        const persoG = Object.fromEntries(Object.entries(perso).filter(([k]) => montre(k)));
        const HG = { v: 1, days: {}, bul: H.bul, bulHist: H.bulHist, sante: H.sante, liens: H.liens, ...(voir.plan ? { dca: H.dca, dcaLast: H.dcaLast, matin: H.matin } : {}), ...(voir.suivi ? { wlv: H.wlv } : {}) };
        Object.entries(H.days || {}).forEach(([d, x]) => { if(!x) return; const { mv, wl, ...reste } = x; HG.days[d] = { ...reste, ...(voir.metaux && mv ? { mv } : {}), ...(voir.suivi && wl ? { wl } : {}) }; /* 01/01 : ni tes pièces, ni ta liste de suivi, si tu ne les partages pas */ });
        writeFileSync('out/invite-app.enc', await chiffre(kg, sansCles));
        // liste de suivi non partagée : rien qui la révèle (analyses mt_wl_…, données en cache portant un de ses codes)
        let codes = []; try{ codes = JSON.parse(perso.mt_watchlist || '[]').map(x => x && x.s).filter(s => s && s.length >= 3); }catch(e){}
        const WG = /^mt_wg_(courbes|jours)$/, cacher = k => /^mt_immo_/.test(k) || (!voir.metaux && /^mt_(pieces_|metal)/.test(k)) || ((!voir.metaux || !voir.suivi) && WG.test(k)) || (!voir.suivi && (/^mt_wl_/.test(k) || codes.some(s => k.includes(s))));
        const cache = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !cacher(k))); // 11/11 : ta commune (immobilier) n'est jamais montrée à l'invité ; 01/01 : ni les pièces que tu suis, ni les valeurs du widget, si tu ne les partages pas
        writeFileSync('out/invite-data.enc', await chiffre(kg, JSON.stringify({ v: 1, at: snap.at, ls: cache(snap.ls), idb: cache(snap.idb), perso: persoG, invite: voir })));
        writeFileSync('out/invite-hist.enc', await chiffre(kg, JSON.stringify(HG)));
        say('accès invité : fichiers préparés');
      }
    }
  }catch(e){ say('accès invité : préparation impossible'); }
  copyFileSync('app.enc', 'out/app.enc'); if(existsSync('widget-apk.enc')) copyFileSync('widget-apk.enc', 'out/widget-apk.enc'); copyFileSync('index.html', 'out/index.html'); copyFileSync('sel.json', 'out/sel.json');
  if(existsSync('static')) for(const f of readdirSync('static')) copyFileSync('static/'+f, 'out/'+f); // icônes, manifeste, service worker
  writeFileSync('out/.nojekyll', '');
  say(`état enregistré : ${Object.keys(st.ls).length} historiques, ${Object.keys(st.idb).length} données en cache`);
}catch(e){
  say('échec : ' + String(e && e.message || e).split('\n')[0].slice(0, 160));
  code = 1;
}finally{
  await browser.close().catch(() => {}); srv.close();
}
process.exit(code);
