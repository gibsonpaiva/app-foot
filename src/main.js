import './ui/styles.css';
import { takePairInvite } from './ui/mobile-link.js';

if (matchMedia('(hover: none) and (pointer: coarse)').matches) {
  const viewport = document.querySelector('meta[name="viewport"]');
  viewport.content += ',minimum-scale=1,maximum-scale=1,user-scalable=no';
  // O Safari pode ignorar os limites do viewport para o gesto de pinça.
  const blockPinch = event => { if (event.cancelable) event.preventDefault(); };
  for (const type of ['gesturestart', 'gesturechange']) {
    document.addEventListener(type, blockPinch, {capture:true, passive:false});
  }
}


const root = document.getElementById('app');
const file = path => new URL(path, document.baseURI);
let offlineInfo = import.meta.env.DEV
  ? 'O servidor de desenvolvimento precisa de conexão. A edição instalável inclui o modo offline.'
  : 'Preparando o jogo para uso offline…';
function offline(text) {
  offlineInfo = text;
  document.querySelectorAll('appfoot-offline').forEach(el => { el.textContent = text; });
}
customElements.define('appfoot-offline', class extends HTMLElement {
  connectedCallback() { this.setAttribute('role','status'); this.textContent = offlineInfo; }
});
async function installOffline() {
  if (!import.meta.env.PROD) return;
  if (!isSecureContext || !('serviceWorker' in navigator)) {
    offline('Modo offline indisponível. Abra a versão HTTPS em um navegador compatível.'); return;
  }
  try {
    const reg = await navigator.serviceWorker.register(file('./sw.js'));
    const watch = worker => {
      const report = () => {
        if (worker.state === 'redundant' && !reg.active) offline('O download offline não terminou. Confira a conexão e reabra o jogo.');
        else if (worker.state === 'installed' && reg.active && worker !== reg.active) offline('Atualização baixada. Feche todas as janelas do AppFoot e reabra.');
        else if (worker.state === 'activated') offline('Pronto para jogar offline neste navegador.');
      };
      worker.addEventListener('statechange', report); report();
    };
    if (reg.active) offline('Pronto para jogar offline neste navegador.');
    if (reg.installing) watch(reg.installing);
    if (reg.waiting) watch(reg.waiting);
    if (reg.active?.state === 'activating') watch(reg.active);
    reg.addEventListener('updatefound', () => { if (reg.installing) watch(reg.installing); });
  } catch { offline('Não foi possível preparar o modo offline. O jogo continua disponível enquanto houver conexão.'); }
}
function showNotice(title, message) {
  const section=document.createElement('section'); section.className='opening';
  section.innerHTML='<small>APPFOOT / CENTRAL DO TÉCNICO</small><h1></h1><p role="status"></p><button type="button">Reabrir</button>';
  section.querySelector('h1').textContent=title;
  section.querySelector('p').textContent=message;
  section.querySelector('button').onclick=()=>location.reload();
  root.replaceChildren(section);
}
async function boot() {
  const invite = takePairInvite();
  const res=await fetch(file('appfoot-config.json'));
  if (!res.ok) throw new Error('A configuração da versão instalada não está disponível.');
  const {url,key}=await res.json();
  if (!url && !key) {
    showNotice('Conecte seu Supabase.', 'No SQL Editor, execute supabase/01-schema.sql e depois 02-catalog.sql. Habilite Anonymous Sign-ins. Copie .env.example para .env.local, preencha a URL e a chave publishable do projeto e rode npm run build. Sua carreira antiga está preservada. O passo a passo está em supabase/README.md.');
    return;
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !/^sb_publishable_[\w-]+$/.test(key)) throw new Error('A configuração deve conter a URL HTTPS do projeto e a chave publishable.');
  const {startLibrary}=await import('./cloud/game.js');
  await startLibrary(root,url,key,invite);
}
void installOffline();
boot().catch(e=>showNotice('Não foi possível abrir a biblioteca.', `${e?.message || 'Confira a conexão e reabra o jogo.'} Seus dados não foram apagados.`));
