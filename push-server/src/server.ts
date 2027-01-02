import http from 'node:http';
import { verifyConstantTimeToken } from './hmac.js';
import type { PushProcessor } from './processor.js';

export function startHealthServer(params: {
  host: string;
  port: number;
  healthToken: string;
  processor: PushProcessor;
}): http.Server {
  const server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (req.method !== 'GET' || url !== '/health') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    const authHeader = req.headers.authorization ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!verifyConstantTimeToken(bearer, params.healthToken)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    const stats = params.processor.getHealthStats();
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(stats));
  });
  server.listen(params.port, params.host);
  return server;
}
