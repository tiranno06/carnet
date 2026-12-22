// 22/12 (demande du propriétaire) : 🔏 preuve de date des prévisions. Chaque jour, le robot calcule l'empreinte (SHA-256) des prévisions du jour
// et la fait inscrire dans la blockchain Bitcoin par OpenTimestamps (gratuit, sans compte). Plus personne, pas même le Carnet, ne peut ensuite
// réécrire une vieille prévision sans que ça se voie. Rien n'est révélé : seule l'empreinte part, et le texte contient un mot au hasard
// (« sel ») qui empêche de deviner les chiffres en les essayant un par un.
// Format « .ots » officiel (vérifiable sur opentimestamps.org), lu et écrit ici sans aucune bibliothèque (celle d'origine n'est plus entretenue).
import { createHash, randomBytes } from 'node:crypto';
const sha = b => createHash('sha256').update(b).digest(), hex = b => Buffer.from(b).toString('hex');
const ENTETE = Buffer.from('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294', 'hex'), EN_ATTENTE = '83dfe30d2ef90c8e', BITCOIN = '0588960d73d71901';
export const CALENDRIERS = ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org', 'https://a.pool.eternitywall.com'];
// seules adresses auxquelles une preuve en attente peut nous renvoyer
const CONNUS = /^https:\/\/([a-z0-9-]+\.)*(calendar\.opentimestamps\.org|calendar\.eternitywall\.com|calendar\.catallaxy\.com)$/;
const varint = n => { const o = []; do{ o.push((n % 128) | (n >= 128 ? 128 : 0)); n = Math.floor(n/128); }while(n > 0); return Buffer.from(o); };
const varbytes = b => Buffer.concat([varint(b.length), b]);
function lecteur(b){ let i = 0; return { octet(){ if(i >= b.length) throw new Error('preuve coupée'); return b[i++]; }, prend(n){ if(i + n > b.length) throw new Error('preuve coupée'); const r = b.subarray(i, i + n); i += n; return r; },
  varint(){ let v = 0, m = 1, k = 0; for(;;){ const o = this.octet(); v += (o & 127)*m; if(!(o & 128)) return v; m *= 128; if(++k > 7) throw new Error('nombre trop grand'); } },
  varbytes(max = 8192){ const n = this.varint(); if(n > max) throw new Error('bloc trop long'); return this.prend(n); }, fini(){ return i === b.length; } }; }
function operation(op, arg, msg){ if(op === 0xf0) return Buffer.concat([msg, arg]); if(op === 0xf1) return Buffer.concat([arg, msg]); if(op === 0x08) return sha(msg);
  if(op === 0x02) return createHash('sha1').update(msg).digest(); if(op === 0x03) return createHash('ripemd160').update(msg).digest(); throw new Error('opération inconnue'); }
// arbre d'une preuve : { msg, att: [{ tag, data }], ops: [{ op, arg, sous }] }
function lireArbre(L, msg, prof = 0){ if(prof > 256) throw new Error('preuve trop profonde'); const N = { msg, att: [], ops: [] };
  const un = t => { if(t === 0){ N.att.push({ tag: hex(L.prend(8)), data: Buffer.from(L.varbytes()) }); return; }
    const arg = t === 0xf0 || t === 0xf1 ? Buffer.from(L.varbytes(4096)) : null; N.ops.push({ op: t, arg, sous: lireArbre(L, operation(t, arg, msg), prof + 1) }); };
  let t = L.octet(); while(t === 0xff){ un(L.octet()); t = L.octet(); } un(t); return N; }
function ecrireArbre(N){ const P = [...N.att.map(a => Buffer.concat([Buffer.from([0]), Buffer.from(a.tag, 'hex'), varbytes(a.data)])), ...N.ops.map(o => Buffer.concat([Buffer.from([o.op]), o.arg ? varbytes(o.arg) : Buffer.alloc(0), ecrireArbre(o.sous)]))];
  if(!P.length) throw new Error('preuve vide'); return Buffer.concat(P.flatMap((p, i) => i < P.length - 1 ? [Buffer.from([0xff]), p] : [p])); }
export function lirePreuve(b){ b = Buffer.from(b); if(!b.subarray(0, 31).equals(ENTETE) || b[31] !== 1 || b[32] !== 8) throw new Error('pas une preuve OpenTimestamps'); const e = Buffer.from(b.subarray(33, 65)), L = lecteur(b.subarray(65)), N = lireArbre(L, e); if(!L.fini()) throw new Error('octets en trop'); return N; }
export const ecrirePreuve = N => Buffer.concat([ENTETE, Buffer.from([1, 8]), N.msg, ecrireArbre(N)]);
const feuilles = (N, L = []) => { N.att.forEach(a => L.push({ N, a })); N.ops.forEach(o => feuilles(o.sous, L)); return L; };
// ne garde que le chemin qui mène à une seule attestation (le bloc Bitcoin vérifié) : preuve complète mais bien plus courte
function chemin(N, voulu){ if(N === voulu.N) return { msg: N.msg, att: [voulu.a], ops: [] }; for(const o of N.ops){ const s = chemin(o.sous, voulu); if(s) return { msg: N.msg, att: [], ops: [{ op: o.op, arg: o.arg, sous: s }] }; } return null; }
const demander = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { accept: 'application/vnd.opentimestamps.v1', 'user-agent': 'carnet', ...(o.headers || {}) }, signal: AbortSignal.timeout(15000) }); if(!r.ok) throw new Error('réponse ' + r.status); return r; };
// texte scellé : toujours le même ordre, pour que l'empreinte puisse être refaite
export function textePreuve(date, jour, sel){ const tri = o => Object.fromEntries(Object.keys(o || {}).sort().map(k => [k, o[k]])); return JSON.stringify({ carnet: 'previsions', date, previsions: tri(Object.fromEntries(Object.entries(jour.pv || {}).map(([k, x]) => [k, { chute: x.b, hausse: x.u }]))), temperatures: tri(jour.t), sel }); }
export async function sceller(texte, lire = demander){ const e = sha(Buffer.from(texte, 'utf8')), N = { msg: e, att: [], ops: [] };
  const R = await Promise.allSettled(CALENDRIERS.map(async c => { const b = Buffer.from(await (await lire(c + '/digest', { method: 'POST', body: e })).arrayBuffer()); if(b.length > 10000) throw new Error('réponse trop longue'); const L = lecteur(b), S = lireArbre(L, e); if(!L.fini() || !feuilles(S).some(f => f.a.tag === EN_ATTENTE || f.a.tag === BITCOIN)) throw new Error('réponse inattendue'); return S; }));
  const S = R.filter(r => r.status === 'fulfilled').map(r => r.value); if(!S.length) return null; S.forEach(s => { N.att.push(...s.att); N.ops.push(...s.ops); }); return { h: hex(e), ots: ecrirePreuve(N).toString('base64') }; }
// racine du bloc Bitcoin, lue sur deux explorateurs publics (le second seulement si le premier ne répond pas)
async function bloc(h, lire){ for(const b of ['https://blockstream.info/api', 'https://mempool.space/api']){ try{ const id = (await (await lire(`${b}/block-height/${h}`)).text()).trim(); if(!/^[0-9a-f]{64}$/.test(id)) continue; const B = await (await lire(`${b}/block/${id}`)).json(); if(B && B.height === h && /^[0-9a-f]{64}$/.test(B.merkle_root)) return { racine: B.merkle_root, quand: B.timestamp }; }catch(e){} } return null; }
// preuve en attente → complétée quand Bitcoin l'a inscrite (quelques heures) ; acceptée seulement si le bloc contient vraiment l'empreinte
export async function completer(p, lire = demander){ const N = lirePreuve(Buffer.from(p.ots, 'base64')); if(hex(N.msg) !== p.h) throw new Error('empreinte différente');
  for(const { N: n, a } of feuilles(N).filter(f => f.a.tag === EN_ATTENTE)){ const u = lecteur(a.data).varbytes(1000).toString('utf8'); if(!CONNUS.test(u)) continue;
    try{ const b = Buffer.from(await (await lire(`${u}/timestamp/${hex(n.msg)}`)).arrayBuffer()); if(b.length > 10000) continue; const L = lecteur(b), S = lireArbre(L, n.msg); if(!L.fini()) continue; n.att = n.att.filter(x => x !== a).concat(S.att); n.ops.push(...S.ops); }catch(e){} }
  for(const f of feuilles(N).filter(f => f.a.tag === BITCOIN)){ const h = lecteur(f.a.data).varint(), B = await bloc(h, lire); if(B && hex(Buffer.from(f.N.msg).reverse()) === B.racine) return { ...p, ots: ecrirePreuve(chemin(N, f)).toString('base64'), bloc: h, quand: B.quand }; }
  return null; }
// un passage : sceller les prévisions du jour (une fois par jour), puis compléter les preuves en attente (5 au plus par passage, une fois toutes les 3 h)
export async function preuvesDuJour(H, date, lire = demander){ const P = H.preuves = H.preuves || {}, j = (H.days || {})[date], r = { scelle: false, confirmees: 0, attente: 0 };
  if(!P[date] && j && Object.keys(j.pv || {}).length >= 5){ const x = textePreuve(date, j, randomBytes(16).toString('hex')), s = await sceller(x, lire); if(s){ P[date] = { x, ...s, at: Date.now() }; r.scelle = true; } }
  const att = Object.entries(P).filter(([, p]) => !p.bloc && Date.now() - (p.essai || p.at) > 3*3600000).slice(0, 5);
  for(const [d, p] of att){ p.essai = Date.now(); try{ const c = await completer(p, lire); if(c){ delete c.essai; P[d] = c; r.confirmees++; } }catch(e){} }
  r.attente = Object.values(P).filter(p => !p.bloc).length; r.total = Object.keys(P).length; return r; }
