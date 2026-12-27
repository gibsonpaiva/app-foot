import { lineupPower } from '../game/match.js';

// Fragmentos de apresentação. Valores de dados passam por h(); desenhos e classes são internos.
export const h = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const n = value => Number.isFinite(value) ? String(Math.round(value)) : '—';
export const pad = value => n(value).padStart(2, '0');
export const money = value => Number.isFinite(value) ? `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi` : '—';
export const club = (c, id) => c?.clubs?.find(t => t.id === id);
export const name = (c, id) => h(club(c, id)?.name ?? 'Clube sem registro');
const paths = {
  inicio: '<path d="m3 11 9-8 9 8v9H15v-6H9v6H3z"/>',
  elenco: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6"/>',
  partidas: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h3m3 0h3"/>',
  classificacao: '<path d="M3 20h18M5 16v-5h3v5m3 0V4h3v12m3 0V8h3v8"/>',
  mercado: '<circle cx="12" cy="12" r="9"/><path d="M15 9q-1-1.5-3-1.5-3 0-3 2.2t3 2.3 3 2.3Q15 16.5 12 16.5q-2 0-3-1.5m3-10v14"/>',
  carreira: '<rect x="2.5" y="7" width="19" height="14" rx="3"/><path d="M8 7V4h8v3M3 12q9 4 18 0m-9 0v3"/>',
  instalar: '<path d="M12 2v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>', back: '<path d="m15 5-7 7 7 7"/>', next: '<path d="m9 5 7 7-7 7"/>',
  play: '<path d="m7 3 13 9-13 9z"/>', pause: '<path d="M8 4v16m8-16v16"/>',
  fast: '<path d="m2 6 8 6-8 6zm10 0 8 6-8 6z"/>', close: '<path d="m5 5 14 14M19 5 5 19"/>',
  history: '<path d="M3 9a9 9 0 1 1 0 7M2 3v7h7m3-4v6l4 2"/>',
  pitch: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M12 4v16M2 9h4v6H2m20-6h-4v6h4"/><circle cx="12" cy="12" r="3"/>',
  trophy: '<path d="M7 3h10v5c0 8-10 8-10 0zM7 5H3v2q0 5 5 5m9-7h4v2q0 5-5 5m-4 2v5m-5 2h10"/>',
  cross: '<path d="M12 4v16M4 12h16"/>', check: '<path d="m4 12 5 5L20 6"/>', swap: '<path d="M3 8h17l-5-5M21 16H4l5 5"/>',
  signal: '<path d="M3 18v-3m5 3v-6m5 6V9m5 9V5"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-11v2"/>',
};
export const icon = key => `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${Object.hasOwn(paths,key) ? paths[key] : ''}</svg>`;
export function href(page, params = {}) {
  const u = new URL(location.href);
  for (const k of ['tela','serie','rodada','atleta','aba']) u.searchParams.delete(k);
  u.searchParams.set('tela',page);
  for (const [k,v] of Object.entries(params)) u.searchParams.set(k,String(v));
  u.hash = '';
  return h(u.pathname + u.search);
}
export const link = (page, label, cls = 'btn', params = {}) => `<a data-nav href="${href(page,params)}" class="${cls}">${label}</a>`;
export const button = (act,label,cls='btn',attrs='') => `<button type="button" data-act="${act}" class="${cls}" ${attrs}>${label}</button>`;
export const tag = label => `<span class="tag">${label}</span>`;
export const empty = (title, text) => `<div class="empty">${icon('pitch')}<div><strong>${h(title)}</strong><p>${h(text)}</p></div></div>`;
export const heading = (rubric,title,desc='') => `<header class="page-head"><span class="kicker">${rubric}</span><h1 tabindex="-1">${title}</h1>${desc ? `<p>${desc}</p>` : ''}</header>`;
export const panel = (rubric,title,body,aside='') => `<section class="panel"><header class="panel-head"><div><span class="kicker">${rubric}</span><h2>${title}</h2></div>${aside}</header>${body}</section>`;
export const stat = (label,value) => `<div class="stat"><dt>${h(label)}</dt><dd>${value}</dd></div>`;
export function sectors(team, side) {
  const { defense, midfield, attack } = lineupPower(team, side);
  return `<div class="sector-strip"><b>Força por setor</b><dl class="metrics">${stat('Defesa',n(defense))}${stat('Meio-campo',n(midfield))}${stat('Ataque',n(attack))}</dl></div>`;
}
function asset(path) {
  if (typeof path !== 'string' || !/^data\/(?:[\w-]+\/)*[\w.-]+\.(?:jpg|jpeg|png|webp|gif|svg|avif)$/i.test(path) || path.includes('..')) return '';
  const base = new URL(import.meta.env?.BASE_URL || './', document.baseURI);
  const url = new URL(path,base);
  return url.origin === location.origin ? h(url.href) : '';
}
// Os IDs dos clubes não mudam com a divisão ou a idade do save. O Vite inclui os PNGs
// no pacote e no precache, sem gravar URLs de um build nos checkpoints do Supabase.
const clubCrests = import.meta.glob('../assets/crests/*.png', { eager: true, import: 'default', query: '?url&no-inline' });
export function badge(t, large=false) {
  const official = clubCrests[`../assets/crests/${t?.id}.png`];
  const src = official ? h(official) : asset(t?.crest);
  const color = /^#[a-f\d]{6}$/i.test(t?.color) ? t.color : '#425777';
  return `<span aria-hidden="true" class="crest${official ? ' club-logo' : ''}${large ? ' big' : ''}" style="--club:${color}"><b>${h(t?.short || 'FC')}</b>${src ? `<img alt="" src="${src}" decoding="async">` : ''}</span>`;
}
export function portrait(p) {
  const src=asset(p.photo), initials=String(p.name || '?').trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('');
  return `<div class="portrait" aria-hidden="true"><b>${h(initials)}</b>${src ? `<img alt="" src="${src}">` : ''}</div>`;
}
// Gravura original: bola costurada em movimento e rastros de uma pista de atletismo.
export const engraving = `<svg class="engraving" aria-hidden="true" viewBox="0 0 400 230" fill="none"><g stroke="currentColor" transform="rotate(-20 230 110)"><path d="M-20 40h250a70 70 0 0 1 0 140H35M-25 31h255a79 79 0 0 1 0 158H20M-30 22h260a88 88 0 0 1 0 176H5M-35 13h265a97 97 0 0 1 0 194H-10M-40 4h270a106 106 0 0 1 0 212H-20"/><g stroke-width="3"><circle cx="230" cy="110" r="64"/><path d="m230 81 27 18-10 31h-34l-10-31zM230 81V62l19-13m8 50 23-6 10-7m-43 44 13 18-3 20m-44-38-14 19-15-4m19-46-21-7-7-13M230 62l-27-10m77 41 13 26m-33 29 19-11m-80 12 17 21m-34-78-14 23"/></g></g></svg>`;
export const brand = `<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><b>App<span>Foot</span></b>`;
