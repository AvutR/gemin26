import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import next from 'next';
import { attachLiveVoice } from './live-voice.mjs';

const { values } = parseArgs({ options: {
  dev: { type: 'boolean' },
  hostname: { type: 'string', short: 'H' },
  port: { type: 'string', short: 'p' },
} });
const dev = Boolean(values.dev);
const hostname = values.hostname || '0.0.0.0';
const port = Number(values.port || process.env.PORT || 3000);
if (!dev) process.env.NODE_ENV ||= 'production';
// Next installs its upgrade listener on the supplied server. Keep it separate from the live relay.
const nextUpgrades = createServer();
const app = next({ dev, hostname, port, httpServer: nextUpgrades });
await app.prepare();
const server = createServer(app.getRequestHandler());
attachLiveVoice(server, (request, socket, head) => {
  if (!nextUpgrades.emit('upgrade', request, socket, head)) socket.destroy();
}, async (cookie, scenario, lookup) => {
  const loopback = hostname === '0.0.0.0' ? '127.0.0.1' : hostname === '::' ? '[::1]' : hostname;
  const query = new URLSearchParams({ view: 'voice', scenario, ...lookup });
  const response = await fetch(`http://${loopback}:${port}/api/field?${query}`, {
    headers: { Cookie: cookie }, signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Could not retrieve queue context');
  return response.json();
});
server.listen(port, hostname, () => console.log(`RouteNote listening on port ${port}`));
