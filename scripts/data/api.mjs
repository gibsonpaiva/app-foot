// Cliente exclusivamente Node/desenvolvimento. O navegador nunca lê este arquivo.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { asset, atomic, digest, HERE } from './output.mjs';

export function client(key, budget) {
  let spent = 0, remaining = Infinity, next = 0;
  function headerNumber(r, name) {
    const s = r.headers.get(name); return s !== null && /^\d+$/.test(s) ? Number(s) : null;
  }
  async function page(endpoint, params) {
    const url = new URL(`https://v3.football.api-sports.io/${endpoint}`);
    url.search = new URLSearchParams(params).toString();
    const query = url.pathname + url.search;
    const path = join(HERE, '.api-cache', String(params.season), digest(query) + '.json');
    let saved;
    try { saved = JSON.parse(await readFile(path, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw Error(`Cache ilegível em ${path}`); }
    if (saved && saved.query === query && Array.isArray(saved.body?.response)) return saved;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (spent >= budget || remaining === 0) throw Error(`Orçamento/cota diária esgotada (${spent} chamadas nesta execução); cache preservado para retomar.`);
      if (next > Date.now()) await sleep(next - Date.now());
      spent++;
      next = Date.now() + 6500; // padrão conservador (<10 chamadas/min); cabeçalhos podem ampliá-lo.
      let r;
      try { r = await fetch(url, { headers: { 'x-apisports-key': key }, redirect: 'error', signal: AbortSignal.timeout(25000) }); }
      catch { if (attempt < 2) continue; throw Error(`Falha de rede em ${query}`); }
      remaining = headerNumber(r, 'x-ratelimit-requests-remaining') ?? remaining;
      const rpm = headerNumber(r, 'x-ratelimit-limit');
      if (rpm > 0) next = Math.max(next, Date.now() + Math.ceil(60000 / rpm));
      if (headerNumber(r, 'x-ratelimit-remaining') === 0) next = Math.max(next, Date.now() + 61000);
      const retry = r.headers.get('retry-after');
      const after = retry === null ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Math.max(0, Date.parse(retry) - Date.now()) || 0;
      const body = await r.json().catch(() => null);
      const errors = body?.errors;
      const hasError = errors && Object.keys(errors).length > 0;
      const reason = hasError ? JSON.stringify(errors) : '';
      if (/daily|day limit|request limit for the day/i.test(reason)) throw Error(`Cota diária em ${query}; retome com o cache em outro dia.`);
      if (r.status === 429 || /rate.?limit|per minute|too many requests/i.test(reason) || r.status >= 500) {
        if (attempt === 2 || after > 120000) throw Error(`Limite ou indisponibilidade em ${query} (HTTP ${r.status}); retome mais tarde.`);
        next = Math.max(next, Date.now() + Math.max(after, r.status >= 500 ? 1500 * (attempt + 1) : 61000));
        continue;
      }
      // Não registra cabeçalhos, chave, corpo de erro nem URLs arbitrárias da resposta.
      if (hasError && /free plan|subscription|plan does not|not available.*plan/i.test(reason)) {
        const years = Array.from(new Set(reason.match(/\b20\d{2}\b/g) ?? [])).join(', ');
        throw Error(`O plano não permite a consulta ${query}.${years ? ` Anos mencionados pelo provedor: ${years}.` : ''}`);
      }
      if (!r.ok || hasError) throw Error(`API recusou ${query} (HTTP ${r.status}); confira chave, plano, temporada e parâmetros.`);
      if (!Array.isArray(body?.response) || body.results !== body.response.length || !Number.isInteger(body.paging?.total) || body.paging.total < 0 || body.paging.total > 500 || body.paging.current !== Number(params.page ?? 1)) throw Error(`Envelope/paginação inválidos em ${query}`);
      if (body.response.length && body.paging.total < body.paging.current) throw Error(`Contagem de páginas inválida em ${query}`);
      const record = { query, fetchedAt: new Date().toISOString(), body };
      await atomic(path, JSON.stringify(record));
      return record;
    }
  }
  return async function* pages(endpoint, params, pageable = false) {
    let last = 1;
    for (let n = 1; n <= last; n++) {
      const result = await page(endpoint, pageable ? { ...params, page: n } : params);
      const count = Math.max(1, result.body.paging.total);
      if ((n > 1 && count !== last) || (!pageable && count !== 1) || (count > 1 && !result.body.response.length)) throw Error(`Paginação inconsistente: ${result.query}`);
      last = count;
      yield result;
    }
  };
}
// Somente PNG do CDN do fornecedor. Sem redirecionamentos ou chave; nunca salva SVG remoto.
export async function localImage(out, raw, kind, id) {
  if (!raw) return null;
  const url = new URL(raw);
  if (url.protocol !== 'https:' || !/^media(?:-[1-3])?\.api-sports\.io$/.test(url.hostname) || url.port || url.username || url.password || url.search || url.hash || url.pathname !== `/football/${kind}/${id}.png`) throw Error('origem ou formato de imagem não permitido');
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!r.ok || r.headers.get('content-type')?.split(';')[0] !== 'image/png') throw Error('PNG indisponível');
  const chunks = []; let size = 0;
  for await (const chunk of r.body) { size += chunk.length; if (size > 2_000_000) throw Error('imagem excede 2 MB'); chunks.push(chunk); }
  const bytes = Buffer.concat(chunks);
  if (bytes.length < 33 || bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an || bytes.toString('ascii',12,16) !== 'IHDR' || ![16,20].every(o => bytes.readUInt32BE(o) > 0 && bytes.readUInt32BE(o) <= 2048)) throw Error('PNG inválido');
  return asset(out, bytes, 'png');
}
