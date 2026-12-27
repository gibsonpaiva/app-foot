import {openCareer} from '../storage.js';
import {importRoundRecords, takeRoundRecords} from '../game/record.js';
import {mountApp} from '../ui/app.js';
import {showLibrary} from '../ui/library.js';
import {mountMobileLink} from '../ui/mobile-link.js';
import {openRepository} from './repository.js';
import {createCloudApi} from './client.js';

let syncText = 'Conectando à sua biblioteca…';
function sync(text) {
  syncText = text;
  document.querySelectorAll('appfoot-sync').forEach(el => { el.textContent = text; });
}
if (!customElements.get('appfoot-sync')) customElements.define('appfoot-sync',class extends HTMLElement {
  connectedCallback() { this.textContent = syncText; }
});
function clearGameRoute() {
  const url = new URL(location.href);
  for (const k of ['tela','serie','rodada','atleta','aba']) url.searchParams.delete(k);
  url.hash=''; history.replaceState(null,'',url);
}
export async function startLibrary(root,url,key,invite=null) {
  const api = createCloudApi(url,key);
  const [repo, legacyDisk] = await Promise.all([openRepository(api,{onStatus:sync}),openCareer().catch(()=>null)]);
  const legacy = legacyDisk && !legacyDisk.problem ? legacyDisk.career : null;
  mountMobileLink(document.getElementById('mobile-link'), repo.pairCode);
  let unmount, active;
  async function menu() {
    unmount?.(); unmount = null;
    active?.close(); active = null;
    clearGameRoute();
    const arrival=invite; invite=null;
    await showLibrary(root,{repo,legacy,openGame,invite:arrival});
  }
  async function openGame({session,name,imported}) {
    // Não alterar nem apagar o registro antigo. A importação e o arquivo parcial
    // disponível entram juntos no journal do NOVO save antes de abrir a partida.
    if (imported) {
      const c = structuredClone(imported);
      if (c.live) c.live.paused = true;
      session = await repo.create(name,c,importRoundRecords(c));
    }
    const snapshot = session?.career ?? await repo.catalog();
    active = session;
    let creating = null;
    function save(c) {
      const records = takeRoundRecords(c);
      if (active) return active.save(c,records);
      if (!creating) {
        // Só criar após escolher o clube. create() captura antes do primeiro await.
        creating = repo.create(name,c,records).then(s => {active=s;});
        return creating;
      }
      // Evite perder o instante de uma segunda ação enquanto o primeiro commit local abre o slot.
      const frame = structuredClone(c);
      return creating.then(() => active.save(frame,records));
    }
    clearGameRoute();
    const loadPastDuels = (opponent,years) => repo.pastDuels(active.id,opponent,years);
    unmount = mountApp(root,{snapshot,career:session?.career??null,save,saveName:name,onLibrary:menu,loadPastDuels});
  }
  await menu();
}
