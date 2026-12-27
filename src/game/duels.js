// Uma linha por rodada disputada pelo técnico, nunca os jogos simultâneos da IA.
function coachResults(rounds, clubId, season, firstRound = 1) {
  return rounds.flatMap((round, i) => {
    const game = round.find(f => f.home === clubId || f.away === clubId);
    return game && finalScore(game.score) ? [{ season, round: firstRound+i, clubId,
      home:game.home, away:game.away, score:[...game.score] }] : [];
  });
}
function finalScore(score) {
  return Array.isArray(score) && score.length === 2 && score.every(n => Number.isSafeInteger(n) && n >= 0);
}
export function currentCoachResults(c) {
  return c.needsClub ? [] : coachResults(c.fixtures.A.slice(0,c.round-1), c.clubId, c.season);
}
export function latestThree(opponent, games) {
  const unique = new Map();
  for (const g of games) {
    if (!g || !finalScore(g.score) || g.clubId === opponent ||
        !((g.home === opponent && g.away === g.clubId) || (g.away === opponent && g.home === g.clubId))) continue;
    const key = `${g.season}:${g.round}`;
    if (!unique.has(key)) unique.set(key,g);
  }
  return [...unique.values()].sort((a,b) => b.season-a.season || b.round-a.round).slice(0,3);
}
export function duelsAgainst(c, opponent) {
  const known = currentCoachResults(c), missing = [];
  for (const log of c.history) {
    if (log.season >= c.season || log.clubId === opponent ||
        (log.tables?.A && !log.tables.A.some(t => t.id === opponent))) continue;
    if (Array.isArray(log.coachResults)) known.push(...log.coachResults);
    else {
      // Saves anteriores já conservavam parte dos confrontos das rodadas 34–38.
      const tail = log.season === c.season-1 && c.formTail ? coachResults(c.formTail,log.clubId,log.season,34) : [];
      known.push(...tail);
      if (latestThree(opponent,tail).length < 2) missing.push(log.season);
    }
  }
  const games = latestThree(opponent,known);
  return { games, years:missing.filter(year => games.length < 3 || year >= games[2].season) };
}
