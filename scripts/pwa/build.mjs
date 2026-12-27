import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const publicDir = new URL('../../public/', import.meta.url);
const credits = new URL('../../CREDITS.md', import.meta.url);
const runtime = new URL('./worker.js', import.meta.url);
const snapshotFile = new URL('data/league.json', publicDir);
const icons = ['app-192', 'app-512', 'apple-touch-icon', 'favicon'].map(name => `icons/${name}.png`);
const sha256 = (bytes, encoding) => createHash('sha256').update(bytes).digest(encoding);
async function creditsFor(snapshot) {
  const notices = (await Promise.all(['../../src/assets/crests/FONTES.md', '../../licenses/qrcode-generator.txt'].map(path => readFile(new URL(path, import.meta.url), 'utf8')))).join('\n\n');
  if (snapshot.origin?.mode === 'pinned-local') return `${await readFile(credits, 'utf8')}\n\n${notices}`;
  if (snapshot.origin?.mode !== 'api-import') throw new Error('Origem da edição desconhecida: forneça créditos antes de distribuir.');
  return `AppFoot · Créditos e licenças do pacote instalado\n\n${snapshot.label}\n${snapshot.source}\nImportação: ${snapshot.importedAt}. Modelo de notas: ${snapshot.origin.ratingModel}.\n\nAPI-Football / API-SPORTS: participantes, nomes, estatísticas e imagens da API quando autorizadas e disponíveis. Dados normalizados para a simulação; ratings e eventuais reservas estimados pelo AppFoot. Uso e redistribuição dependem do plano e de autorizações de terceiros: https://www.api-football.com/terms . Este arquivo não concede licença sobre esses dados, imagens ou marcas.\n\nBrasfoot-Next e colaboradores: metadados complementares adaptados do patch ${snapshot.origin.patchVersion} para correspondências por clube, posição e nome. Fonte: https://github.com/Brasfoot-Next/database/tree/${snapshot.origin.patchRevision} . As contribuições adaptadas dessa base permanecem sob CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/ . Isso não relicencia o material da API.\n\nopenfootball e colaboradores: referência histórica usada quando faltam resultados suficientes na API (a origem das médias desta edição consta acima). https://github.com/openfootball/south-america/tree/${snapshot.origin.resultsRevision}/brazil · CC0 1.0. Monogramas e silhuetas substitutos: AppFoot, CC0 1.0. https://creativecommons.org/publicdomain/zero/1.0/ .\n\nProjeto independente, sem endosso dos clubes ou das fontes.\n\n${notices}`;
}
// A mesma leitura do JSON determina imagens, dados e créditos da edição.
async function emitSnapshot(emit) {
  const bytes = await readFile(snapshotFile);
  const snapshot = JSON.parse(bytes), { clubs } = snapshot;
  if (!Array.isArray(clubs) || !clubs.length) throw new Error('Snapshot sem clubes');
  const images = new Set();
  for (const club of clubs) {
    images.add(club.crest);
    for (const player of club.players) images.add(player.photo);
  }
  for (const image of images) {
    const match = /^data\/images\/([0-9a-f]{64})\.(?:png|svg)$/.exec(image);
    if (!match) throw new Error('Referência de imagem inválida no snapshot');
    const body = await readFile(new URL(image, publicDir));
    if (sha256(body, 'hex') !== match[1]) throw new Error(`Imagem com conteúdo divergente: ${image}`);
    emit(image, body);
  }
  // O snapshot integral é instalado no banco pelo seed, não é um segundo banco dentro da PWA.
  emit('credits.txt', await creditsFor(snapshot));
}
export function appFootPwa() {
  return {
    name: 'appfoot-offline', enforce: 'post',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/credits.txt' || !['GET', 'HEAD'].includes(req.method)) return next();
        try {
          const body = await creditsFor(JSON.parse(await readFile(snapshotFile, 'utf8')));
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(req.method === 'HEAD' ? undefined : body);
        } catch (error) { next(error); }
      });
    },
    async generateBundle() {
      const emit = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });
      await emitSnapshot(emit);
      for (const path of ['manifest.webmanifest', ...icons]) emit(path, await readFile(new URL(path, publicDir)));
    },
    async writeBundle({ dir }, bundle) {
      const paths = Object.keys(bundle).sort();
      if (!paths.includes('index.html') || !paths.some(path => path.endsWith('.js')) || !paths.some(path => path.endsWith('.css'))) {
        throw new Error('O entrypoint precisa produzir index.html e bundles de JavaScript e CSS');
      }
      const entries = [];
      for (const path of paths) {
        const body = await readFile(join(dir, path));
        entries.push([path, `sha256-${sha256(body, 'base64')}`]);
      }
      const code = await readFile(runtime, 'utf8');
      const list = JSON.stringify(entries);
      const version = sha256(`${code}\n${list}`, 'hex');
      await writeFile(join(dir, 'sw.js'), `const VERSION = '${version}';\nconst PRECACHE = ${list};\n${code}`);
    },
  };
}
