import './mobile-link.css';

const validCode = code => typeof code === 'string' && /^[A-Za-z0-9_-]{32}$/.test(code);
const lifetime = 10 * 60 * 1000; // O limite definitivo é verificado por af_pair no servidor.

// Só o fragmento carrega o convite; não vai no pedido HTTP, no Referer nem na rota da biblioteca.
export function takePairInvite() {
  const url = new URL(location.href);
  if (!url.hash.startsWith('#parear=') && !url.searchParams.has('conectar')) return null;
  const code = url.hash.startsWith('#parear=') ? url.hash.slice(8) : '';
  url.hash = ''; url.searchParams.delete('conectar');
  history.replaceState(history.state, '', url);
  return {code: validCode(code) ? code : null};
}

async function phoneAddress() {
  const url = new URL('./', location.href); // sem rota, ID de save ou query da página aberta
  if (/^(?:localhost|[\w.-]+\.localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i.test(url.hostname)) {
    const message = 'Não encontrei o endereço do Mac na rede. Conecte-o ao Wi-Fi e reinicie o servidor pelo iniciar.command.';
    try {
      const r = await fetch(new URL('__appfoot/mobile-link', url), {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(4000)});
      if (!r.ok) throw new Error();
      const {ip} = await r.json();
      if (typeof ip !== 'string' || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) || ip.split('.').some(n => Number(n)>255) || /^(?:0|127)\./.test(ip)) throw new Error();
      url.hostname = ip;
    } catch { throw new Error(message); }
  }
  return url;
}

export function mountMobileLink(panel, issueCode) {
  const dlg = panel.querySelector('dialog'), image = dlg.querySelector('[data-qr-image]');
  const status = dlg.querySelector('[data-qr-status]'), again = dlg.querySelector('[data-new-qr]');
  let generation = 0, timer;
  function discard() {
    generation++; clearTimeout(timer);
    image.hidden = true; image.removeAttribute('src'); again.hidden = true;
  }
  async function generate() {
    discard(); const request = generation;
    status.textContent = 'Preparando o QR Code…';
    try {
      const [url, {default: qrCode}] = await Promise.all([phoneAddress(), import('qrcode-generator')]);
      if (!dlg.open || request !== generation) return;
      const start = Date.now(), code = await issueCode();
      if (!dlg.open || request !== generation) return;
      if (!validCode(code)) throw new Error('O Supabase não retornou um convite válido.');
      // O marcador público força uma navegação mesmo se a câmera reutilizar a aba do jogo.
      url.searchParams.set('conectar','1'); url.hash = `parear=${code}`;
      const qr = qrCode(0, 'M'); qr.addData(url.href, 'Byte'); qr.make();
      image.src = qr.createDataURL(6, 24); // Geração local, margem branca de quatro módulos.
      image.hidden = false; status.textContent = 'Vale por até 10 minutos e funciona uma única vez.';
      timer = setTimeout(() => {
        discard(); status.textContent = 'O QR Code expirou.'; again.hidden = false;
      }, Math.max(0, start + lifetime - Date.now()));
    } catch (error) {
      if (!dlg.open || request !== generation) return;
      status.textContent = error.message?.startsWith('Não encontrei o endereço do Mac') ? error.message : 'Não foi possível gerar o QR Code. Confira a conexão com o jogo e com o Supabase.';
      again.hidden = false;
    }
  }
  panel.querySelector('[data-show-qr]').addEventListener('click', () => { dlg.showModal(); void generate(); });
  again.addEventListener('click', generate);
  dlg.querySelector('[data-close-qr]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { if (!dlg.open) discard(); });
  window.addEventListener('pagehide', () => { if (dlg.open) dlg.close(); discard(); });
  panel.hidden = false;
}
