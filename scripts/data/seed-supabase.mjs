// Offline. Conserva o snapshot inteiro, inclusive os metadados e URLs de imagens locais.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';

const root = new URL('../../', import.meta.url);
const bytes = await readFile(new URL('public/data/league.json', root));
const league = JSON.parse(bytes);
if (league.season !== 2025 || league.origin?.mode !== 'pinned-local' ||
    league.origin.patchRevision !== '0e8cd437110adfa79252732a0e6f2f300dab6ac0' ||
    league.origin.resultsRevision !== '87c56de7a684f1de9e907e22ea09e990284a3e93' ||
    league.clubs?.length !== 40) throw Error('Esperado o catálogo comunitário distribuído de 2025.');
const sha = createHash('sha256').update(bytes).digest('hex');
const json = JSON.stringify(league);
let tag = '$appfoot$';
while (json.includes(tag)) tag = tag.slice(0, -1) + '_$';
const credit = 'Base adaptada: Brasfoot-Next/database e colaboradores, patch 2027.15 (https://github.com/Brasfoot-Next/database/tree/0e8cd437110adfa79252732a0e6f2f300dab6ac0). Seleção de clubes, IDs, posições, notas e reservas: AppFoot. Adaptação sob CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Participantes conferidos com RSSSF e openfootball. Placares/médias: openfootball e colaboradores (https://github.com/openfootball/south-america/tree/87c56de7a684f1de9e907e22ea09e990284a3e93), CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Detalhes: CREDITS.md.';
const sql = `-- Gerado por scripts/data/seed-supabase.mjs a partir de public/data/league.json (UTF-8).
-- SHA-256 dos bytes originais: ${sha}
-- ${credit}
-- Executar depois de 01-schema.sql, como proprietário. Não altera carreiras.
begin;
set local search_path = '';
insert into appfoot.catalog as c (season, snapshot, source_sha256, attribution)
values (2025, ${tag}${json}${tag}::jsonb, '${sha}', $credit$${credit}$credit$)
on conflict (season) do update set snapshot = excluded.snapshot,
    source_sha256 = excluded.source_sha256, attribution = excluded.attribution
where (c.snapshot, c.source_sha256, c.attribution) is distinct from
      (excluded.snapshot, excluded.source_sha256, excluded.attribution);
commit;
`;
const dest = new URL('supabase/02-catalog.sql', root);
const tmp = new URL(`supabase/.02-catalog-${randomUUID()}.tmp`, root);
await writeFile(tmp, sql, { flag: 'wx' });
await rename(tmp, dest);
