// 17/10 : données relevées par le robot (côté serveur) parce que les navigateurs ne peuvent pas les lire directement :
// - or des banques centrales : stocks déclarés au FMI, pays par pays, chaque mois (achats nets en tonnes) ;
// - or des ETF : stock d'or du plus grand fonds (SPDR GLD), chaque jour depuis 2004 ;
// - achats et ventes des dirigeants d'entreprises américaines (déclarations officielles, via openinsider.com).
import { inflateRawSync, inflateSync } from 'node:zlib';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';
const OZ_T = 32150.7466; // onces dans une tonne
// 22/12 : séries INSEE marquées « Série arrêtée » par l'INSEE lui-même (titre officiel), notées à chaque lecture : { code: vrai / faux }
export const inseeArretees = {};
const inseeNoter = t => { for(const m of String(t).matchAll(/<Series [^>]*>/g)){ const id = (m[0].match(/IDBANK="(\d+)"/) || [])[1]; if(id) inseeArretees[id] = /TITLE_FR="[^"]*Série arrêtée/i.test(m[0]); } return t; };
// 22/12 : séries remplacées automatiquement par l'appli (13c, `mt_fred_repl_autres`) : toute lecture INSEE / BCE d'une série remplacée renvoie
// l'ancienne série PROLONGÉE par la remplaçante (mise à la même échelle si c'est un indice changé de base), dans le même format.
let remplacees = {};
export function appliquerRemplacements(M){ remplacees = {}; Object.values(M || {}).forEach(r => { if(r && r.code && r.to && r.to !== r.code) remplacees[r.code] = { to: r.to, a: r.a != null ? r.a : 1 }; }); return Object.keys(remplacees).length; }
export function prolongerSerie(ancien, nouveau, a = 1){ const ech = v => a === 1 ? String(v) : String(+(+v * a).toFixed(6));
  if(/<Obs /.test(nouveau)){ const P = t => [...String(t || '').matchAll(/<Obs [^>]*TIME_PERIOD="([^"]+)"[^>]*OBS_VALUE="(-?[\d.]+)"/g)].map(m => [m[1], m[2]]), N = P(nouveau), A = P(ancien);
    const der = A.map(x => x[0]).sort().pop() || '', X = N.filter(x => x[0] > der).map(([d, v]) => `<Obs TIME_PERIOD="${d}" OBS_VALUE="${ech(v)}"/>`).join('\n');
    return A.length ? ancien.replace(/<Series [^>]*>/, m => m + '\n' + X) : `<Series IDBANK="remplacante">\n${X}\n</Series>`; }
  const L = t => String(t || '').trim().split(/\r?\n/).map(l => l.split(',')), N = L(nouveau), hN = N[0], tN = hN.indexOf('TIME_PERIOD'), vN = hN.indexOf('OBS_VALUE'); if(tN < 0 || vN < 0) return ancien || nouveau;
  const A = ancien ? L(ancien) : [hN], hA = A[0], tA = hA.indexOf('TIME_PERIOD'), vA = hA.indexOf('OBS_VALUE'), der = A.slice(1).map(c => c[tA]).sort().pop() || '';
  N.slice(1).filter(c => c[tN] > der && c[vN] !== '' && isFinite(+c[vN])).forEach(c => { const o = hA.map(() => ''); o[tA] = c[tN]; o[vA] = ech(c[vN]); A.push(o); }); return A.map(c => c.join(',')).join('\n'); }
const lire = async (url, binaire) => {
  const code = !binaire && (/SERIES_BDM\/(\d+)/.exec(url) || /ecb\.europa\.eu\/service\/data\/([^?]+)/.exec(url) || [])[1], R = code && remplacees[code];
  if(!R) return lireBrut(url, binaire);
  const N = await lireBrut(url.replace(code, R.to)); let A = ''; try{ A = await lireBrut(url); }catch(e){ /* ancienne série supprimée : la remplaçante seule */ } return prolongerSerie(A, N, R.a); };
// 22/12 : sources officielles ouvertes aux programmes : le robot se présente comme un programme, pas comme un navigateur
const UA_FRANC = 'Mozilla/5.0 (compatible; tableau-personnel/1.0)', OUVERTS = /^https:\/\/(api\.imf\.org|sdmx\.oecd\.org|ir\.eia\.gov|raw\.githubusercontent\.com|ec\.europa\.eu\/eurostat|stats\.bis\.org|www\.financialresearch\.gov|www\.philadelphiafed\.org|(www|thedocs)\.worldbank\.org|webstat\.banque-france\.fr|registers\.esma\.europa\.eu|ticdata\.treasury\.gov|www\.perthmint\.com|www\.blackrock\.com|cdn\.cboe\.com|api\.riksbank\.se|a2a\.bancaditalia\.it|tradingeconomics\.com)\//;
const lireBrut = async (url, binaire) => { const r = await fetch(url, { headers: { 'user-agent': OUVERTS.test(url) ? UA_FRANC : UA, ...(/sdmx\.oecd\.org/.test(url) ? { 'accept-language': 'fr' } : {}) }, redirect: 'follow', signal: AbortSignal.timeout(90000) }); if(!r.ok) throw new Error(url.split('/')[2] + ' ' + r.status); return binaire ? Buffer.from(await r.arrayBuffer()) : (/bdm\.insee\.fr/.test(url) ? inseeNoter(await r.text()) : r.text()); };
const moisPlus = (k, n) => { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };

// ---- 22/12 (demande du propriétaire : tout doit marcher sans Claude) : livrets d'épargne et note de la France, relevés par le robot ----
// Collecte mensuelle et taux du Livret A + LDDS et du LEP : données ouvertes officielles de la Caisse des Dépôts (aussi référencées sur data.gouv.fr),
// publiées chaque trimestre. { m: { '2026-06': [collecte Livret A + LDDS, collecte LEP, taux Livret A, taux LEP] } }
export function livretsLire(j){ const m = {}, a2 = v => Math.round(v*100)/100; for(const x of (j && j.results) || []){ if(!/^\d{4}-\d{2}$/.test(x.date) || !isFinite(x.flux_la_ldds) || x.flux_la_ldds == null || x.flux_lep == null) continue;
    const t = v => v > 0 && v < 20 ? Math.round(v*100)/100 : null; if(Math.abs(x.flux_la_ldds) > 60 || Math.abs(x.flux_lep) > 40) continue; m[x.date] = [a2(x.flux_la_ldds), a2(x.flux_lep), t(x.tla_tldds_percent), t(x.tlep_percent)]; }
  if(Object.keys(m).length < 12) throw new Error('fichier des livrets inattendu'); return m; }
// 22/12 (2e recherche) : communiqué mensuel officiel de la Caisse des Dépôts (vers le 24 du mois) : collecte ET encours, avec deux à quatre mois d'avance sur le fichier
const MOIS_FR = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const sansAccent = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function communiquesLire(html){ const o = {}; for(const m of String(html).matchAll(/href="([^"]*\/presse\/epargne-reglementee-collecte-mensuelle-en-([a-z]+)-(20\d\d)[^"]*)"/g)){ const i = MOIS_FR.indexOf(m[2]); if(i >= 0) o[`${m[3]}-${String(i + 1).padStart(2, '0')}`] = new URL(m[1], 'https://www.caissedesdepots.fr').href; } return o; }
export function communiqueLire(html, mois){ const t = sansAccent(texteNet(String(html).replace(/&#0?39;|&rsquo;|’/g, "'"))), nom = `${MOIS_FR[+mois.slice(5) - 1]} ${mois.slice(0, 4)}`, nb = x => +x.replace(/\s/g, '').replace(',', '.').replace(/[−–]/, '-');
  const C = [...t.matchAll(/au titre du mois d(?:e |')([a-z]+ \d{4}) est (negative|positive|nulle)(?: avec)? ([+−–-]? ?\d+(?:,\d+)?) milliards?/g)], E = [...t.matchAll(/encours total sur (?:les deux produits|le produit) atteint (\d+(?:,\d+)?) milliards? d'euros a fin ([a-z]+ \d{4})/g)];
  if(C.length !== 2 || E.length !== 2 || [C[0][1], C[1][1], E[0][2], E[1][2]].some(x => x !== nom)) return null;
  const signe = c => { const v = Math.abs(nb(c[3])); return c[2] === 'negative' ? -v : v; }, r = [signe(C[0]), signe(C[1]), nb(E[0][1]), nb(E[1][1])];
  return Math.abs(r[0]) < 60 && Math.abs(r[1]) < 40 && r[2] > 300 && r[2] < 2000 && r[3] > 20 && r[3] < 400 ? r : null; }
export async function releveLivrets(prev){ const comm = { ...((prev && prev.comm) || {}) }, base = 'https://www.caissedesdepots.fr/presse/communiques-de-presse'; let m = null, err = '';
  try{ m = livretsLire(JSON.parse(await lire('https://opendata.caissedesdepots.fr/api/explore/v2.1/catalog/datasets/flux-et-taux-la-ldds-lep/records?order_by=date%20desc&limit=100'))); }catch(e){ err = e.message; }
  try{ if(await robotsPermis(base)) for(let p = 0, vus = 0; p < 9 && vus < 6; p++){ const L = communiquesLire(await lire(base + (p ? '?page=' + p : ''))), ks = Object.keys(L); for(const k of ks){ vus++; if(!comm[k]){ const r = communiqueLire(await lire(L[k]), k); if(r) comm[k] = r; } } if(ks.length && ks.every(k => prev && prev.comm && prev.comm[k])) break; } }catch(e){ err += ' ' + e.message; }
  m = m || (prev && prev.m) || {}; for(const [k, r] of Object.entries(comm)){ const a = m[k] || []; m[k] = [r[0], r[1], a[2] ?? null, a[3] ?? null, r[2], r[3]]; }
  if(!Object.keys(m).length) throw new Error('livrets : ' + err.slice(0, 60)); return { at: Date.now(), m, comm }; }
// dates des prochaines élections : tableau officiel de Service-Public.fr (Premier ministre), métropole ; « approx » = mois ou année, date pas encore fixée
export function electionsLire(html){ const t = String(html), i = t.search(/Dates des prochaines élections politiques/); if(i < 0) return []; const T = (t.slice(i).match(/[\s\S]*?<\/table>/) || [''])[0], O = [];
  const iso = (j, m, a) => { const k = MOIS_FR.indexOf(sansAccent(m)); return k < 0 ? null : `${a}-${String(k + 1).padStart(2, '0')}-${String(j).padStart(2, '0')}`; };
  for(const r of T.match(/<tr[\s\S]*?<\/tr>/g) || []){ const c = (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(texteNet); if(c.length < 2 || !/^Élections? /.test(c[0])) continue; const v = c[1].replace(/(\d) ?er\b/g, '$1'), n = c[0].replace(/\s*\(.*?\)/, '');
    let m = v.match(/(\d{1,2})(?: (\p{L}+))? et (?:le )?(\d{1,2}) (\p{L}+) (20\d\d)/u), d = []; if(m) d = [iso(m[1], m[2] || m[4], m[5]), iso(m[3], m[4], m[5])]; else if((m = v.match(/(\d{1,2}) (\p{L}+) (20\d\d)/u))) d = [iso(m[1], m[2], m[3])];
    if(d.length && d.every(Boolean)) O.push({ n, d }); else if((m = v.match(/(?:(\p{L}+) )?(20\d\d)/u))) O.push({ n, approx: m[0] }); }
  return O; }
export async function releveElections(){ const u = 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1939'; if(!(await robotsPermis(u))) throw new Error('lecture non permise'); const L = electionsLire(await lire(u)); if(L.length < 3) throw new Error('tableau des élections inattendu'); return { at: Date.now(), L }; }

// ---- 22/12 (2e recherche) : prévisions des grandes banques (S&P 500, or), relevées par le robot ----
// Un chiffre n'est gardé que si DEUX sites indépendants donnent le même ; une révision, seulement si le site cite l'ancien chiffre déjà connu (« Cut from 8,200 »).
// S&P 500 : SimianX (suivi permanent) et TKer (tableau publié chaque fin d'année depuis 2022). Or : GoldTrack, Golden Ark, Pilar Gold.
export function banqueNom(t){ const n = texteNet(t); if(/private|wealth|strategist|institute/i.test(n)) return null;
  const L = [[/^J\.? ?P\.? ?Morgan/i, 'JPMorgan'], [/^Goldman/i, 'Goldman Sachs'], [/^Morgan Stanley/i, 'Morgan Stanley'], [/^(Bank of America|BofA)/i, 'Bank of America'], [/^UBS/i, 'UBS'], [/^Citi/i, 'Citi'], [/^Deutsche/i, 'Deutsche Bank'], [/^Barclays/i, 'Barclays'], [/^Wells Fargo/i, 'Wells Fargo'], [/^Oppenheimer/i, 'Oppenheimer'], [/^Soci[ée]t[ée] G[ée]n[ée]rale|^SocGen/i, 'Société Générale'], [/^HSBC/i, 'HSBC'], [/^Commerzbank/i, 'Commerzbank']]; return (L.find(x => x[0].test(n)) || [])[1] || null; }
const tableaux = h => (String(h).match(/<table[\s\S]*?<\/table>/g) || []).map(T => (T.match(/<tr[\s\S]*?<\/tr>/g) || []).map(r => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(texteNet)));
const nbUS = t => { const m = String(t).match(/\d{1,2},\d{3}/); return m && !/\d\s*[–-]\s*\$?\d/.test(t) ? +m[0].replace(',', '') : null; };
export function bqSimian(html, an){ const o = {}; for(const T of tableaux(html)){ const e = T[0] || [], iv = e.findIndex(x => new RegExp(`year-end ${an} target`, 'i').test(x)), ir = e.findIndex(x => /revision/i.test(x)); if(iv < 1 || ir < 0) continue;
    for(const r of T.slice(1)){ const b = banqueNom(r[0] || ''), v = nbUS(r[iv] || ''); if(!b || !v || /12-month/i.test(r[iv]) || o[b]) continue; const d = (r[ir] || '').match(/from ([\d,]{5,6})(?!\s*[–\d])/); o[b] = { v, de: d ? +d[1].replace(',', '') : null }; } } return o; }
export function bqTker(html){ const o = {}, t = texteNet(String(html).replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<strong>/g, '§')); for(const m of t.matchAll(/§\s*([^§:]{2,40}?)\s*:\s*(\d{1,2},\d{3})\b/g)){ const b = banqueNom(m[1]); if(b && !o[b]) o[b] = { v: +m[2].replace(',', '') }; } return o; }
export function bqOrTableau(html, an){ const o = {}; for(const T of tableaux(html)){ const e = T[0] || [], iv = e.findIndex(x => new RegExp(`${an}`).test(x) && /forecast/i.test(x)); if(iv !== 1 || !/covers|measures/i.test(e[2] || '')) continue; // prix de fin d'année ou du 4e trimestre seulement, jamais une moyenne annuelle
    for(const r of T.slice(1)){ const b = banqueNom(r[0] || ''), v = nbUS(r[1] || ''); if(b && v && !o[b] && /^(price (at the end|in october)|average for october|end-20\d\d price|fourth quarter)/i.test(r[2] || '')) o[b] = { v }; } } return o; }
export function bqGoldtrack(html, an){ const o = {}; for(const T of tableaux(html)){ const iv = (T[0] || []).findIndex(x => x.trim() === String(an)); if(iv < 0) continue; for(const r of T.slice(1)){ const b = banqueNom(r[0] || ''), m = (r[iv] || '').match(/\$(\d{1,2},\d{3}) \((?:end-|q4 |year-end)/i); if(b && m && !o[b]) o[b] = { v: +m[1].replace(',', '') }; } } return o; }
export function bqFusion(S, prev, lim){ const o = {}; for(const b of new Set(S.flatMap(x => Object.keys(x)))){ const X = S.map(x => x[b]).filter(x => x && x.v >= lim[0] && x.v <= lim[1]), n = v => X.filter(x => x.v === v).length;
    const G = [...new Set(X.map(x => x.v))].sort((a, c) => n(c) - n(a)), rev = X.find(x => x.de && x.de !== x.v && Math.abs(x.v/x.de - 1) < 0.35 && (X.some(y => y !== x && y.v === x.de) || (prev && prev[b] === x.de)));
    if(rev) o[b] = rev.v; else if(G.length && n(G[0]) >= 2 && !(G[1] && n(G[1]) === n(G[0]))) o[b] = G[0]; } return o; }
export async function releveBanques(prev, auj = new Date()){ const an = auj.getUTCFullYear() + (auj.getUTCMonth() >= 10 ? 1 : 0), p = prev || {}, lis = async (u, f) => { try{ return (await robotsPermis(u)) ? f(await lire(u)) : {}; }catch(e){ return {}; } };
  const [a, b, c, d, e] = await Promise.all([lis('https://www.simianx.ai/stories/wall-street-sp-500-year-end-targets-forecast-vs-actual', h => bqSimian(h, an)), lis(`https://www.tker.co/p/wall-street-${an}-stock-market-outlook`, bqTker),
    lis('https://goldtrack.io/gold-price-forecast', h => bqGoldtrack(h, an)), lis(`https://goldenarkreserve.com/insights/gold-price-forecast-${an}/`, h => bqOrTableau(h, an)), lis(`https://www.pilar.gold/insights/gold-price-prediction-${an}`, h => bqOrTableau(h, an))]);
  const o = { at: Date.now(), spx: { ...p.spx }, or: { ...p.or }, vu: { ...p.vu } }; for(const [k, S, lim] of [['spx', [a, b], [2000, 40000]], ['or', [c, d, e], [1000, 30000]]]){ const av = (p[k] || {})[an], N = bqFusion(S, av, lim); if(Object.keys(N).length >= 2){ o[k][an] = { ...av, ...N }; o.vu[k] = Date.now(); } }
  if(!Object.keys(o.vu).length) throw new Error('aucun chiffre confirmé par deux sites'); return o; }
// Note de la dette de la France : S&P lue sur deux sites (Trading Economics et countryeconomy.com), gardée seulement s'ils disent la même chose ;
// Moody's lue sur countryeconomy.com. Ces sites ne servent plus que de secours.
const PERSP = { negative: 'négative', stable: 'stable', positive: 'positive' };
const texteNet = t => String(t).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
export function noteCountryeconomy(html, agence){ // tableau de l'agence : lignes « date, note (perspective) » ; une ligne sans note = seule la perspective a changé
  const i = html.search(new RegExp('Rating\\s+' + agence.replace('&', '&(?:amp;)?') + '\\s+France', 'i')); if(i < 0) return null; const t = (html.slice(i).match(/<table[\s\S]*?<\/table>/) || [''])[0];
  const L = [...t.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(r => [...r[0].matchAll(/<td[\s\S]*?<\/td>/g)].map(c => texteNet(c[0]))).filter(c => /^\d{4}-\d{2}-\d{2}$/.test(c[0])).sort((a, b) => a[0] < b[0] ? 1 : -1);
  if(!L.length) return null; const p = (L[0][1].match(/\((\w+)\)/) || [])[1], n = L.map(c => (c[1].match(/^[A-D][A-Za-z]{0,2}[1-3+-]?(?=\s|$)/) || [])[0]).find(Boolean); return n && PERSP[(p || '').toLowerCase()] ? { note: n, persp: PERSP[p.toLowerCase()], d: L[0][0] } : null; }
export function noteTradingeconomics(html){ const m = texteNet(String(html).replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')).match(/Agency Rating Outlook Date S&P ([A-D]{1,3}[+-]?) (Negative|Stable|Positive) ([A-Z][a-z]{2} \d{2} \d{4})/);
  return m ? { note: m[1], persp: PERSP[m[2].toLowerCase()], d: new Date(m[3] + ' UTC').toISOString().slice(0, 10) } : null; }
// 22/12 (3e recherche : sources officielles) : registre public de l'Union européenne (ESMA, European Rating Platform) : les agences ont l'obligation
// d'y déclarer chaque note, perspective et date ; mis à jour chaque jour. Lignes de l'État français, long terme, monnaie locale et étrangère d'accord.
export function esmaLire(docs){ const o = {}; for(const [ag, re] of [["Moody's", /^moody/i], ['S&P', /^standard|^s&p/i], ['Fitch', /^fitch/i]]){
    const L = (docs || []).filter(x => re.test(x.craName || '') && /^Legal entity/i.test(x.ratedObjectValue || '') && x.timeHorizonType === 'L' && /^\d{4}-\d\d-\d\d$/.test(x.racValidityDatetimeStr || '')); if(!L.length) continue;
    const d = L.map(x => x.racValidityDatetimeStr).sort().pop(), R = L.filter(x => x.racValidityDatetimeStr === d), N = new Set(R.map(x => x.ratingValueLabel)), P = new Set(R.map(x => (String(x.ratingStatusLabel || '').match(/^(?:Placed|Maintained) under (negative|stable|positive) outlook$/i) || [])[1]).filter(Boolean).map(x => x.toLowerCase()));
    const n = [...N][0]; if(N.size !== 1 || P.size !== 1 || !/^[A-D][A-Za-z]{0,2}[1-3+-]?$/.test(n || '')) continue; o[ag] = { note: n, persp: PERSP[[...P][0]], d, src: 'registre officiel européen (ESMA)' }; } return o; }
const ESMA = 'https://registers.esma.europa.eu/solr/esma_registers_radar/select?' + new URLSearchParams({ q: 'entity_type:radar AND countryCode:FR AND ratingTypeSubtype:"sovereign and public finance / state rating" AND -insIsinCode:[* TO *]', rows: '300', fl: 'craName,ratedObjectValue,timeHorizonType,ratingValueLabel,ratingStatusLabel,racValidityDatetimeStr', wt: 'json' });
export async function releveNotesFrance(){ const o = { at: Date.now(), n: {}, esma: 0 }; let E = {}; try{ E = esmaLire(JSON.parse(await lire(ESMA)).response.docs); }catch(e){} o.esma = Object.keys(E).length;
  if(o.esma < 3){ // secours : deux sites d'accord pour S&P, countryeconomy.com pour Moody's
    const [ce, te] = await Promise.all(['https://countryeconomy.com/ratings/france', 'https://tradingeconomics.com/france/rating'].map(u => lire(u).catch(() => '')));
    const a = noteCountryeconomy(ce, 'S&P'), b = noteTradingeconomics(te), m = noteCountryeconomy(ce, "Moody's"); if(a && b && a.note === b.note && a.persp === b.persp && Math.abs(Date.parse(a.d) - Date.parse(b.d)) < 5*86400000) o.n['S&P'] = { ...a, src: 'deux sites concordants' };
    if(m) o.n["Moody's"] = { ...m, src: 'countryeconomy.com' }; }
  Object.assign(o.n, E); if(!Object.keys(o.n).length) throw new Error('aucune note lisible'); return o; }

// ---- 22/12 (demande du propriétaire : d'autres sources officielles et gouvernementales) : chiffres publiés tels quels ----
// Eurostat (Union européenne) : une seule série par demande → [[période, valeur]]
export function eurostatLire(j){ const t = j && j.dimension && j.dimension.time && j.dimension.time.category.index; if(!t || !Array.isArray(j.size) || j.size.slice(0, -1).some(x => x !== 1)) throw new Error('Eurostat : série inattendue');
  return Object.entries(t).sort((a, b) => a[1] - b[1]).map(([p, i]) => [p.replace(/^(\d{4})-Q(\d)$/, '$1-T$2'), j.value[i]]).filter(x => typeof x[1] === 'number'); }
export function csvLignes(t){ const L = String(t).trim().split(/\r?\n/), H = L[0].split(','); return L.slice(1).map(l => { const c = l.split(','), o = {}; H.forEach((h, i) => { o[h] = c[i]; }); return o; }); }
// Livingston Survey (Fed de Philadelphie, depuis 1946) : médiane des prévisions du S&P 500, feuille SPIF ; valeur fin d'année de base (BY) = chiffre réel, sert au bilan
export function livingstonLire(buf){ const F = zipFichiers(buf), ss = [...(F['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  for(const [nom, x] of Object.entries(F)){ if(!nom.includes('worksheets')) continue; let C = null; const R = [];
    for(const [, ligne] of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)){ const c = {}; for(const m of ligne.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){ const v = ((m[3] || '').match(/<v>([^<]*)<\/v>/) || [])[1]; if(v != null) c[m[1]] = /t="s"/.test(m[2]) ? ss[+v] : v; }
      if(!C){ if(Object.values(c).includes('SPIF_12M')) C = Object.fromEntries(Object.entries(c).map(([k, v]) => [v, k])); else break; continue; }
      const j = +c[C.Date], n = k => { const v = parseFloat(c[C[k]]); return isFinite(v) && v > 0 ? v : null; }; if(!(j > 20000 && j < 80000)) continue; R.push({ m: new Date(Date.UTC(1899, 11, 30) + j*86400000).toISOString().slice(0, 7), fin: n('SPIF_ZM'), m6: n('SPIF_6M'), m12: n('SPIF_12M'), an2: n('SPIF_2Y'), base: n('SPIF_BY') }); }
    if(C && R.length > 20) return livingstonBilan(R); }
  throw new Error('enquête Livingston : feuille du S&P 500 introuvable'); }
export function livingstonBilan(R){ const der = R[R.length - 1], an = +der.m.slice(0, 4), dec = der.m.endsWith('-12'), reel = {}; for(const r of R) if(r.base) reel[+r.m.slice(0, 4) - 1] = r.base;
  // enquête de décembre : fin d'année, juin et décembre suivants, puis fin de l'année d'après ; enquête de juin : juin, décembre, juin suivant, fin de l'année suivante
  const p = (dec ? [[`${an}-12`, der.fin], [`${an + 1}-06`, der.m6], [`${an + 1}-12`, der.m12], [`${an + 2}-12`, der.an2]] : [[`${an}-06`, der.fin], [`${an}-12`, der.m6], [`${an + 1}-06`, der.m12]]).filter(x => x[1]);
  const T = R.filter(r => r.m.endsWith('-12') && r.m12 && reel[+r.m.slice(0, 4) + 1]).map(r => (r.m12/reel[+r.m.slice(0, 4) + 1] - 1)*100);
  return { m: der.m, p, bilan: T.length >= 10 ? { n: T.length, ecart: Math.round(T.reduce((a, x) => a + Math.abs(x), 0)/T.length*10)/10, bas: T.filter(x => x < 0).length } : null }; }
// Banque mondiale : tableau officiel des prévisions de matières premières (PDF, avril et octobre) : prix moyens de l'année
export function pdfTexte(buf){ const T = []; let i = 0; while((i = buf.indexOf('stream', i)) >= 0){ if(buf.subarray(i - 3, i).toString() === 'end'){ i += 6; continue; } let s = i + 6; if(buf[s] === 13) s++; if(buf[s] === 10) s++; const e = buf.indexOf('endstream', s); if(e < 0) break;
    try{ const t = inflateSync(buf.subarray(s, e), { finishFlush: 2 }).toString('latin1'); if(/T[jJ]/.test(t)) T.push(t); }catch(x){} i = e + 9; }
  return T.map(t => [...t.matchAll(/\[((?:\\.|[^\]\\])*)\]\s*TJ|\(((?:\\.|[^)\\])*)\)\s*Tj|(T\*|Td|TD|Tm)/g)].map(m => m[3] ? '\n' : m[1] != null ? [...m[1].matchAll(/\(((?:\\.|[^)\\])*)\)|(-?[\d.]+)/g)].map(y => y[1] ?? (+y[2] < -200 ? ' ' : '')).join('') : m[2]).join('').replace(/\s*\n+\s*/g, '|')).join('|'); }
export function banqueMondialeLire(t){ const e = String(t).match(/Commodity\|Unit\|((?:20\d\df?\|)+)/), o = {}; if(!e) throw new Error('Banque mondiale : tableau introuvable'); const A = e[1].split('|').filter(Boolean), n = A.findIndex((x, i) => i && +x.slice(0, 4) <= +A[i - 1].slice(0, 4)), ans = A.slice(0, n < 0 ? A.length : n);
  for(const [k, re, a, b] of [['or', /\|\s*Gold\|\$\/toz\|([\d.,|]+)/, 500, 30000], ['argent', /\|\s*Silver\|\$\/toz\|([\d.,|]+)/, 5, 1000], ['platine', /\|\s*Platinum\|\$\/toz\|([\d.,|]+)/, 200, 20000], ['petrole', /\|Crude oil, Brent\|(?:\s*\d\|)?\$\/bbl\|([\d.,|]+)/, 10, 500]]){
    const m = String(t).match(re); if(!m) continue; const v = m[1].split('|').slice(0, ans.length).map(x => +x.replace(/,/g, '')); if(v.length !== ans.length || v.some(x => !(x >= a && x <= b))) continue; o[k] = Object.fromEntries(ans.map((y, i) => [y, v[i]])); }
  if(!o.or) throw new Error('Banque mondiale : ligne de l\'or introuvable'); return o; }
// 22/12 (2e demande) : organismes dont le SITE refuse les robots, lus par la porte qu'ils ouvrent eux-mêmes aux programmes (aucun blocage contourné)
// FMI : service de données officiel (api.imf.org), prévisions « Perspectives de l'économie mondiale » (avril et octobre)
export function fmiLire(t){ const o = {}; let d = ''; for(const [, a, b] of String(t).matchAll(/<Series ([^>]*)>([\s\S]*?)<\/Series>/g)){ const at = k => (a.match(new RegExp('\\b' + k + '="([^"]*)"')) || [])[1], c = at('COUNTRY'), i = { NGDP_RPCH: 'croissance', PCPIPCH: 'inflation', GGXWDG_NGDP: 'dette' }[at('INDICATOR')]; if(!c || !i) continue;
    const m = (at('COUNTRY_UPDATE_DATE') || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if(m){ const x = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; if(x > d) d = x; }
    for(const y of b.matchAll(/<Obs ([^>]*)>/g)){ const p = (y[1].match(/TIME_PERIOD="(\d{4})"/) || [])[1], v = parseFloat((y[1].match(/OBS_VALUE="([^"]+)"/) || [])[1]); if(p && isFinite(v)) ((o[c] = o[c] || {})[i] = o[c][i] || {})[p] = Math.round(v*10)/10; } }
  if(!o.FRA || !o.USA || !d) throw new Error('FMI : réponse inattendue'); return { p: o, d }; }
// Bureau du budget du Congrès américain (CBO) : ses propres fichiers de données publics (github.com/US-CBO/cbo-data) ; le plus récent est choisi dans son catalogue
export function cboDernier(cat){ const F = [...String(cat).matchAll(/data\/budget\/long_term_budget\/annual_fy_(\d{4}-\d{2})\.csv/g)].map(m => [m[1], m[0]]).sort((a, b) => a[0] < b[0] ? -1 : 1); if(!F.length) throw new Error('CBO : fichier absent du catalogue'); return F[F.length - 1]; }
export function cboLire(t){ const o = { dette: {}, interets: {} }; for(const x of csvLignes(t)){ const k = { lt_debt_held_by_public_gdp_share: 'dette', lt_outlays_net_interest_gdp_share: 'interets' }[x.variable], v = parseFloat(x.value); if(k && /^FY\d{4}$/.test(x.date) && isFinite(v)) o[k][x.date.slice(2)] = Math.round(v*10)/10; }
  const A = Object.keys(o.dette).sort(); if(A.length < 20 || Object.keys(o.interets).length < 20) throw new Error('CBO : colonnes inattendues'); const G = [A[0], A[Math.min(10, A.length - 1)], A[A.length - 1]]; return { L: G.map(a => [a, o.dette[a], o.interets[a]]) }; }
// Agence américaine de l'énergie (EIA) : serveur de publication pour les programmes (ir.eia.gov) ; l'écart à la moyenne de 5 ans est calculé par l'EIA
export function gazLire(t){ const s = JSON.parse(String(t).replace(/^\uFEFF/, '')).series.find(x => x.series_id === 'png.nw2_epg0_swo_r48_bcf.w'), v = s && s.calculated && s.calculated['pct-chg_5yr-avg'], d = s && s.data[0]; if(typeof v !== 'number' || !d || !/^\d{4}-\d\d-\d\d$/.test(d[0])) throw new Error('EIA : réponse inattendue'); return { L: [[d[0], v]] }; }
// Banque de France, portail Webstat : le catalogue public (sans clé, robots autorisés) donne la date et les deux dernières valeurs de chaque série ; le robot les ajoute jour après jour (400 relevés gardés)
export const BDF_SERIES = { faillites: ['DIREN.M.FR.DE.UL.DF.03.N.ZZ.TT', 20000, 200000], tec2: ['FM.D.FR.EUR.FR2.BB.FRMOYTEC2.HSTA', -2, 20], tec10: ['FM.D.FR.EUR.FR2.BB.FRMOYTEC10.HSTA', -2, 20], tec30: ['FM.D.FR.EUR.FR2.BB.FRMOYTEC30.HSTA', -2, 20], bons: ['FM.M.FR.EUR.FR2.MM.TMB.HSTA', -2, 20], etranger: ['DET2.Q.N.FR.W1.S13111.S1.N.L.LE.F3.L._Z.PT._T.M.V.N.FR_OAT', 10, 95],
  dette: ['SC1.Q.FR.1311.F33000.N.1.Z01.E.Z', 1e6, 1e7], usure: ['MIR1.Q.FR.R.A22FRF.W3.U.A.2254FR.EUR.N', 1, 20], credit: ['MIR1.M.FR.B.A22HR.A.R.A.2254U6.EUR.N', 0, 20], or: ['RA_T.M.N.FR.W19.S121.S1N.LE.A.FA.R.F11A._Z.XGO.XAU._Z.N.ALL', 10, 200] };
export function webstatLire(j, cle, prec){ const [serie, a, b] = BDF_SERIES[cle], c = ((j || {}).metas || {}).custom || {}, fin = String(c.series_last_time_period_date || '').slice(0, 10), f = c.series_freq; if(c.series_key !== serie || !/^\d{4}-\d\d-\d\d$/.test(fin) || !['D', 'M', 'Q'].includes(f)) throw new Error('Banque de France : réponse inattendue (' + cle + ')');
  const per = d => f === 'D' ? d : f === 'M' ? d.slice(0, 7) : d.slice(0, 4) + '-T' + Math.ceil(+d.slice(5, 7)/3), avant = f === 'D' ? null : per(new Date(Date.UTC(+fin.slice(0, 4), +fin.slice(5, 7) - (f === 'Q' ? 3 : 1), 0)).toISOString().slice(0, 10)), V = String(c.series_last_two_obs_values || '').split(',').map(parseFloat), M = new Map(((prec || {}).L || []));
  if(V.length !== 2) throw new Error('Banque de France : valeurs absentes (' + cle + ')'); if(avant && V[0] >= a && V[0] <= b) M.set(avant, V[0]); if(V[1] >= a && V[1] <= b) M.set(per(fin), V[1]); const L = [...M].sort((x, y) => x[0] < y[0] ? -1 : 1).slice(-400); if(!L.length) throw new Error('Banque de France : aucune valeur (' + cle + ')'); return { L }; }
// Ventes d'emprunts de l'État (OAT) : le site de l'Agence France Trésor refuse les robots, mais la Bourse de Paris déclare au registre européen des titres (ESMA, FIRDS) le montant total de chaque
// emprunt, corrigé après chaque vente ou rachat. Montant vendu = nouveau total − ancien total (vérifié le 22/12 : ventes des 5 et 19/11/2026 identiques au million près aux résultats publiés).
export function ventesLire(docs, jour = new Date().toISOString().slice(0, 10)){ const H = {}, J = 86400000, ec = (a, b) => (Date.parse(b) - Date.parse(a))/J;
  for(const x of docs || []){ const v = parseFloat(x.bnd_nmnl_value_total)/1e6, d = String(x.valid_from_date || '').slice(0, 10), f = String(x.bnd_maturity_date || '').slice(0, 10), t = parseFloat(x.bnd_fixed_rate); if(!(v > 500 && v < 200000) || !/^\d{4}-/.test(d) || !/^\d{4}-/.test(f)) continue;
    const h = H[x.isin] = H[x.isin] || { t: isFinite(t) ? t : null, f, ne: String(x.mrkt_trdng_start_date || '').slice(0, 10), i: false, m: {} }; h.m[d] = Math.max(h.m[d] || 0, v); if(isFinite(t)) h.t = t; if(/OAT ?E?I(?!P)|OATi(?!P)/.test(x.gnr_full_name || '')) h.i = true; }
  const V = {}; for(const h of Object.values(H)){ const L = Object.entries(h.m).sort((a, b) => a[0] < b[0] ? -1 : 1), E = []; if(L.length && h.ne && ec(h.ne, L[0][0]) >= 0 && ec(h.ne, L[0][0]) <= 12) E.push([L[0][0], L[0][1], 1]);
    for(let i = 1; i < L.length; i++){ const e = Math.round((L[i][1] - L[i - 1][1])*10)/10; if(e) E.push([L[i][0], e, 0]); }
    for(let i = 0; i < E.length; i++){ const [d, e, n] = E[i], annule = [E[i - 1], E[i + 1]].some(y => y && Math.abs(y[1] + e) < 1 && Math.abs(ec(y[0], d)) <= 15); // faute de saisie corrigée peu après
      if(d > jour || annule || Math.abs(e) > 40000 || ec(d, h.f) < 60) continue; if(e > 0) (V[d] = V[d] || []).push([h.t, h.f, e, n, h.i ? 1 : 0]); } } // baisses (rachats, titres repris) : pas affichées, leur nature n'est pas dans le registre
  // une hausse du même montant sur 5 emprunts ou plus le même jour n'est pas une vente au public (02/09/2026 : dix fois 2 000 M€) ; l'historique du registre ne remonte qu'à quelques mois : aucun total annuel
  const D = Object.keys(V).filter(d => !(V[d].length >= 5 && new Set(V[d].map(x => x[2])).size === 1) && V[d].reduce((a, x) => a + x[2], 0) >= 500).sort(); if(D.length < 3) throw new Error('registre des titres : trop peu de ventes lues');
  return { V: D.slice(-6).map(d => ({ d, t: Math.round(V[d].reduce((a, x) => a + x[2], 0)), L: V[d].sort((a, b) => b[2] - a[2]) })) }; }
const FIRDS = 'https://registers.esma.europa.eu/solr/esma_registers_firds/select?' + new URLSearchParams({ q: 'lei:969500KCGF3SUYJHPV70 AND type_s:parent AND mic:XPAR', rows: '3000', sort: 'valid_from_date desc', fl: 'isin,gnr_full_name,bnd_nmnl_value_total,valid_from_date,bnd_maturity_date,bnd_fixed_rate,mrkt_trdng_start_date', wt: 'json' });
// Argent étranger placé aux États-Unis : fichier mensuel du Trésor américain (TIC), ligne « Grand Total », achats moins ventes, en millions de dollars (22/12 : octobre 2026 = −29,1 Md$, comme le communiqué)
export function ticLire(txt){ const L = String(txt).split('\n').map(l => l.trim().split('\t')).filter(l => l[0] === 'Grand Total' && /^\d{4}-\d\d$/.test(l[2])).map(l => ({ m: l[2], total: +l[4], etat: +l[7], agences: +l[10], entreprises: +l[13], actions: +l[16] })).filter(x => Object.entries(x).every(([k, v]) => k === 'm' || isFinite(v))).sort((a, b) => a.m < b.m ? -1 : 1);
  const d = L[L.length - 1], A = L.slice(-12); if(L.length < 24 || Math.abs(d.etat + d.agences + d.entreprises + d.actions - d.total) > 5) throw new Error('Trésor américain : tableau des placements étrangers non reconnu');
  if((+A[11].m.slice(0, 4) - +A[0].m.slice(0, 4))*12 + +A[11].m.slice(5) - +A[0].m.slice(5) !== 11) throw new Error('Trésor américain : un mois manque'); const an = { m: 'an' }; for(const k of ['total', 'etat', 'agences', 'entreprises', 'actions']) an[k] = A.reduce((a, x) => a + x[k], 0); return { L: A, an }; }
// Monnaie de Perth (Monnaie d'État australienne) : ventes du mois de pièces et petits lingots, en onces, tableau de sa page mensuelle
export function perthLire(h, m){ const t = String(h).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/&minus;|[−–]/g, '-').replace(/\s+/g, ' '), i = t.search(/Precious metal Current month/i), [a, mo] = m.split('-'), nom = Object.keys(MOIS_EN)[mo - 1];
  if(i < 0 || !new RegExp(nom + '[a-z]* ' + a + ' sales of gold', 'i').test(t.slice(i, i + 700))) throw new Error('Monnaie de Perth : tableau du mois introuvable');
  const l = k => { const x = t.slice(i, i + 500).match(new RegExp(k + ' ([\\d,]+)((?: [-+]? ?[\\d,.]+ ?%){3})')); if(!x) return null; const p = [...x[2].matchAll(/([-+]?) ?([\d,.]+) ?%/g)].map(y => (y[1] === '-' ? -1 : 1)*+y[2].replace(/,/g, '')); return [+x[1].replace(/,/g, ''), p[2]]; }, or = l('Gold'), ag = l('Silver');
  if(!or || !ag || !(or[0] > 1000 && or[0] < 1e6 && ag[0] > 20000 && ag[0] < 2e7)) throw new Error('Monnaie de Perth : chiffres non reconnus'); return { m, or: or[0], orAn: or[1], ag: ag[0], agAn: ag[1] }; }
async function relevePerth(prev){ const R = 'https://www.perthmint.com', V = Object.fromEntries(((prev && prev.L) || []).map(x => [x.m, x])), h = await lire(R + '/news/'), T = {}; let e1 = '';
  for(const [, u, mo, a] of h.matchAll(/href="(\/news\/investor\/market-research-and-analysis\/([a-z]+)-(\d{4})-sales-update\/)"/g)){ const i = MOIS_EN[mo[0].toUpperCase() + mo.slice(1, 3)]; if(i) T[`${a}-${String(i).padStart(2, '0')}`] = u; }
  const M = Object.keys(T).sort(); if(!M.length) throw new Error('Monnaie de Perth : aucune page mensuelle'); // 3 mois au plus par passage, le plus récent d'abord
  for(const m of M.filter(m => !V[m]).reverse().slice(0, 3)) try{ V[m] = perthLire(await lire(R + T[m]), m); }catch(e){ if(m === M[M.length - 1]) e1 = e.message; }
  if(e1) throw new Error(e1); return { L: Object.values(V).sort((a, b) => a.m < b.m ? -1 : 1).slice(-60) }; }
// CAC 40 à parts égales (indice officiel d'Euronext) : Yahoo n'en donne que le cours du jour → le robot garde chaque clôture, avec celle du CAC 40 de la même séance
export function parisJour(R){ const x = R && R.chart && R.chart.result && R.chart.result[0], m = x && x.meta; if(!m || !(m.regularMarketPrice > 0 && m.regularMarketTime)) throw new Error('indice de Paris : réponse vide'); const D = new Date(m.regularMarketTime*1000), h = D.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour12: false });
  return { d: D.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }), v: m.regularMarketPrice, p: m.regularMarketChangePercent, fini: h >= '17:35' }; }
async function releveEgal(prev){ const f = async s => parisJour(JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/${s}?range=1d&interval=1d`))), [e, c] = await Promise.all([f('CACEW.PA'), f('%5EFCHI')]), L = ((prev && prev.L) || []).slice();
  if(e.d !== c.d || e.fini !== c.fini) throw new Error('indices de Paris : dates différentes'); if(e.fini && !L.some(x => x[0] === e.d)) L.push([e.d, e.v, c.v]); return { L: L.slice(-400), jour: [e.d, e.p, c.p, e.fini ? 1 : 0] }; }
// ---- 25/12 : taux d'emprunt à 10 ans des États (remplace CNBC, qui refuse les robots) ----
// France, Allemagne, États-Unis : Banque de Suède (accès ouvert aux programmes, sans clé, 5 demandes par minute), chaque jour ouvré.
export function suedeLire(j){ return (Array.isArray(j) ? j : []).filter(x => /^\d{4}-\d\d-\d\d$/.test(x.date) && x.value > -2 && x.value < 20).map(x => [x.date, Math.round(x.value*1000)/1000]).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-15); }
// Italie : la Banque d'Italie donne le taux de chaque jour, mais ne publie le fichier qu'une fois par mois ; entre deux, taux du marché (Trading Economics)
export function italieLire(csv){ const T = String(csv).trim().split(/\r?\n/).map(l => l.split(';').map(x => x.replace(/"/g, ''))), i = T[0].findIndex(x => /^MFN_BMK\.D\.020\.922\.0\.EUR\.210$/.test(x)); if(i < 1) throw new Error('Banque d\'Italie : fichier inattendu');
  return T.slice(1).filter(c => /^\d{4}\/\d\d\/\d\d$/.test(c[0]) && c[i] !== '' && +c[i] > -2 && +c[i] < 20).map(c => [c[0].replace(/\//g, '-'), Math.round(+c[i]*1000)/1000]).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-45); }
export function marcheItalieLire(html){ const m = String(html).match(/Italy 10Y Bond Yield (?:[a-z]+ ){1,4}?(?:to|at) (-?\d{1,2}\.\d{1,3})% on ([A-Z][a-z]+) (\d{1,2}), (20\d\d)/), i = m ? new Date(`${m[2]} 1, 2000 UTC`).getUTCMonth() : NaN; if(!m || isNaN(i) || !(+m[1] > 0 && +m[1] < 15)) return null; return [`${m[4]}-${String(i + 1).padStart(2, '0')}-${m[3].padStart(2, '0')}`, +m[1]]; }
async function releveTaux10(){ const o = {}, du = new Date(Date.now() - 20*86400000).toISOString().slice(0, 10); for(const [k, s] of [['FR', 'FRGVB10Y'], ['DE', 'DEGVB10Y'], ['US', 'USGVB10Y']]){ const L = suedeLire(JSON.parse(await lire(`https://api.riksbank.se/swea/v1/Observations/${s}/${du}`))); if(!L.length) throw new Error('vide ' + k); o[k] = L; } return o; }
async function releveItalie(prev){ const o = { off: [], marche: [], offAt: 0, ...(prev || {}) }; let err = null;
  if(Date.now() - o.offAt > 0.8*86400000) try{ let L = null; zipChaque(await lire('https://a2a.bancaditalia.it/infostat/dataservices/export/EN/CSV/DATA/CUBE/BANKITALIA/DIFF/BMK0200', true), (n, f) => { L = italieLire(f()); }, '.csv'); if(!L || !L.length) throw new Error('Banque d\'Italie vide'); o.off = L; o.offAt = Date.now(); }catch(e){ err = e; }
  try{ const x = marcheItalieLire(await lire('https://tradingeconomics.com/italy/government-bond-yield')); if(!x) throw new Error('marché illisible'); const M = new Map(o.marche); M.set(x[0], x[1]); o.marche = [...M].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-70); }catch(e){ if(err) throw e; }
  return o; }
export async function releveOfficiels(prev){ const o = { ...(prev || {}) }, err = [], jours = 86400000; const essai = async (k, f, d) => { if(o[k] && Date.now() - o[k].at < d*jours) return; const lu = async () => { o[k] = { ...(await f()), at: Date.now() }; };
    try{ await lu(); }catch(e0){ await new Promise(r => setTimeout(r, 4000 + Math.random()*4000)); try{ await lu(); }catch(e){ err.push(k + ' ' + String(e.message).slice(0, 40)); } } }; // une coupure passagère : deuxième essai
  const ES = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/', es = async q => { const L = eurostatLire(JSON.parse(await lire(ES + q + '&lastTimePeriod=14'))); if(!L.length) throw new Error('vide'); return { L }; };
  const bri = p => async () => { const L = csvLignes(await lire(`https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CREDIT_GAP/1.0/Q.${p}.P.A.C?lastNObservations=6&format=csv`)).map(x => [x.TIME_PERIOD.replace('-Q', '-T'), Math.round(+x.OBS_VALUE*10)/10]).filter(x => isFinite(x[1])); if(!L.length) throw new Error('vide'); return { L }; };
  await Promise.all([essai('inflation', () => es('prc_hicp_minr?geo=FR&coicop18=TOTAL&unit=RCH_A'), 0.8), essai('inflationEuro', () => es('prc_hicp_minr?geo=EA&coicop18=TOTAL&unit=RCH_A'), 0.8), essai('chomage', () => es('une_rt_m?geo=FR&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT'), 0.8),
    essai('confiance', () => es('ei_bsco_m?geo=FR&indic=BS-CSMCI&s_adj=SA&unit=BAL'), 0.8), essai('logements', () => es('prc_hpi_q?geo=FR&purchase=TOTAL&unit=RCH_A'), 0.8), essai('dette', () => es('gov_10q_ggdebt?geo=FR&unit=PC_GDP&sector=S13&na_item=GD'), 0.8), essai('taux10', () => es('irt_lt_mcby_m?geo=FR&int_rt=MCBY'), 0.8),
    essai('deficit', () => es('gov_10q_ggnfa?geo=FR&unit=PC_GDP&sector=S13&na_item=B9&s_adj=SCA'), 0.8), essai('interets', () => es('gov_10a_main?geo=FR&unit=PC_GDP&sector=S13&na_item=D41PAY'), 0.8),
    essai('fmi', async () => { const a = new Date().getUTCFullYear(); return fmiLire(await lire(`https://api.imf.org/external/sdmx/2.1/data/IMF.RES,WEO/FRA+USA+CHN+G001+G163.NGDP_RPCH+PCPIPCH+GGXWDG_NGDP.A?startPeriod=${a}&endPeriod=${a + 2}`)); }, 3),
    essai('cbo', async () => { const B = 'https://raw.githubusercontent.com/US-CBO/cbo-data/main/', [m, f] = cboDernier(await lire(B + 'catalog.json')); return { ...cboLire(await lire(B + f)), m }; }, 3), essai('taux10j', releveTaux10, 0.1), essai('italie', () => releveItalie(o.italie), 0.1), essai('gaz', async () => gazLire(await lire('https://ir.eia.gov/ngs/wngsr.json')), 0.8),
    essai('ventes', async () => ventesLire(JSON.parse(await lire(FIRDS)).response.docs), 0.8),
    essai('tic', async () => ticLire(await lire('https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table1.txt')), 0.8), essai('perth', () => relevePerth(o.perth), 0.8), essai('cacEgal', () => releveEgal(o.cacEgal), 0.08),
    ...Object.keys(BDF_SERIES).map(k => essai('bdf_' + k, async () => webstatLire(JSON.parse(await lire('https://webstat.banque-france.fr/api/explore/v2.1/catalog/datasets/' + BDF_SERIES[k][0].toLowerCase().replace(/\./g, '-'))), k, o['bdf_' + k]), 0.8)),
    essai('creditFR', bri('FR'), 3), essai('creditUS', bri('US'), 3),
    essai('stress', async () => { const L = csvLignes(await lire('https://www.financialresearch.gov/financial-stress-index/data/fsi.csv')).map(x => [x.Date, +x['OFR FSI']]).filter(x => /^\d{4}-\d\d-\d\d$/.test(x[0]) && isFinite(x[1])); if(L.length < 5000) throw new Error('court'); const v = L[L.length - 1][1]; return { L: L.slice(-1), an: L.filter(x => x[0] <= (+L[L.length - 1][0].slice(0, 4) - 1) + L[L.length - 1][0].slice(4)).pop(), rang: Math.round(L.filter(x => x[1] < v).length/L.length*100), depuis: L[0][0].slice(0, 4) }; }, 0.8),
    essai('livingston', async () => livingstonLire(await lire('https://www.philadelphiafed.org/-/media/FRBP/Assets/Surveys-And-Data/livingston-survey/historical-data/medians.xlsx', true)), 3),
    essai('mondiale', async () => { const h = await lire('https://www.worldbank.org/en/research/commodity-markets'), m = h.match(/https:\/\/thedocs\.worldbank\.org\/[^"'\s]*CMO-([A-Za-z]+)-(\d{4})-Forecasts\.pdf/i); if(!m) throw new Error('lien absent'); const i = MOIS_EN[m[1].slice(0, 3)]; return { p: banqueMondialeLire(pdfTexte(await lire(m[0], true))), m: `${m[2]}-${String(i || 0).padStart(2, '0')}` }; }, 3)]);
  if(!Object.keys(o).some(k => o[k] && o[k].at)) throw new Error(err.join(', ')); return { ...o, v: 6, at: Date.now(), err }; }

// ---- 23/12 (demande du propriétaire) : chiffres révisés : première annonce comparée au chiffre d'aujourd'hui, pour les mêmes mois ----
// États-Unis : archives officielles de la Fed (chaque version publiée d'une série, avec ses dates) ; France et zone euro : éditions mensuelles
// officielles de l'OCDE. c : 'dif' = écart avec le mois d'avant, 'pct' = variation en %, 'niv' = chiffre publié tel quel ; d = décimales.
export const REV_US = { emplois: ['PAYEMS', 'dif', 0], croissance: ['A191RL1Q225SBEA', 'niv', 1], ventes: ['RSAFS', 'pct', 1], industrie: ['INDPRO', 'pct', 1], offres: ['JTSJOL', 'niv', 0], logements: ['HOUST', 'niv', 0] };
const REV_EU = { croissance: ['Q', 'B1GQ_Q', '_T', 'pct', 1], chomage: ['M', 'UNEMP', '_T', 'niv', 1], industrie: ['M', 'PRVM', 'BTE', 'pct', 1], ventes: ['M', 'TOVM', 'G47', 'pct', 1] };
const revArr = (v, d) => { const k = 10**d, r = Math.round(v*k)/k; return r === 0 ? 0 : r; };
// E : { version: { période: valeur } }, versions classées dans le temps. Une période déjà là dans la version la plus ancienne n'est pas gardée (sa
// première annonce est inconnue), ni celle qui n'existe que dans la dernière (pas encore pu être corrigée).
export function revisionsCalcul(E, c, d, nb){ const vs = Object.keys(E).sort(), fin = vs[vs.length - 1]; if(vs.length < 2) return [];
  const P = [...new Set(vs.flatMap(v => Object.keys(E[v])))].sort(), val = (v, p) => { const x = E[v][p], q = P[P.indexOf(p) - 1], y = q && E[v][q]; return x == null ? null : c === 'niv' ? x : y == null || (c === 'pct' && !y) ? null : c === 'dif' ? x - y : (x/y - 1)*100; };
  return P.map(p => { const f = vs.find(v => E[v][p] != null); if(!f || f === vs[0] || f === fin) return null; const a = val(f, p), b = val(fin, p); return a == null || b == null || !isFinite(a) || !isFinite(b) ? null : { p, a: revArr(a, d), b: revArr(b, d) }; }).filter(Boolean).slice(-nb); }
// observations de la Fed (une ligne par version : valeur, du, au) → une photo complète de la série à chaque date de publication
export function revisionsFed(j){ const O = (j.observations || []).filter(o => o.value !== '.' && isFinite(+o.value)), E = {}; [...new Set(O.map(o => o.realtime_start))].forEach(v => { E[v] = {}; O.forEach(o => { if(o.realtime_start <= v && v <= o.realtime_end) E[v][o.date] = +o.value; }); }); return E; }
export function revisionsOcde(csv, zone, s){ const E = {}; csvLignes(csv).forEach(x => { if(x.REF_AREA === zone && x.FREQ === s[0] && x.MEASURE === s[1] && x.ACTIVITY === s[2] && x.OBS_VALUE !== '' && isFinite(+x.OBS_VALUE)) (E[x.EDITION] = E[x.EDITION] || {})[x.TIME_PERIOD] = +x.OBS_VALUE; }); return E; }
const revPeriode = (p, trim) => trim ? p.slice(0, 4) + '-T' + (/Q/.test(p) ? p.slice(-1) : Math.floor((+p.slice(5, 7) - 1)/3) + 1) : p.slice(0, 7);
// la clé de la Fed ne sert qu'ici, envoyée à la Fed seulement ; les erreurs ne contiennent jamais l'adresse (journal public)
export async function releveRevisions(prev, cleFed){ const o = { us: { ...((prev || {}).us || {}) }, france: { ...((prev || {}).france || {}) }, euro: { ...((prev || {}).euro || {}) } }, err = [], jour = n => new Date(Date.now() - n*86400000).toISOString().slice(0, 10); let bons = 0;
  if(/^[a-z0-9]{32}$/i.test(cleFed || '')) for(const [k, [id, c, d]] of Object.entries(REV_US)){ try{ const a = new URL('https://api.stlouisfed.org/fred/series/observations');
      Object.entries({ series_id: id, file_type: 'json', api_key: cleFed, realtime_start: jour(420), realtime_end: '9999-12-31', observation_start: jour(560) }).forEach(([x, y]) => a.searchParams.set(x, y));
      const r = await fetch(a, { headers: { 'user-agent': UA_FRANC }, signal: AbortSignal.timeout(30000) }).catch(() => { throw new Error('pas de réponse'); }); if(!r.ok) throw new Error('code ' + r.status);
      const L = revisionsCalcul(revisionsFed(await r.json()), c, d, k === 'croissance' ? 4 : 6).map(x => ({ ...x, p: revPeriode(x.p, k === 'croissance') })); if(!L.length) throw new Error('vide'); o.us[k] = L; bons++; }catch(e){ err.push(k + ' ' + String(e.message).slice(0, 30)); } }
  else err.push('clé de la Fed absente');
  try{ const m = new Date().toISOString().slice(0, 7), ed = Array.from({ length: 14 }, (_, i) => moisPlus(m, -i).replace('-', '')).join('+');
    const t = await lire(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES_REVISIONS@DF_STES_REVISIONS,4.0/FRA+EA20..${[...new Set(Object.values(REV_EU).map(s => s[1]))].join('+')}...${ed}?startPeriod=${moisPlus(m, -18)}&dimensionAtObservation=AllDimensions&format=csvfile`);
    for(const [z, code] of [['france', 'FRA'], ['euro', 'EA20']]) for(const [k, s] of Object.entries(REV_EU)){ const L = revisionsCalcul(revisionsOcde(t, code, s), s[3], s[4], s[0] === 'Q' ? 4 : 6).map(x => ({ ...x, p: revPeriode(x.p, s[0] === 'Q') })); if(L.length){ o[z][k] = L; bons++; } else err.push(`${z} ${k} vide`); } }
  catch(e){ err.push('OCDE ' + String(e.message).slice(0, 40)); }
  if(!bons) throw new Error(err.join(', ')); return { ...o, v: 1, at: Date.now(), err }; }

// ---- 23/12 (demande du propriétaire) : faillites de banques américaines (FDIC, l'assureur officiel des dépôts : API ouverte aux programmes) ----
// Les banques seulement aidées (Citigroup, Bank of America en 2008-2009) ne sont pas des faillites : mises à part. Montants en milliers de dollars.
export function fdicLire(j, now = Date.now()){ const T = (j.data || []).map(x => x.data || x).filter(x => x.RESTYPE === 'FAILURE').map(x => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(x.FAILDATE || ''); return m && { d: `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`, nom: String(x.NAME || '').trim(), a: +x.QBFASSET > 0 ? +x.QBFASSET : null }; }).filter(Boolean).sort((a, b) => a.d < b.d ? -1 : 1);
  if(T.length < 3000) throw new Error('liste trop courte'); const an = new Date(now).getUTCFullYear(), ans = {}; for(let y = 2007; y <= an; y++){ const X = T.filter(x => x.d.startsWith(String(y))); ans[y] = { n: X.length, a: X.reduce((s, x) => s + (x.a || 0), 0) }; }
  const j30 = new Date(now - 30*86400000).toISOString().slice(0, 10), rec = T.filter(x => x.d >= j30), grosse = rec.filter(x => x.a >= 1e7);
  // alerte : une banque d'au moins 10 milliards, ou 3 faillites en 30 jours (rare : 3 fois entre 2015 et 2026 ; en 2008-2012, presque tout le temps)
  return { ans, L: T.slice(-8).reverse(), maj: String(((j.meta || {}).index || {}).createTimestamp || '').slice(0, 10) || null, alerte: grosse.length || rec.length >= 3 ? { grosse: grosse.length > 0, L: grosse.length ? grosse : rec } : null }; }
export const releveFdic = async () => fdicLire(JSON.parse(await lire('https://api.fdic.gov/banks/failures?limit=10000&sort_by=FAILDATE&sort_order=DESC&fields=NAME,FAILDATE,QBFASSET,RESTYPE')));

// ---- 23/12 (demande du propriétaire) : El Niño (agence météo américaine NOAA) et ce que les prix ont fait les autres fois (Banque mondiale) ----
// RONI : mesure officielle de la NOAA (écart de température du Pacifique, moyenne de 3 mois, depuis 1950). Clé = mois du milieu.
const SAISONS3 = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ'];
export function roniLire(t){ const o = {}; for(const l of String(t).split('\n')){ const m = /^\s*([A-Z]{3})\s+(\d{4})\s+(-?[\d.]+)\s*$/.exec(l), i = m ? SAISONS3.indexOf(m[1]) : -1; if(i >= 0 && Math.abs(+m[3]) < 6) o[`${m[2]}-${String(i + 1).padStart(2, '0')}`] = +m[3]; } if(Object.keys(o).length < 800) throw new Error('RONI court'); return o; }
// température de la semaine (région centrale « Niño 3.4 », 3e colonne)
export function semaineNino(t){ const l = String(t).trim().split('\n').pop().trim().split(/\s+/), m = /^(\d\d)([A-Z]{3})(\d{4})$/.exec(l[0] || ''), i = m ? MOIS_ABR.indexOf(m[2]) : -1; if(i < 0 || l.length !== 5 || !(Math.abs(+l[3]) < 8)) throw new Error('semaine'); return { d: `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[1]}`, v: +l[3] }; }
const MOIS_ABR = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// chances officielles par saison : 9 colonnes, de La Niña très forte à El Niño très fort
export function chancesNino(h){ const t = (String(h).match(/<table[\s\S]*?<\/table>/g) || []).find(x => /Strength Probabilities data for/.test(x)), m = t && /data for (\w+) (\d{4})/.exec(t.replace(/<[^>]+>/g, ' ')); if(!m) throw new Error('chances absentes'); const an = +m[2], mois = MOIS_ABR.indexOf(m[1].slice(0, 3).toUpperCase()) + 1; const L = [];
  for(const r of t.match(/<tr[\s\S]*?<\/tr>/g) || []){ const c = (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(x => x.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').trim()), s = (/^([A-Z]{3})\b/.exec(c[0] || '') || [])[1], i = SAISONS3.indexOf(s), V = c.slice(-9).map(Number); if(i < 0 || V.length !== 9 || V.some(v => !(v >= 0 && v <= 100)) || Math.abs(V.reduce((a, b) => a + b, 0) - 100) > 4) continue;
    const centre = L.length ? moisPlus(L[L.length - 1].m, 1) : `${an + (i + 1 < mois - 6 ? 1 : i + 1 > mois + 6 ? -1 : 0)}-${String(i + 1).padStart(2, '0')}`; if(+centre.slice(5) !== i + 1) throw new Error('saisons'); L.push({ m: centre, el: V[5] + V[6] + V[7] + V[8], fort: V[7] + V[8], tres: V[8], la: V[0] + V[1] + V[2] + V[3] }); }
  if(L.length < 6 || !mois) throw new Error('chances illisibles'); return { emis: `${an}-${String(mois).padStart(2, '0')}`, L }; }
export function avisNino(h){ const t = String(h).replace(/&ntilde;/gi, 'n').replace(/ñ/gi, 'n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' '), a = /Alert System Status:\s*(Final )?(El Nino|La Nina)?\s*\/?\s*(Advisory|Watch|Not Active)/i.exec(t), p = /scheduled for (\d{1,2}) ([A-Z][a-z]+) (\d{4})/.exec(t), i = p ? MOIS_ABR.indexOf(p[2].slice(0, 3).toUpperCase()) : -1; if(!a) throw new Error('avis');
  return { quoi: a[2] ? (/^El/i.test(a[2]) ? 'el' : 'la') : null, etat: /watch/i.test(a[3]) ? 'possible' : /advisory/i.test(a[3]) ? (a[1] ? 'fini' : 'encours') : 'aucun', prochain: i >= 0 ? `${p[3]}-${String(i + 1).padStart(2, '0')}-${p[1].padStart(2, '0')}` : null }; }
export const PRODUITS_NINO = { ble: 'Wheat, US HRW', mais: 'Maize', riz: 'Rice, Thai 5%', soja: 'Soybeans', sucre: 'Sugar, world', arabica: 'Coffee, Arabica', robusta: 'Coffee, Robusta', cacao: 'Cocoa', palme: 'Palm oil' };
// fichier mensuel officiel de la Banque mondiale (« Pink Sheet », depuis 1960) → { produit: { 'AAAA-MM': prix } }
export function prixMondiaux(buf, noms = PRODUITS_NINO){ const F = zipFichiers(buf), ss = [...(F['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  for(const [nom, x] of Object.entries(F)){ if(!nom.includes('worksheets')) continue; let C = null; const o = {};
    for(const [, ligne] of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)){ const c = {}; for(const m of ligne.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){ const v = ((m[3] || '').match(/<v>([^<]*)<\/v>/) || [])[1]; if(v != null) c[m[1]] = /t="s"/.test(m[2]) ? ss[+v] : v; }
      if(!C){ const E = Object.entries(c).map(([k, v]) => [String(v).replace(/\*/g, '').trim(), k]), H = Object.fromEntries(E); if(H.Cocoa && H['Palm oil']){ C = H; Object.keys(noms).forEach(k => { if(C[noms[k]]) o[k] = {}; }); } continue; }
      const d = /^(\d{4})M(\d\d)$/.exec(c.A || ''); if(d) Object.keys(o).forEach(k => { const v = parseFloat(c[C[noms[k]]]); if(v > 0) o[k][`${d[1]}-${d[2]}`] = v; }); }
    if(C && Object.keys(o).length === Object.keys(noms).length && Object.values(o).every(p => Object.keys(p).length > 700)) return o; } throw new Error('prix mondiaux illisibles'); }
// épisodes : la mesure atteint 1 °C (« modéré » ou plus pour la NOAA) ; un nouvel épisode ne compte qu'après un retour sous 0,5 °C
export function episodesNino(R, seuil = 1){ const E = []; let on = false; Object.keys(R).sort().forEach(k => { if(!on && R[k] >= seuil){ E.push({ m: k, pic: R[k] }); on = true; } if(on){ const e = E[E.length - 1]; if(R[k] > e.pic) e.pic = R[k]; if(R[k] < 0.5) on = false; } }); return { E, encours: on }; }
export const chanceBinom = (n, k, p) => { let s = 0; for(let i = k; i <= n; i++){ let c = 1; for(let j = 0; j < i; j++) c = c*(n - j)/(j + 1); s += c*p**i*(1 - p)**(n - i); } return s; };
const mediane = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n/2 - 1] + s[n/2])/2) : null; };
// prix un an après, en partant du mois où la mesure a été PUBLIÉE (2 mois après le mois du milieu : rien ne regarde l'avenir).
// « net » : écart gardé par le filtre anti-hasard (18 essais : 9 produits × 2 durées regardées le 23/12) et présent dans les deux moitiés du passé.
export function ninoPrix(R, P){ const { E, encours } = episodesNino(R), o = {}, ESSAIS = 18; for(const k of Object.keys(P)){ const S = P[k], v = (m, n) => S[m] && S[moisPlus(m, n)] ? (S[moisPlus(m, n)]/S[m] - 1)*100 : null, X = E.map(e => v(moisPlus(e.m, 2), 12)).filter(x => x != null), T = Object.keys(S).map(m => v(m, 12)).filter(x => x != null); if(X.length < 8 || T.length < 300) continue;
    const base = T.filter(x => x > 0).length/T.length, h = X.filter(x => x > 0).length, moitie = X.length >> 1, part = a => a.filter(x => x > 0).length/a.length, der = Object.keys(S).sort().pop(), dep = encours ? moisPlus(E[E.length - 1].m, 2) : null, p = chanceBinom(X.length, h, base);
    o[k] = { n: X.length, h, base: Math.round(base*100), med: Math.round(mediane(X)), medBase: Math.round(mediane(T)), p: +p.toFixed(4), suit: part(X.slice(0, moitie)) > base + 0.1 && part(X.slice(moitie)) > base + 0.1, der, dep, cette: dep && der > dep && S[dep] ? Math.round((S[der]/S[dep] - 1)*1000)/10 : null }; o[k].net = o[k].suit && p*ESSAIS < 0.05; }
  return o; }
export async function releveNino(prev){ const N = 'https://www.cpc.ncep.noaa.gov/', o = { ...(prev || {}) }, err = []; const essai = async (nom, f) => { try{ await f(); }catch(e){ err.push(nom + ' ' + String(e.message).slice(0, 40)); } }; let R = null;
  await Promise.all([essai('mesure', async () => { R = roniLire(await lire(N + 'data/indices/RONI.ascii.txt')); const { E, encours } = episodesNino(R), K = Object.keys(R).sort(), der = K[K.length - 1]; o.roni = { m: der, v: R[der], avant: R[K[K.length - 2]] }; o.ep = E.map(e => ({ ...e })); o.encours = encours; }),
    essai('semaine', async () => { o.sem = semaineNino(await lire(N + 'data/indices/rel_wksst9120.txt')); }), essai('chances', async () => { o.ch = chancesNino(await lire(N + 'products/analysis_monitoring/enso/roni/strengths/index.php')); }),
    essai('avis', async () => { o.avis = avisNino(await lire(N + 'products/analysis_monitoring/enso_advisory/ensodisc.shtml')); })]);
  if(R && (!o.prix || !o.orAg || Date.now() - (o.prixAt || 0) > 3*86400000)) await essai('prix', async () => { const h = await lire('https://www.worldbank.org/en/research/commodity-markets'), u = (h.match(/https:\/\/thedocs\.worldbank\.org\/[^"'\s]*CMO-Historical-Data-Monthly\.xlsx/) || [])[0]; if(!u) throw new Error('lien absent'); const buf = await lire(u, true), P = ninoPrix(R, prixMondiaux(buf)), Q = prixMondiaux(buf, { or: 'Gold', ag: 'Silver' }); o.orAg = {}; Object.keys(Q.or).filter(m => m >= '2025-10' && Q.ag[m]).forEach(m => { o.orAg[m] = [Q.or[m], Q.ag[m]]; }); if(Object.keys(P).length < 9) throw new Error('incomplet'); o.prix = P; o.prixAt = Date.now(); });
  if(!o.roni) throw new Error(err.join(', ')); return { ...o, v: 2, at: Date.now(), err }; }

// ---- 23/12 (demande du propriétaire) : créations d'entreprises, ménages face à un imprévu, or sous terre, or confié à la Fed ----
// une série par lecture : les remplacements automatiques (13c) s'appliquent. { 'AAAA-MM': nombre }
export const CREA_SERIES = { total: '010755537', micro: '010755410', societes: '010755670' };
export function creationsBilan(S){ const o = {}; const s12 = (M, k) => { let s = 0; for(let i = 0; i < 12; i++){ const v = M[moisPlus(k, -i)]; if(v == null) return null; s += v; } return s; }; const K = Object.keys(S.total).sort(); if(K.length < 60) throw new Error('INSEE : créations trop courtes'); const m = K[K.length - 1]; o.m = m; o.mois = S.total[m]; o.s12 = s12(S.total, m); o.av = s12(S.total, moisPlus(m, -12));
  for(const k of ['micro', 'societes']){ const v = S[k] ? s12(S[k], m) : null; if(v != null) o[k] = v; } if(!(o.s12 > 0)) throw new Error('INSEE : créations incomplètes'); o.ans = {}; for(let y = 2000; y <= +m.slice(0, 4); y++){ const v = s12(S.total, y + '-12'); if(v != null) o.ans[y] = v; } return o; }
export async function releveCreations(){ const S = {}; for(const k of Object.keys(CREA_SERIES)){ try{ const t = await lire('https://bdm.insee.fr/series/sdmx/data/SERIES_BDM/' + CREA_SERIES[k]); S[k] = {}; for(const m of t.matchAll(/TIME_PERIOD="(\d{4}-\d{2})" OBS_VALUE="([\d.]+)"/g)) S[k][m[1]] = +m[2]; }catch(e){ if(k === 'total') throw e; } } return creationsBilan(S); }
// part des ménages qui ne pourraient pas payer une dépense imprévue avec leur propre argent (Eurostat, enquête annuelle officielle)
export function imprevuLire(j){ const D = j.dimension, ix = d => D[d].category.index, T = Object.keys(ix('time')), G = Object.keys(ix('geo')), H = Object.keys(ix('hhcomp')), n = j.id.map((d, i) => j.size[i]), pas = {}; let p = 1; for(let i = n.length - 1; i >= 0; i--){ pas[j.id[i]] = p; p *= n[i]; }
  const v = (h, g, t) => { const x = j.value[ix('hhcomp')[h]*pas.hhcomp + ix('geo')[g]*pas.geo + ix('time')[t]*pas.time]; return x == null ? null : x; }, fr = {}; H.forEach(h => { fr[h] = {}; T.forEach(t => { const x = v(h, 'FR', t); if(x != null) fr[h][t] = x; }); });
  const an = Object.keys(fr.TOTAL || {}).sort().pop(); if(!an) throw new Error('France absente'); const pays = {}; G.filter(g => /^[A-Z]{2}$/.test(g)).forEach(g => { const x = v('TOTAL', g, an); if(x != null) pays[g] = x; }); return { an, fr, pays, ue: G.includes('EU27_2020') ? v('TOTAL', 'EU27_2020', an) : null }; }
const UE27 = 'AT BE BG CY CZ DE DK EE EL ES FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');
export const releveImprevu = async () => imprevuLire(JSON.parse(await lire('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/ilc_mdes04?rskpovth=TOTAL&sinceTimePeriod=2003&' + ['TOTAL', 'A1', 'A1_DCH', 'A1_GE65', 'A2_2LT65', 'A2_DCH2', 'A2_DCH_GE3'].map(h => 'hhcomp=' + h).join('&') + '&geo=EU27_2020&' + UE27.map(g => 'geo=' + g).join('&'))));
// mines d'or et d'argent : fichier annuel officiel du service géologique américain (USGS, publié début février sur ScienceBase)
export function csvStrict(t){ const L = []; let l = [], c = '', q = false; for(let i = 0; i < t.length; i++){ const x = t[i]; if(q){ if(x === '"'){ if(t[i + 1] === '"'){ c += '"'; i++; } else q = false; } else c += x; } else if(x === '"') q = true; else if(x === ','){ l.push(c); c = ''; } else if(x === '\n'){ l.push(c.replace(/\r$/, '')); L.push(l); l = []; c = ''; } else c += x; } if(c || l.length){ l.push(c); L.push(l); } const H = L.shift().map(h => h.replace(/^\uFEFF/, '').trim()); return L.map(x => Object.fromEntries(H.map((h, i) => [h, x[i]]))); }
export function minesLire(t){ const o = {}; for(const x of csvStrict(t)){ const k = { GOLD: 'or', SILVER: 'argent' }[x['MCS chapter']]; if(!k || !/^World Mine Production/.test(x.Section || '') || x.Unit !== 'metric tons') continue; const v = +String(x.Value).replace(/,/g, ''), P = /^Mine production/.test(x.Statistics_detail), R = /^Reserves/.test(x.Statistics_detail); if(!(v > 0) || !(P || R)) continue;
    const M = o[k] = o[k] || { an: 0, prod: {}, avant: {}, res: {} }, y = +x.Year; if(P){ if(y > M.an){ M.avant = M.an === y - 1 ? M.prod : {}; M.prod = {}; M.an = y; } if(y === M.an) M.prod[x.Country] = v; else if(y === M.an - 1) M.avant[x.Country] = v; } else M.res[x.Country] = v; }
  for(const k of ['or', 'argent']) if(!o[k] || !o[k].prod['World total'] || !o[k].res['World total'] || Object.keys(o[k].prod).length < 10) throw new Error('mines illisibles'); return o; }
export async function releveMines(prev){ const S = 'https://www.sciencebase.gov/catalog/', a = new Date().getUTCFullYear(); for(const y of [a, a - 1]){ const j = JSON.parse(await lire(`${S}items?q=${encodeURIComponent(`"Mineral Commodity Summaries ${y} Data Release"`)}&format=json&max=20&fields=title,files`)), it = (j.items || []).find(i => new RegExp(`Mineral Commodity Summaries ${y} Data Release`, 'i').test(i.title)), f = it && (it.files || []).find(x => /Commodities_Data\.csv$/i.test(x.name)); if(!f) continue;
    if(prev && prev.edition === y && prev.taille === f.size && prev.or) return prev; if(!/^https:\/\/www\.sciencebase\.gov\//.test(f.url)) throw new Error('adresse inattendue'); return { edition: y, taille: f.size, ...minesLire(await lire(f.url)) }; } throw new Error('édition absente'); }
// or des autres pays gardé par la Fed (« earmarked gold », tableau 3.13) : compté au prix officiel de 42,2222 $ l'once, donc converti exactement en tonnes
export const orFedTonnes = v => v*1e6/42.2222/OZ_T;
export function orFedLire(h){ const t = String(h).replace(/<!--[\s\S]*?-->/g, ''), i = t.indexOf('Earmarked gold'); if(i < 0) throw new Error('tableau absent'); const d = t.lastIndexOf('<table', i), T = t.slice(d, t.indexOf('</table>', i)), net = x => x.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(), L = (T.match(/<tr[\s\S]*?<\/tr>/g) || []).map(r => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(net));
  const C = [...net(T.slice(0, T.indexOf('Deposits'))).matchAll(/([A-Z][a-z]{2}) (\d{4})|\b(20\d{2})\b/g)].map(m => m[3] ? m[3] + '-12' : `${m[2]}-${String(MOIS_ABR.indexOf(m[1].toUpperCase()) + 1).padStart(2, '0')}`), r = L.find(x => x.some(c => /^Earmarked gold/.test(c))), V = (r || []).slice(1).filter(c => /^\d{1,3},\d{3}$/.test(c)).map(c => +c.replace(',', ''));
  if(C.length < 6 || C.length !== V.length || C.some(c => /-00$/.test(c)) || V.some(v => v < 3000 || v > 15000)) throw new Error('tableau inattendu'); return Object.fromEntries(C.map((c, k) => [c, V[k]])); }
export async function releveOrFed(prev){ const B = 'https://www.federalreserve.gov/data/intlsumm/', h = await lire(B + 'current.htm'), u = (h.match(/forassets\d{8}\.htm/) || [])[0]; if(!u) throw new Error('lien absent'); const M = {}, a = new Date().getUTCFullYear(); let vu = (prev || {}).passe || 0;
  if(vu < a - 1){ for(let y = Math.max(2018, vu + 1); y < a; y++) for(const j of ['0630', '1231']) Object.assign(M, orFedLire(await lire(`${B}forassets${y}${j}.htm`))); vu = a - 1; } // historique : une seule fois (tableaux de juin et de décembre depuis 2018)
  return { M: { ...((prev || {}).M || {}), ...M, ...orFedLire(await lire(B + u)) }, passe: vu, page: u.slice(9, 17) }; }

// ---- 23/12 (demande du propriétaire) : électricité française (éCO2mix, RTE, portail ouvert ODRÉ) ; l'appli relit aussi le direct elle-même (même calcul dans 19h) ----
const ODRE = 'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/';
export function elecDirect(rows){ const L = (rows || []).filter(x => x.consommation > 0 && x.nucleaire != null).sort((a, b) => a.date_heure < b.date_heure ? 1 : -1), x = L[0]; if(!x) return null; const k = ['nucleaire', 'eolien', 'solaire', 'hydraulique', 'gaz', 'bioenergies', 'fioul', 'charbon'], v = {}; k.forEach(c => { v[c] = Math.max(0, x[c] || 0); });
  const pays = {}; ['angleterre', 'espagne', 'italie', 'suisse', 'allemagne_belgique'].forEach(p => { const y = L.find(z => z['ech_comm_' + p] != null); if(y && Date.parse(x.date_heure) - Date.parse(y.date_heure) <= 3600000) pays[p] = y['ech_comm_' + p]; }); const J = L.filter(y => y.ech_physiques != null && Date.parse(x.date_heure) - Date.parse(y.date_heure) < 86400000);
  return { t: Date.parse(x.date_heure), conso: x.consommation, ech: x.ech_physiques, co2: x.taux_co2, v, pays, ech24: J.length >= 80 ? Math.round(J.reduce((s, y) => s + y.ech_physiques, 0)/J.length) : null }; }
// moyennes officielles consolidées par année (MW), déjà regroupées par le portail
export function elecAnnees(rows){ const o = {}; for(const x of rows || []){ const y = +String(x.fin || '').slice(0, 4); if(!(y > 2011) || !(x.n > 4000)) continue; const v = {}; for(const c of ['nucleaire', 'eolien', 'solaire', 'hydraulique', 'gaz', 'bioenergies', 'fioul', 'charbon', 'ech']){ if(!isFinite(x[c]) || x[c] == null) throw new Error('RTE : année incomplète'); v[c] = Math.round(x[c]); } o[y] = { ...v, h: x.n/2, fin: String(x.fin || '').slice(0, 10) }; } if(Object.keys(o).length < 10) throw new Error('RTE : historique trop court'); return o; }
export async function releveElec(prev){ const P = prev || {}, d = elecDirect(JSON.parse(await lire(ODRE + 'eco2mix-national-tr/records?limit=100&order_by=date_heure%20desc&where=consommation%20is%20not%20null')).results); if(!d) throw new Error('RTE : relevé vide'); const o = { direct: d, ans: P.ans, ansAt: P.ansAt };
  if(!P.ans || Date.now() - (P.ansAt || 0) > 20*3600000){ try{ const c = ['nucleaire', 'eolien', 'solaire', 'hydraulique', 'gaz', 'bioenergies', 'fioul', 'charbon'].map(k => `avg(${k}) as ${k}`).join(',') + ',avg(ech_physiques) as ech,count(consommation) as n,max(date_heure) as fin'; o.ans = elecAnnees(JSON.parse(await lire(`${ODRE}eco2mix-national-cons-def/records?select=${encodeURIComponent(c)}&group_by=year(date_heure)&limit=40`)).results); o.ansAt = Date.now(); }catch(e){ if(!P.ans) o.errAns = String(e.message).slice(0, 60); } } return o; }

// ---- 23/12 (demande du propriétaire) : fichiers complets de la Banque des règlements internationaux (BRI), lus au fil de l'eau ----
// Le service direct (stats.bis.org) tombe parfois en panne ; les fichiers complets (data.bis.org/static/bulk) restent servis. Un seul fichier par zip,
// environ 480 Mo une fois ouvert : jamais chargé en entier. `lignes(texte)` reçoit chaque ligne ; une note officielle peut contenir des retours à la ligne, d'où la lecture par le début de ligne.
async function briFichier(nom, colonnes, lignes, prev){ const u = `https://data.bis.org/static/bulk/${nom}_csv_flat.zip`, r = await fetch(u, { headers: { 'user-agent': UA_FRANC }, signal: AbortSignal.timeout(120000) }); if(!r.ok) throw new Error('data.bis.org ' + r.status); const jm = Date.parse(r.headers.get('last-modified') || ''), etag = jm ? new Date(jm).toISOString().slice(0, 10) + (/"([0-9a-f]+)-/.exec(r.headers.get('etag') || '') || ['', ''])[1] : ''; // jour + taille : l'empreinte complète change d'un serveur à l'autre
  if(prev && etag && prev === etag){ await r.body.cancel(); return null; }
  const zip = Buffer.from(await r.arrayBuffer()); if(zip.readUInt32LE(0) !== 0x04034b50 || zip.readUInt16LE(8) !== 8) throw new Error('BRI : fichier inattendu'); const { createInflateRaw } = await import('node:zlib'), inf = createInflateRaw(); let reste = '', tete = true; const dec = new TextDecoder();
  await new Promise((ok, ko) => { inf.on('data', b => { try{ const L = (reste + dec.decode(b, { stream: true })).split('\n'); reste = L.pop(); for(const l of L){ if(tete){ tete = false; if(!l.replace(/^\uFEFF/, '').startsWith(colonnes)) throw new Error('BRI : colonnes changées'); } else lignes(l); } }catch(e){ ko(e); inf.destroy(); } }); inf.on('end', ok); inf.on('error', ko); inf.end(zip.subarray(30 + zip.readUInt16LE(26) + zip.readUInt16LE(28))); });
  if(reste) lignes(reste); return etag; }
// taux directeurs de toutes les banques centrales suivies par la BRI : chaque jour → liste des changements { pays: [[date, taux], …] } et dernier jour connu
export function tauxLigne(S, l){ const m = /^dataflow,BIS:WS_CBPOL[^,]*,[A-Z],D: [^,]*,([A-Z0-9]{2}): (?:"[^"]*"|[^,]*),(\d{4}-\d{2}-\d{2}),(-?[\d.]+(?:[eE]-?\d+)?),/.exec(l); if(!m) return; const v = +m[3], s = S[m[1]] = S[m[1]] || { L: [], fin: '' }; if(m[2] < s.fin) throw new Error('BRI : dates en désordre'); s.fin = m[2]; const d = s.L[s.L.length - 1]; if(!d || Math.abs(d[1] - v) > 1e-9) s.L.push([m[2], v]); }
const jPlus = (d, n) => new Date(Date.parse(d) + n*86400000).toISOString().slice(0, 10), anPlus = (d, n) => moisPlus(d.slice(0, 7), 12*n) + d.slice(7).replace('-29', '-28');
export function voteTaux(S){ const der = Object.values(S).map(s => s.fin).sort().pop(), pays = {}, a = (s, d) => { let v = null; for(const x of s.L){ if(x[0] > d) break; v = x[1]; } return v; }; if(!der) throw new Error('BRI : taux absents');
  for(const k of Object.keys(S)){ const s = S[k]; if(s.fin < jPlus(der, -120)) continue; const n = s.L.length, c = s.L[n - 1], p = s.L[n - 2]; pays[k] = { v: c[1], fin: s.fin, ...(p ? { le: c[0], de: p[1] } : {}), an: a(s, anPlus(s.fin, -1)), ...(k === 'US' ? { ch: s.L.map((x, i) => i ? [x[0], s.L[i - 1][1], x[1]] : null).filter(x => x && x[0] >= anPlus(der, -1)) } : {}) }; } if(Object.keys(pays).length < 25) throw new Error('BRI : trop peu de banques centrales');
  // vote : taux d'aujourd'hui comparé à celui d'il y a 3 mois, pour les banques suivies à cette date-là (rien ne regarde l'avenir)
  const vote = d => { const o = { h: 0, b: 0, n: 0 }, d3 = moisPlus(d.slice(0, 7), -3) + '-' + (d.slice(8) > '28' ? '28' : d.slice(8)); for(const s of Object.values(S)){ if(s.fin < (d === der ? jPlus(der, -120) : d)) continue; const x = a(s, d), y = a(s, d3); if(x == null || y == null) continue; o.n++; if(x > y + 1e-9) o.h++; else if(x < y - 1e-9) o.b++; } return o; }, H = {}; for(let m = '2000-01'; m < der.slice(0, 7); m = moisPlus(m, 1)){ const v = vote(jPlus(moisPlus(m, 1) + '-01', -1)); H[m] = [v.h, v.b, v.n]; }
  return { der, pays, vote: vote(der), H }; }
export async function releveTauxMonde(prev){ const S = {}, etag = await briFichier('WS_CBPOL', 'STRUCTURE,STRUCTURE_ID,ACTION,FREQ:Frequency,REF_AREA:Reference area,TIME_PERIOD:Time period or range,OBS_VALUE:Observation Value,', l => tauxLigne(S, l), prev && prev.pays && (prev.pays.US || {}).ch ? prev.etag : ''); return etag == null ? prev : { ...voteTaux(S), etag }; }
// monnaies face au dollar : cours du jour quand il existe, sinon fin de mois ; comparés à un an et cinq ans avant
export function monnaieLigne(S, l, depuis){ const m = /^dataflow,BIS:WS_XRU[^,]*,[A-Z],([DM]): [^,]*,([A-Z0-9]{2}): (?:"[^"]*"|[^,]*),([A-Z]{3}): (?:"[^"]*"|[^,]*),([A-Z]): [^,]*,(\d{4}-\d{2}(?:-\d{2})?),([\d.]+(?:[eE][+-]?\d+)?),/.exec(l); if(!m || !(+m[6] > 0) || m[5] < depuis || (m[1] === 'M' && m[4] !== 'E')) return; const k = m[2] + m[3], s = S[k] = S[k] || {}; const j = m[1] === 'D' ? m[5] : jPlus(moisPlus(m[5], 1) + '-01', -1); if(m[1] === 'D' || s[j] == null) s[j] = +m[6]; }
export function monnaiesBilan(S){ const M = {}, der = Object.values(S).flatMap(s => Object.keys(s)).reduce((a, b) => a > b ? a : b, ''); if(!der) throw new Error('BRI : monnaies absentes');
  for(const k of Object.keys(S)){ const D = Object.keys(S[k]).sort(), fin = D[D.length - 1], c = k.slice(2); if(c === 'USD' || fin < jPlus(der, -200)) continue; const le = d => { const x = D.filter(y => y <= d).pop(); return x && x >= jPlus(d, -12) ? x : null; }, P3 = D.slice(-4, -1), o = { p: k.slice(0, 2), d: fin, v: S[k][fin] }; if(P3.length === 3 && P3.every(x => Math.abs(S[k][x]/S[k][fin] - 1) > 0.15)) o.seul = 1; // saut vu sur un seul relevé : à confirmer
    for(const [n, a] of [[1, 'un'], [5, 'cinq']]){ const x = le(anPlus(fin, -n)); if(x){ const r = S[k][x]/S[k][fin]; if(r < 2.5) o[a] = [Math.round((r - 1)*1000)/10, x]; } } // une hausse énorme = monnaie remplacée par une nouvelle (zéros retirés) : pas comparable
    if(!o.un) continue; if(!M[c] || M[c].d < o.d || (M[c].d === o.d && o.p === ({ EUR: 'XM', XOF: 'CI', XAF: 'CM' })[c])) M[c] = o; } if(Object.keys(M).length < 60) throw new Error('BRI : trop peu de monnaies'); return { der, M }; }
// or en dollars à une date passée : cours officiel de la banque centrale de Pologne (or en zlotys ÷ dollar en zlotys)
async function orLe(d, C){ if(C[d]) return C[d]; const f = async u => JSON.parse(await lire(`https://api.nbp.pl/api/${u}/${jPlus(d, -9)}/${d}/?format=json`)), G = await f('cenyzlota'), U = (await f('exchangerates/rates/a/usd')).rates; for(const g of G.reverse()){ const u = U.find(x => x.effectiveDate === g.data); if(u && g.cena > 0) return C[d] = Math.round(g.cena/u.mid*ONCE*100)/100; } throw new Error('or absent'); }
export async function releveMonnaies(prev){ const S = {}, dep = `${new Date().getUTCFullYear() - 6}-06`, P = prev || {}, etag = await briFichier('WS_XRU', 'STRUCTURE,STRUCTURE_ID,ACTION,FREQ:Frequency,REF_AREA:Reference area,CURRENCY:Currency,COLLECTION:Collection,TIME_PERIOD:Time period or range,OBS_VALUE:Observation Value,', l => monnaieLigne(S, l, dep), P.M ? P.etag : ''), b = etag == null ? { der: P.der, M: P.M } : monnaiesBilan(S), C = {}; Object.assign(C, P.or);
  const util = new Set(Object.values(b.M).flatMap(x => [x.d, (x.un || [])[1], (x.cinq || [])[1]].filter(Boolean))), F = [...util].filter(d => !C[d]); let rate = 0; await Promise.all([0, 1, 2, 3].map(async () => { while(F.length && rate < 4){ const d = F.shift(); try{ await orLe(d, C); }catch(e){ rate++; } } })); // 4 dates à la fois, chaque date lue une seule fois puis gardée
  Object.keys(C).forEach(d => { if(!util.has(d)) delete C[d]; }); return { ...b, or: C, etag: etag == null ? P.etag : etag }; }
// solidité des grandes banques surveillées par la BCE : { pays: { 'AAAA-Tn': valeur } }
export const BANQ_CODES = { solide: 'I4008', douteux: 'I7000', rentable: 'I2003' };
export function banquesLire(L){ const o = {}; for(const x of L){ const m = /^SUP\.Q\.([A-Z0-9]{2,3})\.W0\._Z\.(I\d{4})\./.exec(x.KEY), k = m && Object.keys(BANQ_CODES).find(c => BANQ_CODES[c] === m[2]), v = parseFloat(x.OBS_VALUE); if(!k || !isFinite(v) || !/^\d{4}-Q\d$/.test(x.TIME_PERIOD)) continue; ((o[k] = o[k] || {})[m[1]] = o[k][m[1]] || {})[x.TIME_PERIOD.replace('Q', 'T')] = v; } return o; }
export async function releveSolidite(){ const cle = (p, i) => `https://data-api.ecb.europa.eu/service/data/SUP/Q.${p}.W0._Z.${i}._T.SII._Z._Z._Z.PCT.C?startPeriod=2015-Q1&format=csvdata&detail=dataonly`, T = []; for(const i of Object.values(BANQ_CODES)) T.push(...csvLignes(await lire(cle('FR', i))).map(x => ({ ...x, KEY: `SUP.Q.FR.W0._Z.${i}.` }))); // France : une série par lecture, pour les remplacements automatiques (13c)
  T.push(...csvLignes(await lire(cle('DE+IT+ES+NL+B01', Object.values(BANQ_CODES).join('+'))))); const o = banquesLire(T); for(const k of ['solide', 'douteux']) if(!o[k] || !o[k].FR || Object.keys(o[k].FR).length < 20) throw new Error('BCE : banques illisibles'); return o; }

// ---- or des banques centrales (FMI, données IRFCL : volume d'or en onces) ----
export async function releveOrBanques(){
  const t = await lire('https://api.imf.org/external/sdmx/2.1/data/IMF.STA,IRFCL/.IRFCLDT1_IRFCL56V_FTO.S1XS1311.M?startPeriod=2005-01');
  const net = {}, pays = {}, exclus = [];
  for(const [, a, b] of t.matchAll(/<Series ([^>]*)>([\s\S]*?)<\/Series>/g)){
    const c = (a.match(/COUNTRY="([^"]+)"/) || [])[1]; if(!c || !/^[A-Z]{3}$/.test(c)) continue; // pas les regroupements (zone euro…)
    const o = [...b.matchAll(/TIME_PERIOD="(\d{4})-M(\d{2})"[^>]*OBS_VALUE="([^"]+)"/g)].map(m => [m[1] + '-' + m[2], +m[3]]).sort();
    if(!o.length || Math.max(...o.map(x => x[1])) > 3e8){ exclus.push(c); continue; } // unité visiblement fausse (plus que les États-Unis)
    for(let i = 1; i < o.length; i++){ const [ka, va] = o[i - 1], [kb, vb] = o[i];
      if(va <= 0 || moisPlus(ka, 1) !== kb) continue;
      if(Math.abs(vb / va - 1) > 0.25 && Math.abs(vb - va) > 2e6) continue; // saut aberrant (changement de méthode)
      net[kb] = (net[kb] || 0) + (vb - va) / OZ_T; pays[kb] = (pays[kb] || 0) + 1; }
  }
  const ks = Object.keys(net).sort(); if(ks.length < 60) throw new Error('FMI : historique trop court');
  // le dernier mois n'est gardé que si assez de pays ont déjà répondu (sinon il paraîtrait faussement faible)
  const ref = Math.max(...ks.slice(-14, -2).map(k => pays[k])); while(ks.length && pays[ks[ks.length - 1]] < ref * 0.85) ks.pop();
  const mois = {}; ks.forEach(k => { mois[k] = Math.round(net[k] * 10) / 10; });
  return { at: Date.now(), mois, pays: pays[ks[ks.length - 1]], exclus: exclus.length };
}

// ---- or des ETF (fichier Excel du SPDR Gold Trust) ----
// .xlsx = archive zip : on lit les textes partagés et les feuilles, puis la colonne « Tonnes of Gold »
function zipFichiers(buf, motif = /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/){
  const out = {}; let e = -1;
  for(let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if(buf.readUInt32LE(i) === 0x06054b50){ e = i; break; }
  if(e < 0) throw new Error('fichier Excel illisible');
  let p = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for(let k = 0; k < n; k++){
    const meth = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const nom = buf.subarray(p + 46, p + 46 + nl).toString('utf8'), deb = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), d = buf.subarray(deb, deb + cs);
    if(motif.test(nom)) out[nom] = (meth === 0 ? d : inflateRawSync(d)).toString('utf8');
    p += 46 + nl + xl + cl;
  }
  return out;
}
const MOIS_EN = { Jan:1, Feb:2, Mar:3, Apr:4, May:5, Jun:6, Jul:7, Aug:8, Sep:9, Oct:10, Nov:11, Dec:12 };
export function lireGld(buf){
  const F = zipFichiers(buf), ss = [...(F['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  const val = c => { const v = (c.match(/<v>([^<]*)<\/v>/) || [])[1]; if(v == null) return (c.match(/<t[^>]*>([^<]*)<\/t>/) || [])[1] ?? null; return /t="s"/.test(c) ? ss[+v] : v; };
  for(const [nom, x] of Object.entries(F)){ if(!nom.includes('worksheets')) continue;
    let iT = -1; const jours = [];
    for(const [, ligne] of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)){
      const cel = [...ligne.matchAll(/<c r="([A-Z]+)\d+"([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(m => ({ col: m[1], v: val(m[2] + '>' + (m[3] || '')) }));
      if(iT < 0){ const h = cel.find(c => /Tonnes of Gold/i.test(c.v || '')); if(h) iT = h.col; continue; }
      const d = (cel.find(c => c.col === 'A') || {}).v, t = parseFloat((cel.find(c => c.col === iT) || {}).v);
      const m = String(d || '').match(/^(\d{1,2})-([A-Z][a-z]{2})-(\d{4})$/); if(!m || !isFinite(t) || t <= 0) continue;
      jours.push([`${m[3]}-${String(MOIS_EN[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`, t]);
    }
    if(jours.length > 1000){ const mois = {}; jours.forEach(([d, t]) => { mois[d.slice(0, 7)] = Math.round(t * 10) / 10; }); return { mois, recents: jours.slice(-40).map(([d, t]) => [d, Math.round(t * 10) / 10]) }; }
  }
  throw new Error('GLD : colonne des tonnes introuvable');
}
export async function releveOrEtf(){ return { at: Date.now(), ...lireGld(await lire('https://api.spdrgoldshares.com/api/v1/historical-archive?product=gld&exchange=NYSE&lang=en', true)) }; }

// ---- achats et ventes des dirigeants (openinsider.com) ----
function lignesInities(h){
  const out = [];
  for(const [, tr] of h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)){
    const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
    // la colonne « Trade Type » change de place selon la page (colonnes société et secteur en plus sur les listes du marché)
    const iT = td.findIndex(x => /^[PS] - /.test(x)); if(iT < 6 || td.length < iT + 6) continue;
    out.push({ d: td[2], s: td[3].split(/[>\s]/).pop(), qui: td[iT - 2], t: td[iT][0], v: Math.abs(parseFloat(td[iT + 5].replace(/[$,+]/g, ''))) || 0 });
  }
  return out;
}
// tout le marché : nombre d'achats et de ventes déclarés sur 7 jours (le rapport achats / total est gardé semaine après semaine)
export async function releveInitiesMarche(avant){
  const [p, s] = await Promise.all(['xp=1', 'xs=1'].map(q => lire(`http://openinsider.com/screener?s=&fd=7&${q}&cnt=2000`).then(lignesInities)));
  const nP = p.filter(x => x.t === 'P').length, nS = s.filter(x => x.t === 'S').length; if(nP + nS < 20) throw new Error('openinsider : trop peu de lignes');
  const jour = new Date().toISOString().slice(0, 10), hist = ((avant && avant.hist) || []).filter(x => x.d < jour).slice(-160);
  if(!hist.length || Date.parse(jour) - Date.parse(hist[hist.length - 1].d) >= 6.5 * 86400000) hist.push({ d: jour, p: nP, s: nS });
  return { at: Date.now(), p: nP, s: nS, vp: Math.round(p.filter(x => x.t === 'P').reduce((a, x) => a + x.v, 0)), vs: Math.round(s.filter(x => x.t === 'S').reduce((a, x) => a + x.v, 0)), hist };
}
// actions américaines de ta liste de suivi : achats et ventes des 6 derniers mois (les ETF n'ont pas de dirigeants : ignorés)
export async function releveInitiesListe(symboles){
  const out = { at: Date.now(), s: {} };
  for(const s of symboles.filter(x => /^[A-Z]{1,5}$/.test(x)).slice(0, 15)){
    try{ const L = lignesInities(await lire(`http://openinsider.com/screener?s=${s}&fd=182&xp=1&xs=1&cnt=500`)).filter(x => x.s === s);
      const P = L.filter(x => x.t === 'P'), S = L.filter(x => x.t === 'S');
      out.s[s] = { p: P.length, s: S.length, vp: Math.round(P.reduce((a, x) => a + x.v, 0)), vs: Math.round(S.reduce((a, x) => a + x.v, 0)), der: P.length ? P[0].d : null, qui: P.length ? P[0].qui.slice(0, 60) : null };
    }catch(e){}
    await new Promise(r => setTimeout(r, 1200));
  }
  return out;
}

// ---- défaillances d'entreprises en France (INSEE) ----
// 22/12 : la série mensuelle corrigée (001656092) a été arrêtée par l'INSEE en juillet 2026 ; remplacée par son total officiel sur 12 mois
// (001656101, depuis 1990), affiché tel quel, sans calcul. Les 2 mois plus récents viennent de la Banque de France (Webstat, BDF_SERIES.faillites), ajoutés par defBilan dans l'appli.
export async function releveDefaillances(){
  const t = await lire('https://bdm.insee.fr/series/sdmx/data/SERIES_BDM/001656101');
  const cumul = {}; for(const m of t.matchAll(/TIME_PERIOD="(\d{4}-\d{2})" OBS_VALUE="([\d.]+)"/g)) cumul[m[1]] = +m[2];
  if(Object.keys(cumul).length < 120) throw new Error('INSEE : historique trop court');
  return { at: Date.now(), cumul };
}

// ---- Europe et France (17/10) : inflation hors tabac (INSEE), €STR, stress financier (BCE), taux des crédits immobiliers ----
async function bce(cle){
  const t = await lire(`https://data-api.ecb.europa.eu/service/data/${cle}?format=csvdata`), L = t.trim().split(/\r?\n/), h = L[0].split(','), iT = h.indexOf('TIME_PERIOD'), iV = h.indexOf('OBS_VALUE');
  if(iT < 0 || iV < 0) throw new Error('BCE : format inattendu'); return L.slice(1).map(l => l.split(',')).map(c => [c[iT], +c[iV]]).filter(x => x[0] && isFinite(x[1]));
}
const moyMois = rows => { const S = {}, N = {}; rows.forEach(([d, v]) => { const k = d.slice(0, 7); S[k] = (S[k] || 0) + v; N[k] = (N[k] || 0) + 1; }); const o = {}; Object.keys(S).forEach(k => { o[k] = Math.round(S[k] / N[k] * 10000) / 10000; }); return o; };
export async function releveEurope(){
  const o = { at: Date.now() };
  // 28/11 : 3 essais, attributs lus dans n'importe quel ordre, et la raison d'un échec est gardée (journal du robot)
  try{ const t = await lireEssais('https://bdm.insee.fr/series/sdmx/data/SERIES_BDM/011814056'); const m = {}; for(const x of t.matchAll(/<Obs [^>]*TIME_PERIOD="(\d{4}-\d{2})"[^>]*OBS_VALUE="([\d.]+)"/g)) m[x[1]] = +x[2]; if(Object.keys(m).length > 200) o.ipc = m; else o.errIpc = `INSEE : ${Object.keys(m).length} mois lus seulement`; }catch(e){ o.errIpc = 'INSEE : ' + String(e.message || e).slice(0, 60); }
  try{ const r = await bce('EST/B.EU000A2X2A25.WT'); o.estr = moyMois(r); o.estrDer = r[r.length - 1]; }catch(e){}
  try{ const r = await bce('CISS/D.U2.Z0Z.4F.EC.SS_CIN.IDX'); o.ciss = moyMois(r); o.cissDer = r[r.length - 1]; }catch(e){}
  try{ const r = await bce('MIR/M.FR.B.A2C.A.R.A.2250.EUR.N'); o.immo = Object.fromEntries(r); }catch(e){}
  try{ const r = await bce('MIR/M.FR.B.L21.A.R.A.2250.EUR.N'); o.depot = Object.fromEntries(r); }catch(e){} // 28/11 : taux des comptes courants des ménages (historique)
  if(!o.ipc && !o.estr && !o.ciss && !o.immo) throw new Error('INSEE et BCE injoignables');
  return o;
}

// ---- 23/10 : nouvelles données (relevées une fois par jour, chacune de son côté ; prev = relevé précédent, pour garder l'historique accumulé) ----
// taux à 1 an de la zone euro (BCE), confiance des ménages, climat des affaires, prix des logements anciens (INSEE), prix à la pompe
// en France (bulletin pétrolier hebdomadaire de la Commission européenne), prix de l'or à Shanghai (SGE), or et argent dans les coffres
// de Londres (LBMA), réseau Bitcoin (blockchain.info), dollars numériques (DefiLlama), taux de financement des paris sur le Bitcoin (OKX),
// part du Bitcoin dans toute la crypto (CoinGecko, notée chaque jour)
const insee = async id => { const t = await lire(`https://bdm.insee.fr/series/sdmx/data/SERIES_BDM/${id}?startPeriod=1990-01`), o = {};
  for(const m of t.matchAll(/TIME_PERIOD="(\d{4}-(?:\d{2}|Q\d))" OBS_VALUE="([\d.\-]+)"/g)) o[m[1]] = +m[2]; if(Object.keys(o).length < 40) throw new Error('INSEE ' + id + ' : trop court'); return o; };
const garder = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-n));
export function lireCarburants(buf){ // feuille « Prices with taxes » : colonnes FR_price_with_tax_euro95 et _diesel, en € pour 1 000 litres
  const F = zipFichiers(buf), ss = [...(F['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  const x = F['xl/worksheets/sheet1.xml']; if(!x) throw new Error('bulletin pétrolier illisible');
  let cE = null, cD = null; const out = [];
  for(const [, ligne] of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)){
    const cel = {}; for(const m of ligne.matchAll(/<c r="([A-Z]+)\d+"([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)){ const v = ((m[3] || '').match(/<v>([^<]*)<\/v>/) || [])[1]; if(v != null) cel[m[1]] = /t="s"/.test(m[2]) ? ss[+v] : v; }
    if(!cE){ for(const [c, v] of Object.entries(cel)){ if(v === 'FR_price_with_tax_euro95') cE = c; if(v === 'FR_price_with_tax_diesel') cD = c; } continue; }
    const j = +cel.A, e = parseFloat(cel[cE]), d = parseFloat(cel[cD]); if(!(j > 30000 && j < 80000) || !(e > 300)) continue;
    out.push([new Date(Date.UTC(1899, 11, 30) + j*86400000).toISOString().slice(0, 10), +(e/1000).toFixed(3), isFinite(d) ? +(d/1000).toFixed(3) : null]);
  }
  if(out.length < 200) throw new Error('prix à la pompe : historique trop court'); return out.sort((a, b) => a[0] < b[0] ? -1 : 1);
}
// 22/11 (soir) : Energy-Charts limite le nombre de demandes (« 429 ») et coupe parfois la connexion (« fetch failed ») : une pause de 2 s
// entre deux demandes, et 2 essais (8 s d'attente) avant d'abandonner pour ce passage ; ce qui a déjà été lu est gardé (repris au passage suivant)
// 02/01 : site en panne (504 au bout de longues secondes) : un seul nouvel essai, seulement si la réponse a été rapide, puis plus rien pendant ce passage
let ecPanne = null;
async function lireEC(url){ if(ecPanne) throw new Error(ecPanne); let e0; for(const att of [0, 8000]){ const t0 = Date.now(); if(att) await new Promise(r => setTimeout(r, att)); await new Promise(r => setTimeout(r, 2000));
  try{ return await lire(url); }catch(e){ e0 = e; if(!/ 429$| 5\d\d$|fetch failed|timeout|aborted/i.test(String(e.message))) throw e; if(Date.now() - t0 > 20000) break; } } ecPanne = String(e0.message); throw e0; }
export async function releveNouveaux(prev){
  const o = { ...(prev || {}) }, vieux = (k, h = 20) => !o[k] || !o[k].at || Date.now() - o[k].at > h*3600000, err = [];
  // 02/01 : quatre relevés à la fois (avant : l'un après l'autre, un site en panne faisait attendre tous les autres) ; les deux d'Energy-Charts restent l'un derrière l'autre.
  // Un site qui a fait attendre plus de 20 secondes pour rien n'est redemandé qu'au bout de 40 minutes (`pause`).
  const file = [], faire = async ([k, f]) => { const t0 = Date.now(); try{ o[k] = { ...(await f(o[k])), at: Date.now() }; if(o.pause) delete o.pause[k]; }catch(e){ err.push(k + ' : ' + e.message); if(Date.now() - t0 > 20000) o.pause = { ...(o.pause || {}), [k]: Date.now() }; } };
  const essai = (k, f, h) => { if(vieux(k, h) && !(o.pause && Date.now() - (o.pause[k] || 0) < 40*60000)) file.push([k, f]); };
  essai('eu1a', async () => { const r = await bce('YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_1Y'); return { mois: moyMois(r), der: r[r.length - 1] }; });
  essai('insee', async () => ({ menages: await insee('001587668'), affaires: await insee('001565530'), logements: await insee('010567059') }));
  essai('carbu', async () => ({ sem: lireCarburants(await lire('https://energy.ec.europa.eu/document/download/906e60ca-8b6a-44e7-8589-652854d2fd3f_en?filename=Weekly_Oil_Bulletin_Prices_History_maticni_4web.xlsx', true)).slice(-1100) }), 70);
  essai('sge', async () => { const r = await fetch('https://en.sge.com.cn/graph/DayilyJzj', { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'start=&end=', signal: AbortSignal.timeout(60000) });
    if(!r.ok) throw new Error('SGE ' + r.status); const d = await r.json(), z = (d.zp || []).filter(x => x && x[1] > 0).map(x => [new Date(x[0] + 8*3600000).toISOString().slice(0, 10), x[1]]);
    if(z.length < 500) throw new Error('SGE : historique trop court'); return { jours: z.slice(-2600) }; });
  essai('lbma', async p => { const t = (await lire('https://www.lbma.org.uk/prices-and-data/london-vault-data')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    const m = t.match(/As at end (\w+) (\d{4}), the amount of gold held in London vaults was ([\d,.]+) tonnes(?: \(a ([\d.]+)% (increase|decrease))?[\s\S]{0,300}?([\d,.]+) tonnes of silver(?: \(a ([\d.]+)% (increase|decrease))?/i); if(!m) throw new Error('LBMA : page changée');
    const mo = { january:1, february:2, march:3, april:4, may:5, june:6, july:7, august:8, september:9, october:10, november:11, december:12 }[m[1].toLowerCase()]; if(!mo) throw new Error('LBMA : mois illisible');
    const k = `${m[2]}-${String(mo).padStart(2, '0')}`, hist = { ...((p && p.hist) || {}) }; const pc = (v, sens) => v == null ? null : (sens === 'decrease' ? -1 : 1)*+v; hist[k] = { or: +m[3].replace(/,/g, ''), orPc: pc(m[4], m[5]), ag: +m[6].replace(/,/g, ''), agPc: pc(m[7], m[8]) }; return { hist: garder(hist, 240) }; });
  essai('btc', async () => { const ch = async n => { const d = JSON.parse(await lire(`https://api.blockchain.info/charts/${n}?timespan=3years&format=json&sampled=true`)); return (d.values || []).map(v => [new Date(v.x*1000).toISOString().slice(0, 10), +(+v.y).toPrecision(5)]); };
    return { hash: await ch('hash-rate'), frais: await ch('transaction-fees-usd'), adr: await ch('n-unique-addresses') }; });
  essai('stable', async () => { const d = JSON.parse(await lire('https://stablecoins.llama.fi/stablecoincharts/all')), L = d.map(x => [new Date(+x.date*1000).toISOString().slice(0, 10), Math.round((x.totalCirculatingUSD && x.totalCirculatingUSD.peggedUSD) || 0)/1e6]).filter(x => x[1] > 0);
    if(L.length < 365) throw new Error('DefiLlama : historique trop court'); const mois = {}; L.forEach(([d, v]) => { mois[d.slice(0, 7)] = Math.round(v); }); return { mois, jours: L.slice(-400).map(([d, v]) => [d, Math.round(v)]) }; });
  essai('fin', async () => { const d = JSON.parse(await lire('https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=100')), L = (d.data || []).map(x => [+x.fundingTime, +x.realizedRate || +x.fundingRate]).filter(x => isFinite(x[1])).sort((a, b) => a[0] - b[0]);
    if(L.length < 20) throw new Error('OKX : trop peu de relevés'); return { pts: L.map(([t, r]) => [new Date(t).toISOString().slice(0, 16), +(r*100).toFixed(5)]) }; }, 6);
  essai('dom', async p => { const d = JSON.parse(await lire('https://api.coingecko.com/api/v3/global')).data, b = d && d.market_cap_percentage && d.market_cap_percentage.btc; if(!(b > 0)) throw new Error('CoinGecko : part du Bitcoin absente');
    const hist = { ...((p && p.hist) || {}) }; hist[new Date().toISOString().slice(0, 10)] = +b.toFixed(2); return { hist: garder(hist, 1100), stable: d.market_cap_percentage.usdt != null ? +(d.market_cap_percentage.usdt + (d.market_cap_percentage.usdc || 0)).toFixed(2) : null }; }, 12);
  // 30/10 : liquidations sur le Bitcoin (OKX ne donne que les dernières 24 h : le robot additionne jour par jour, à chaque passage)
  essai('liq', async p => liqReleve(p), 0.2);
  // 30/10 : ton des communiqués de la Fed et de la BCE (mots qui poussent vers des taux plus hauts ou plus bas), relu toutes les 6 h
  essai('ton', async p => tonReleve(p), o.ton && o.ton.plein !== true ? 0.2 : 6); // tant que l'historique n'est pas complet : à chaque passage
  // 11/11 : grandes annonces de la semaine (États-Unis, zone euro) avec le chiffre attendu par les économistes et le précédent
  essai('cal', async p => calReleve(p), 6);
  // 11/11 : activité réelle (onglet 🏭) : avions en vol à chaque passage (pas d'historique gratuit : il se construit), électricité
  essai('avions', async p => avionsReleve(p), 0.33);
  essai('elec', async p => elecReleve(p), o.elec && o.elec.plein ? 5 : 0.33); // tant que l'historique n'est pas rattrapé : à chaque passage
  // 11/11 (soir) : ventes à découvert (FINRA, chaque séance ; historique rattrapé sur 1 an) et plus grandes fortunes (Forbes, en direct)
  essai('short', async p => shortReleve(p), o.short && o.short.plein ? 6 : 0.33);
  // 22/12 : enchères à 10 ans du Trésor américain (service officiel TreasuryDirect ; l'autre fichier officiel est arrêté depuis octobre)
  essai('ench', async p => enchReleve(p), 3);
  essai('fortunes', async p => fortunesReleve(p), 2);
  essai('lic', async p => licReleve(p), o.lic && o.lic.plein ? 12 : 0.33);
  // 17/11 : onglet 🏭, nouvelles mesures : niveau du Rhin, prix de l'électricité, vols en Europe, torchères des sites pétroliers
  essai('rhin', async p => rhinReleve(p), 6);
  essai('prix', async p => prixReleve(p), o.prix && o.prix.plein ? 6 : 0.33);
  essai('euro', async p => euroReleve(p), o.euro && o.euro.plein ? 20 : 0.33);
  essai('feux', async p => feuxReleve(p), 12);
  const lies = file.filter(x => x[0] === 'elec' || x[0] === 'prix'), libres = file.filter(x => !lies.includes(x));
  await Promise.all([(async () => { for(const x of lies) await faire(x); })(), ...[1, 2, 3].map(async () => { while(libres.length) await faire(libres.shift()); })]);
  return { o, err };
}
export function enchLire(J, p){ const H = {}; ((p && p.L) || []).forEach(x => { H[x.d] = x; }); let n = 0;
  for(const x of J || []){ const d = String(x.competitiveAuctionCloseDate || x.auctionDate || '').slice(0, 10), b = +x.bidToCoverRatio, y = +x.highYield;
    if(x.originalSecurityTerm !== '10-Year' || x.type !== 'Note' || !/^\d{4}-\d\d-\d\d$/.test(d) || !(b > 0.5 && b < 10) || !(y > -2 && y < 25)) continue; H[d] = { d, b, y }; n++; }
  if(!n) throw new Error('Trésor : aucune enchère à 10 ans lue'); return { L: Object.keys(H).sort().map(k => H[k]) }; }
async function enchReleve(p){ return enchLire(JSON.parse(await lire('https://www.treasurydirect.gov/TA_WS/securities/auctioned?format=json&type=Note&days=120')), p); }
const jourParis = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
async function liqReleve(p){
  const prev = p || {}, j = { ...(prev.j || {}) }, inc = new Set(prev.inc || []), der0 = prev.der || 0, maint = Date.now();
  let der = der0, plusVieux = Infinity;
  // contrat USDT : 0,01 BTC (valeur = taille × 0,01 × prix) ; contrat USD : 100 $ par contrat
  for(const [uly, val] of [['BTC-USDT', (sz, px) => sz*0.01*px], ['BTC-USD', sz => sz*100]]){
    let apres = null, fin = false;
    for(let page = 0; page < 70 && !fin; page++){
      const d = JSON.parse(await lire(`https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=${uly}&state=filled&limit=100` + (apres ? `&after=${apres}` : '')));
      if(d.code !== '0') throw new Error('OKX liquidations : ' + (d.msg || d.code));
      const L = (d.data && d.data[0] && d.data[0].details) || []; if(!L.length) break;
      for(const x of L){ const t = +x.ts; if(t <= der0){ fin = true; continue; } const v = val(+x.sz, +x.bkPx); if(!(v > 0)) continue;
        const k = jourParis(t), c = j[k] || (j[k] = { l: 0, s: 0 }); x.posSide === 'long' ? c.l += v : c.s += v; der = Math.max(der, t); plusVieux = Math.min(plusVieux, t); }
      apres = Math.min(...L.map(x => +x.ts)); await new Promise(r => setTimeout(r, 150));
    }
  }
  // journées pas entièrement couvertes (premier relevé, ou robot arrêté plus de 24 h) : marquées incomplètes
  const debut = der0 || (isFinite(plusVieux) ? plusVieux : maint);
  if(!der0) inc.add(jourParis(debut));
  else if(isFinite(plusVieux) && plusVieux - der0 > 3600000){ for(let t = der0; t <= plusVieux; t += 3600000) inc.add(jourParis(t)); inc.add(jourParis(plusVieux)); }
  Object.values(j).forEach(c => { c.l = Math.round(c.l); c.s = Math.round(c.s); });
  const jj = garder(j, 800), garde = new Set(Object.keys(jj));
  return { j: jj, inc: [...inc].filter(k => garde.has(k)).sort(), der: Math.max(der, der0), debut: prev.debut || debut };
}

// ---- ton des banques centrales (30/10) : chaque communiqué de décision est lu une seule fois, puis gardé ----
// mots et expressions comptés (en anglais, langue des communiqués) ; « ferme » = vers des taux plus hauts, « accommodant » = vers des taux plus bas
// décisions sur les taux (comptent triple) puis vocabulaire ; mots de simple description répétés à chaque communiqué écartés (ex. « purchase programme » de la BCE)
export const TON_DEC_HAUT = /decided (?:today )?to (?:raise|increase) (?:the target range|the three key|the key ecb|the interest rates?|the deposit facility)/g;
export const TON_DEC_BAS = /decided (?:today )?to (?:lower|reduce|cut) (?:the target range|the three key|the key ecb|the interest rates?|the deposit facility)/g;
export const TON_FERME = ['additional policy firming', 'further policy firming', 'tighten', 'sufficiently restrictive', 'remains elevated', 'elevated inflation', 'upside risks to inflation', 'upside risks to the inflation',
  'inflationary pressures', 'price pressures', 'vigilant', 'robust', 'strong', 'solid pace', 'remains tight', 'tight labour market', 'tight labor market', 'wage growth', 'reduce its holdings', 'end net asset purchases',
  'end net purchases', 'too high for too long', 'reducing its holdings'];
export const TON_DOUX = ['accommodative', 'accommodation', 'easing', 'downside risks', 'weakened', 'weakening', 'slowed', 'slowing', 'moderated', 'softened', 'has moved up', 'risks to employment', 'support the economy',
  'net asset purchases', 'net purchases under', 'increase its holdings', 'patient', 'subdued', 'disinflation', 'inflation has eased', 'subsided', 'muted', 'uncertainties', 'act as appropriate to sustain'];
const tonTexte = h => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;|’/g, "'").replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');
export function tonMesure(t){
  t = t.toLowerCase(); const compte = L => { const o = {}; L.forEach(m => { const n = t.split(m).length - 1; if(n) o[m] = n; }); return o; };
  const f = compte(TON_FERME), d = compte(TON_DOUX);
  if(d['net asset purchases'] && f['end net asset purchases']) d['net asset purchases'] -= f['end net asset purchases']; Object.keys(d).forEach(k => { if(d[k] <= 0) delete d[k]; });
  const h = (t.match(TON_DEC_HAUT) || []).length + (t.match(/will be (?:increased|raised) by \d+ basis points/g) || []).length, b = (t.match(TON_DEC_BAS) || []).length + (t.match(/will be (?:decreased|lowered|reduced) by \d+ basis points/g) || []).length, dec = h > b ? 1 : b > h ? -1 : 0;
  const nf = Object.values(f).reduce((x, y) => x + y, 0) + 3*h, nd = Object.values(d).reduce((x, y) => x + y, 0) + 3*b;
  // + 4 au dénominateur : un communiqué avec très peu de mots repérés reste proche de zéro au lieu de sauter à ±100
  return { s: Math.round((nf - nd) / (nf + nd + 4) * 100), nf, nd, dec, mf: (h ? ['hausse de taux décidée'] : []).concat(Object.keys(f)), md: (b ? ['baisse de taux décidée'] : []).concat(Object.keys(d)) };
}
async function tonReleve(p){
  const prev = p || {}, fed = { ...(prev.fed || {}) }, bce = { ...(prev.bce || {}) }, an = new Date().getUTCFullYear(); let nouveaux = 0;
  const pause = () => new Promise(r => setTimeout(r, 300));
  // Fed : calendrier (5 dernières années) + archives depuis 2018
  const liensFed = new Set(); const ajFed = h => (h.match(/\/newsevents\/pressreleases\/monetary\d{8}a\.htm/g) || []).forEach(x => liensFed.add(x));
  ajFed(await lire('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'));
  for(let y = 2018; y <= an - 5; y++){ try{ ajFed(await lire(`https://www.federalreserve.gov/monetarypolicy/fomchistorical${y}.htm`)); }catch(e){} await pause(); }
  // les plus récents d'abord
  for(const u of [...liensFed].sort().reverse()){ const d = u.match(/(\d{4})(\d\d)(\d\d)a/), k = `${d[1]}-${d[2]}-${d[3]}`; if(fed[k] || k < '2018' || nouveaux >= 40) continue;
    try{ const t = tonTexte(await lire('https://www.federalreserve.gov' + u)); if(!/federal funds rate/i.test(t)) continue; const a = t.indexOf('Share'), b = t.search(/Voting for/i);
      fed[k] = tonMesure(t.slice(a > 0 && a < 2000 ? a : 0, b > 0 ? b : undefined)); nouveaux++; }catch(e){} await pause(); }
  // BCE : décisions de politique monétaire depuis 2017 (une page par année)
  for(let y = an; y >= 2017; y--){ let h = ''; try{ h = await lire(`https://www.ecb.europa.eu/press/govcdec/mopo/${y}/html/index_include.en.html`); }catch(e){ continue; }
    for(const u of [...new Set(h.match(/\/press\/pr\/date\/\d{4}\/html\/ecb\.mp\d{6}[^"]*\.en\.html/g) || [])].sort().reverse()){ const d = u.match(/mp(\d\d)(\d\d)(\d\d)/), k = `20${d[1]}-${d[2]}-${d[3]}`; if(bce[k] || nouveaux >= 40) continue;
      try{ const t = tonTexte(await lire('https://www.ecb.europa.eu' + u)); const a = t.search(/PRESS RELEASE/), b = t.search(/(CONTACT|Media contacts|Reproduction is permitted)/); if(!/interest rate/i.test(t)) continue;
        bce[k] = tonMesure(t.slice(a > 0 ? a : 0, b > a ? b : undefined)); nouveaux++; }catch(e){} await pause(); }
    await pause(); }
  if(Object.keys(fed).length < 10 && Object.keys(bce).length < 10) throw new Error('communiqués des banques centrales illisibles');
  return { fed, bce, plein: nouveaux < 40 };
}

// 11/11 : calendrier des annonces de la semaine (fichier public de ForexFactory, mis à jour en continu ; les navigateurs ne peuvent
// pas le lire directement). On garde les annonces d'impact fort ou moyen des États-Unis et de la zone euro, 45 jours en arrière.
async function calReleve(p){
  const d = JSON.parse(await lire('https://nfs.faireconomy.media/ff_calendar_thisweek.json'));
  if(!Array.isArray(d) || !d.length) throw new Error('calendrier : format changé');
  const ev = { ...((p && p.ev) || {}) };
  d.forEach(e => { if(!e || !/^(USD|EUR)$/.test(e.country) || !/^(High|Medium)$/.test(e.impact) || !e.date || !e.title) return;
    ev[String(e.date).slice(0, 10) + '|' + e.country + '|' + e.title] = { d: e.date, p: e.country, t: String(e.title).slice(0, 80), i: e.impact === 'High' ? 3 : 2, f: String(e.forecast || '').slice(0, 12), pr: String(e.previous || '').slice(0, 12) }; });
  const lim = Date.now() - 45*86400000; Object.keys(ev).forEach(k => { if(!(Date.parse(ev[k].d) >= lim)) delete ev[k]; });
  return { ev };
}

// 11/11 : prix de l'immobilier dans la commune choisie par le propriétaire (ventes réelles enregistrées par les notaires et
// l'administration fiscale, fichiers publics « DVF » commune par commune). Rien n'est écrit dans le journal sur la commune.
const csvLigne = l => { const o = []; let c = '', q = false; for(let i = 0; i < l.length; i++){ const ch = l[i]; if(q){ if(ch === '"'){ if(l[i + 1] === '"'){ c += '"'; i++; } else q = false; } else c += ch; } else if(ch === '"') q = true; else if(ch === ','){ o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
export function dvfLire(t){
  const L = t.split(/\r?\n/).filter(Boolean); if(L.length < 2) return [];
  const h = csvLigne(L[0]), ix = n => h.indexOf(n), I = { id: ix('id_mutation'), d: ix('date_mutation'), nat: ix('nature_mutation'), v: ix('valeur_fonciere'), ty: ix('type_local'), s: ix('surface_reelle_bati') };
  if(Object.values(I).some(x => x < 0)) throw new Error('DVF : colonnes changées');
  const M = new Map();
  for(let k = 1; k < L.length; k++){ const r = csvLigne(L[k]); const id = r[I.id]; if(!id) continue; let m = M.get(id); if(!m){ m = { d: r[I.d], nat: r[I.nat], v: +r[I.v], loc: [] }; M.set(id, m); }
    if(r[I.ty] === 'Appartement' || r[I.ty] === 'Maison') m.loc.push({ t: r[I.ty] === 'Maison' ? 'm' : 'a', s: +r[I.s] }); }
  const out = [];
  M.forEach(m => { if(m.nat !== 'Vente' || m.loc.length !== 1 || !(m.v > 0)) return; const { t, s } = m.loc[0]; if(!(s >= 9)) return; const pm = m.v / s; if(pm < 300 || pm > 30000) return; out.push({ d: m.d, t, pm, s }); });
  return out;
}
export async function releveImmo(code, prev){
  if(!/^(\d{5}|2[AB]\d{3})$/.test(String(code || ''))) throw new Error('commune invalide');
  if(prev && prev.code === code && Date.now() - prev.at < 6*86400000) return prev; // les fichiers ne changent que 2 fois par an
  const dep = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2), an = new Date().getUTCFullYear(), V = [];
  for(let y = an - 7; y <= an; y++){ try{ V.push(...dvfLire(await lire(`https://files.data.gouv.fr/geo-dvf/latest/csv/${y}/communes/${dep}/${code}.csv`))); }catch(e){ if(!/ 404$/.test(e.message)) throw e; } }
  if(!V.length) throw new Error('DVF : aucune vente trouvée');
  const med = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null; };
  const S = { a: {}, m: {} }, G = { a: {}, m: {} };
  V.forEach(x => { const k = x.d.slice(0, 4) + '-' + (+x.d.slice(5, 7) <= 6 ? 1 : 2); (G[x.t][k] = G[x.t][k] || []).push(x.pm); });
  ['a', 'm'].forEach(t => Object.entries(G[t]).forEach(([k, L]) => { S[t][k] = [Math.round(med(L)), L.length]; }));
  // 12 derniers mois connus, et surfaces typiques
  const fin = V.reduce((m, x) => x.d > m ? x.d : m, ''), deb = new Date(Date.parse(fin) - 365*86400000).toISOString().slice(0, 10), R = {};
  ['a', 'm'].forEach(t => { const L = V.filter(x => x.t === t && x.d > deb); R[t] = L.length ? { pm: Math.round(med(L.map(x => x.pm))), n: L.length, s: Math.round(med(L.map(x => x.s))), bas: Math.round(med(L.map(x => x.pm).filter((v, i, A) => v <= med(A)))), haut: Math.round(med(L.map(x => x.pm).filter((v, i, A) => v >= med(A)))) } : null; });
  return { code, at: Date.now(), der: fin, s: S, r: R, n: V.length };
}

// 11/11 : avions en vol dans le monde (OpenSky Network, accès gratuit sans compte : 100 relevés par jour au plus). L'appli n'a pas le
// droit de le lire directement. Moyenne par jour de Paris de tous les relevés de la journée (le robot passe à toute heure).
// compagnies 100 % cargo (codes OACI) : FedEx, UPS, Atlas, Polar, Cargolux, DHL (DHK, BCS, DHX), ABX, ATI, Kalitta, AeroLogic, Nippon Cargo,
// China Cargo, SF Airlines, Air Hong Kong, LATAM Cargo, ASL Belgique, Western Global, Southern, Amerijet, Air China Cargo, Cathay cargo (aucune : mixte)
const CARGO = new Set(['FDX', 'UPS', 'GTI', 'PAC', 'CLX', 'DHK', 'BCS', 'DHX', 'ABX', 'ATN', 'CKS', 'BOX', 'NCA', 'CKK', 'CSS', 'AHK', 'LCO', 'TAY', 'WGN', 'SOO', 'AJT', 'CAO', 'ABW', 'MPH', 'GEC', 'QAC', 'TPA', 'SQC', 'ICV']);
async function avionsReleve(p){
  // OpenSky refuse les demandes qui se présentent comme un navigateur (erreur 503) : le robot dit son vrai nom
  const r = await fetch('https://opensky-network.org/api/states/all', { headers: { 'user-agent': 'carnet-robot' }, signal: AbortSignal.timeout(60000) }); if(!r.ok) throw new Error('OpenSky ' + r.status);
  const d = await r.json(), S = (d && d.states) || [];
  const n = S.filter(x => x && x[8] === false).length; if(n < 1000) throw new Error('OpenSky : trop peu d\'avions (' + n + ')');
  // 17/11 : avions-cargos (compagnies qui ne transportent que des marchandises, reconnues aux 3 lettres de leur indicatif ; aucun nom gardé)
  const nc = S.filter(x => x && x[8] === false && CARGO.has(String(x[1] || '').trim().slice(0, 3).toUpperCase())).length;
  const j = jourParis(Date.now()), h = { ...((p && p.h) || {}) }, x = h[j] || [0, 0, 0]; h[j] = [x[0] + n, x[1] + 1, (x[2] || 0) + nc];
  // 11/11 : échantillon de positions pour la carte animée de l'appli (1 avion sur 3, au plus 3 000) : position, cap et vitesse
  // seulement — ni nom de vol ni immatriculation. L'appli fait avancer chaque avion selon son cap et sa vitesse depuis ce relevé.
  const V = S.filter(a => a && a[8] === false && a[5] != null && a[6] != null && a[9] > 30 && a[10] != null), pas = Math.max(1, Math.ceil(V.length / 3000));
  const pos = V.filter((a, i) => i % pas === 0).map(a => [Math.round(a[6]*100)/100, Math.round(a[5]*100)/100, Math.round(a[10]), Math.round(a[9])]);
  return { h: garder(h, 1100), der: { t: Date.now(), n, c: nc }, pos: { t: (d.time || Math.floor(Date.now()/1000))*1000, a: pos } };
}
// 17/11 : niveau du Rhin à Kaub (Pegelonline, service public allemand des voies d'eau) : moyenne de la journée en cm. Le service ne
// garde que 31 jours : l'historique se construit jour après jour. Sous ~80 cm, les péniches chargent moins (chimie, acier, charbon).
async function rhinReleve(p){
  const d = JSON.parse(await lire('https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/KAUB/W/measurements.json?start=P31D'));
  if(!Array.isArray(d) || d.length < 50) throw new Error('Pegelonline : relevés absents');
  const S = {}; d.forEach(x => { const k = String(x.timestamp).slice(0, 10), v = +x.value; if(!isFinite(v)) return; (S[k] = S[k] || [0, 0]); S[k][0] += v; S[k][1]++; });
  const j = { ...((p && p.j) || {}) }; Object.entries(S).forEach(([k, [s, n]]) => { if(n >= 48) j[k] = Math.round(s/n); }); // au moins 12 h de relevés (toutes les 15 min)
  const z = d[d.length - 1]; return { j: garder(j, 4000), der: [String(z.timestamp).slice(0, 16), Math.round(+z.value)] };
}
// 17/11 : prix de gros de l'électricité (bourse européenne, prix du lendemain), moyenne de la journée en € le MWh, France et Allemagne.
// Historique rattrapé depuis 2019, 3 mois par pays et par passage (comme la consommation).
async function prixReleve(p){
  const o = { j: { fr: {}, de: {}, ...((p && p.j) || {}) } }, auj = new Date(), ZONE = { fr: 'FR', de: 'DE-LU' };
  delete o.retard;
  for(const pays of ['fr', 'de']){
    const J = { ...(o.j[pays] || {}) }, ks = Object.keys(J).sort(), deb = ks[0], fin = ks[ks.length - 1], plages = [];
    const mois = (y, m) => [new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)];
    if(fin) plages.push([new Date(Date.parse(fin) - 3*86400000).toISOString().slice(0, 10), new Date(auj.getTime() + 86400000).toISOString().slice(0, 10)]);
    else { const t = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth(), 1)); plages.push(mois(t.getUTCFullYear(), t.getUTCMonth())); }
    let y = deb ? +deb.slice(0, 4) : auj.getUTCFullYear(), m = deb ? +deb.slice(5, 7) - 1 : auj.getUTCMonth();
    for(let k = 0; k < 3 && (!deb || deb > '2019-01-01'); k++){ m--; if(m < 0){ m = 11; y--; } if(y < 2019) break; plages.push(mois(y, m)); }
    for(const [a, b] of plages){
      let d; try{ d = JSON.parse(await lireEC(`https://api.energy-charts.info/price?bzn=${ZONE[pays]}&start=${a}&end=${b}`)); }
      catch(e){ if(Object.keys(J).length){ o.retard = 'Energy-Charts : ' + String(e.message).slice(0, 40) + ' (repris au prochain passage)'; break; } throw e; } // 22/11 : ce qui est déjà lu est gardé
      if(!Array.isArray(d.unix_seconds) || !Array.isArray(d.price)) throw new Error('Energy-Charts (prix) : format changé');
      const S = {}; d.unix_seconds.forEach((t, i) => { const v = d.price[i]; if(v == null || !isFinite(v)) return; const k = jourParis(t*1000); (S[k] = S[k] || [0, 0]); S[k][0] += v; S[k][1]++; });
      const pas = d.unix_seconds.length > 1 ? Math.max(60, d.unix_seconds[1] - d.unix_seconds[0]) : 3600, mini = Math.floor(20*3600/pas);
      Object.entries(S).forEach(([k, [s, n]]) => { if(n >= mini) J[k] = Math.round(s/n*10)/10; });
      o.j[pays] = J; // 22/11 : gardé après chaque période lue (une limite de demandes en cours de route ne fait plus tout perdre)
    }
    o.j[pays] = J;
  }
  o.plein = ['fr', 'de'].every(p => { const k = Object.keys(o.j[p]).sort()[0]; return k && k <= '2019-01-02'; });
  return o;
}
// 17/11 : vols en Europe (Eurocontrol, fichiers publics des aéroports : départs de chaque jour, environ 300 grands aéroports).
// Publiés avec environ 6 semaines de retard. Année en cours relue une fois par jour ; années passées rattrapées une par passage.
async function euroReleve(p){
  const j = { ...((p && p.j) || {}) }, faites = new Set((p && p.ans) || []), an = new Date().getUTCFullYear(), L = [an];
  for(let y = an - 1; y >= 2019; y--) if(!faites.has(y)){ L.push(y); break; }
  for(const y of L){
    let t; try{ t = await lire(`https://www.eurocontrol.int/performance/data/download/csv/airport_traffic_${y}.csv`); }catch(e){ if(y === an && / 404$/.test(e.message)) continue; throw e; }
    const lignes = t.split(/\r?\n/), h = lignes[0].split(','), iD = h.indexOf('FLT_DATE'), iN = h.indexOf('FLT_DEP_1');
    if(iD < 0 || iN < 0) throw new Error('Eurocontrol : colonnes changées');
    const S = {}; for(let k = 1; k < lignes.length; k++){ const c = lignes[k].split(','); const d = c[iD], v = +c[iN]; if(/^\d{4}-\d{2}-\d{2}$/.test(d || '') && isFinite(v)) S[d] = (S[d] || 0) + v; }
    if(Object.keys(S).length < 20) throw new Error('Eurocontrol : fichier ' + y + ' presque vide');
    Object.assign(j, S); if(y < an) faites.add(y);
  }
  return { j: garder(j, 3500), ans: [...faites].sort(), plein: [...Array(an - 2019).keys()].every(i => faites.has(2019 + i)) };
}
// 17/11 : torchères et feux de nuit vus par satellite (NASA FIRMS, fichier public des dernières 48 h, sans clé) autour de 4 grandes
// régions pétrolières. Seuls les points de NUIT sont comptés (les feux agricoles sont surtout de jour). Très sensible aux nuages :
// à lire en moyenne sur plusieurs jours. L'historique se construit jour après jour.
const FEUX_ZONES = { golfe: [24, 32, 44, 56.5], siberie: [55, 66, 63, 85], permien: [30.5, 33.5, -104.8, -100.5], niger: [4, 6.5, 5, 8.5] };
async function feuxReleve(p){
  const t = await lire('https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_48h.csv'), L = t.split(/\r?\n/), h = L[0].split(',');
  const I = { la: h.indexOf('latitude'), lo: h.indexOf('longitude'), d: h.indexOf('acq_date'), n: h.indexOf('daynight') }; if(Object.values(I).some(x => x < 0)) throw new Error('FIRMS : colonnes changées');
  const hier = new Date(Date.now() - 86400000).toISOString().slice(0, 10), c = Object.fromEntries(Object.keys(FEUX_ZONES).map(k => [k, 0])); let tous = 0;
  for(let k = 1; k < L.length; k++){ const r = L[k].split(','); if(r[I.d] !== hier) continue; tous++; if(r[I.n] !== 'N') continue; const la = +r[I.la], lo = +r[I.lo];
    for(const [z, [a, b, x, y]] of Object.entries(FEUX_ZONES)) if(la >= a && la <= b && lo >= x && lo <= y) c[z]++; }
  if(tous < 5000) throw new Error('FIRMS : journée d\'hier incomplète (' + tous + ' points)');
  const j = { ...((p && p.j) || {}) }; j[hier] = c; return { j: garder(j, 1500) };
}
// 11/11 : consommation d'électricité de la France et de l'Allemagne (Energy-Charts, Fraunhofer ISE ; moyenne de la journée en GW).
// Premier passage : l'historique est rattrapé depuis 2019, 3 mois par pays et par passage ; ensuite, les derniers jours seulement.
async function elecReleve(p){
  const o = { j: { fr: {}, de: {}, ...((p && p.j) || {}) } }, auj = new Date();
  for(const pays of ['fr', 'de']){
    const J = { ...(o.j[pays] || {}) }, ks = Object.keys(J).sort(), deb = ks[0], fin = ks[ks.length - 1], plages = [];
    const mois = (y, m) => [new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)];
    if(fin) plages.push([new Date(Date.parse(fin) - 3*86400000).toISOString().slice(0, 10), auj.toISOString().slice(0, 10)]);
    else { const t = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth(), 1)); plages.push(mois(t.getUTCFullYear(), t.getUTCMonth())); }
    // rattrapage vers le passé : jusqu'au 1er janvier 2019
    let y = deb ? +deb.slice(0, 4) : auj.getUTCFullYear(), m = deb ? +deb.slice(5, 7) - 1 : auj.getUTCMonth();
    for(let k = 0; k < 3 && (!deb || deb > '2019-01-01'); k++){ m--; if(m < 0){ m = 11; y--; } if(y < 2019) break; plages.push(mois(y, m)); }
    for(const [a, b] of plages){
      const d = JSON.parse(await lireEC(`https://api.energy-charts.info/public_power?country=${pays}&start=${a}&end=${b}`)), L = (d.production_types || []).find(x => x.name === 'Load');
      if(!L || !Array.isArray(d.unix_seconds)) throw new Error('Energy-Charts : format changé');
      const S = {}; d.unix_seconds.forEach((t, i) => { const v = L.data[i]; if(v == null || !isFinite(v)) return; const k = jourParis(t*1000); (S[k] = S[k] || [0, 0]); S[k][0] += v; S[k][1]++; });
      // journée assez complète (≥ 20 h sur 24) ; le pas varie selon les années (1 h pour la France avant 2026, 15 min ensuite) ; MW → GW
      const pas = d.unix_seconds.length > 1 ? Math.max(60, d.unix_seconds[1] - d.unix_seconds[0]) : 900, mini = Math.floor(20*3600/pas);
      Object.entries(S).forEach(([k, [s, n]]) => { if(n >= mini) J[k] = Math.round(s/n/100)/10; });
    }
    o.j[pays] = J;
  }
  o.plein = ['fr', 'de'].every(p => { const k = Object.keys(o.j[p]).sort()[0]; return k && k <= '2019-01-02'; });
  return o;
}

// 11/11 (soir) : part des actions vendues « à découvert » chaque séance aux États-Unis (fichiers publics quotidiens de la FINRA,
// tous marchés confondus) : ensemble du marché, SPY (S&P 500) et QQQ (Nasdaq 100). 8 séances lues par passage jusqu'à 1 an d'historique.
async function shortReleve(p){
  const j = { ...((p && p.j) || {}) }, aLire = [];
  for(let k = 1; k <= 380 && aLire.length < 8; k++){ const t = new Date(Date.now() - k*86400000), wd = t.getUTCDay(); if(wd === 0 || wd === 6) continue;
    const d = t.toISOString().slice(0, 10); if(j[d] || (p && p.v2 && p.absent && p.absent.includes(d))) continue; aLire.push(d); }
  const absent = [...((p && p.v2 && p.absent) || [])];
  for(const d of aLire){ let t; try{ t = await lire(`https://cdn.finra.org/equity/regsho/daily/CNMSshvol${d.replace(/-/g, '')}.txt`); }catch(e){ if(/ (403|404)$/.test(e.message)){ if(Date.now() - Date.parse(d) > 4*86400000) absent.push(d); continue; } /* 01/01 : pas encore publié n'est pas « jour férié » : redemandé pendant 4 jours */ throw e; }
    let sv = 0, tv = 0; const S = {}; t.split('\n').slice(1).forEach(l => { const c = l.split('|'); if(c.length < 5) return; const a = +c[2], b = +c[4]; if(!(b > 0)) return; sv += a; tv += b; if(c[1] === 'SPY' || c[1] === 'QQQ') S[c[1]] = +(a/b*100).toFixed(1); });
    if(tv > 0) j[d] = { r: +(sv/tv*100).toFixed(2), spy: S.SPY ?? null, qqq: S.QQQ ?? null }; }
  const ks = Object.keys(j).sort(), deb = new Date(Date.now() - 365*86400000).toISOString().slice(0, 10);
  return { v2: 1, j: garder(j, 400), absent: absent.filter(d => d > deb).slice(-200), plein: ks.length > 0 && ks[0] <= new Date(Date.now() - 360*86400000).toISOString().slice(0, 10) };
}
// 11/11 (soir) : les 25 plus grandes fortunes du monde en direct (classement Forbes) : fortune, fortune de la veille, source ; total noté chaque jour
async function fortunesReleve(p){
  const d = JSON.parse(await lire('https://www.forbes.com/forbesapi/person/rtb/0/position/true.json?fields=personName,finalWorth,estWorthPrev,rank,source,countryOfCitizenship&limit=25'));
  const L = ((d.personList || {}).personsLists || []).filter(x => x && x.finalWorth > 0).map(x => ({ n: String(x.personName).slice(0, 40), s: String(x.source || '').slice(0, 40), p: String(x.countryOfCitizenship || '').slice(0, 30), w: Math.round(x.finalWorth), v: x.estWorthPrev > 0 ? Math.round(x.estWorthPrev) : null }));
  if(L.length < 10) throw new Error('Forbes : format changé');
  const hist = { ...((p && p.hist) || {}) }; hist[jourParis(Date.now())] = { tot: L.reduce((a, x) => a + x.w, 0), top: Object.fromEntries(L.slice(0, 10).map(x => [x.n, x.w])) };
  return { L, hist: garder(hist, 400), t: Date.now() };
}

// 11/11 (nuit) : licenciements annoncés chaque mois par les entreprises américaines (rapports publics de Challenger, Gray & Christmas, flux RSS
// de la rubrique « job cuts report ») : nombre du mois, et ceux du mois précédent / de l'an passé cités dans le même texte. Historique rattrapé
// à raison de 4 pages du flux par passage (≈ 2013 → aujourd'hui), puis seulement la 1re page.
const LIC_MOIS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function licTexte(x){ const e = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
  return e(e(x).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' '); }
export function licLire(xml){
  const M = {}, MR = LIC_MOIS.join('|');
  for(const it of xml.split('<item>').slice(1)){
    const pd = (it.match(/<pubDate>([^<]+)</) || [])[1]; if(!pd) continue; const pub = new Date(pd); if(isNaN(pub)) continue;
    const corps = licTexte(it.split('</item>')[0]), an = (mo, ref) => ref.mo >= mo ? ref.y : ref.y - 1;
    let m = corps.match(new RegExp(`announced ([\\d,]{4,}) (?:job )?cuts (?:in|for|during) (${MR})(?:,? (\\d{4}))?\\b`)), n, mo, y;
    if(m){ n = m[1]; mo = LIC_MOIS.indexOf(m[2]) + 1; y = m[3] ? +m[3] : an(mo, { y: pub.getUTCFullYear(), mo: pub.getUTCMonth() + 1 }); }
    else { m = corps.match(new RegExp(`(${MR})(?: \\d{4})? Job Cuts? Report:[^0-9]{0,60}?([\\d,]{5,})`)); if(!m) continue; mo = LIC_MOIS.indexOf(m[1]) + 1; n = m[2]; y = an(mo, { y: pub.getUTCFullYear(), mo: pub.getUTCMonth() + 1 }); }
    const k = `${y}-${String(mo).padStart(2, '0')}`; if(M[k] == null) M[k] = +n.replace(/,/g, '');
    for(const r of corps.matchAll(new RegExp(`from (?:the )?([\\d,]{4,}) (?:job )?cuts announced in (${MR})(?:,? (\\d{4}))?`, 'g'))){ const m2 = LIC_MOIS.indexOf(r[2]) + 1, y2 = r[3] ? +r[3] : an(m2, { y, mo });
      const k2 = `${y2}-${String(m2).padStart(2, '0')}`; if(M[k2] == null) M[k2] = +r[1].replace(/,/g, ''); }
  }
  return M;
}
async function licReleve(p){
  const m = { ...((p && p.m) || {}) }, url = n => 'https://www.challengergray.com/blog/category/job-cuts-report/feed/' + (n > 1 ? `?paged=${n}` : '');
  // la 1re page passe en priorité (chiffres récents) ; les mois déjà connus ne sont pas écrasés par les pages plus anciennes
  const neuf = licLire(await lire(url(1))); Object.assign(m, neuf);
  let pg = (p && p.pg) || 2, plein = !!(p && p.plein);
  for(let i = 0; i < 4 && !plein; i++, pg++){ let x; try{ x = await lire(url(pg)); }catch(e){ if(/ 404$/.test(e.message)){ plein = true; break; } throw e; }
    const L = licLire(x); if(!Object.keys(L).length && !x.includes('<item>')){ plein = true; break; } for(const [k, v] of Object.entries(L)) if(m[k] == null) m[k] = v; }
  if(!Object.keys(m).length) throw new Error('Challenger : format changé');
  return { m, pg, plein };
}

// ---- 22/11 : signaux de capitulation du cours « Le marnage » (cadre « creux du marché » de l'accueil), relevés une fois par jour ----
// 1. reprise générale : part des 100 plus grandes actions américaines au-dessus de leur moyenne de 50 jours, jour par jour (cours Yahoo)
const GRANDES_US = ['AAPL','MSFT','NVDA','AMZN','GOOGL','META','BRK-B','AVGO','TSLA','LLY','JPM','V','XOM','UNH','MA','JNJ','PG','HD','COST','ABBV','WMT','NFLX','BAC','CRM','KO','CVX','MRK','ORCL','AMD','PEP',
  'ADBE','TMO','LIN','ACN','MCD','CSCO','WFC','ABT','IBM','DHR','GE','PM','INTU','TXN','QCOM','CAT','AMGN','VZ','DIS','NOW','ISRG','AXP','GS','NEE','UBER','PFE','MS','T','RTX','SPGI','CMCSA','LOW','HON',
  'UNP','BKNG','BLK','SCHW','COP','PLD','ELV','SYK','LMT','TJX','BA','C','DE','MDT','GILD','ADP','MO','SO','DUK','CVS','USB','BMY','MMM','PYPL','INTC','SBUX','CL','MDLZ','TGT','GD','EMR','FDX','KHC','MET','AIG','CHTR','NKE'];
export async function releveAmpleur(){
  const res = new Array(GRANDES_US.length); let i = 0;
  const un = async () => { while(i < GRANDES_US.length){ const k = i++; try{ const j = JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/${GRANDES_US[k]}?range=8mo&interval=1d`)); const r = j.chart.result[0], c = r.indicators.quote[0].close;
    res[k] = r.timestamp.map((x, n) => [new Date(x*1000).toISOString().slice(0, 10), c[n]]).filter(x => x[1] > 0); }catch(e){ res[k] = null; } } };
  await Promise.all(Array.from({ length: 8 }, un));
  const ok = res.filter(s => s && s.length > 60); if(ok.length < 70) throw new Error(`cours de ${ok.length} actions seulement`);
  const jours = [...new Set(ok.flatMap(s => s.slice(-60).map(x => x[0])))].sort().slice(-60);
  const hist = jours.map(d => { let n = 0, a = 0; ok.forEach(s => { const i = s.findIndex(x => x[0] === d); if(i >= 49){ const m = s.slice(i - 49, i + 1).reduce((t, x) => t + x[1], 0) / 50; n++; if(s[i][1] > m) a++; } });
    return [d, n ? Math.round(a / n * 1000) / 10 : null, n]; }).filter(x => x[1] != null && x[2] >= 60);
  return { at: Date.now(), hist, n: ok.length };
}
// 2. liquidités des gérants (enquête mensuelle « Global Fund Manager Survey » de Bank of America, pas publiée librement par la banque).
// 22/11 (demande du propriétaire : trouvé par le robot, fiable) : plusieurs sources publiques qui se contrôlent :
//   a. flux public d'Atrani Capital (Substack) : un article par enquête (« <Mois> <Année> Bank of America Global Fund Manager Survey ») ;
//   b. GDELT (base publique d'articles faite pour la lecture automatique) : titres, puis texte des articles trouvés, seulement sur les sites
//      qui autorisent les robots (robots.txt) ;
// le chiffre retenu est celui de l'enquête la plus récente (moins de 45 jours) ; « confirmé » quand deux sources donnent la même valeur
// (à 0,1 point près). Rien d'inventé : aucune source = inconnu.
const BOFA_MOIS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const sansBalises = t => String(t || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
export function cashDans(t){ const x = sansBalises(t);
  // 20/12 : « cash levels fell from 3.6% to 3.5% » : c'est le chiffre APRÈS « to » (le nouveau), pas l'ancien
  const n = x.match(/cash (?:holdings?|levels?|balances?|allocation|position)[^%]{0,50}?from \d(?:[.,]\d)?\s?% to (?:an? [^%\d]{0,20})?(\d(?:[.,]\d)?)\s?%/i);
  const m = n || x.match(/cash (?:holdings?|levels?|balances?|allocation|position)[^%.]{0,70}?(\d(?:[.,]\d)?)\s?%/i) || x.match(/(\d(?:[.,]\d)?)\s?%\s*(?:of (?:assets|aum)[^.]{0,30})?\s*(?:in )?cash/i);
  if(!m) return null; const v = parseFloat(m[1].replace(',', '.')); return v >= 2 && v <= 8 ? v : null; }
// 22/12 : lecture selon la norme (RFC 9309) : « * » = n'importe quoi, « $ » = fin de l'adresse, la règle la plus longue l'emporte (avant : « /*?x= » était lu « tout est interdit »)
export function robotsLire(t, url){ const u = new URL(url), p = u.pathname + u.search, D = [], A = []; let pourNous = false, vu = false;
  for(const l of String(t).split(/\r?\n/)){ const m = l.replace(/#.*/, '').trim().match(/^([a-z-]+)\s*:\s*(.*)$/i); if(!m) continue; const k = m[1].toLowerCase(), v = m[2].trim();
    if(k === 'user-agent'){ if(vu){ pourNous = false; vu = false; } if(v === '*') pourNous = true; continue; } if(k !== 'allow' && k !== 'disallow') continue; vu = true; if(pourNous && v) (k === 'allow' ? A : D).push(v); }
  const va = x => new RegExp('^' + x.replace(/\$$/, '').split('*').map(y => y.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (x.endsWith('$') ? '$' : '')).test(p), lg = L => Math.max(-1, ...L.filter(va).map(x => x.length)); return lg(A) >= lg(D); }
async function robotsPermis(url){ let t; try{ t = await lire(`${new URL(url).origin}/robots.txt`); }catch(e){ return / 4(?!29)\d\d$/.test(e.message); } return robotsLire(t, url); } // pas de robots.txt (erreur 4xx) = permis ; site en panne = on attend
// 22/11 (soir, demande du propriétaire : d'autres sources fiables) : c. Newsquawk (service d'information financière qui autorise
// explicitement les robots dans son robots.txt) : sa page publique des titres du jour donne chaque mois un titre du type
// « BofA Fund Manager Survey … cash levels are at 3.6% ». La page ne garde qu'environ une journée de titres : le robot la relit
// toutes les heures pendant la période de publication (du 8 au 25 du mois) tant que le chiffre n'est pas confirmé.
// Les sources trouvées pour une même enquête s'additionnent d'un passage à l'autre (prev).
export function newsquawkTitres(html){
  const out = [];
  for(const a of String(html || '').split('<article').slice(1)){
    const d = (a.match(/dateTime="([^"]+)"/) || [])[1], t = (a.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1];
    if(t) out.push({ t: sansBalises(t).trim(), d: d ? d.slice(0, 10) : '' }); }
  return out; }
export function hedgeweekBofa(xml, limite){ // 20/12 : article du flux Hedgeweek sur l'enquête BofA → { nom, val, date } (calcul pur, testé)
  for(const it of String(xml).split('<item>').slice(1)){ const d = Date.parse((it.match(/<pubDate>([^<]+)</) || [])[1] || '');
    if(!(d > limite) || !/bofa|bank of america/i.test(it) || !/survey/i.test(it)) continue;
    const v = cashDans(it.replace(/<!\[CDATA\[|\]\]>/g, '')); if(v != null) return { nom: 'Hedgeweek', val: v, date: new Date(d).toISOString().slice(0, 10) }; }
  return null; }
export function bofaFusion(sources, prev, limite){
  const S = [...sources];
  for(const s of ((prev && prev.sources) || [])){ const t = Date.parse(s.date || '') || (prev.at || 0);
    if(t > limite && !S.some(x => x.nom === s.nom)) S.push(s); }
  if(!S.length) return null;
  const groupes = S.map(s => ({ v: s.val, n: S.filter(x => Math.abs(x.val - s.val) <= 0.1).length, a: s.nom === 'Atrani Capital' ? 1 : 0 })).sort((x, y) => y.n - x.n || y.a - x.a);
  const g = groupes[0], principal = S.find(s => s.nom === 'Atrani Capital' && s.mois) || S.find(s => s.mois);
  return { at: Date.now(), cash: g.v, confirme: g.n >= 2, mois: principal ? principal.mois : null, source: S.filter(s => Math.abs(s.val - g.v) <= 0.1).map(s => s.nom).join(', '),
    sources: S.slice(0, 8), desaccord: S.filter(s => Math.abs(s.val - g.v) > 0.1).map(s => s.nom), date: (principal || S[0]).date || '' };
}
export async function releveBofa(prev){
  const sources = [], limite = Date.now() - 45*86400000, err = [];
  const mettre = s => { if(!sources.some(x => x.nom === s.nom)) sources.push(s); };
  // a. Atrani Capital
  try{ const t = await lire('https://atranicapital.substack.com/feed');
    for(const it of t.split('<item>').slice(1)){ const ti = sansBalises((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]), d = Date.parse((it.match(/<pubDate>([^<]+)</) || [])[1] || '');
      const mm = ti.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\s+(20\d\d)\s+Bank of America Global Fund Manager Survey/i);
      if(!mm || !(d > limite)) continue; const v = cashDans(it); if(v != null){ mettre({ nom: 'Atrani Capital', val: v, mois: `${mm[2]}-${String(BOFA_MOIS[mm[1].toLowerCase()]).padStart(2, '0')}`, date: new Date(d).toISOString().slice(0, 10) }); break; } } }
  catch(e){ err.push('Atrani : ' + String(e.message).slice(0, 40)); }
  // d. 20/12 (demande du propriétaire : une 2e source qui marche) : Hedgeweek, site d'information spécialisé (fonds), qui autorise les robots ;
  // son flux d'actualités garde environ deux semaines d'articles, et l'article mensuel sur l'enquête BofA donne le chiffre dans son résumé
  try{ if(await robotsPermis('https://hedgeweek.com/news')){ const v = hedgeweekBofa(await lire('https://hedgeweek.com/feed'), limite); if(v) mettre(v); } }
  catch(e){ err.push('Hedgeweek : ' + String(e.message).slice(0, 40)); }
  // c. Newsquawk (titres du jour)
  try{ if(await robotsPermis('https://www.newsquawk.com/headlines')){
      for(const x of newsquawkTitres(await lire('https://www.newsquawk.com/headlines'))){
        if(!/fund manager survey|\bFMS\b/i.test(x.t) || !/bofa|bank of america/i.test(x.t)) continue;
        const v = cashDans(x.t); if(v != null && Date.parse(x.d) > limite){ mettre({ nom: 'Newsquawk', val: v, date: x.d }); break; } } } }
  catch(e){ err.push('Newsquawk : ' + String(e.message).slice(0, 40)); }
  // b. GDELT : titres puis texte des articles (sites qui autorisent les robots), 3 essais espacés de 7 s (une demande toutes les 5 s)
  let A = null, der = '';
  for(let essai = 0; essai < 3 && !A; essai++){ if(essai) await new Promise(r => setTimeout(r, 7000));
    try{ der = await lire(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent('"fund manager survey" cash')}&mode=artlist&maxrecords=60&timespan=40d&format=json&sort=datedesc`); A = (JSON.parse(der).articles || []); }catch(e){ der = String(e.message || der); } }
  if(A){ const vus = new Set(sources.map(s => s.nom));
    for(const a of A){ const v = cashDans(a.title); if(v != null && !vus.has(a.domain)){ vus.add(a.domain); mettre({ nom: String(a.domain || '').slice(0, 40), val: v, date: String(a.seendate || '').replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3') }); } }
    for(const a of A.filter(a => /fund manager survey/i.test(a.title || '') && !vus.has(a.domain)).slice(0, 6)){ try{ if(!(await robotsPermis(a.url))) continue; const v = cashDans(await lire(a.url)); if(v != null){ vus.add(a.domain); mettre({ nom: String(a.domain || '').slice(0, 40), val: v, date: String(a.seendate || '').replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3') }); } }catch(e){} } }
  else err.push('GDELT : ' + String(der).replace(/\s+/g, ' ').slice(0, 50));
  // valeur retenue : la plus citée (à 0,1 point près), Atrani Capital en priorité en cas d'égalité ; sources des passages précédents gardées
  const R = bofaFusion(sources, prev, limite);
  if(!R) return { at: Date.now(), cash: null, sources: [], err: err.join(' ; ') || 'aucune source' };
  return R;
}

// ---- 22/11 (soir, demande du propriétaire : « deux sources pour le cours de l'or », sources officielles) ----
// Prix officiels publiés chaque jour ouvré par deux banques centrales, gratuits, sans clé, faits pour la lecture automatique :
//   - Banque nationale de Pologne (NBP) : prix de l'or en zlotys le gramme, calculé à partir du prix de référence de Londres (LBMA),
//     et son cours officiel du dollar le même jour ;
//   - Banque centrale de Russie : prix de l'or et de l'argent en roubles le gramme, et son cours officiel du dollar.
// Convertis en dollars l'once (31,1034768 g). Servent de référence officielle au contrôle croisé de l'appli (18), qui compare
// au cours du marché du même jour.
const ONCE = 31.1034768;
export function cbrMetaux(xml){ const o = {}; // { 'AAAA-MM-JJ': { or, ag } } en roubles le gramme
  for(const m of String(xml).matchAll(/<Record Date="(\d\d)\.(\d\d)\.(\d{4})" Code="([12])">[\s\S]*?<Buy>([\d,]+)<\/Buy>/g)){
    const d = `${m[3]}-${m[2]}-${m[1]}`; (o[d] = o[d] || {})[m[4] === '1' ? 'or' : 'ag'] = parseFloat(m[5].replace(',', '.')); }
  return o; }
export function cbrDollar(xml){ const m = String(xml).match(/<CharCode>USD<\/CharCode>\s*<Nominal>(\d+)<\/Nominal>[\s\S]*?<Value>([\d,]+)<\/Value>/); return m ? parseFloat(m[2].replace(',', '.')) / +m[1] : null; }
// le service de la banque de Pologne répond parfois « 404 » au hasard : 3 essais espacés de 3 s
const lireEssais = async url => { let e0; for(let i = 0; i < 3; i++){ try{ return await lire(url); }catch(e){ e0 = e; await new Promise(r => setTimeout(r, 3000)); } } throw e0; };
export async function releveRefMetaux(){
  const out = { at: Date.now(), nbp: {}, cbr: {} }, err = [];
  try{ const or = JSON.parse(await lireEssais('https://api.nbp.pl/api/cenyzlota/last/10/?format=json')), usd = JSON.parse(await lireEssais('https://api.nbp.pl/api/exchangerates/rates/a/usd/last/10/?format=json')).rates;
    for(const x of or){ const r = usd.find(u => u.effectiveDate === x.data); if(r && x.cena > 0) out.nbp[x.data] = { or: Math.round(x.cena / r.mid * ONCE * 100) / 100 }; } }
  catch(e){ err.push('Pologne : ' + String(e.message).slice(0, 40)); }
  try{ const f = d => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`, fin = new Date(), deb = new Date(Date.now() - 12*86400000);
    const M = cbrMetaux(await lire(`https://www.cbr.ru/scripts/xml_metall.asp?date_req1=${f(deb)}&date_req2=${f(fin)}`));
    for(const d of Object.keys(M).sort().slice(-6)){ const [a, m, j] = d.split('-'), usd = cbrDollar(await lire(`https://www.cbr.ru/scripts/XML_daily.asp?date_req=${j}/${m}/${a}`));
      if(usd > 0) out.cbr[d] = { or: M[d].or ? Math.round(M[d].or / usd * ONCE * 100) / 100 : null, ag: M[d].ag ? Math.round(M[d].ag / usd * ONCE * 1000) / 1000 : null }; } }
  catch(e){ err.push('Russie : ' + String(e.message).slice(0, 40)); }
  if(!Object.keys(out.nbp).length && !Object.keys(out.cbr).length) throw new Error(err.join(' ; ') || 'aucun prix officiel');
  if(err.length) out.err = err.join(' ; ');
  return out;
}

// ---- 24/11 (demande du propriétaire : le robot fait lui-même les mises à jour nécessaires) ----
// 1. calendrier officiel des réunions de la Fed (page publique federalreserve.gov) : [année, mois du 1er jour, 1er jour, mois du 2e, 2e jour]
export function fomcLire(html){ const MO = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
  const parts = String(html).split(/(\d{4}) FOMC Meetings/), out = [];
  for(let i = 1; i < parts.length; i += 2){ const y = +parts[i], sec = parts[i + 1];
    for(const m of sec.matchAll(/fomc-meeting__month[^>]*>\s*<strong>([^<]+)<\/strong>[\s\S]*?fomc-meeting__date[^>]*>([^<]+)</g)){
      const mo = m[1].trim().toLowerCase().split('/'), dd = m[2].trim().replace(/\*/g, '').match(/(\d+)\s*-\s*(\d+)/); if(!dd) continue;
      const mois = x => { const k = Object.keys(MO).find(n => n.startsWith(x.trim().slice(0, 3))); return k == null ? null : MO[k]; }, m1 = mois(mo[0]), m2 = mois(mo[mo.length - 1]); /* « Apr/May » : mois abrégés */ if(m1 == null || m2 == null) continue; out.push([y, m1, +dd[1], m2, +dd[2]]); } }
  return out; }
export async function releveFomc(){ const r = fomcLire(await lire('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')); const an = new Date().getUTCFullYear();
  if(r.filter(x => x[0] === an).length < 6) throw new Error('calendrier de la Fed : format changé (moins de 6 réunions lues pour ' + an + ')');
  return { at: Date.now(), r: r.filter(x => x[0] >= an - 1) }; }
// 2. taxe forfaitaire sur les métaux précieux (page officielle des douanes) : taux de la taxe et de la CRDS, relus chaque semaine
export function taxeMetauxLire(html){ const t = String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&eacute;/g, 'é').replace(/&agrave;/g, 'à').replace(/\s+/g, ' ');
  const m = t.match(/(\d+(?:[,.]\d+)?)\s*%\s*de la valeur en douane pour les métaux précieux/i), c = t.match(/CRDS\)?[^.%]{0,30}?au taux de\s*(\d+(?:[,.]\d+)?)\s*%/i);
  const n = x => x ? parseFloat(x[1].replace(',', '.')) : null; return { taxe: n(m), crds: n(c) }; }
export async function releveTaxeMetaux(){ const r = taxeMetauxLire(await lire('https://www.douane.gouv.fr/demarche/sacquitter-de-la-taxe-forfaitaire-sur-les-objets-precieux-tfop'));
  if(!(r.taxe > 3 && r.taxe < 30) || !(r.crds >= 0 && r.crds < 3)) throw new Error('taxe sur les métaux précieux : format de la page des douanes changé');
  return { at: Date.now(), ...r }; }

// 04/12 (check-up : multpl.com ne répond plus au robot, la cherté de la Bourse américaine avait 12 jours de retard) : la SOURCE D'ORIGINE,
// le fichier mensuel du professeur Robert Shiller (inventeur du CAPE), publié sur shillerdata.com (robots autorisés). On lit la page pour
// trouver le lien du fichier (il change à chaque mise à jour) et on renvoie le fichier en base 64 (lu ensuite avec la bibliothèque de l'appli).
export async function releveShillerFichier(){ const p = await lire('https://shillerdata.com/'), m = p.match(/(?:https?:)?\/\/[^"' ]+ie_data\.xls[^"' ]*/i);
  if(!m) throw new Error('lien du fichier introuvable sur shillerdata.com'); const u = m[0].startsWith('//') ? 'https:' + m[0] : m[0];
  const b = await lire(u, true); if(b.length < 200000) throw new Error('fichier trop petit'); return b.toString('base64'); }
// lignes du tableur (feuille « Data ») → { m: { 'AAAA-MM': [cours, dividende, bénéfices, prix (CPI), CAPE] } } (null si la case est vide)
export function shillerLire(rows){ const m = {}, n = x => (typeof x === 'number' && isFinite(x)) ? x : (x !== '' && x != null && isFinite(+x) ? +x : null);
  for(const r of rows || []){ const d = n(r && r[0]); if(d == null || d < 1870 || d > 2200) continue; const y = Math.floor(d), mo = Math.round((d - y) * 100); if(mo < 1 || mo > 12) continue;
    const P = n(r[1]); if(!(P > 0)) continue; const q = (x, d) => x == null ? null : Math.round(x * 10**d) / 10**d; m[`${y}-${String(mo).padStart(2, '0')}`] = [q(P, 2), q(n(r[2]), 3), q(n(r[3]), 3), q(n(r[4]), 3), q(n(r[12]), 2)]; }
  const k = Object.keys(m).sort(); if(k.length < 1500) throw new Error('fichier de Shiller incomplet (' + k.length + ' mois)');
  return { at: Date.now(), dernier: k[k.length - 1], m }; }

// ---- 23/12 (demande du propriétaire) : intelligence artificielle, révolution ou bulle ? ----
// Comptes publiés par les entreprises (12 derniers mois et exercices, lus chez Yahoo : la SEC refuse les robots), part du matériel et des logiciels
// informatiques dans l'économie américaine (ministère du Commerce, par la Fed), chantiers de centres de données (Census), électricité des centres
// de données en Irlande (CSO, seul pays qui la mesure), Nasdaq mois par mois depuis Netscape (août 1995) et depuis ChatGPT (novembre 2022).
export const IA_GEANTS = { MSFT: 'Microsoft', GOOGL: 'Alphabet (Google)', AMZN: 'Amazon', META: 'Meta (Facebook)', ORCL: 'Oracle' };
export function iaComptes(j){ const R = {}; for(const x of ((j || {}).timeseries || {}).result || []){ const k = ((x.meta || {}).type || [])[0]; R[k] = {}; (x[k] || []).forEach(v => { if(v && v.reportedValue && isFinite(v.reportedValue.raw)) R[k][v.asOfDate] = v.reportedValue.raw/1e9; }); }
  const a1 = n => Math.round(n*10)/10, paire = (inv, cash) => Object.keys(inv || {}).filter(d => (cash || {})[d] != null).sort().map(d => [d, a1(Math.abs(inv[d])), a1(cash[d])]), T = paire(R.trailingCapitalExpenditure, R.trailingOperatingCashFlow), g = Object.entries(R.trailingNetIncome || {}).sort().pop();
  return { m12: T[T.length - 1] || null, ans: Object.fromEntries(paire(R.annualCapitalExpenditure, R.annualOperatingCashFlow).map(([d, i, c]) => [d.slice(0, 4), [i, c]])), gain: g ? [g[0], a1(g[1])] : null }; }
export function iaPart(inv, pib){ const o = {}; Object.keys(inv).filter(d => pib[d] > 0).sort().forEach(d => { o[`${d.slice(0, 4)}-T${(+d.slice(5, 7) - 1)/3 + 1}`] = Math.round(inv[d]/pib[d]*10000)/100; }); return o; }
export function iaChantiers(buf){ const F = zipFichiers(buf), ss = [...(F['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => m[1].replace(/<[^>]+>/g, '')), x = F['xl/worksheets/sheet1.xml'] || '', o = {}; let col = '';
  for(const [, l] of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)){ const c = {}; for(const [, k, at, v] of l.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){ const n = (String(v || '').match(/<v>([^<]*)<\/v>/) || [])[1]; if(n != null) c[k] = /t="s"/.test(at) ? ss[+n] : n; }
    if(!col){ const h = Object.entries(c).find(([, v]) => /^\s*Data center\s*$/i.test(v)); if(h) col = h[0]; continue; }
    const m = /^([A-Z][a-z]{2})-(\d\d)[a-z]?\s*$/.exec(c.A || ''); if(m && MOIS_EN[m[1]] && +c[col] > 0) o[`20${m[2]}-${String(MOIS_EN[m[1]]).padStart(2, '0')}`] = +c[col]; }
  return Object.fromEntries(Object.entries(o).sort()); } // millions de dollars, en rythme annuel
export function iaIrlande(csv){ const T = {}; String(csv).split(/\r?\n/).slice(1).forEach(l => { const c = l.split('","').map(x => x.replace(/"/g, '')); if(/^\d{4}Q[1-4]$/.test(c[2] || '') && +c[7] > 0) (T[c[2]] = T[c[2]] || {})[c[4]] = +c[7]; }); const A = {};
  Object.entries(T).forEach(([q, v]) => { if(v['10'] && v['20']){ const a = A[q.slice(0, 4)] = A[q.slice(0, 4)] || [0, 0, 0]; a[0]++; a[1] += v['10']; a[2] += v['10'] + v['20']; } });
  return Object.fromEntries(Object.entries(A).filter(([, a]) => a[0] === 4).map(([y, a]) => [y, [a[1], Math.round(a[1]/a[2]*1000)/10]])); } // années complètes : [GWh, % du pays]
export function iaNasdaq(j){ const r = j.chart.result[0], q = r.indicators.quote[0].close, M = {}; r.timestamp.forEach((t, i) => { if(q[i] > 0) M[new Date((t + 90000)*1000).toISOString().slice(0, 7)] = q[i]; });
  const suite = deb => { const o = []; for(let k = deb; M[k] && o.length < 97; k = moisPlus(k, 1)) o.push(Math.round(M[k]/M[deb]*100)/100); return o; }; return { net: suite('1995-08'), ia: suite('2022-11') }; }
export async function releveIa(prev, cleFed){ const P = prev || {}, o = { geants: P.geants, part: P.part, chantiers: P.chantiers, irl: P.irl, nasdaq: P.nasdaq, lu: { ...(P.lu || {}) } }, ko = [], fin = Math.floor(Date.now()/1000);
  const essai = async (k, f) => { try{ o[k] = await f(); o.lu[k] = Date.now(); }catch(e){ ko.push(k + ' : ' + String(e.message).slice(0, 40)); } };
  await Promise.all([
    essai('geants', async () => { const G = {}; for(const s of [...Object.keys(IA_GEANTS), 'NVDA']){ const x = iaComptes(JSON.parse(await lire(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${s}?type=trailingCapitalExpenditure,trailingOperatingCashFlow,trailingNetIncome,annualCapitalExpenditure,annualOperatingCashFlow&period1=1420070400&period2=${fin}`)));
        if(!x.m12 || !(x.m12[1] > 0 && x.m12[2] > 0)) throw new Error(s + ' illisible'); G[s] = x; } return G; }),
    essai('part', async () => { if(!/^[a-z0-9]{32}$/i.test(cleFed || '')) throw new Error('clé absente'); const S = await Promise.all(['A679RC1Q027SBEA', 'GDP'].map(async id => { const a = new URL('https://api.stlouisfed.org/fred/series/observations'); Object.entries({ series_id: id, file_type: 'json', api_key: cleFed, observation_start: '1990-01-01' }).forEach(([x, y]) => a.searchParams.set(x, y));
        const r = await fetch(a, { headers: { 'user-agent': UA_FRANC }, signal: AbortSignal.timeout(30000) }).catch(() => { throw new Error('pas de réponse'); }); if(!r.ok) throw new Error('code ' + r.status); return Object.fromEntries((await r.json()).observations.filter(x => x.value !== '.').map(x => [x.date, +x.value])); }));
      const p = iaPart(...S); if(Object.keys(p).length < 100) throw new Error('série courte'); return p; }),
    essai('chantiers', async () => { const c = iaChantiers(await lire('https://www.census.gov/construction/c30/xlsx/privsatime.xlsx', true)); if(Object.keys(c).length < 60) throw new Error('fichier illisible'); return c; }),
    essai('irl', async () => { const i = iaIrlande(await lire('https://ws.cso.ie/public/api.restful/PxStat.Data.Cube_API.ReadDataset/MEC02/CSV/1.0/en')); if(Object.keys(i).length < 8) throw new Error('fichier illisible'); return i; }),
    essai('nasdaq', async () => { const n = iaNasdaq(JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/%5EIXIC?period1=775000000&period2=${fin}&interval=1mo`))); if(n.net.length < 97 || n.ia.length < 49) throw new Error('historique court'); return n; })]);
  if(ko.length === 5) throw new Error(ko.join(', ')); return { ...o, ko }; }

// ---- 23/12 (demande du propriétaire) : voitures électriques, pays par pays et chaque mois ----
// Commission européenne (observatoire EAFO, un fichier ouvert par pays, publié vers le 15), contrôlée par les instituts nationaux qui publient dès le début du
// mois (Norvège, Suède, Finlande, Irlande). Le 23/12, EAFO donnait 19 % à l'Irlande en novembre (institut irlandais : 41,5 %) et plus de 100 % à Malte :
// un mois impossible ou qui saute sans raison est marqué douteux (d: 1), et l'institut du pays l'emporte s'il dit autre chose (nat: 1).
export const VE_LISTE = ['european-union-eu27', 'austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czech-republic', 'denmark', 'estonia', 'finland', 'france', 'germany', 'greece', 'hungary', 'iceland', 'ireland', 'italy', 'latvia', 'liechtenstein', 'lithuania', 'luxembourg', 'malta', 'netherlands', 'norway', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia', 'spain', 'sweden', 'switzerland', 'turkey', 'united-kingdom'];
const veLignes = t => String(t).replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => l.split(',').map(x => x.replace(/"/g, '').trim())), veN = x => x === '' || x == null || !isFinite(+x) ? null : +x;
export function veAnnees(t){ return Object.fromEntries(veLignes(t).filter(c => /^\d{4}$/.test(c[0]) && veN(c[1]) != null).map(c => [c[0], [veN(c[1]), veN(c[2])]])); }
// le fichier mensuel ne dit pas son année : c'est la dernière de la série annuelle, à condition que la moyenne de l'année tombe bien entre ses mois
export function veMois(t, A){ const L = veLignes(t), an = Object.keys(A).sort().pop(); if(L.length !== 12 || !/^jan/i.test(L[0][0]) || !an) throw new Error('fichier mensuel illisible'); const M = {}; L.forEach((c, i) => { const e = veN(c[1]); if(e != null) M[`${an}-${String(i + 1).padStart(2, '0')}`] = { e, h: veN(c[2]) }; });
  const v = Object.values(M).map(x => x.e); if(v.length && (A[an][0] < Math.min(...v) - 0.5 || A[an][0] > Math.max(...v) + 0.5)) throw new Error('mois et année ne vont pas ensemble'); return M; }
export function veControle(M, N){ const o = {}; Object.entries(M || {}).forEach(([k, x]) => { o[k] = { e: x.e, h: x.h }; if(x.nat) o[k].nat = 1; }); Object.entries(N || {}).forEach(([k, v]) => { if(!o[k]) o[k] = { e: v, h: null, nat: 1 }; else if(Math.abs(o[k].e - v) > 5) o[k] = { e: v, h: null, nat: 1 }; });
  const K = Object.keys(o).sort(); K.forEach((k, i) => { const x = o[k], B = K.slice(Math.max(0, i - 3), i).filter(j => !o[j].d).map(j => o[j].e).sort((a, b) => a - b), m = B.length ? B[Math.floor(B.length/2)] : null; if(x.nat) return; if(x.e + (x.h || 0) > 100.5 || x.e < 0 || m != null && Math.abs(x.e - m) > 15 && (x.e < m*0.6 || x.e > m*1.67)) x.d = 1; }); return o; }
const vePart = (E, T) => { const o = {}; Object.keys(T).forEach(k => { if(T[k] > 50 && E[k] != null) o[k] = Math.round(E[k]/T[k]*1000)/10; }); return o; }, veCle = m => m.replace(/^(\d{4})M?(\d\d)$/, '$1-$2');
export function veIrlande(t){ const E = {}, T = {}; String(t).split(/\r?\n/).forEach(l => { const c = l.split('","').map(x => x.replace(/"/g, '')); if(c[5] === 'New Private Cars' && /^\d{6}$/.test(c[2])) (c[6] === '-' ? T : c[7] === 'Electric' ? E : {})[veCle(c[2])] = +c[9]; }); return vePart(E, T); }
// tableaux nordiques (CSV en colonnes) : [total, électrique] par mois
export function veColonnes(t, ligne){ const L = String(t).replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(l => l.split(',').map(x => x.replace(/"/g, ''))), o = {}; const l = L.slice(1).filter(ligne); if(!l.length) throw new Error('tableau illisible'); L[0].forEach((h, i) => { const m = /(\d{4}M\d\d)/.exec(h); if(m) o[veCle(m[1])] = l.reduce((s, c) => s + (+c[i] || 0), 0); }); return o; }
export function vePetrole(j){ const D = j.dimension, T = Object.entries(D.time.category.index).sort((a, b) => a[1] - b[1]).map(x => x[0]), S = D.siec.category.index, n = T.length, v = (s, t) => { const x = j.value[String(S[s]*n + T.indexOf(t))]; return x == null ? null : x; }, bon = T.filter(t => v('O4652', t) != null && v('O46711', t) != null), a = bon.filter(t => t.startsWith('2019')), z = bon.slice(-12);
  if(a.length !== 12 || z.length !== 12 || moisPlus(z[0], 11) !== z[11]) throw new Error('mois manquants'); const s = (c, L) => Math.round(L.reduce((x, t) => x + v(c, t), 0)), es = [s('O4652', a), s('O4652', z)], ga = [s('O46711', a), s('O46711', z)]; return { m: z[11], es, ga, tot: [es[0] + ga[0], es[1] + ga[1]] }; } // milliers de tonnes, 2019 contre 12 derniers mois
const veEnvoi = async (url, q) => { const r = await fetch(url, { method: 'POST', headers: { 'user-agent': UA_FRANC, 'content-type': 'application/json' }, body: JSON.stringify({ query: Object.entries(q).map(([code, values]) => ({ code, selection: { filter: code === 'Tid' || code === 'timeperiod_m' ? 'top' : 'item', values } })), response: { format: 'csv' } }), signal: AbortSignal.timeout(40000) }); if(!r.ok) throw new Error('code ' + r.status); return r.text(); };
export async function releveVoitures(prev){ const P = prev || {}, B = 'https://alternative-fuels-observatory.ec.europa.eu/sites/default/files/csv/', o = { pays: { ...(P.pays || {}) }, petrole: { ...(P.petrole || {}) }, monde: P.monde, top: P.top, kwh: P.kwh, lu: { ...(P.lu || {}) } }, ko = [], nat = {}, eaf = {};
  const essai = async (k, f) => { try{ await f(); o.lu[k] = Date.now(); }catch(e){ ko.push(k + ' : ' + String(e.message).slice(0, 40)); } }, file = [...VE_LISTE];
  const un = async () => { for(let c; (c = file.shift());) await essai(c, async () => { const [a, m, b, p] = [await lire(B + c + '/market_share_new_registrations_m1.csv'), await lire(B + c + '/market_share_new_registrations_m1_monthly.csv'), await lire(B + c + '/recharging_points_afir.csv'), await lire(B + c + '/af_percentage_total_fleet_m1.csv')];
      const A = veAnnees(a), bo = veLignes(b).filter(x => veN(x[1]) != null).pop(), pa = Object.entries(veAnnees(p)).pop(); eaf[c] = { m: veMois(m, A), a: A, b: bo ? [bo[0], +bo[1], +bo[2] || 0] : null, parc: pa ? [pa[0], pa[1][0]] : null }; }); };
  const SCB = 'https://api.scb.se/OV0104/v1/doris/en/ssd/START/TK/TK1001/TK1001A/PersBilarDrivMedel', FIN = 'https://pxdata.stat.fi/PXWeb/api/v1/en/StatFin/merek/121d.px', E = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/';
  await Promise.all([un(), un(), un(), un(),
    essai('Irlande', async () => { nat.ireland = veIrlande(await lire('https://ws.cso.ie/public/api.restful/PxStat.Data.Cube_API.ReadDataset/TEM12/CSV/1.0/en')); }),
    essai('Norvège', async () => { const t = await lire('https://data.ssb.no/api/pxwebapi/v2/tables/14020/data?lang=en&outputFormat=csv&valueCodes%5BTypeRegistrering%5D=N&valueCodes%5BDrivstoffType%5D=*&valueCodes%5BContentsCode%5D=Personbiler&valueCodes%5BTid%5D=top(24)'); nat.norway = vePart(veColonnes(t, c => c[1] === '19'), veColonnes(t, () => true)); }),
    essai('Suède', async () => { const t = await veEnvoi(SCB, { Region: ['00'], Drivmedel: ['100', '110', '120', '130', '140', '150', '160', '190'], Tid: ['24'] }); nat.sweden = vePart(veColonnes(t, c => c[1] === 'electricity'), veColonnes(t, () => true)); }),
    essai('Finlande', async () => { const t = await veEnvoi(FIN, { ajoneuvolaji_2_20190101: ['01'], maakunta_26_20190101: ['MA1'], kayttovoimat_2_20180403: ['YH', '04'], kayttotarkoitus_2_20171107: ['YH'], ajoneuvolaji_4_20190101: ['00'], timeperiod_m: ['24'] }); nat.finland = vePart(veColonnes(t, c => c[2] === 'Electricity'), veColonnes(t, c => c[2] === 'Total')); }),
    ...['FR', 'DE', 'NO', 'EU27_2020'].map(g => essai('carburants ' + g, async () => { o.petrole[g] = vePetrole(JSON.parse(await lire(`${E}nrg_cb_oilm?geo=${g}&nrg_bal=GID_OBS&siec=O4652&siec=O46711&unit=THS_T&sinceTimePeriod=2019-01`))); })),
    essai('prix du courant', async () => { const j = JSON.parse(await lire(E + 'nrg_pc_204?geo=FR&nrg_cons=TOT_KWH&tax=I_TAX&currency=EUR&lastTimePeriod=3')), I = j.dimension.time.category.index, z = Object.keys(I).sort().filter(t => j.value[I[t]] != null).pop(); if(!z || !(j.value[I[z]] > 0.05 && j.value[I[z]] < 1.5)) throw new Error('prix illisible'); o.kwh = [z, j.value[I[z]]]; }),
    essai('modèles', async () => { const t = await lire(B + 'france/registrations_top_10_models.csv'), an = (/YEAR,(\d{4})/.exec(t) || [])[1], L = veLignes(t).map(c => [c[0].replace(/ BEV$/, ''), +c[1]]).filter(x => x[0] && x[1] > 0).sort((a, b) => b[1] - a[1]); if(!an || L.length < 5) throw new Error('liste illisible'); o.top = { an, L }; }),
    essai('monde', async () => { const M = {}; veLignes(await lire('https://ourworldindata.org/grapher/electric-car-sales-share.csv?csvType=full')).forEach(c => { if(/^\d{4}$/.test(c[2]) && +c[2] >= 2012 && veN(c[3]) != null) (M[c[0]] = M[c[0]] || {})[c[2]] = +c[3]; }); if(!M.World || !M.China) throw new Error('fichier illisible'); o.monde = Object.fromEntries(['World', 'China', 'Europe', 'United States', 'Vietnam', 'Thailand', 'South Korea', 'Canada', 'Brazil', 'Australia', 'India', 'Japan'].filter(k => M[k]).map(k => [k, M[k]])); })]);
  // les mois des années passées sont gardés (le fichier de l'observatoire ne contient que l'année en cours) ; 36 mois au plus
  for(const c of VE_LISTE){ const a = (P.pays || {})[c] || {}, n = eaf[c]; if(!n && !a.a) continue; const an = n ? Object.keys(n.a).sort().pop() : '', vieux = Object.fromEntries(Object.entries(a.m || {}).filter(([k]) => !n || !k.startsWith(an)));
    const recents = n && nat[c] ? Object.fromEntries(Object.entries(nat[c]).filter(([k]) => k >= an + '-01')) : nat[c] || {}; o.pays[c] = { ...a, ...(n || {}), m: Object.fromEntries(Object.entries(veControle({ ...vieux, ...(n ? n.m : {}) }, recents)).sort().slice(-36)) }; }
  if(!(o.pays.france || {}).m || Object.keys(eaf).length < 1 && !Object.keys(nat).length) throw new Error(ko.slice(0, 3).join(', ')); return { ...o, ko }; }

// ---- votes des députés (Assemblée nationale, open data) : 23/12 ----
// chaque fichier de l'archive est ouvert l'un après l'autre (210 Mo en tout) : rien n'est gardé en mémoire
function zipChaque(buf, f, fin = '.json'){ let e = -1; for(let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if(buf.readUInt32LE(i) === 0x06054b50){ e = i; break; } if(e < 0) throw new Error('archive illisible');
  let p = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10); for(let k = 0; k < n; k++){ const meth = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42), nom = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    if(nom.endsWith(fin)){ const deb = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), d = buf.subarray(deb, deb + cs); f(nom, () => (meth === 0 ? d : inflateRawSync(d)).toString('utf8')); } p += 46 + nl + xl + cl; } }
const voTab = x => x == null ? [] : Array.isArray(x) ? x.filter(Boolean) : [x], voQui = (b, k) => { const v = b && b[k]; return v && !Array.isArray(v) ? voTab(v.votant).map(z => z.acteurRef) : []; };
const VO_POS = { pours: 'p', contres: 'c', abstentions: 'a', nonVotants: 'n', nonVotantsVolontaires: 'v' };
export function votesDeputes(acteurs, organes){ const D = [], G = {}; acteurs.forEach(a => { const M = voTab(a.mandats && a.mandats.mandat), m = M.find(x => x.typeOrgane === 'ASSEMBLEE' && !x.dateFin), g = M.find(x => x.typeOrgane === 'GP' && !x.dateFin); if(!m || !m.election) return; const l = m.election.lieu || {}, u = typeof a.uid === 'object' ? a.uid['#text'] : a.uid, gr = g ? g.organes.organeRef : '';
    D.push([u, a.etatCivil.ident.prenom, a.etatCivil.ident.nom, gr, l.numDepartement, l.departement, +l.numCirco, String((m.mandature || {}).datePriseFonction || m.dateDebut).slice(0, 10)]); if(gr && organes[gr]) G[gr] = organes[gr]; }); D.sort((a, b) => a[2].localeCompare(b[2], 'fr') || a[1].localeCompare(b[1], 'fr')); return { D, G }; }
// gardés : les votes sur un texte entier, les votes solennels, les motions de censure, les résolutions et les déclarations du Gouvernement (pas les milliers d'amendements)
export function voteGarde(s){ const t = s.titre || ''; return s.typeVote.codeTypeVote !== 'SPO' || /^(l.ensemble|l.article unique|la première partie|la déclaration|la proposition de (résolution|loi))/i.test(t); }
export function voteLire(s, D, Gk){ const pos = {}, gp = {}, d = s.syntheseVote.decompte, C = { p: 0, c: 0, a: 0 }; voTab(s.ventilationVotes.organe.groupes.groupe).forEach(g => { gp[g.organeRef] = { pour: 'p', contre: 'c', abstention: 'a' }[g.vote.positionMajoritaire] || '.'; Object.entries(VO_POS).forEach(([k, c]) => voQui(g.vote.decompteNominatif, k).forEach(u => { pos[u] = c; if(c in C) C[c]++; })); });
  // les noms doivent redonner exactement le résultat officiel, sinon le vote n'est pas gardé
  const cens = s.typeVote.codeTypeVote === 'MOC'; if(C.p !== +d.pour || (!cens && (C.c !== +d.contre || C.a !== +d.abstentions))) return null;
  const r = {}; Object.entries(VO_POS).forEach(([k, c]) => voQui(s.miseAuPoint, k).forEach(u => { const i = D.findIndex(x => x[0] === u); if(i >= 0) r[i] = c; }));
  return { n: +s.numero, d: s.dateScrutin, y: s.typeVote.codeTypeVote, ok: /^adopt/.test(s.sort.code) ? 1 : 0, r: [+d.pour, +d.contre, +d.abstentions], ...(cens ? { q: +s.syntheseVote.nbrSuffragesRequis || 0 } : {}), t: s.titre.replace(/\s+/g, ' ').trim(), v: D.map(x => pos[x[0]] || '.').join(''), g: Gk.map(k => gp[k] || '.').join(''), ...(Object.keys(r).length ? { m: r } : {}) }; }
export async function releveVotes(prev){ const P = prev || {}, B = 'https://data.assemblee-nationale.fr/static/openData/repository/', S = l => B + l + '/loi/scrutins/Scrutins.json.zip', A = l => B + l + '/amo/deputes_actifs_mandats_actifs_organes/AMO10_deputes_actifs_mandats_actifs_organes.json.zip';
  const tete = async u => { const r = await fetch(u, { method: 'HEAD', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) }); return r.ok ? r.headers.get('last-modified') || 'oui' : null; }, prendre = async u => { const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(120000) }); if(!r.ok) throw new Error('réponse ' + r.status); return Buffer.from(await r.arrayBuffer()); };
  // après des élections, l'Assemblée ouvre un nouveau dossier (18, 19…) : essayé tout seul
  const L0 = P.leg || 17; let leg = L0; if(await tete(S(L0 + 1)).catch(() => null) && await tete(A(L0 + 1)).catch(() => null)) leg = L0 + 1;
  const [ts, ta] = await Promise.all([tete(S(leg)), tete(A(leg))]); if(!ts || !ta) throw new Error('fichiers absents'); if(P.leg === leg && P.ts === ts && P.ta === ta && P.V === 1 && (P.S || []).length) return { ...P };
  const [zs, za] = await Promise.all([prendre(S(leg)), prendre(A(leg))]), act = [], org = {};
  zipChaque(za, (nom, lit) => { if(/\/acteur\//.test(nom)) act.push(JSON.parse(lit()).acteur); else if(/\/organe\//.test(nom)){ const t = lit(); if(t.includes('"GP"')){ const o = JSON.parse(t).organe; if(o.codeType === 'GP') org[o.uid] = [o.libelleAbrev, o.libelle, o.couleurAssociee || '']; } } });
  const { D, G } = votesDeputes(act, org), Gk = Object.keys(G), out = []; let ecart = 0, dernier = ''; if(D.length < 400) throw new Error('liste des députés incomplète');
  zipChaque(zs, (nom, lit) => { const t = lit(), j = /"dateScrutin"\s*:\s*"([\d-]+)"/.exec(t); if(j && j[1] > dernier) dernier = j[1]; const s = JSON.parse(t).scrutin; if(!voteGarde(s)) return; const v = voteLire(s, D, Gk); if(v) out.push(v); else ecart++; });
  if(!out.length) throw new Error('aucun vote lisible'); if(leg === P.leg && out.length < (P.S || []).length*0.9) throw new Error('votes manquants'); out.sort((a, b) => b.n - a.n);
  // texte à article unique : le vote sur l'article et celui sur l'ensemble disent la même chose, un seul est gardé
  const nu = t => t.replace(/’/g, "'").replace(/^l'(ensemble|article unique) /i, ''), ens = new Set(out.filter(s => /^l.ensemble/i.test(s.t)).map(s => nu(s.t))), S2 = out.filter(s => !/^l.article unique/i.test(s.t) || !ens.has(nu(s.t)));
  return { V: 1, leg, ts, ta, dernier, D, G: Gk.map(k => [k, ...G[k]]), S: S2, ecart }; }

// ---- cimetière des cryptos (CoinPaprika, API ouverte) : 23/12 ----
const cimCle = id => { let a = 5381, b = 52711; for(let i = 0; i < id.length; i++){ const c = id.charCodeAt(i); a = Math.imul(a, 33) ^ c; b = Math.imul(b, 33) ^ (c + 7*i); } return ((a >>> 0)*524288 + ((b >>> 0) & 524287)).toString(36).padStart(10, '0'); };
// cryptos dont le prix suit autre chose (dollar, euro, or, copie d'une autre crypto) : pas de sens de mesurer leur chute, et leur « record » est souvent une erreur de la source
const cimSuiveuse = x => { const p = x.quotes.USD.price; return Math.abs(p - 1) < 0.03 || /wrapped|staked|staking|bridged|gold|usd|eur\b|euro|dollar|restaked/i.test(x.name + ' ' + x.symbol); };
export function cimetiereBilan(L, T, prev, jour){ const P = prev || {}, viv = L.filter(c => c.is_active), mortes = L.filter(c => !c.is_active), n = {}; L.forEach(c => { const k = c.symbol.toUpperCase(), z = n[k] = n[k] || [k, 0, 0]; z[1]++; if(!c.is_active) z[2]++; });
  const chute = (T || []).filter(x => x.rank > 0 && x.rank <= 1000 && x.quotes.USD.percent_from_price_ath != null && !cimSuiveuse(x)), pire = N => { const z = chute.filter(x => x.rank <= N); return [z.length, z.filter(x => x.quotes.USD.percent_from_price_ath <= -90).length]; };
  // disparues depuis le dernier passage : vivantes la veille, plus suivies aujourd'hui
  const avant = new Set((P.cles || '').match(/.{10}/g) || []), parties = avant.size ? mortes.filter(c => avant.has(cimCle(c.id))) : [];
  const h = { ...(P.h || {}), [jour]: [L.length, mortes.length] }; return { total: L.length, mortes: mortes.length, noms: Object.values(n).sort((a, b) => b[1] - a[1]).slice(0, 12), chute: { 100: pire(100), 1000: pire(1000) }, parties: parties.map(c => [c.id, c.name, c.symbol]), cles: viv.map(c => cimCle(c.id)).join(''), h: Object.fromEntries(Object.entries(h).sort().slice(-400)) }; }
export async function releveCimetiere(prev){ const P = prev || {}, B = 'https://api.coinpaprika.com/v1/', ko = [], jour = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }), L = JSON.parse(await lire(B + 'coins')); if(!Array.isArray(L) || L.length < 20000 || L.length < (P.total || 0)*0.8) throw new Error('liste incomplète');
  let T = null; try{ T = JSON.parse(await lire(B + 'tickers')); if(T.length < 1000) T = null; }catch(e){ /* repris de la veille */ } if(!T) ko.push('chutes');
  const o = cimetiereBilan(L, T, P, jour); if(!T && P.chute) o.chute = P.chute;
  // la source limite le rythme : quatre fiches à la fois au plus, un second essai, et 30 s au plus pour le tirage au hasard (il se complète le lendemain)
  const pause = ms => new Promise(z => setTimeout(z, ms)), js = async u => { try{ return JSON.parse(await lire(B + u)); }catch(e){ await pause(2500); return JSON.parse(await lire(B + u)); } }, fiche = id => js('coins/' + id);
  const suite = async (Q, f, fin = Infinity) => { const q = [...Q]; await Promise.all([1, 2, 3, 4].map(async () => { for(let x; Date.now() < fin && (x = q.shift());) try{ await f(x); await pause(120); }catch(e){ /* une fiche manquante n'arrête pas le reste */ } })); };
  const zomb = { ...(P.zomb || {}) }; await suite(['luna-terra', 'ftt-ftx-token', 'cel-celsius', 'sfm-safemoon', 'bcc-bitconnect'], async id => { const f = await fiche(id); let x = null; if(f.is_active) x = (await js('tickers/' + id)).quotes.USD; zomb[id] = { v: f.is_active ? 1 : 0, fin: f.is_active ? '' : (f.last_data_at || '').slice(0, 10), ...(x ? { p: x.price, ath: x.ath_price, ch: x.percent_from_price_ath } : {}) }; });
  const D = [...(P.dern || [])]; await suite(o.parties.slice(0, 40), async ([id, nom, s]) => { const f = await fiche(id); if(f.is_active || D.some(x => x[0] === id)) return; D.push([id, nom.slice(0, 60), s.slice(0, 14), (f.first_data_at || '').slice(0, 10), jour]); });
  // durée de vie : un tirage au hasard qui grandit chaque jour (1 500 fiches au plus) ; la demi-durée n'est donnée qu'à partir de 200 fiches datées
  const vies = { ...(P.vies || {}) }, morts = L.filter(c => !c.is_active), Q = []; for(let k = 0; k < 2000 && Q.length < (Object.keys(vies).length < 300 ? 320 : 60) && Object.keys(vies).length + Q.length < 1500; k++){ const c = morts[Math.floor(Math.random()*morts.length)]; if(vies[c.id] == null && !Q.includes(c.id)) Q.push(c.id); }
  await suite(Q, async id => { const f = await fiche(id); vies[id] = f.first_data_at && f.last_data_at ? Math.max(0, Math.round((Date.parse(f.last_data_at) - Date.parse(f.first_data_at))/86400000)) : -1; }, Date.now() + 30000);
  const V = Object.values(vies).filter(x => x >= 0).sort((a, b) => a - b), tr = V.length >= 200 ? { n: V.length, med: V[Math.floor(V.length/2)], an: V.filter(x => x < 365).length } : P.tr || null;
  const { parties, ...r } = o; return { ...r, nParties: parties.length, dern: D.slice(-80), vies, tr, zomb, ko }; }

// ---- carnet beige de la Fed (23/12) : les mots officiels, traduits sans interprétation ----
// La Fed emploie une échelle fixe : slight < modest < moderate < strong. Note : 1 à 4, signe = sens, 0 = inchangé ; null = phrase non comprise (jamais devinée).
const BG_HAUT = /\b(increas\w*|grew|grow\w*|growth|expan\w*|r[oi]se\w*|rising|risen|edged up|ticked up|moved up|picked up|pick\w* up|up (?:slightly|modestly|moderately|a bit)|improv\w*|strengthen\w*|gain\w*|accelerat\w*|advanced|rebound\w*|recover\w*|regained momentum|crept up|quicken\w*)\b/i, BG_BAS = /\b(declin\w*|decreas\w*|contract(?:ed|ion|ions|ing)?|fell|fall\w*|soften\w*|weaken\w*|dropped|edged (?:down|lower)|ticked (?:down|lower)|trending down|down (?:slightly|modestly|moderately|a bit)|deteriorat\w*|shr[aiu]nk\w*|worsen\w*|slipped|dipped|eased|was lower|lost some momentum|slowed (?:slightly|modestly|moderately|markedly|sharply))\b/i, BG_PLAT = /\b(unchanged|(?:little|no|not|minimal|barely|hardly)(?: \w+){0,3} change\w*|little to no change|changed (?:very )?little|flat|flattened|leveled off|steady|steadied|stable|stabilized|stagnant|stagnated|stalled|appeared to pause|little or no (?:change|growth)|(?:no|little) growth|same level|neutral|roughly even)\b/i;
const BG_FORCE = [[4, /\b(strong\w*|robust\w*|solid\w*|brisk\w*|rapid\w*|sharp\w*|significant\w*|substantial\w*|steep\w*|severe\w*|precipitous\w*|dramatic\w*|markedly|notably)\b/i], [3, /\bmoderate(?:ly)?\b/i], [2, /\bmodest(?:ly)?\b/i], [1, /\b(slight\w*|marginal\w*|a bit|somewhat|edged|ticked|small|mild\w*|slow|slowly|gradual\w*)\b/i]];
export function beigeNote(phrase){ const s = String(phrase || '').replace(/^After [^,]*, /, ''), pos = r => { const m = r.exec(s); return m ? m.index : 1e9; }, p = pos(BG_PLAT); let h = pos(BG_HAUT); const b = pos(BG_BAS), ral = /\bgrowth\b.{0,40}\bslowed (?:slightly|modestly|moderately|markedly|sharply)/i.test(s);
  if(ral) return null; if(/\bgrowth\b.{0,60}\b(stalled|appeared to pause)\b/i.test(s)) return 0; if(/\bmixed but (?:\w+ ){0,2}unchanged/i.test(s)) return 0; if(/\b(mixed|varied widely)\b/i.test(s.slice(0, 80)) && Math.min(h, b) > pos(/\bmixed|varied\b/i)) return null; if(Math.min(h, b, p) === 1e9) return null; if(p < 1e9 && p <= h + 25 && p <= b + 25) return 0;
  if(b < h && /\bslowed\b/i.test(s.slice(b, b + 8)) && /\bpace\b/i.test(s)) h = 0;
  // la force est lue dans le même membre de phrase que le verbe (« grew modestly, with strong sales » = 2) ; aucun mot de force : 9 = sens connu, force non précisée ; « modest to moderate » = 2,5
  const deb = Math.min(h, b), fin = s.slice(deb).search(/[,;]|\b(?:while|although|though|but|as|amid|with)\b/), z = s.slice(0, fin > 0 ? deb + fin : s.length), F = BG_FORCE.map(([n, r]) => { const m = r.exec(z); return [n, m ? m.index : 1e9]; }).filter(x => x[1] < 1e9).sort((x, y) => Math.abs(x[1] - deb) - Math.abs(y[1] - deb)), I = /\b(slight|modest|moderate)(?:ly)?[- ](?:to|or)[- ](modest|moderate|strong|robust|solid)/i.exec(z), V = { slight: 1, modest: 2, moderate: 3, strong: 4, robust: 4, solid: 4 }, n = I ? (V[I[1].toLowerCase()] + V[I[2].toLowerCase()])/2 : F.length ? F[0][0] : 9; return h < b ? n : -n; }
export const BG_REGIONS = ['Boston', 'New York', 'Philadelphia', 'Cleveland', 'Richmond', 'Atlanta', 'Chicago', 'St. Louis', 'Minneapolis', 'Kansas City', 'Dallas', 'San Francisco'];
const bgPhrases = t => String(t || '').replace(/\bSt\. /g, 'St~ ').replace(/\bU\.S\./g, 'US').split(/(?<=[.;])\s+/).map(x => x.replace(/St~/g, 'St.').trim()).filter(Boolean);
const BG_ACT = /\b(economic|business|overall|total|aggregate) (activity|growth|conditions|expansion)\b|\beconomy\b|^(activity|growth) |^(?:slight|modest|moderate) (?:growth|expansion)|\bdistrict(?:'s)? (?:activity|expan)|\bpace of growth\b|\beconomic(?:ally)?\b.*\bexpan/i;
export function beigeLire(page){ const t = String(page).replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;|&#160;/g, ' ').replace(/&rsquo;|&#8217;|’/g, "'").replace(/&mdash;|&#8212;/g, '—').replace(/&ndash;|&#8211;/g, '–').replace(/&amp;/g, '&').replace(/[ \t]*\n\s*/g, '\n'), i = t.indexOf('Highlights by Fed'); if(i < 0) return null; const z = t.slice(i), nat = t.slice(0, i);
  const sect = n => { const a = nat.lastIndexOf('\n' + n + '\n'); return a < 0 ? [] : bgPhrases(nat.slice(a + n.length + 2).split('\n').slice(0, 2).join(' ')); }, voir = (L, r) => { const x = L.slice(0, 12).find(p => r.test(p.slice(0, 110)) && beigeNote(p) != null); return x ? [beigeNote(x), x.slice(0, 260)] : null; };
  const reg = BG_REGIONS.map(r => { const a = z.indexOf('\n' + r + '\n'); if(a < 0) return [null, '']; const p = bgPhrases(z.slice(a + r.length + 2).split('\n').slice(0, 2).join(' ')), x = p.slice(0, 4).find(q => BG_ACT.test(q.slice(0, 110))) || ''; return [beigeNote(x), (x || p[0] || '').slice(0, 260)]; });
  const W = sect('Labor Markets').length ? sect('Labor Markets') : sect('Employment and Wages'); return { reg, emploi: voir(W, /^(?:[\w ]{2,24}, )?(?:overall |total )?(?:employment|payrolls|head ?counts?)\b/i), salaires: voir(W, /^(?:[\w ]{2,24}, )?(?:overall |nominal )?wages?\b/i), prix: voir(sect('Prices'), /^(?:[\w ]{2,24}, )?(?:overall |consumer |selling )?prices?\b/i) }; }
export const beigeCompte = reg => [reg.filter(x => x[0] > 0).length, reg.filter(x => x[0] === 0).length, reg.filter(x => x[0] < 0).length];
// toutes les éditions depuis 2017 (une page par édition, gardées ensuite) ; les deux dernières sont gardées en détail
const BG_URL = 'https://www.federalreserve.gov/monetarypolicy/';
export function beigeAdresses(pages){ const o = {}; for(const m of String(pages).matchAll(/beigebook(20\d\d)(\d\d)(\d\d)?(-summary)?\.htm/g)) if(m[1] >= '2017'){ const k = m[1] + '-' + m[2]; if(!o[k] || m[4]) o[k] = m[0]; } return o; }
export async function releveBeige(prev){ const P = prev || {}, ko = [], h = { ...(P.h || {}) }, an = new Date().getUTCFullYear(), idx = await lire(BG_URL + 'publications/beige-book-default.htm'); let pages = idx;
  for(let y = 2017; y <= an; y++) if(Object.keys(h).filter(k => k.startsWith(y + '-')).length < 8) try{ pages += await lire(BG_URL + 'beigebook' + y + '.htm'); }catch(e){ if(y < an) ko.push('année ' + y); }
  const A = beigeAdresses(pages), K = Object.keys(A).sort(); if(!K.length) throw new Error('aucune édition trouvée'); const dates = {}; for(const m of idx.matchAll(/BeigeBook_(20\d\d)(\d\d)(\d\d)\.pdf/gi)) dates[m[1] + '-' + m[2]] = `${m[1]}-${m[2]}-${m[3]}`;
  const der2 = K.slice(-2), q = K.filter(k => !h[k] || (der2.includes(k) && !(P.d || []).some(x => x.k === k))), neuf = {};
  await Promise.all([1, 2, 3, 4].map(async () => { for(let k; (k = q.shift());) try{ const L = beigeLire(await lire(BG_URL + A[k])); if(!L) throw new Error('page'); const c = beigeCompte(L.reg), nc = L.reg.filter(x => x[0] === null).length; if(nc > 4) throw new Error('texte non compris'); h[k] = [...c, nc]; if(der2.includes(k)) neuf[k] = { k, date: dates[k] || '', url: BG_URL + A[k], ...L }; }catch(e){ ko.push(k + ' ' + String(e.message).slice(0, 30)); } }));
  const d = der2.map(k => neuf[k] || (P.d || []).find(x => x.k === k)).filter(Boolean); if(!d.length) throw new Error('dernière édition illisible'); return { d, h, ko }; }
// ---- 700 ans de taux (23/12) : l'historique est dans l'appli ; ici, la suite officielle depuis 2019 (Trésor américain, emprunt à 10 ans) ----
export function tresor10(csv){ const L = String(csv).trim().split(/\r?\n/).map(l => l.replace(/"/g, '').split(',')), c = L[0].indexOf('10 Yr'); if(c < 0) return []; return L.slice(1).filter(x => x[c] && isFinite(+x[c])).map(x => { const [m, j, a] = x[0].split('/'); return [`${a}-${m}-${j}`, +x[c]]; }).sort((a, b) => a[0] < b[0] ? -1 : 1); }
export async function releveTaux700(prev){ const P = prev || {}, ans = { ...(P.ans || {}) }, an = new Date().getUTCFullYear(), ko = [], u = y => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&page&_format=csv`; let der = P.der || null;
  for(let y = 2019; y <= an; y++) if(ans[y] == null || y >= an - 1) try{ const L = tresor10(await lire(u(y))); if(!L.length){ if(y < an) ko.push(String(y)); continue; } ans[y] = Math.round(L.reduce((s, x) => s + x[1], 0)/L.length*100)/100; der = L[L.length - 1]; }catch(e){ ko.push(String(y)); }
  if(!der) throw new Error('taux du Trésor américain illisibles'); return { ans, der, ko }; }
// ---- 24/12 : les rivières d'argent (nombre de parts de chaque fonds iShares, publié chaque jour par BlackRock) et le cœur du marché (VIX, CBOE) ----
// Argent entré ou sorti un jour = (parts du jour − parts de la veille) × valeur d'une part : le calcul habituel de la profession, sur deux chiffres officiels.
export const FLUX_FONDS = { usa: [239726], euro: [239644], japon: [239665], emerg: [244050], etat: [239468, 239454], entr: [239566, 239565], attente: [314116], or: [239561], argent: [239855], btc: [333011], eth: [337614], mat: [239757] };
const FLUX_URL = 'https://www.blackrock.com/varnish-api/blk-one01-product-data/product-data/api/v1/get-fund-document?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=us-ishares&locale=en_US&component=fundDownload&userType=individual&portfolioId=';
const FLUX_MOIS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fluxLire(xml, max = 300){ const a = xml.indexOf('ss:Name="Historical"'), z = xml.indexOf('</ss:Worksheet>', a); if(a < 0 || z < 0) throw new Error('feuille Historical absente');
  const F = xml.slice(a, z), L = []; let n = -1, p = -1; for(const m of F.matchAll(/<ss:Row[\s\S]*?<\/ss:Row>/g)){ const c = [...m[0].matchAll(/<ss:Data[^>]*>([\s\S]*?)<\/ss:Data>/g)].map(x => x[1].trim());
    if(n < 0){ n = c.indexOf('NAV per Share'); p = c.indexOf('Shares Outstanding'); if(c[0] !== 'As Of' || n < 0 || p < 0) throw new Error('colonnes changées'); continue; }
    const d = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(c[0] || ''), v = Number(String(c[n]).replace(/,/g, '')), q = Number(String(c[p]).replace(/,/g, '')); if(!d || !(v > 0) || !(q > 0)) continue;
    L.push([`${d[3]}-${String(FLUX_MOIS.indexOf(d[1]) + 1).padStart(2, '0')}-${d[2].padStart(2, '0')}`, v, q]); if(L.length >= max) break; }
  if(L.length < 60 || L.some((x, i) => i && x[0] >= L[i - 1][0])) throw new Error('historique incomplet'); return L; }
// en millions de dollars ; une division des parts (2 pour 1…) n'est pas une entrée d'argent
export function fluxJours(L){ return L.slice(0, -1).map((x, i) => { const y = L[i + 1], r = y[1]/x[1], q = x[2]/y[2], k = (r > 1.6 || r < 0.6) && Math.abs(q/r - 1) < 0.25 ? r : 1; return (x[2] - y[2]*k)*x[1]/1e6; }); }
export function fluxBilan(L){ const J = fluxJours(L), som = (a, b) => J.length >= b ? Math.round(J.slice(a, b).reduce((s, v) => s + v, 0)) : null; return { d: L[0][0], t: Math.round(L[0][1]*L[0][2]/1e6), f: [som(0, 5), som(0, 21), som(0, 252)], h: Array.from({ length: 50 }, (_, i) => som(i*5, i*5 + 5)) }; }
export async function releveFlux(prev){ const P = (prev || {}).g || {}, g = {}, ko = []; let sem = (prev || {}).sem || [];
  for(const [k, ids] of Object.entries(FLUX_FONDS)) try{ const B = []; for(const id of ids){ const L = fluxLire(await lire(FLUX_URL + id)); if(Date.now() - Date.parse(L[0][0]) > 12*86400000) throw new Error('dates anciennes'); B.push(fluxBilan(L)); if(k === 'usa') sem = Array.from({ length: 50 }, (_, i) => (L[i*5] || [''])[0]); }
      const add = (a, b) => a == null || b == null ? null : a + b; g[k] = B.reduce((x, y) => ({ d: x.d < y.d ? x.d : y.d, t: x.t + y.t, f: x.f.map((v, i) => add(v, y.f[i])), h: x.h.map((v, i) => add(v, y.h[i])) })); }
    catch(e){ ko.push(k + ' ' + String(e.message).slice(0, 40)); if(P[k]) g[k] = P[k]; }
  if(!Object.keys(g).length) throw new Error('aucun fonds lu'); return { g, sem, ko }; }
export function coeurLire(csv){ const L = csv.trim().split(/\r?\n/).slice(1).map(l => l.split(',')).map(c => { const d = c[0].split('/'); return [`${d[2]}-${d[0]}-${d[1]}`, Number(c[4])]; }).filter(x => /^\d{4}-\d\d-\d\d$/.test(x[0]) && x[1] > 0).sort((a, b) => a[0] < b[0] ? -1 : 1);
  if(L.length < 8000 || L.some(x => x[1] > 200)) throw new Error('fichier du VIX incomplet'); const T = L.map(x => x[1]).sort((a, b) => a - b), q = Array.from({ length: 101 }, (_, i) => T[Math.round(i/100*(T.length - 1))]), D = L[L.length - 1], pic = (a, z) => L.filter(x => x[0] >= a && x[0] <= z).reduce((m, x) => !m || x[1] > m[1] ? x : m, null), bas = L.reduce((m, x) => x[1] < m[1] ? x : m);
  return { d: D[0], v: D[1], q, dep: L[0][0], n: L.length, rep: { calme: bas, crise: pic('2008-01-01', '2009-12-31'), covid: pic('2020-01-01', '2020-12-31') } }; }
export async function releveCoeur(){ const R = coeurLire(await lire('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv')); if(Date.now() - Date.parse(R.d) > 12*86400000) throw new Error('VIX : dates anciennes'); return R; }
// ---- 25/12 : le moniteur de l'économie : quatre séries officielles servies par la Fed de Saint-Louis, une valeur par mois depuis 1990 + la dernière publiée ----
export const MONITEUR = { bourse: ['VIXCLS', 12], credit: ['BAA10Y', 12], banques: ['DRTSCILM', 220], emploi: ['SAHMREALTIME', 100] }; // série, ancienneté maximale en jours
export function moniteurLire(rows, trimestre, fin){ const M = {}, L = rows.filter(x => /^\d{4}-\d\d-\d\d$/.test(x[0]) && x[1] !== '' && x[1] !== '.' && isFinite(+x[1])).map(x => [x[0], +x[1]]); if(!L.length) throw new Error('série vide');
  const suite = (m, n) => { const [a, b] = m.split('-').map(Number), t = a*12 + b - 1 + n; return `${Math.floor(t/12)}-${String(t%12 + 1).padStart(2, '0')}`; };
  L.forEach(([d, v]) => { for(let i = 0; i < (trimestre ? 3 : 1); i++) (M[suite(d.slice(0, 7), i)] ||= []).push(v); }); const m = []; for(let k = '1990-01'; k <= fin; k = suite(k, 1)) m.push(M[k] ? Math.round(M[k].reduce((s, v) => s + v, 0)/M[k].length*100)/100 : null);
  if(m.filter(v => v != null).length < 400) throw new Error('historique incomplet'); return { m, d: L[L.length - 1][0], v: L[L.length - 1][1] }; }
export async function releveMoniteur(prev, cle){ const s = { ...((prev || {}).s || {}) }, ko = [], fin = new Date().toISOString().slice(0, 7); if(!/^[a-z0-9]{32}$/i.test(cle || '')) throw new Error('clé absente');
  await Promise.all(Object.entries(MONITEUR).map(async ([k, [id, max]]) => { try{ const a = new URL('https://api.stlouisfed.org/fred/series/observations'); Object.entries({ series_id: id, file_type: 'json', api_key: cle, observation_start: '1990-01-01' }).forEach(([x, y]) => a.searchParams.set(x, y));
    const r = await fetch(a, { headers: { 'user-agent': UA_FRANC }, signal: AbortSignal.timeout(30000) }).catch(() => { throw new Error('pas de réponse'); }); if(!r.ok) throw new Error('code ' + r.status);
    const x = moniteurLire((await r.json()).observations.map(o => [o.date, o.value]), k === 'banques', fin); if(Date.now() - Date.parse(x.d) > max*86400000) throw new Error('dates anciennes'); s[k] = x; }catch(e){ ko.push(k + ' ' + String(e.message).slice(0, 40)); } }));
  if(!Object.keys(s).length) throw new Error(ko.join(', ')); return { s, dep: '1990-01', ko }; }
// ---- 25/12 : la fièvre des prix : inflation sur un an de chaque pays, publiée par l'OCDE (chiffres des instituts nationaux), depuis 1970 ----
// Deux tables officielles : la nouvelle (COICOP 2018) passe devant, l'ancienne complète les pays qui n'y sont pas encore.
export const FIEVRE = { FRA: 'fr', DEU: 'de', ITA: 'it', ESP: 'es', GBR: 'gb', USA: 'us', JPN: 'jp', CHE: 'ch', CAN: 'ca', CHN: 'cn', IND: 'in', BRA: 'br', TUR: 'tr' };
export function fievreLire(csvs, fin){ const P = {}; csvs.forEach(csv => { const L = csv.trim().split(/\r?\n/).map(l => l.split(',')), T = L[0], a = T.indexOf('REF_AREA'), m = T.indexOf('TIME_PERIOD'), v = T.indexOf('OBS_VALUE'); if(a < 0 || m < 0 || v < 0) throw new Error('colonnes changées');
    L.slice(1).forEach(c => { const k = FIEVRE[c[a]]; if(!k || !/^\d{4}-\d\d$/.test(c[m]) || c[v] === '' || !isFinite(+c[v])) return; (P[k] ||= {})[c[m]] = Math.round(+c[v]*10)/10 + 0; }); });
  const M = []; for(let y = 1970, n = 1; ;){ const k = `${y}-${String(n).padStart(2, '0')}`; if(k > fin) break; M.push(k); if(++n > 12){ n = 1; y++; } }
  const s = {}; Object.entries(P).forEach(([k, o]) => { const D = Object.keys(o).sort().pop(); if(Object.keys(o).length < 400) return; s[k] = { d: D, v: o[D], m: ['ca', 'cn', 'in', 'br', 'tr'].includes(k) ? null : M.map(x => o[x] ?? null) }; }); return s; }
export async function releveFievre(prev){ const u = t => `https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,${t},1.0/${Object.keys(FIEVRE).join('+')}.M.N.CPI.PA._T.N.GY?startPeriod=1970-01&dimensionAtObservation=AllDimensions&format=csvfile`;
  const [a, b] = await Promise.all([lire(u('DSD_PRICES@DF_PRICES_ALL')), lire(u('DSD_PRICES_COICOP2018@DF_PRICES_C2018_ALL'))]), n = fievreLire([a, b], new Date().toISOString().slice(0, 7)), s = { ...((prev || {}).s || {}) }, ko = [];
  Object.values(FIEVRE).forEach(k => { if(!n[k]) ko.push(k + ' absent'); else if(s[k] && s[k].d > n[k].d) ko.push(k + ' plus ancien'); else s[k] = n[k]; }); if(!s.fr) throw new Error('France absente'); return { s, ko }; }
// ---- 25/12 : entre son plus bas et son plus haut : une année de clôtures par placement (Yahoo Finance, la source des cours du Carnet) ----
export const COULOIR = { sp: '^GSPC', nasdaq: '^IXIC', cac: '^FCHI', monde: 'URTH', or: 'GC=F', argent: 'SI=F', btc: 'BTC-USD', eth: 'ETH-USD', brent: 'BZ=F', euro: 'EURUSD=X', taux: '^TNX' };
export function couloirLire(j){ const r = j && j.chart && j.chart.result && j.chart.result[0], T = r && r.timestamp, C = r && r.indicators.quote[0].close; if(!T || !C) throw new Error('réponse vide'); const dec = r.meta.gmtoffset || 0, M = new Map(), Q = r.indicators.quote[0], B = new Map(); T.forEach((t, i) => { if(!(C[i] > 0)) return; const j = new Date((t + dec)*1000).toISOString().slice(0, 10), o = [Q.open, Q.high, Q.low].map(x => x && x[i]); M.set(j, C[i]); if(o.every(x => x > 0)) B.set(j, [o[0], Math.max(o[1], o[0], C[i]), Math.min(o[2], o[0], C[i]), C[i]].map(x => +x.toPrecision(6))); else B.delete(j); }); // B : ouverture, plus haut, plus bas, clôture (bougies du widget 2.4)
  const L = [...M], fin = L.length ? L[L.length - 1][0] : ''; if(L.length < 260) throw new Error('historique court'); const jour = i => new Date(Date.parse(fin) - (365 - i)*86400000).toISOString().slice(0, 10), Z = []; let n = 0; // un cours par jour du calendrier ; jour fermé = dernier cours connu
  for(let i = 0; i <= 365; i++){ while(n + 1 < L.length && L[n + 1][0] <= jour(i)) n++; if(L[n][0] > jour(i)) throw new Error('historique court'); Z.push(L[n]); }
  const v = Z.map(x => +x[1].toPrecision(6)), m = v.reduce((s, x) => s + x, 0)/v.length; if(v.some(x => x > m*8 || x < m/8)) throw new Error('valeur folle'); const i = v.indexOf(Math.min(...v)), k = v.indexOf(Math.max(...v)); return { d: fin, a: jour(0), v, bas: [Z[i][0], v[i]], haut: [Z[k][0], v[k]], b: [...B].slice(-30).map(([j, x]) => [j, ...x]) }; }
export async function releveCouloir(prev){ const s = { ...((prev || {}).s || {}) }, ko = []; await Promise.all(Object.entries(COULOIR).map(async ([k, sym]) => { try{ const x = couloirLire(JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1d`))); if(Date.now() - Date.parse(x.d) > 8*86400000) throw new Error('dates anciennes'); s[k] = x; }catch(e){ ko.push(k + ' ' + String(e.message).slice(0, 40)); } }));
  if(!Object.keys(s).length) throw new Error(ko.join(', ')); return { s, ko }; }
// ---- 26/12 (widget 2.4, choix du propriétaire) : mosaïque des secteurs. Poids officiels publiés chaque jour ouvré par State Street (indice S&P 500), dernière séance de chaque secteur (fonds sectoriels, Yahoo) ----
export const SECTEURS = { 'Information Technology': ['XLK', 'Technologie'], Financials: ['XLF', 'Finance'], 'Health Care': ['XLV', 'Santé'], 'Consumer Discretionary': ['XLY', 'Loisirs, auto'], 'Communication Services': ['XLC', 'Médias'], Industrials: ['XLI', 'Industrie'], 'Consumer Staples': ['XLP', 'Quotidien'], Energy: ['XLE', 'Énergie'], Utilities: ['XLU', 'Eau, électricité'], 'Real Estate': ['XLRE', 'Immobilier'], Materials: ['XLB', 'Matériaux'] };
export function secteursPoids(html){ const m = String(html).match(/id="index-sector-breakdown" value="([^"]+)"/); if(!m) throw new Error('page State Street : secteurs introuvables'); const j = JSON.parse(m[1].replace(/&#34;|&quot;/g, '"').replace(/&amp;/g, '&')), p = {};
  for(const x of j.attrArray || []){ const s = SECTEURS[x.name && x.name.value], v = parseFloat(x.weight && (x.weight.originalValue || x.weight.value)); if(s && v > 0 && v < 70) p[s[0]] = v; } const tot = Object.values(p).reduce((a, b) => a + b, 0), d = Date.parse(j.asOfDateSimple + ' UTC');
  if(Object.keys(p).length !== 11 || Math.abs(tot - 100) > 1 || !(d > 0)) throw new Error('poids des secteurs incomplets'); return { d: new Date(d).toISOString().slice(0, 10), p }; }
export function secteurSeance(j){ const r = j && j.chart && j.chart.result && j.chart.result[0]; if(!r || !r.timestamp) throw new Error('réponse vide'); const dec = r.meta.gmtoffset || 0, L = r.timestamp.map((t, i) => [new Date((t + dec)*1000).toISOString().slice(0, 10), r.indicators.quote[0].close[i]]).filter(x => x[1] > 0), a = L[L.length - 1], b = L[L.length - 2]; if(!b || a[0] === b[0]) throw new Error('une seule séance'); const v = (a[1]/b[1] - 1)*100; if(Math.abs(v) > 25) throw new Error('écart impossible'); return [a[0], +v.toFixed(2)]; }
export async function releveSecteurs(prev){ const ko = []; let w = null; try{ w = secteursPoids(await lire('https://www.ssga.com/us/en/intermediary/etfs/state-street-spdr-sp-500-etf-trust-spy')); }catch(e){ ko.push('poids ' + String(e.message).slice(0, 50)); const P = (prev || {}).w; if(P && Date.now() - Date.parse(P.d) < 20*86400000) w = P; } if(!w) throw new Error(ko.join(', ')); // les poids bougent très peu : ceux des 20 derniers jours restent bons
  const s = {}; await Promise.all(Object.keys(w.p).map(async k => { try{ s[k] = secteurSeance(JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/${k}?range=10d&interval=1d`))); }catch(e){ ko.push(k + ' ' + String(e.message).slice(0, 40)); } }));
  const d = Object.values(s).reduce((a, x) => x[0] > a ? x[0] : a, ''); Object.keys(s).forEach(k => { if(s[k][0] !== d) delete s[k]; }); if(Object.keys(s).length !== 11) throw new Error('séance incomplète : ' + (ko.join(', ') || 'dates différentes')); return { w, s, d, ko }; }
// ---- 26/12 (widget 2.4) : la France par département. Carburants : fichier officiel du ministère de l'Économie (chaque station, en direct) ; logements : statistiques officielles des ventes enregistrées (DVF, data.gouv.fr) ----
export function depDe(cp){ const s = String(cp).padStart(5, '0'); return /^20/.test(s) ? (+s < 20200 ? '2A' : '2B') : /^9[78]/.test(s) ? s.slice(0, 3) : s.slice(0, 2); }
export function carburantsDep(xml, jour){ const T = { Gazole: 'g', E10: 'e' }, S = { g: {}, e: {} }, lim = Date.parse(jour) - 15*86400000; let n = 0; // moyenne des stations hors autoroute dont le prix a été confirmé depuis moins de 15 jours
  for(const b of String(xml).split('<pdv ').slice(1)){ const cp = (b.match(/\bcp="(\d{4,5})"/) || [])[1]; if(!cp || /\bpop="A"/.test(b.slice(0, 200))) continue; const d = depDe(cp); if(d.length > 2) continue;
    for(const m of b.matchAll(/<prix nom="(Gazole|E10)"[^>]*maj="(\d{4}-\d\d-\d\d)[^"]*" valeur="([\d.]+)"/g)){ const v = +m[3], q = Date.parse(m[2]); if(!(v > 0.8 && v < 3.5) || q < lim || q > Date.parse(jour) + 86400000) continue; const x = S[T[m[1]]][d] = S[T[m[1]]][d] || [0, 0]; x[0] += v; x[1]++; n++; } }
  const o = {}; for(const k of ['g', 'e']) o[k] = Object.fromEntries(Object.entries(S[k]).filter(x => x[1][1] >= 5).sort().map(([d, x]) => [d, +(x[0]/x[1]).toFixed(3)])); if(Object.keys(o.g).length < 90 || Object.keys(o.e).length < 90) throw new Error(`carburants : seulement ${Object.keys(o.g).length} départements`); return { ...o, n }; }
export function logementsDep(csv){ const L = String(csv).split(/\r?\n/), C = L[0].split(','), i = n => C.indexOf(n), ie = i('echelle_geo'), im = i('med_prix_m2_whole_apt_maison'), iv = i('nb_ventes_whole_apt_maison'), o = {}; if(ie < 0 || im < 0 || iv < 0) throw new Error('logements : colonnes changées');
  for(const l of L){ if(!l.includes(',nation,departement,')) continue; const c = l.split(','), v = +c[c.length - (C.length - im)], n = +c[c.length - (C.length - iv)]; if(/^(\d\d|2[AB])$/.test(c[0]) && v > 300 && v < 30000 && n >= 200) o[c[0]] = v; } if(Object.keys(o).length < 85) throw new Error('logements : départements manquants'); return o; }
export async function releveDepartements(prev){ const P = prev || {}, ko = [], o = { c: P.c, l: P.l, y: P.y }, jour = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  try{ const x = Object.values(zipFichiers(await lire('https://donnees.roulez-eco.fr/opendata/instantane', true), /\.xml$/i))[0]; if(!x) throw new Error('fichier absent'); o.c = { d: jour, ...carburantsDep(x, jour) }; }catch(e){ ko.push('carburants ' + String(e.message).slice(0, 60)); }
  if(!o.l || Date.now() - (o.l.at || 0) > 7*86400000) try{ const r = JSON.parse(await lireEssais('https://www.data.gouv.fr/api/1/datasets/?q=statistiques%20dvf&page_size=5')).data.find(d => /^Statistiques DVF/.test(d.title)), f = r && r.resources.find(x => /totales/i.test(x.title)); if(!f) throw new Error('jeu de données introuvable'); const d = String(f.last_modified).slice(0, 10); // 30 Mo : relu seulement quand l'administration l'a remplacé
      if(o.l && o.l.d === d) o.l = { ...o.l, at: Date.now() }; else o.l = { d, at: Date.now(), m: logementsDep(await lire(f.url)) }; }catch(e){ ko.push('logements ' + String(e.message).slice(0, 60)); }
  if(!o.y || Date.now() - (o.y.at || 0) > 7*86400000) try{ const L = JSON.parse(await lireEssais('https://www.data.gouv.fr/api/1/datasets/?q=carte%20des%20loyers&page_size=20')).data.map(d => ({ d, an: +((/Carte des loyers.*en (20\d\d)$/.exec(d.title) || [])[1] || 0) })).filter(x => x.an && /Transition|Logement/i.test((x.d.organization || {}).name || '')).sort((a, b) => b.an - a.an)[0], f = L && L.d.resources.find(x => /^Indicateurs? de loyer appartement$/.test(x.title)); if(!f) throw new Error('carte des loyers introuvable'); // une nouvelle année est prise toute seule
      if(o.y && o.y.d === String(L.an)) o.y = { ...o.y, at: Date.now() }; else o.y = { d: String(L.an), at: Date.now(), m: loyersDep((await lire(f.url, true)).toString('latin1')) }; }catch(e){ ko.push('loyers ' + String(e.message).slice(0, 60)); }
  if(!o.c && !o.l && !o.y) throw new Error(ko.join(', ')); return { ...o, ko }; }
// Loyers des annonces d'appartements (ministère du Logement, une fois par an) : loyer au m², charges comprises, de chaque commune ; moyenne du département selon le nombre d'annonces de la commune
export function loyersDep(csv){ const L = String(csv).split(/\r?\n/).map(l => l.split(';').map(x => x.replace(/"/g, ''))), i = n => L[0].indexOf(n), d = i('DEP'), v = i('loypredm2'), n = i('nbobs_com'), S = {}, o = {}; if(d < 0 || v < 0 || n < 0) throw new Error('loyers : colonnes changées');
  for(const c of L.slice(1)){ const x = parseFloat(String(c[v]).replace(',', '.')), k = +c[n]; if(!/^(\d\d|2[AB])$/.test(c[d] || '') || !(x > 2 && x < 80) || !(k > 0)) continue; const s = S[c[d]] = S[c[d]] || [0, 0]; s[0] += x*k; s[1] += k; }
  Object.entries(S).forEach(([k, s]) => { if(s[1] >= 100) o[k] = +(s[0]/s[1]).toFixed(1); }); if(Object.keys(o).length < 85) throw new Error('loyers : départements manquants'); return o; }
const yahooJour = async (sym, plage, pas) => JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${plage}&interval=${pas}`));
// ---- 26/12 (widget 2.4, liste 2) : les Bourses du monde (dernière séance de l'indice de chaque pays) ----
export const BOURSES = { US: '^GSPC', CA: '^GSPTSE', MX: '^MXX', BR: '^BVSP', AR: '^MERV', FR: '^FCHI', DE: '^GDAXI', GB: '^FTSE', IT: 'FTSEMIB.MI', ES: '^IBEX', CH: '^SSMI', NL: '^AEX', SE: '^OMX', TR: 'XU100.IS', SA: '^TASI.SR', IN: '^BSESN', CN: '000001.SS', JP: '^N225', KR: '^KS11', TW: '^TWII', ID: '^JKSE', AU: '^AXJO' };
export async function releveBourses(prev){ const s = {}, ko = [], P = (prev || {}).s || {}; await Promise.all(Object.entries(BOURSES).map(async ([k, y]) => { try{ s[k] = secteurSeance(await yahooJour(y, '10d', '1d')); }catch(e){ ko.push(k); if(P[k]) s[k] = P[k]; } if(s[k] && Date.now() - Date.parse(s[k][0]) > 6*86400000) delete s[k]; })); // Bourse fermée depuis plus de 6 jours : pays sans couleur
  if(Object.keys(s).length < 12) throw new Error('trop peu de Bourses'); return { s, ko }; }
// ---- L'or, séance par séance : qui l'a fait bouger, l'Asie, Londres ou New York ? Le contrat d'or de New York cote de 18 h à 17 h le lendemain, heure de New York. ----
export function orNuit(j){ const r = j && j.chart && j.chart.result && j.chart.result[0]; if(!r || !r.timestamp) throw new Error('réponse vide'); const F = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }), Q = r.indicators.quote[0], S = {};
  r.timestamp.forEach((t, i) => { const c = Q.close[i], o = Q.open[i]; if(!(c > 0) || !(o > 0)) return; const [d, h] = F.format(new Date(t*1000)).split(' '), k = +h >= 18 ? new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10) : d, x = (+h - 18 + 24) % 24; if(x > 22) return; (S[k] = S[k] || []).push([x, o, c]); }); // x : heures depuis l'ouverture ; Asie 0 à 9, Londres 9 à 14, New York 14 à 23
  const pc = (a, b) => +((b/a - 1)*100).toFixed(2), J = Object.keys(S).sort().map(d => { const L = S[d].sort((a, b) => a[0] - b[0]), z = [[0, 9], [9, 14], [14, 23]].map(([a, b]) => L.filter(x => x[0] >= a && x[0] < b)).map(x => x.length ? pc(x[0][1], x[x.length - 1][2]) : null); return { d, L, z }; }).filter(x => x.L.length >= 3 && x.L[0][0] <= 1);
  if(J.length < 10) throw new Error('trop peu de séances'); const f = J[J.length - 1], M = J.filter(x => x.z.every(v => v != null)).slice(-20); if(f.z.some(v => v != null && Math.abs(v) > 15)) throw new Error('écart impossible');
  return { d: f.d, h: [f.L[0][0], ...f.L.map(x => x[0] + 1)], v: [f.L[0][1], ...f.L.map(x => x[2])].map(x => +x.toFixed(1)), z: f.z, n: M.length, m: [0, 1, 2].map(i => pc(1, M.reduce((s, x) => s*(1 + x.z[i]/100), 1))) }; }
export async function releveNuit(){ const o = orNuit(await yahooJour('GC=F', '2mo', '60m')); if(Date.now() - Date.parse(o.d) > 6*86400000) throw new Error('dates anciennes'); return o; }
// ---- Records : plus haute clôture de toute l'histoire connue de chaque placement, et cours d'il y a cinq ans (relus une fois par semaine ; entre deux, l'appli y ajoute les clôtures du jour) ----
export function recordLire(j, jour){ const r = j && j.chart && j.chart.result && j.chart.result[0]; if(!r || !r.timestamp) throw new Error('réponse vide'); const dec = r.meta.gmtoffset || 0, L = r.timestamp.map((t, i) => [new Date((t + dec)*1000).toISOString().slice(0, 10), r.indicators.quote[0].close[i]]).filter(x => x[1] > 0); if(L.length < 1300) throw new Error('historique court');
  let b = -1; L.forEach((x, i) => { const v = [L[i - 1], L[i + 1]].filter(Boolean).map(z => z[1]); if(v.every(z => x[1] < z*1.6) && (b < 0 || x[1] > L[b][1])) b = i; }); // un jour isolé 60 % au-dessus de ses deux voisins est une erreur de la source
  const c = Date.parse(jour); const cinq = new Date(c); cinq.setUTCFullYear(cinq.getUTCFullYear() - 5); const a = +cinq - 10*86400000, z = +cinq + 14*86400000, p = v => +v.toPrecision(6); return { r: [L[b][0], p(L[b][1])], w: L.filter(x => Date.parse(x[0]) >= a && Date.parse(x[0]) <= z).map(x => [x[0], p(x[1])]), de: L[0][0] }; }
export async function releveRecords(prev){ const s = { ...((prev || {}).s || {}) }, ko = [], jour = new Date().toISOString().slice(0, 10); for(const k of ['sp', 'nasdaq', 'cac', 'monde', 'or', 'argent', 'btc', 'eth', 'brent', 'euro']) try{ s[k] = { ...recordLire(JSON.parse(await lire(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(COULOIR[k])}?period1=0&period2=${Math.floor(Date.now()/1000)}&interval=1d`)), jour), at: Date.now() }; }catch(e){ ko.push(k + ' ' + String(e.message).slice(0, 40)); if(s[k] && Date.now() - s[k].at > 13*86400000) delete s[k]; } if(!Object.keys(s).length) throw new Error(ko.join(', ')); return { s, ko }; }
// ---- L'horloge des pays : indicateur avancé de l'OCDE (100 = croissance habituelle du pays), niveau et évolution sur trois mois ----
export const HORLOGE = { USA: 'US', FRA: 'FR', DEU: 'DE', GBR: 'GB', ITA: 'IT', ESP: 'ES', JPN: 'JP', CHN: 'CN', IND: 'IN', BRA: 'BR' };
export function horlogeLire(csv){ const L = String(csv).trim().split(/\r?\n/).map(l => l.split(',')), i = n => L[0].indexOf(n), a = i('REF_AREA'), t = i('TIME_PERIOD'), v = i('OBS_VALUE'), D = {}, s = {}; if(a < 0 || t < 0 || v < 0) throw new Error('OCDE : colonnes changées'); L.slice(1).forEach(c => { const k = HORLOGE[c[a]], x = +c[v]; if(k && /^\d{4}-\d\d$/.test(c[t]) && x > 80 && x < 120) (D[k] = D[k] || {})[c[t]] = x; });
  const fin = Object.values(D).map(x => Object.keys(x).sort().pop()).sort().pop(); Object.entries(D).forEach(([k, M]) => { const m = Array.from({ length: 9 }, (_, n) => M[moisPlus(fin, n - 8)]); if(m.every(x => x > 0)) s[k] = [3, 4, 5, 6, 7, 8].map(n => [+(m[n] - 100).toFixed(2), +(m[n] - m[n - 3]).toFixed(2)]); }); if(Object.keys(s).length < 6) throw new Error('OCDE : pays manquants'); return { d: fin, s }; }
export async function releveHorloge(){ const d = moisPlus(new Date().toISOString().slice(0, 7), -14); const o = horlogeLire(await lire(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,4.1/${Object.keys(HORLOGE).join('+')}.M.LI...AA...H?startPeriod=${d}&dimensionAtObservation=AllDimensions&format=csvfile`)); if(Date.now() - Date.parse(o.d + '-01') > 150*86400000) throw new Error('OCDE : dates anciennes'); return o; }
// ---- 26/12 (widget 2.4, liste 3) : ce qu'il y a dans un fonds « Monde » : part de chaque pays, publiée chaque jour ouvré par BlackRock sur la page de son fonds qui suit l'indice MSCI World ----
export function etfMondeLire(html){ const t = String(html), q = t.includes('&quot;exposureBreakdowns.geography.countries&quot;') ? '&quot;' : '"', i = t.indexOf(`${q}exposureBreakdowns.geography.countries${q},`); if(i < 0) throw new Error('page BlackRock : pays introuvables'); const z = t.slice(i, i + 60000).replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&amp;/g, '&');
  const val = n => { const a = z.indexOf(`"${n}":{"name":"${n}"`), m = a < 0 ? null : /"value":(\[[^\]]*\]|\d+)/.exec(z.slice(a, a + 3000)); if(!m) throw new Error('page BlackRock : ' + n + ' absent'); return JSON.parse(m[1]); };
  const d = String(val('asOf')), C = val('code'), P = val('fund').map(Number), L = C.map((c, k) => [c, P[k]]), s = P.reduce((x, y) => x + y, 0), R = L.filter(x => /^[A-Z]{2}$/.test(x[0]) && x[1] > 0).sort((x, y) => y[1] - x[1]);
  if(!/^20\d{6}$/.test(d) || C.length !== P.length || P.some(x => !isFinite(x)) || Math.abs(s - 100) > 1 || R.length < 6 || R[0][0] !== 'US') throw new Error('page BlackRock : répartition inattendue'); return { d: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, p: R }; }
export async function releveEtfMonde(){ const o = etfMondeLire(await lire('https://www.ishares.com/us/products/239696/ishares-msci-world-etf')); if(Date.now() - Date.parse(o.d) > 20*86400000) throw new Error('dates anciennes'); return o; }
// ---- Le panier de courses : hausse des prix sur un an en France, rayon par rayon (Eurostat, indice des prix harmonisé calculé par l'INSEE, une fois par mois) ----
export const PANIER = { CP0111: 'Pain et céréales', CP0112: 'Viande', CP0113: 'Poisson', CP0114: 'Lait, fromage, œufs', CP0115: 'Huile et beurre', CP0116: 'Fruits', CP0117: 'Légumes', CP0118: 'Sucre et chocolat', CP0122: 'Café', CP0125: 'Eau' };
export function panierLire(j){ const I = j.id, N = j.size, c = I.findIndex(x => /^coicop/.test(x)), T = Object.keys(j.dimension.time.category.index); if(c < 0 || T.length !== 1 || N.some((n, k) => k !== c && n !== 1)) throw new Error('Eurostat : tableau inattendu'); const X = j.dimension[I[c]].category.index, v = {};
  for(const k of ['CP01', ...Object.keys(PANIER)]){ const x = j.value[X[k]]; if(x == null) continue; if(!isFinite(x) || Math.abs(x) > 80) throw new Error('Eurostat : hausse impossible'); v[k] = x; } if(v.CP01 == null || Object.keys(v).length < 8) throw new Error('Eurostat : rayons manquants'); return { d: T[0], v }; }
export async function relevePanier(){ const o = panierLire(JSON.parse(await lire('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr?format=JSON&geo=FR&unit=RCH_A&lastTimePeriod=1'))); if(Date.now() - Date.parse(o.d + '-01') > 110*86400000) throw new Error('dates anciennes'); return o; }
