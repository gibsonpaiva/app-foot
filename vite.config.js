import { defineConfig, loadEnv } from 'vite';
import { appFootPwa } from './scripts/pwa/build.mjs';
import { networkInterfaces } from 'node:os';

// Only the browser on the host needs LAN discovery. Nothing machine-specific goes into dist/.
function mobileLink(server) {
  server.middlewares.use('/__appfoot/mobile-link', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (req.method !== 'GET' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || req.headers['sec-fetch-site'] === 'cross-site') {
      res.statusCode = 403; res.end(); return;
    }
    const bound = server.httpServer?.address();
    const interfaces = Object.entries(networkInterfaces()).filter(([name]) => !/^(utun|tun|tap|docker|veth|bridge|awdl|llw|vmenet|vmnet|tailscale|wg)/i.test(name));
    const ips = interfaces.flatMap(([name, rows]) => (rows || []).filter(r => r.family === 'IPv4' && !r.internal && !r.address.startsWith('169.254.'))
      .map(r => ({ip:r.address, priority:/^(en\d+|eth\d+|wl\w+|enp\w+)$/i.test(name) ? 0 : 1}))).sort((a,b) => a.priority-b.priority);
    const ip = ips.find(({ip}) => bound && ['0.0.0.0', '::', ip].includes(bound.address))?.ip;
    res.setHeader('Content-Type', 'application/json');
    if (!ip) res.statusCode = 503;
    res.end(JSON.stringify({ip:ip || null}));
  });
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_SUPABASE_');
  const url = (env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  if ((url || key) && (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !/^sb_publishable_[\w-]+$/.test(key))) {
    throw new Error('Confira .env.local: use a URL HTTPS do projeto e exclusivamente uma publishable key (sb_publishable_…). Não use segredos do servidor.');
  }
  const config = JSON.stringify({url,key});
  return {
    base:'./',
    // Nenhuma variável de ambiente é injetada automaticamente nos módulos do cliente.
    envPrefix: [],
    server:{fs:{deny:['.env','.env.*','**/apikey.txt','*.{crt,pem,key}','**/.git/**','**/.npm-cache/**','**/scripts/data/**','**/supabase/**']}},
    build:{copyPublicDir:false,sourcemap:false},
    preview:{host:'0.0.0.0'},
    plugins:[{name:'appfoot-mobile-link',configureServer:mobileLink,configurePreviewServer:mobileLink},{
      name:'appfoot-public-connection',
      configureServer(server) {
        server.middlewares.use((req,res,next) => {
          if (req.url?.split('?')[0] !== '/appfoot-config.json') return next();
          res.setHeader('Content-Type','application/json; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.end(config);
        });
      },
      generateBundle() { this.emitFile({type:'asset',fileName:'appfoot-config.json',source:config}); },
    },appFootPwa()],
  };
});
