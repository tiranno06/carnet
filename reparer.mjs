// 22/12 (demande du propriétaire : tout doit se réparer sans aide) : lancé AVANT le robot.
//  • compte les passages du robot terminés en échec d'affilée → SECOURS (robot.mjs démarre allégé à partir de 4) ;
//  • si un fichier du robot (état ou historique) ne peut plus être ouvert (2 échecs au moins, pour écarter un simple raté de téléchargement),
//    il est remplacé par la dernière sauvegarde hebdomadaire lisible. Un fichier lisible n'est JAMAIS touché.
//  • coffre illisible : la copie de la sauvegarde sert seulement à ce passage (la branche coffre n'est pas modifiée).
// Le journal est public : aucune donnée n'y apparaît.
import { readFileSync, writeFileSync, existsSync, appendFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { cle, dechiffre } from './chiffre.mjs';
export function echecsSuite(runs){ let n = 0; for(const r of runs || []){ if(r.conclusion === 'cancelled' || r.conclusion === 'skipped') continue; if(r.conclusion === 'failure' || r.conclusion === 'timed_out') n++; else break; } return n; }
export async function lisible(k, texte){ try{ JSON.parse(await dechiffre(k, texte)); return true; }catch(e){ return false; } }
// S : sauvegardes de la plus récente à la plus ancienne ; rend la première copie lisible du fichier demandé
export async function copieLisible(k, S, champ){ for(const x of S){ if(x && x[champ] && await lisible(k, x[champ])) return x[champ]; } return null; }
async function principal(){
  const { GH_TOKEN, REPO, MOT_DE_PASSE, GITHUB_ENV } = process.env; let n = 0;
  try{ const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/robot.yml/runs?status=completed&per_page=30`, { headers: { Authorization: 'Bearer ' + GH_TOKEN, Accept: 'application/vnd.github+json' } }); if(r.ok) n = echecsSuite((await r.json()).workflow_runs); }catch(e){}
  if(GITHUB_ENV) appendFileSync(GITHUB_ENV, `SECOURS=${n}\n`); console.log(`échecs d'affilée avant ce passage : ${n}`);
  if(n < 2 || !MOT_DE_PASSE) return;
  const k = await cle(MOT_DE_PASSE, JSON.parse(readFileSync('sel.json', 'utf8'))), casses = [];
  for(const [f, champ] of [['site/data.enc', 'data'], ['site/historique.enc', 'hist'], ['coffre.enc', 'coffre']]) if(existsSync(f) && !(await lisible(k, readFileSync(f, 'utf8')))) casses.push([f, champ]);
  if(!casses.length){ console.log('fichiers du robot : tous lisibles'); return; }
  execFileSync('git', ['fetch', '-q', '--depth=1', 'origin', 'sauvegardes']); execFileSync('git', ['worktree', 'add', '-q', 'sauvegardes_', 'FETCH_HEAD']);
  const S = readdirSync('sauvegardes_').filter(f => /^\d{4}-S\d{2}\.enc$/.test(f)).sort().reverse().map(f => { try{ return JSON.parse(readFileSync('sauvegardes_/' + f, 'utf8')); }catch(e){ return null; } });
  for(const [f, champ] of casses){ const c = await copieLisible(k, S, champ); if(c) writeFileSync(f, c); console.log(`${champ} illisible : ${c ? 'remplacé par la dernière sauvegarde lisible' : 'aucune sauvegarde lisible, rien n\'est changé'}`); }
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal().catch(e => console.log('réparation impossible : ' + String(e.message).slice(0, 80)));
