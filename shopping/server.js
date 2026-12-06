'use strict';
/* Shopping add-on: shows Family Planner's shopping list in its own Home Assistant sidebar tab.
 * Every request is passed on to Family Planner with the signed-in Home Assistant user, so the list,
 * its features and the sign-in are exactly the same as in Family Planner. No npm packages. */
const http = require('http');
const fs = require('fs');

const options = (() => { try { return JSON.parse(fs.readFileSync('/data/options.json', 'utf8')); } catch (e) { return {}; } })();
const TARGET = new URL(options.family_planner_url || 'http://e53481c0-family-planner:3100');
const PORT = 8099;
const KEY_FILE = '/share/family-planner/.proxy-key';
const INGRESS_PEERS = ['172.30.32.2', '::ffff:172.30.32.2'];
const SKIP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'x-fp-proxy-key']);

const readKey = () => { try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch (e) { return ''; } };
const isPage = req => req.method === 'GET' && /^\/(index\.html)?(\?.*)?$/.test(req.url);

http.createServer((req, res) => {
  /* Only the Home Assistant sidebar (the Supervisor's ingress proxy) may use this. */
  if (!INGRESS_PEERS.includes(req.socket.remoteAddress)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('Open Shopping from the Home Assistant sidebar.'); }
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!SKIP.has(k)) headers[k] = v;
  headers.host = TARGET.host;
  const key = readKey();
  if (key) headers['x-fp-proxy-key'] = key;
  const page = isPage(req);
  if (page) delete headers['accept-encoding'];

  const up = http.request({ hostname: TARGET.hostname, port: TARGET.port || 80, path: req.url, method: req.method, headers }, r => {
    const h = { ...r.headers };
    delete h.connection; delete h['transfer-encoding']; delete h['keep-alive'];
    if (page && r.statusCode === 200 && /text\/html/.test(h['content-type'] || '')) {
      const chunks = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => {
        const html = Buffer.concat(chunks).toString('utf8')
          .replace('<body>', '<body data-view="shop">')
          .replace('<title>Family Planner</title>', '<title>Shopping</title>');
        delete h['content-length']; delete h.etag; delete h['last-modified'];
        h['cache-control'] = 'no-store';
        res.writeHead(200, h);
        res.end(html);
      });
      return;
    }
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  up.on('error', () => {
    if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end("Family Planner isn't running. Start it in Settings › Add-ons."); }
    else res.destroy();
  });
  res.on('close', () => { if (!res.writableFinished) up.destroy(); });
  req.pipe(up);
}).listen(PORT, '0.0.0.0', () => console.log(`Shopping tab ready, using Family Planner at ${TARGET.origin}`));
