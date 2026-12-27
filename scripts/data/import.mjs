// Importador de desenvolvimento. Não importar este módulo no app.
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { client, localImage } from './api.mjs';
import { findClub, playerKey, season as baseSeason } from './catalog.mjs';
import { clubFields, loadCommunity, refs, snapshotOrigin, sourceText } from './community.mjs';
import { apiInputs, normalizeName, positionOf, rate } from './model.mjs';
import { DATA, HERE, publish } from './output.mjs';

const LEAGUES = { A: 71, B: 72 };
const natural = n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const validId = n => natural(n) && n > 0;
const validAge = n => Number.isInteger(n) && n >= 14 && n <= 55;
// Arquivo privado do desenvolvedor. Nunca executa seu conteúdo nem usa uma URL
// arbitrária como destino do cabeçalho de autenticação.
async function localKey() {
  if (process.env.API_FOOTBALL_KEY?.trim()) return process.env.API_FOOTBALL_KEY.trim();
  let raw;
  try { raw = await readFile(new URL('../../apikey.txt', import.meta.url), 'utf8'); }
  catch { throw Error('Defina API_FOOTBALL_KEY ou forneça apikey.txt na raiz do projeto.'); }
  const values = raw.replace(/^\uFEFF/, '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    .filter(s => !/^(?:api[ _-]?key|api|key|chave(?: api)?|host|url)\s*[:=]?$/i.test(s))
    .map(s => s.replace(/^(?:api[ _-]?key|api|key|chave(?: api)?|host|url)\s*[:=]\s*/i, '').trim())
    .slice(0, 2); // O primeiro par pertence ao futebol. Ignore as seções de outros serviços.
  const hosts = values.filter(s => /^(?:https:\/\/)?v3\.football\.api-sports\.io\/?$/i.test(s));
  const keys = values.filter(s => /^[A-Za-z0-9_-]{24,128}$/.test(s) && !/^sb_/i.test(s));
  if (hosts.length !== 1 || keys.length !== 1 || values.length !== 2) throw Error('Confira o formato de apikey.txt: a chave e o host oficial v3.football.api-sports.io, cada um em sua linha. Nenhuma credencial foi enviada.');
  return keys[0];
}
async function opts() {
  const { values: v } = parseArgs({ options: { season: { type: 'string' }, 'max-requests': { type: 'string', default: '90' }, 'download-images': { type: 'boolean' }, 'confirm-image-rights': { type: 'boolean' }, activate: { type: 'boolean' }, 'confirm-data-rights': { type: 'boolean' } } });
  const season = Number(v.season ?? process.env.API_FOOTBALL_SEASON), budget = Number(v['max-requests']);
  if (!Number.isInteger(season) || season < 2006 || season > new Date().getUTCFullYear() + 1) throw Error('Informe --season AAAA (ou API_FOOTBALL_SEASON); apenas o formato com 20+20 clubes é suportado.');
  if (!Number.isInteger(budget) || budget < 1 || budget > 5000) throw Error('--max-requests deve estar entre 1 e 5000');
  if (v['download-images'] && !v['confirm-image-rights']) throw Error('Baixar imagens requer --confirm-image-rights e autorização dos titulares.');
  if (v.activate && !v['confirm-data-rights']) throw Error('Ativar em public/data requer --confirm-data-rights.');
  const key = await localKey();
  return { season, budget, key, images: !!v['download-images'], out: v.activate ? DATA : join(HERE, 'dev', String(season), 'data') + sep };
}
function rank(record) { return [Number(record.stats.games?.minutes) || 0, Number(record.stats.games?.appearences ?? record.stats.games?.appearances) || 0]; }
function better(a,b) { const [m,n] = rank(a), [x,y] = rank(b); return m !== x ? m > x : n !== y ? n > y : a.club.id < b.club.id; }

function fixtureSummary(rows, division, members, season) {
  const seen = new Set(), pairs = new Set(), schedule = new Set(); let home = 0, away = 0;
  const played = Object.fromEntries([...members].map(id => [id, 0]));
  const scheduled = { ...played };
  for (const f of rows) {
    if (f.league?.id !== LEAGUES[division] || f.league.season !== season || /play.?off|final|knockout/i.test(f.league.round ?? '')) continue;
    const h = f.teams?.home?.id, a = f.teams?.away?.id, key = `${h}/${a}`;
    if (!members.has(h) || !members.has(a) || h === a) continue;
    if (!schedule.has(key)) { schedule.add(key); scheduled[h]++; scheduled[a]++; }
    if (!['FT','AET','PEN','AWD'].includes(f.fixture?.status?.short) || seen.has(f.fixture.id) || pairs.has(key) || !natural(f.goals?.home) || !natural(f.goals?.away)) continue;
    seen.add(f.fixture.id); pairs.add(key); home += f.goals.home; away += f.goals.away; played[h]++; played[a]++;
  }
  // Calendário truncado não fornece denominador confiável para regularidade.
  const teamGames = Object.fromEntries([...members].map(id => [id, scheduled[id] === 38 ? played[id] : null]));
  return { matches: pairs.size, home, away, teamGames };
}
async function run() {
  const opt = await opts(), { season } = opt, pages = client(opt.key, opt.budget);
  const { data, goals: historic } = await loadCommunity();
  const origin = snapshotOrigin('api-import');
  const report = { season, refs: { ...refs, api: 'https://www.api-football.com/documentation-v3', terms: 'https://www.api-football.com/terms' }, model: origin.ratingModel, note: 'Elenco de participantes da temporada (não contratos no fim do ano). Transferido: maior minutagem, depois aparições, depois ID do clube. Não importamos o elenco atual para temporadas antigas.', imageRightsConfirmed: opt.images, sources: [], goals: {}, clubs: {} };
  const league = { season, origin, label: `Brasileirão ${season} · Séries A e B (API-Football)`, source: 'API-Football v3 · edição e estatísticas; AppFoot · notas e eventuais reservas; Brasfoot-Next/database 2027.15 · complemento em correspondências', homeGoals: 0, awayGoals: 0, clubs: [] };
  const teams = [], divisionMembers = { A: new Set(), B: new Set() }, clubIds = new Set(), apiTeams = new Set(), winners = new Map();
  async function* fetchRows(endpoint, params, pageable = false) {
    for await (const page of pages(endpoint, params, pageable)) {
      report.sources.push({ query: page.query, fetchedAt: page.fetchedAt, records: page.body.results });
      for (const row of page.body.response) yield { row, query: page.query, fetchedAt: page.fetchedAt };
    }
  }
  async function image(raw, kind, id, gaps) {
    if (!opt.images) return null;
    if (!raw) { gaps.push({ id, kind, reason: 'sem imagem no provedor' }); return null; }
    try { return await localImage(opt.out, raw, kind, id); }
    catch (e) { if (e.code && /ENOSPC|EACCES|EROFS/.test(e.code)) throw e; gaps.push({ id, kind, reason: 'imagem indisponível ou recusada; fallback local' }); return null; }
  }
  for (const [division, leagueId] of Object.entries(LEAGUES)) {
    for await (const { row: { team, venue } } of fetchRows('teams', { league: leagueId, season })) {
      if (!validId(team?.id) || typeof team.name !== 'string' || !team.name.trim() || (team.country && normalizeName(team.country) !== 'brazil')) throw Error(`Clube inválido na Série ${division}`);
      const catalog = findClub(team.name), id = catalog?.id ?? `api-${team.id}`;
      if (apiTeams.has(team.id) || clubIds.has(id)) throw Error(`Clube duplicado ou alias ambíguo: ${team.name}`);
      apiTeams.add(team.id); clubIds.add(id); divisionMembers[division].add(team.id);
      const short = normalizeName(team.code ?? team.name).replace(/[^a-z0-9]/g,'').slice(0,3).toUpperCase().padEnd(3,'X');
      const name = catalog?.name ?? team.name;
      const club = { id, name, ...clubFields(name, data.get(id), team, venue), short: catalog?.short ?? short, color: catalog?.color ?? '#455469', crest: null, division, players: [] };
      teams.push({ club, team, leagueId }); league.clubs.push(club);
      report.clubs[id] = { apiTeam: team.id, apiName: team.name, communityClub: catalog?.id ?? null, players: {}, gaps: [] };
    }
    if (divisionMembers[division].size !== 20) throw Error(`Esperados 20 clubes da Série ${division}; recebidos ${divisionMembers[division].size}`);
    const fixtures = [];
    for await (const { row } of fetchRows('fixtures', { league: leagueId, season })) fixtures.push(row);
    report.goals[division] = fixtureSummary(fixtures, division, divisionMembers[division], season);
  }
  // Mesma estratégia para a B e para a A, mesmo que o clube tenha mudado de divisão desde então.
  for (const { club, team, leagueId } of teams) {
    const detail = report.clubs[club.id], seen = new Set();
    club.crest = await image(team.logo, 'teams', team.id, detail.gaps);
    for await (const { row, query, fetchedAt } of fetchRows('players', { team: team.id, league: leagueId, season }, true)) {
      const p = row.player;
      if (!validId(p?.id) || !p.name?.trim()) { detail.gaps.push({ query, reason: 'registro sem ID/nome' }); continue; }
      if (seen.has(p.id)) throw Error(`Jogador duplicado entre páginas: ${team.id}/${p.id}. Atualize o cache da temporada.`);
      seen.add(p.id);
      const stats = row.statistics?.filter(s => s.team?.id === team.id && s.league?.id === leagueId && s.league.season === season) ?? [];
      if (stats.length !== 1) { detail.gaps.push({ apiId: p.id, reason: 'estatística do clube/liga/ano ausente ou ambígua' }); continue; }
      const role = positionOf(stats[0].games?.position);
      if (!role) { detail.gaps.push({ apiId: p.id, reason: 'posição sem correspondência' }); continue; }
      const record = { club, p, stats: stats[0], role, query, fetchedAt }, old = winners.get(p.id);
      if (old) {
        const lost = better(record,old) ? old : record;
        report.clubs[lost.club.id].gaps.push({ apiId: p.id, reason: 'transferência: outro clube tem precedência pela regra de minutagem' });
        if (lost === record) continue;
      }
      winners.set(p.id, record);
    }
    if (!seen.size) detail.gaps.push({ reason: 'API retornou elenco vazio para a temporada' });
  }
  const records = [...winners.values()].sort((a,b) => a.p.id-b.p.id);
  for (const division of ['A','B']) if (!records.some(r => r.club.division === division)) throw Error(`Sem elencos identificáveis na Série ${division}; snapshot preservado`);
  // Só agrega o patch quando a correspondência clube + posição + nome é 1:1 nas duas fontes.
  const uses = new Map();
  for (const record of records) {
    const { club, p, role } = record, key = n => playerKey(club.id, role, n);
    const keys = new Set([p.name, [p.firstname, p.lastname].filter(Boolean).join(' ')].filter(Boolean).map(key));
    record.matches = (data.get(club.id)?.entries ?? []).filter(e => e.player.position === role && keys.has(key(e.player.name)));
    for (const e of record.matches) uses.set(e, (uses.get(e) ?? 0) + 1);
  }
  for (const { club, p, stats, role: position, query, fetchedAt, matches } of records) {
    const detail = report.clubs[club.id], id = `api:${p.id}`;
    const matched = matches.length === 1 && uses.get(matches[0]) === 1 ? matches[0] : null;
    const birth = /^(\d{4})-\d{2}-\d{2}$/.exec(p.birth?.date ?? '');
    let age = birth ? season - Number(birth[1]) : null, ageFrom = 'ano de nascimento (31/12 da temporada)';
    if (!validAge(age)) {
      if (validAge(p.age)) { age = p.age; ageFrom = 'idade informada pela API; data de referência não garantida'; }
      else if (matched?.ageKnown) { age = matched.player.age; ageFrom = 'idade do patch, não confirmada na temporada'; }
      else { age = 25; ageFrom = 'estimativa AppFoot'; }
    }
    const metrics = apiInputs(stats, position), teamGames = report.goals[club.division].teamGames[club.externalIds.apiFootball];
    const gaps = Object.entries(metrics).filter(([,v]) => v === null).map(([k]) => k);
    const match = matched ? 'clube/posição/nome ou alias' : matches.length ? 'ambíguo; não combinado' : 'sem correspondência';
    detail.players[id] = { query, apiId: p.id, matchedRow: matched?.row ?? null, match, ageFrom, metrics, teamGames, missingStats: gaps };
    const photo = await image(p.photo, 'players', p.id, detail.gaps);
    const patchPlayer = matched?.player.sourceDetails.patch ?? null, traits = matched?.player.traits;
    const apiNationality = sourceText(p.nationality), apiSide = sourceText(p.side);
    const nationality = apiNationality ?? matched?.player.nationality ?? null, side = apiSide ?? matched?.player.side ?? null;
    club.players.push({ id, name: p.name, normalizedName: normalizeName(p.name), position, age, nationality, side,
      birthCity: sourceText(p.birth?.place), externalIds: { apiFootball: p.id, brasfoot: matched?.player.externalIds.brasfoot ?? null,
        brasfootRow: matched?.player.externalIds.brasfootRow ?? null },
      sourceDetails: { kind: 'api', ageFrom, match, patch: patchPlayer,
        nationalityFrom: apiNationality ? 'API' : nationality ? 'squad.csv' : null, sideFrom: apiSide ? 'API' : side ? 'squad.csv' : null,
        api: { query, fetchedAt, position: stats.games.position, metrics, teamGames } },
      ...rate({ division: club.division, level: club.level, reputation: club.reputation, age: ageFrom === 'estimativa AppFoot' ? null : age,
        position, seed: id, inputs: metrics, teamGames, patchPlayer, traits }),
      source: 'API-Football' + (matched ? ' + Brasfoot-Next/database 2027.15' : '') + (ageFrom === 'estimativa AppFoot' ? ' · idade estimada' : ''),
      ...(traits ? { traits } : {}), ...(photo ? { photo } : {}) });
  }
  const complete = ['A','B'].filter(d => report.goals[d].matches === 380);
  if (complete.length) {
    const avg = k => +(complete.reduce((n,d) => n + report.goals[d][k],0) / (380 * complete.length)).toFixed(4);
    league.homeGoals = avg('home'); league.awayGoals = avg('away'); report.goals.used = `API-Football ${season}, ${complete.join('+')}`;
  } else {
    league.homeGoals = historic.homeGoals; league.awayGoals = historic.awayGoals;
    report.goals.used = `Referência openfootball ${baseSeason} (${historic.included.join('+')}); sem divisão completa na API.`;
  }
  league.source += `; médias: ${report.goals.used}`;
  league.clubs.sort((a,b) => a.division.localeCompare(b.division) || a.id.localeCompare(b.id, 'en'));
  league.importedAt = new Date().toISOString(); // Execução real, mesmo se as páginas vieram do cache.
  await publish(opt.out, league, report);
}
try { await run(); } catch (e) { console.error(`Importação interrompida: ${e.message}`); process.exitCode = 1; }
