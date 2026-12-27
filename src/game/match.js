import { activePlayer, arrange, available, clamp, integer, prepareXI, random, roleFit, slots, strength } from './squad.js';
import { rateAppearance, ratingTenths } from './ratings.js';

// role: vaga em que atuou; from: minuto de entrada (0 = titular). Saves antigos não têm os dois.
function entry(id, role, from = 0) {
  return { id, minutes: 0, goals: 0, shots: 0, saves: 0, yellows: 0, reds: 0, ban: 0, role, from };
}
function event(m, type, text, team = null, player = null, details) {
  m.events.push({ minute: m.minute, text, type, team, player, ...details });
}
function makeSide(c, team) {
  if (team.id !== c.clubId) prepareXI(c, team, false); // startMatch já validou o XI do técnico.
  const teamStrength = lineupPower(team);
  team.teamStrength = teamStrength;
  return { id: team.id, teamStrength, startingTactics: { ...team.tactics }, tacticalChanges: [], startingXI: [...team.lineup], lineup: [...team.lineup],
    startingFormation: team.formation, formation: team.formation, used: [...team.lineup], subs: 0, sentOff: [],
    openingInjuries: team.players.filter(p => p.injury).map(p => p.id),
    openingBans: team.players.filter(p => p.suspension).map(p => p.id),
    stats: team.lineup.map((id, i) => entry(id, slots(team.formation)[i])) };
}
// Variação da posse de um jogo para outro (estilo do dia). É só a estatística exibida: não muda quem ataca nem
// consome o gerador da partida. Distribuição triangular entre −possSwing e +possSwing.
function possessionStyle(c, home, away) {
  let h = c.seed >>> 0;
  for (const ch of `${home.id}|${away.id}`) h = (Math.imul(h ^ ch.charCodeAt(0), 16777619)) >>> 0;
  const a = (h >>> 3) % 1000, b = (h >>> 17) % 1000;
  return ((a + b) / 999 - 1) * ENGINE.possSwing;
}
export function kickoff(c, teams) {
  const [home, away] = teams;
  const m = { home: home.id, away: away.id, division: home.division, round: c.round, season: c.season, minute: 0,
    score: [0, 0], shots: [0, 0], corners: [0, 0], possession: [50, 50], homeControl: 0, events: [], paused: false,
    style: possessionStyle(c, home, away), sides: teams.map(t => makeSide(c, t)) };
  event(m, 'start', `Começa ${home.short} × ${away.short}.`);
  return m;
}
// Índices transitórios reconstruíveis até após carregar um save pausado.
export function context(m, teams) {
  return teams.map((team, i) => ({ team, side: m.sides[i], roles: slots(team.formation),
    players: new Map(team.players.map(p => [p.id, p])),
    stats: new Map(m.sides[i].stats.map(s => [s.id, s])) }));
}
export function substitute(m, ctx, outId, inId) {
  const { team, side, players, stats, roles } = ctx;
  const ix = side.lineup.indexOf(outId), incoming = players.get(inId);
  if (ix < 0 || !incoming) throw new Error('Escolha um titular e um reserva deste clube.');
  if (side.sentOff.includes(outId)) throw new Error('Um expulso não pode ser substituído.');
  if (side.used.includes(inId)) throw new Error('Quem já participou da partida não pode entrar novamente.');
  if (!available(incoming)) throw new Error('O reserva está lesionado ou suspenso.');
  if (side.subs >= 5) throw new Error('As cinco substituições já foram usadas.');
  side.subs++;
  side.lineup[ix] = inId;
  team.lineup[ix] = inId;
  side.used.push(inId);
  const s = entry(inId, roles[ix], m.minute);
  side.stats.push(s);
  stats.set(inId, s);
  event(m, 'sub', `${team.short}: sai ${players.get(outId).name}, entra ${incoming.name}.`, team.id, inId);
  m.events[m.events.length - 1].out = outId;
}
function aiChanges(m, ctx, i) {
  const { side, team, players, roles } = ctx;
  const diff = m.score[i] - m.score[1 - i];
  if (m.minute === 1 || m.minute === 56 || m.minute === 76) {
    const mode = m.minute > 45 && diff !== 0 ? -Math.sign(diff) : (i === 0 && team.form >= 1 ? 1 : 0);
    team.tactics.stance = mode;
    team.tactics.tempo = mode;
    team.tactics.marking = diff < 0 ? 1 : team.reds > team.wins + 1 ? -1 : 0;
  }
  if (side.subs >= 5) return;
  // Quem está empatando costuma guardar a última troca: média perto das 4,8 por time do Brasileirão.
  const scheduled = [56, 65, 73, 80].includes(m.minute) || (m.minute === 85 && diff !== 0);
  let ix = -1, priority = -Infinity;
  for (let j = 0; j < 11; j++) {
    const p = players.get(side.lineup[j]);
    if (side.sentOff.includes(p.id) || (!p.injury && (!scheduled || roles[j] === 'GK'))) continue;
    const need = (p.injury ? 200 : 0) + (100 - p.fitness) + (p.position !== roles[j] ? 8 : 0);
    if (need > priority) { priority = need; ix = j; }
  }
  if (ix < 0) return;
  let best = null;
  for (const p of team.players) {
    if (!available(p) || side.used.includes(p.id)) continue;
    if (!best || strength(p, roles[ix]) > strength(best, roles[ix])) best = p;
  }
  if (best && (players.get(side.lineup[ix]).injury || strength(best, roles[ix]) >= .87 * strength(players.get(side.lineup[ix]), roles[ix]))) {
    substitute(m, ctx, side.lineup[ix], best.id);
  }
}
const spiritOf = team => 1 + ((team.morale ?? 50) - 50) * ENGINE.moraleK + (team.form ?? 0) * ENGINE.formK;
const edgeOf = (mine, theirs) => ENGINE.edge[mine]?.[theirs] ?? 1;
const tiltOf = (home, away) => ENGINE.tilt[home]?.[away] ?? -(ENGINE.tilt[away]?.[home] ?? 0);
function sectorPower(sums, t, units, formation) {
  // Setores sobrepostos: as três formações trocam cobertura por criação ou finalização.
  const { stance = 0, marking = 0, tempo = 0 } = t, F = ENGINE.form[formation] ?? ENGINE.form['4-4-2'];
  const base = {
    defense: (.32 * (sums.GK || sums.DF / 12) + .52 * sums.DF / 4 + .16 * sums.MF / 4) * F.defense,
    midfield: (.72 * sums.MF / 4 + .18 * sums.DF / 4 + .10 * sums.FW / 2) * F.midfield,
    attack: (.48 * sums.FW / 2 + .40 * sums.MF / 4 + .12 * sums.DF / 4) * F.attack,
  };
  // A tática multiplica por fora: o confronto usa `base` (com retornos decrescentes) e `tact` (sem eles).
  const tact = {
    defense: 1 - ENGINE.stanceDef * stance + ENGINE.markDef * marking - ENGINE.tempoDef * tempo,
    midfield: 1 + ENGINE.markMid * marking + ENGINE.tempoMid * tempo,
    attack: 1 + ENGINE.stanceAtk * stance,
  };
  units.base = base; units.tact = tact;
  units.defense = base.defense * tact.defense;
  units.midfield = base.midfield * tact.midfield;
  units.attack = base.attack * tact.attack;
  return units;
}
// Prévia sem avançar minutos, alterar o preparo nem criar atletas no snapshot inicial.
export function lineupPower(team, side) {
  const formation = team.formation ?? '4-4-2', roles = slots(formation);
  const ids = team.lineup ?? arrange(team.players.filter(available), formation);
  const sums = { GK: 0, DF: 0, MF: 0, FW: 0 }, spirit = spiritOf(team);
  ids.forEach((id, i) => {
    const p = team.players.find(player => player.id === id);
    if (p && activePlayer(p, side)) sums[roles[i]] += strength(p, roles[i]) * spirit;
  });
  return sectorsOf(sectorPower(sums, team.tactics ?? { stance: 0, marking: 0 }, {}, formation)); // só os três setores: o checkpoint exige números
}
// Alterações efetivamente usadas pelo motor; comandos desfeitos ainda na pausa não contam.
function recordSetup(minute, team, side) {
  const changes = side.tacticalChanges ??= []; // live legado: o início pode ser desconhecido
  const prev = changes[changes.length - 1];
  const xi = prev?.lineup ?? side.startingXI, tactics = prev?.tactics ?? side.startingTactics;
  if ((prev?.formation ?? side.startingFormation) === team.formation && tactics &&
      tactics.stance === team.tactics.stance && tactics.marking === team.tactics.marking &&
      tactics.tempo === team.tactics.tempo && side.lineup.every((id, i) => id === xi[i])) return;
  changes.push({ minute, formation: team.formation, lineup: [...side.lineup], tactics: { ...team.tactics } });
}
const sectorsOf = ({ attack, midfield, defense }) => ({ attack, midfield, defense });
function advanceTeam(ctx) {
  const { team, side, players, stats, roles } = ctx;
  const t = team.tactics, active = [], sums = { GK: 0, DF: 0, MF: 0, FW: 0 };
  const spirit = spiritOf(team);
  for (let i = 0; i < 11; i++) {
    const p = players.get(side.lineup[i]);
    if (!activePlayer(p, side)) continue;
    const s = stats.get(p.id), role = roles[i];
    s.role = role;
    const power = strength(p, role) * spirit;
    sums[role] += power;
    active.push({ p, s, role, power });
    if (!s.minutes) p.appearances++;
    s.minutes++;
    p.minutes++;
    const load = (role === 'GK' ? .105 : .335) * (ENGINE.tiredLoad + (1 - ENGINE.tiredLoad) * p.fitness / 100) * (1 + ENGINE.tempoFat * t.tempo + ENGINE.markFat * t.marking + ENGINE.stanceFat * t.stance)
      * (!p.traits ? 1 : has(p, 'stamina') ? 1 - ENGINE.trait.stamina : 1 + ENGINE.trait.staminaRest);
    p.fitness = clamp(p.fitness - load * (p.age > 31 ? 1.09 : 1), 0, 100);
  }
  const keeper = active.find(a => a.role === 'GK');
  return sectorPower(sums, t, { active, keeper }, team.formation);
}
function weighted(c, list, weight, draw = random(c)) {
  let total = 0;
  const weights = list.map(v => { const w = weight(v); total += w; return w; });
  let target = draw * total;
  for (let i = 0; i < list.length; i++) if ((target -= weights[i]) < 0) return list[i];
  return list[list.length - 1];
}
const shotWeight = { GK: .014, DF: .4, MF: 1.3, FW: 3.3 };
const passWeight = { GK: .06, DF: 1, MF: 3, FW: 2 };
// Peso por vaga para cabecear (no escanteio os zagueiros sobem), cobrar falta, cobrar escanteio e marcar contra.
const headWeight = { corner: { GK: .01, DF: 1.6, MF: .8, FW: 2.8 }, open: { GK: .002, DF: .45, MF: .9, FW: 3.2 } };
const freeKickWeight = { GK: .01, DF: .5, MF: 2, FW: 1.5 };
const cornerPassWeight = { GK: 0, DF: .3, MF: 3, FW: 1 };
const ownWeight = { GK: .4, DF: 3, MF: 1, FW: .25 };
// Todas as 14 características têm efeito (ENGINE.trait). Saves antigos e atletas da base podem não ter o campo.
const has = (p, trait) => !!p.traits?.includes(trait);
// Efeito de time (desarme, marcação e drible): cresce com o número de jogadores em campo com a característica, com
// retorno decrescente (teto `cap`) e centrado em `ref`, a quantidade média nos elencos (acima ajuda, abaixo atrapalha).
// Time sem o campo `traits` (save antigo) fica na média.
function teamEdge(active, trait) {
  const { cap, ref } = ENGINE.trait[trait], share = n => n / (n + ENGINE.trait.teamHalf);
  const n = active.some(a => a.p.traits) ? active.filter(a => has(a.p, trait)).length : ref;
  return cap * (share(n) - share(ref));
}
// Constantes do confronto. Toda qualidade (encaixe, preparo, moral) entra pela força efetiva `power`.
// Exportado só para a calibração poder variar os números sem editar o arquivo.
export const ENGINE = {
  gamma: 2.57, kneeAt: .054, kneeRate: 0, ratioMin: .3, ratioMax: 3.2, // curva da diferença ataque × defesa; além de kneeAt (log) o efeito cresce só kneeRate vezes (retornos decrescentes)
  homeChance: .275, awayChance: .238, // lances por minuto de posse, antes de ratio e ritmo
  shooterRef: 70, shooterPow: 1.8, // quem chuta: shotWeight × (power / ref) ^ pow
  finishSlope: .0116, finishMin: .15, finishMax: 2.4, // qualidade do chute: exp(slope × (chutador − goleiro))
  homeGoalK: .913, awayGoalK: .962, // ajuste fino da média de gols (c.homeGoals / c.awayGoals) depois da curva
  tacticGamma: 1.35, shareGamma: 1, // quanto a tática pesa no confronto (fora dos retornos decrescentes)
  // Tática: efeitos por passo (−1, 0, +1) de postura, marcação e ritmo.
  stanceAtk: .15, stanceDef: .075, stanceVol: .03, stanceFat: .06, counter: .08, // postura
  markDef: .122, markMid: .058, markFat: .20, markCards: .45, // marcação
  tempoVol: .065, tempoGamma: .25, tempoMid: .07, tempoDef: .12, tempoFat: .25, // ritmo
  // Formações: `form` ajusta os setores; `edge[minha][deles]` multiplica os lances do meu ataque; `tilt[mandante][visitante]`
  // soma à posse do mandante (o par inverso é derivado). Ciclo: 3-5-2 domina o meio do 4-4-2, o 4-3-3 abre as pontas do
  // 3-5-2 e o 4-4-2 compacto pune o 4-3-3, que cria mais mas se expõe. Nenhuma formação é a melhor contra todas.
  form: { '4-4-2': { attack: 1, midfield: 1, defense: 1 }, '4-3-3': { attack: 1, midfield: 1, defense: 1 }, '3-5-2': { attack: 1, midfield: 1, defense: 1 } },
  edge: { '4-4-2': { '4-4-2': 1, '4-3-3': 1.32, '3-5-2': 1 }, '4-3-3': { '4-4-2': 1.03, '4-3-3': 1, '3-5-2': 1.10 }, '3-5-2': { '4-4-2': 1, '4-3-3': .95, '3-5-2': 1 } },
  tilt: { '3-5-2': { '4-4-2': .02 } },
  tiredLoad: .35, // fração do desgaste por minuto que continua com o preparo em zero (1 = desgaste igual para todos)
  moraleK: .0015, formK: .009, // moral (0 a 100) e forma (−3 a 3) como fração da força
  // Ritmo do jogo: multiplica os lances até aquele minuto. No Brasileirão sai mais gol no fim que no começo.
  clock: [[15, .82], [45, .90], [75, 1.01], [90, 1.58]],
  possSwing: .25, possStretch: 1.6, // posse exibida: variação do jogo e peso do domínio de meio-campo
  // Cartões: chance por minuto e peso por vaga (proporção real de amarelos por posição).
  cardRate: .028, cardRole: { GK: .42, DF: .85, MF: 1, FW: .82 }, cardAgain: .2, straightRed: .012,
  noKeeper: 10, // força do goleiro quando não há nenhum em campo
  saveBase: .275, saveSlope: .0032, saveMin: .14, saveMax: .44, // defesa quando o chute não vira gol (no alvo)
  // Origem do lance (fatia das finalizações; o resto é bola rolando). foulMark: quanto cada passo de marcação do
  // adversário muda as faltas diretas e os pênaltis contra ele.
  penaltyShare: .0122, freeKickShare: .04, cornerShare: .15, foulMark: .2,
  assisted: { open: .78, corner: .85 }, // fatia dos lances com passe (parâmetro de jogo, não estatística da liga)
  headCorner: .7, headOpen: .11, // chance de o lance sair de cabeça
  headGoalK: .8, // cabeçada converte menos que o pé
  skillFoot: .009, skillHead: .015, headPow: 2.5, // o craque do próprio time converte (e sobe) mais que os colegas
  freeKickBase: .045, freeKickSlope: .045, freeKickPow: 4,
  penaltyFinishing: 8, // pontos de força que a finalização vale na escolha do cobrador
  penSave: .17, penSaveSlope: .006, penMiss: .055, penPost: .35, // penMiss: fora ou trave; penPost: fatia na trave
  block: { open: .41, corner: .36, head: .2, freeKick: .4 }, post: .03, // fatias das finalizações que não foram gol nem defesa
  cornerAfter: { save: .45, block: .55, post: .1, shot: .06 }, // escanteio cedido depois do lance (só estatística)
  ownGoal: .0022, // chance de o lance virar gol contra (não conta como finalização)
  // Efeito das características, só na situação de cada uma.
  trait: {
    finishing: .024, // + chance de gol com o pé e na falta direta
    heading: .024, headingPick: 1.25, // + chance de gol de cabeça e de ser o escolhido
    crossing: .06, // + chance de o passe dele virar cabeçada
    assistPick: 1.28, // passe, armação (bola rolando) ou cruzamento (rolando e escanteio): escolhido como passador
    penaltySave: .045, // + chance de defender pênalti
    reflexes: .1, // fração dos gols (sem pênalti) que o goleiro transforma em defesa
    teamHalf: 2, // efeitos de time: com esta quantidade de jogadores chega-se à metade do teto
    tackling: { cap: .065, ref: 2.5 }, // − fração dos lances do adversário
    marking: { cap: .026, ref: 2 }, // − chance de gol do adversário (bola rolando e escanteio)
    dribbling: { cap: .55, ref: 2 }, // + fração de pênaltis e faltas diretas a favor
    pacePick: { DF: 1.8, MF: 1.3, FW: 1.2 }, // velocidade: escolhido para finalizar com o pé, bola rolando
    positionPick: 1.2, // posicionamento de jogador de linha: escolhido para finalizar (pé ou cabeça)
    positioning: .26, // posicionamento do goleiro: fração dos gols de cabeça que vira defesa
    rushingOut: .09, // saída do gol: fração dos gols com o pé (bola rolando e escanteio) que vira defesa
    stamina: .12, // fração a menos de preparo gasto por minuto
    staminaRest: .025, // quem não tem gasta isto a mais, para o desgaste médio dos elencos não mudar
  },
};
// Retornos decrescentes: depois de kneeAt (em log), cada ponto a mais de diferença vale só kneeRate. Uma equipe muito
// cansada ou desfalcada continua perdendo, mas não vira uma goleada garantida.
function eased(x) {
  const a = Math.abs(x);
  return Math.sign(x) * (a <= ENGINE.kneeAt ? a : ENGINE.kneeAt + (a - ENGINE.kneeAt) * ENGINE.kneeRate);
}
// Cobrador de pênalti: o melhor finalizador em campo (finalização vale alguns pontos de força); goleiro não bate.
function penaltyTaker(active) {
  const field = active.filter(a => a.role !== 'GK' && a.p.position !== 'GK');
  const score = a => a.power + (has(a.p, 'finishing') ? ENGINE.penaltyFinishing : 0);
  return (field.length ? field : active).reduce((best, a) => score(a) > score(best) ? a : best);
}
// Quem passa, quem finaliza e se é de cabeça. Pênalti e falta direta não têm passe.
function pickPlay(c, kind, active, { rPass, rPasser, rHead, rShooter }) {
  const power = (a, pow) => Math.pow(a.power / ENGINE.shooterRef, pow), trait = ENGINE.trait;
  if (kind === 'penalty') return { shooter: penaltyTaker(active), passer: null, header: false };
  if (kind === 'freeKick') return { shooter: weighted(c, active, a => freeKickWeight[a.role] * power(a, ENGINE.freeKickPow), rShooter), passer: null, header: false };
  const corner = kind === 'corner';
  const playmaker = p => has(p, 'crossing') || (!corner && (has(p, 'passing') || has(p, 'playmaking')));
  const passer = rPass < ENGINE.assisted[kind] && active.length > 1
    ? weighted(c, active, a => (corner ? cornerPassWeight : passWeight)[a.role] * power(a, 2) * (playmaker(a.p) ? trait.assistPick : 1), rPasser) : null;
  const header = rHead < (corner ? ENGINE.headCorner : ENGINE.headOpen) + (passer && has(passer.p, 'crossing') ? trait.crossing : 0);
  const options = passer ? active.filter(a => a !== passer) : active;
  const placed = a => a.role !== 'GK' && has(a.p, 'positioning') ? trait.positionPick : 1;
  const paced = a => !corner && has(a.p, 'pace') ? trait.pacePick[a.role] ?? 1 : 1;
  const shooter = weighted(c, options, header
    ? a => headWeight[kind][a.role] * power(a, ENGINE.headPow) * (has(a.p, 'heading') ? trait.headingPick : 1) * placed(a)
    : a => shotWeight[a.role] * power(a, ENGINE.shooterPow) * paced(a) * placed(a), rShooter);
  return { shooter, passer, header };
}
// Texto do lance. No gol, o placar é acrescentado por quem chama.
function narrate(result, kind, header, name, short, keeper) {
  const penalty = kind === 'penalty', freeKick = kind === 'freeKick', after = kind === 'corner' ? ' após escanteio' : '';
  const who = `${name} (${short})`;
  if (result === 'goal') {
    return `Gol ${penalty ? 'de pênalti ' : freeKick ? 'de falta ' : header ? 'de cabeça ' : ''}de ${who}${after}!`;
  }
  if (result === 'save') {
    if (penalty) return `${keeper} defende o pênalti de ${who}!`;
    return `${name} ${freeKick ? 'cobra falta' : header ? 'cabeceia' : 'finaliza'}${after} e ${keeper} defende.`;
  }
  if (result === 'block') {
    if (freeKick) return `A falta cobrada por ${who} para na barreira.`;
    return header ? `Cabeçada de ${who}${after} bloqueada.` : `Chute de ${who}${after} bloqueado.`;
  }
  if (result === 'post') {
    if (penalty) return `Na trave! ${who} desperdiça o pênalti.`;
    if (freeKick) return `Na trave! ${who} quase marca de falta.`;
    return header ? `Na trave! Cabeçada de ${who}${after}.` : `Na trave! ${who} quase marca${after}.`;
  }
  if (penalty) return `${who} cobra o pênalti para fora!`;
  return `${who} ${freeKick ? 'cobra falta' : header ? 'cabeceia' : 'finaliza'} para fora${after}.`;
}
function attempt(c, m, ctx, units, i) {
  const attack = units[i], defense = units[1 - i], { team } = ctx[i];
  if (!attack.active.length) return;
  const mine = { stance: 0, tempo: 0, ...team.tactics }, theirs = { stance: 0, tempo: 0, ...ctx[1 - i].team.tactics }, tempo = mine.tempo + theirs.tempo;
  // Ritmo cadenciado aproxima os times (menos lances, menos decisivos); acelerado afasta.
  const gamma = ENGINE.gamma * (1 + ENGINE.tempoGamma * tempo);
  const lr = Math.log((attack.base.attack + 10) / (defense.base.defense + 10));
  const ratio = clamp(Math.exp(gamma * eased(lr) + ENGINE.tacticGamma * Math.log(attack.tact.attack / defense.tact.defense)), ENGINE.ratioMin, ENGINE.ratioMax);
  // Jogo aberto (posturas ofensivas) e ritmo acelerado dão mais lances aos dois; quem defende com campo aberto contra-ataca.
  const pace = 1 + ENGINE.tempoVol * tempo + ENGINE.stanceVol * (mine.stance + theirs.stance);
  const counter = 1 + ENGINE.counter * Math.max(0, -mine.stance) * Math.max(0, theirs.stance);
  const clock = ENGINE.clock.find(([until]) => m.minute <= until)?.[1] ?? 1;
  const chance = (i === 0 ? ENGINE.homeChance : ENGINE.awayChance) * clock * ratio * pace * counter * edgeOf(team.formation, ctx[1 - i].team.formation)
    * (1 - teamEdge(defense.active, 'tackling'));
  if (random(c) >= chance) return;
  // Todo lance consome os mesmos sorteios: ligar uma característica não desloca o gerador (comparação pareada).
  const [rOrigin, rOwn, rPass, rPasser, rHead, rShooter, rGoal, rOutcome, rReflex, rCorner] = Array.from({ length: 10 }, () => random(c));
  const foul = (1 + ENGINE.foulMark * (theirs.marking || 0)) * (1 + teamEdge(attack.active, 'dribbling'));
  const penalties = ENGINE.penaltyShare * foul, freeKicks = penalties + ENGINE.freeKickShare * foul;
  const kind = rOrigin < penalties ? 'penalty' : rOrigin < freeKicks ? 'freeKick' : rOrigin < freeKicks + ENGINE.cornerShare ? 'corner' : 'open';
  const corners = m.corners ??= [0, 0]; // partida pausada de um save antigo
  if (kind === 'corner') corners[i]++;
  if ((kind === 'open' || kind === 'corner') && rOwn < ENGINE.ownGoal && defense.active.length) {
    const { p, s } = weighted(c, defense.active, a => ownWeight[a.role], rShooter);
    m.score[i]++; s.ownGoals = (s.ownGoals ?? 0) + 1; p.ownGoals = (p.ownGoals ?? 0) + 1;
    event(m, 'goal', `Gol contra de ${p.name} (${ctx[1 - i].team.short})! ${m.score[0]} × ${m.score[1]}.`, team.id, p.id,
      { scorerName: p.name, assist: null, assistName: null, own: true, ...(kind === 'corner' && { corner: true }) });
    return;
  }
  const { shooter, passer, header } = pickPlay(c, kind, attack.active, { rPass, rPasser, rHead, rShooter });
  const { p, s, power } = shooter;
  m.shots[i]++; s.shots++; p.shots++;
  const keeper = defense.keeper, keeperPower = keeper?.power ?? ENGINE.noKeeper, trait = ENGINE.trait;
  let result = null, goalChance = 0, saveChance = 0, blockShare = 0;
  if (kind === 'penalty') {
    saveChance = keeper ? clamp(ENGINE.penSave + ENGINE.penSaveSlope * (keeperPower - power)
      + (has(keeper.p, 'penalty-saving') ? trait.penaltySave : 0), .05, .4) : 0;
    result = rGoal < saveChance ? 'save' : rGoal < saveChance + ENGINE.penMiss ? (rOutcome < ENGINE.penPost ? 'post' : 'shot') : 'goal';
  } else {
    if (kind === 'freeKick') {
      goalChance = clamp(ENGINE.freeKickBase * Math.exp(ENGINE.freeKickSlope * (power - keeperPower)), .01, .2);
      blockShare = ENGINE.block.freeKick;
    } else {
      const mean = i === 0 ? c.homeGoals * ENGINE.homeGoalK : c.awayGoals * ENGINE.awayGoalK;
      const baselineShots = 90 * (i === 0 ? .52 * ENGINE.homeChance : .48 * ENGINE.awayChance);
      const finishing = clamp(Math.exp(ENGINE.finishSlope * (power - keeperPower)), ENGINE.finishMin, ENGINE.finishMax);
      const field = attack.active.filter(a => a.role !== 'GK');
      const level = field.reduce((n, a) => n + a.power, 0) / (field.length || 1);
      const skill = Math.exp((header ? ENGINE.skillHead : ENGINE.skillFoot) * (power - level));
      goalChance = mean / baselineShots * Math.sqrt(ratio) * finishing * skill * (header ? ENGINE.headGoalK : 1);
      blockShare = header ? ENGINE.block.head : ENGINE.block[kind];
    }
    if (header) goalChance += has(p, 'heading') ? trait.heading : 0;
    else goalChance += has(p, 'finishing') ? trait.finishing : 0;
    if (kind !== 'freeKick') goalChance -= teamEdge(defense.active, 'marking');
    if (rGoal < clamp(goalChance, 0, .85)) {
      // Um só sorteio (rReflex) para as três características do goleiro: as faixas se somam.
      const stopped = !keeper ? 0 : (has(keeper.p, 'reflexes') ? trait.reflexes : 0)
        + (header && has(keeper.p, 'positioning') ? trait.positioning : 0)
        + (!header && kind !== 'freeKick' && has(keeper.p, 'rushing-out') ? trait.rushingOut : 0);
      result = rReflex < stopped ? 'save' : 'goal';
    } else {
      saveChance = keeper ? clamp(ENGINE.saveBase + ENGINE.saveSlope * (keeperPower - power), ENGINE.saveMin, ENGINE.saveMax) : 0;
      if (rOutcome < saveChance) result = 'save';
      else {
        const miss = (rOutcome - saveChance) / (1 - saveChance); // o mesmo sorteio, reescalado
        result = miss < blockShare ? 'block' : miss < blockShare + ENGINE.post ? 'post' : 'shot';
      }
    }
  }
  if (result !== 'goal' && rCorner < ENGINE.cornerAfter[result] && kind !== 'penalty') corners[i]++;
  const flags = { ...(kind !== 'open' && { [kind]: true }), ...(header && { header: true }) };
  const text = narrate(result, kind, header, p.name, team.short, keeper?.p.name);
  if (result === 'goal') {
    m.score[i]++; s.goals++; p.goals++;
    event(m, 'goal', `${text} ${m.score[0]} × ${m.score[1]}.`, team.id, p.id,
      { scorerName: p.name, assist: passer?.p.id ?? null, assistName: passer?.p.name ?? null, ...flags });
    if (passer) passer.p.assists = (passer.p.assists ?? 0) + 1; // total da temporada; não consome sorteio
  } else if (result === 'save') {
    keeper.s.saves++; keeper.p.saves++;
    event(m, 'save', text, ctx[1 - i].team.id, keeper.p.id, { shooter: p.id, ...flags });
  } else event(m, result, text, team.id, p.id, flags);
}
function incidents(c, m, ctx, active) {
  if (!active.length) return;
  const { team, side } = ctx;
  // Cerca de 2,5 amarelos por time por jogo com marcação normal, como no Brasileirão. Quem já tem amarelo joga
  // com mais cuidado (peso × cardAgain): o segundo amarelo e a expulsão continuam raros, ~0,2 vermelhos por jogo.
  if (random(c) < ENGINE.cardRate * (1 + team.tactics.marking * ENGINE.markCards)) {
    const { p, s } = weighted(c, active, a => ENGINE.cardRole[a.role] * (a.s.yellows ? ENGINE.cardAgain : 1));
    const straightRed = random(c) < ENGINE.straightRed;
    if (!straightRed) {
      s.yellows++; p.yellows++; p.yellowCycle++;
      if (p.yellowCycle === 3) { p.yellowCycle = 0; s.ban++; }
      event(m, 'yellow', `Amarelo para ${p.name} (${team.short}).`, team.id, p.id);
    }
    if (straightRed || s.yellows === 2) {
      s.reds++; p.reds++; s.ban++;
      side.sentOff.push(p.id);
      event(m, 'red', `${p.name} (${team.short}) ${straightRed ? 'recebe vermelho direto' : 'é expulso pelo segundo amarelo'}.`, team.id, p.id);
    }
  }
  if (random(c) < .0017 * (1 + team.tactics.tempo * .17)) {
    const candidates = active.filter(a => !side.sentOff.includes(a.p.id));
    if (!candidates.length) return;
    const { p } = weighted(c, candidates, a => 1 + (100 - a.p.fitness) / 32);
    p.injury = integer(c, 1, 4);
    event(m, 'injury', `${p.name} (${team.short}) sai lesionado: ${p.injury} rodada(s) fora.`, team.id, p.id);
  }
}
export function playMinute(c, m, ctx) {
  m.minute++;
  ctx.forEach((x, i) => { if (x.team.id !== c.clubId) aiChanges(m, x, i); });
  const units = ctx.map(x => {
    recordSetup(m.minute, x.team, x.side);
    const u = advanceTeam(x);
    x.side.lastMinuteStrength = sectorsOf(u); // valores usados antes do desgaste do minuto
    if (m.minute === 1) x.side.firstMinuteStrength = x.side.lastMinuteStrength;
    return u;
  });
  const lm = Math.log((units[0].base.midfield + 1e-9) / (units[1].base.midfield + 1e-9)) , lt = Math.log(units[0].tact.midfield / units[1].tact.midfield);
  const share = clamp(.02 + 1 / (1 + Math.exp(-(eased(lm) + ENGINE.shareGamma * lt))) + tiltOf(ctx[0].team.formation, ctx[1].team.formation) + (random(c) - .5) * .22, .18, .82);
  m.homeControl += share;
  const home = Math.round(100 * clamp(.5 + (m.homeControl / m.minute - .5) * ENGINE.possStretch + (m.style ?? 0), .24, .76));
  m.possession = [home, 100 - home];
  attempt(c, m, ctx, units, random(c) < share ? 0 : 1);
  ctx.forEach((x, i) => incidents(c, m, x, units[i].active));
}
// Peso dos lances para a evolução e o ranking anual (a nota da partida usa `appearance`, que também olha a vaga e os gols sofridos).
export function production(s, shutoutMinutes = s.shutoutMinutes ?? 0) {
  return s.goals * 4 + s.saves * .75 + s.shots * .20 + 1.2 * shutoutMinutes / 90 - s.reds * 3 - s.yellows * .45;
}
// Mesma leitura dos minutos individuais e do placar, seja ao vivo ou no apito final.
// A nota vale pela vaga em que jogou (s.role); `position` é a posição natural, usada no encaixe e nos saves antigos.
const concededWeight = { GK: .9, DF: .45, MF: .12, FW: 0 };
function concededInPitch(m, i, s) {
  const club = m.sides[i].id, goals = m.events.filter(e => e.type === 'goal' && e.team !== club);
  if (!Number.isFinite(s.from)) return goals.length * s.minutes / Math.max(m.minute, s.minutes); // save antigo: proporção por minutos
  const end = s.from + s.minutes; // joga minutos seguidos: sai por substituição, expulsão ou lesão
  return goals.filter(e => e.minute > s.from && e.minute <= end).length;
}
function appearance(m, i, s, position) {
  if (!(s?.minutes > 0)) return null;
  const role = s.role ?? position, against = m.score[1 - i], diff = m.score[i] - against;
  const shutout = against === 0 && (role === 'GK' || role === 'DF') ? s.minutes : 0;
  const assists = m.events.reduce((n, e) => n + (e.type === 'goal' && e.assist === s.id ? 1 : 0), 0);
  const pens = m.events.filter(e => e.penalty && e.type !== 'goal');
  const missed = pens.filter(e => (e.shooter ?? e.player) === s.id).length; // para fora, na trave ou defendido
  const stopped = pens.filter(e => e.type === 'save' && e.player === s.id).length;
  const merit = s.goals * 4 + assists * 1.5 + s.saves * .35 + stopped - missed - 1.5 * (s.ownGoals ?? 0) + s.shots * .20 + 1.2 * shutout / 90
    - s.reds * 3 - s.yellows * .45 - concededWeight[role] * concededInPitch(m, i, s)
    + s.minutes / 150 + .40 * Math.sign(diff) - 2.2 * (1 - roleFit(position, role));
  return { shutout, merit };
}
export function currentRating(m, i, s, position) {
  const result = appearance(m, i, s, position);
  return result ? ratingTenths(result.merit) / 10 : null;
}
export function finishMatch(m, ctx, fixture) {
  fixture.score = [...m.score];
  let best = -Infinity;
  ctx.forEach(({ team, side, players }, i) => {
    side.tactics = { ...team.tactics };
    for (const p of team.players) p.matchRating = null; // última partida do clube, inclusive reservas
    const diff = m.score[i] - m.score[1 - i];
    team.form = clamp(team.form * .68 + Math.sign(diff), -3, 3);
    team.morale = clamp(50 + (team.morale - 50) * .88 + 5 * Math.sign(diff), 0, 100);
    if (diff > 0) team.wins++;
    for (const id of side.openingInjuries) players.get(id).injury--;
    for (const id of side.openingBans) players.get(id).suspension--;
    for (const s of side.stats) {
      const p = players.get(s.id);
      p.suspension += s.ban;
      team.reds += s.reds;
      team.yellows += s.yellows;
      const result = appearance(m, i, s, p.position);
      if (!result) { s.matchRating = null; continue; }
      const { shutout, merit } = result;
      if (shutout) p.shutoutMinutes = (p.shutoutMinutes ?? 0) + shutout;
      s.shutoutMinutes = shutout;
      s.merit = merit;
      rateAppearance(s, p, merit);
      if (merit > best) { best = merit; m.mvp = p.name; m.mvpId = p.id; }
    }
    for (const p of team.players) p.fitness = Math.min(100, Math.round(p.fitness + (p.injury ? 12 : 23)));
    team.lineup = team.formation === side.startingFormation ? [...side.startingXI]
      : arrange(side.startingXI.map(id => players.get(id)), team.formation);
  });
  event(m, 'end', `Fim de jogo: ${ctx[0].team.short} ${m.score[0]} × ${m.score[1]} ${ctx[1].team.short}.`);
}
