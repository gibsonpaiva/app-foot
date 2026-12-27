import { clubs, season } from './catalog.mjs';
import { clubFields, loadCommunity, refs, snapshotOrigin, SOURCE } from './community.mjs';
import { DATA, publish } from './output.mjs';

try {
  const args = process.argv.slice(2);
  if (args.some(x => x !== '--refresh-sources')) throw Error('Uso: node scripts/data/generate.mjs [--refresh-sources]');
  const { data, goals, importedAt } = await loadCommunity(args.includes('--refresh-sources'));
  const origin = snapshotOrigin('pinned-local', importedAt);
  const league = { season, importedAt, origin, label: 'Brasileirão 2025 · Séries A e B (elencos do patch comunitário 2027.15)', source: `${SOURCE}; participantes 2025 RSSSF/openfootball; médias openfootball (${goals.included.join('+')}); notas AppFoot`, homeGoals: goals.homeGoals, awayGoals: goals.awayGoals, clubs: [] };
  const report = { season, refs, goals, model: origin.ratingModel, note: 'Edição histórica dos clubes; registros de elenco e idades do patch, sem garantia de vínculo em 2025. ID bf:<clube>:<linha CSV>, incluindo cabeçalho. Todas as notas são estimativas.', images: 'Monogramas e silhueta AppFoot; não oficiais.', clubs: {} };
  for (const { aliases, ...club } of clubs) {
    const patchClub = data.get(club.id);
    const { entries, localName, state, level, reputation, gaps } = patchClub;
    report.clubs[club.id] = { upstream: `clubs/bra/${club.id}/`, localName, state, level, reputation, communityPlayers: entries.length, gaps };
    league.clubs.push({ ...club, ...clubFields(club.name, patchClub), crest: null, players: entries.map(e => e.player) });
  }
  await publish(DATA, league, report);
  console.log('Gols (mandante/visitante):', JSON.stringify(goals));
} catch (e) { console.error(`Geração interrompida: ${e.message}`); process.exitCode = 1; }
