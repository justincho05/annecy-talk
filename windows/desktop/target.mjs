import { isIP } from 'node:net';

export function parseTarget(text) {
  const value = String(text).trim();
  if (!/^https?:\/\/[^\\\s]+$/i.test(value) || value.length > 512) throw Error('address');
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    (url.hash && !/^#join=[a-f0-9]{64}$/.test(url.hash))
  )
    throw Error('invitation');
  const ip = url.hostname;
  const lan = isIP(ip) === 4 && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  if (url.protocol !== 'https:' && !lan) throw Error('https');
  return { origin: url.origin, link: url.origin + '/' + url.hash, insecure: url.protocol === 'http:' };
}

export async function checkServer(origin) {
  const response = await fetch(origin + '/version', { signal: AbortSignal.timeout(7000), redirect: 'error' });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
    throw Error('response');
  const { running, changed } = await response.json();
  if (!/^[a-f0-9]{14}$/.test(running) || typeof changed !== 'boolean') throw Error('version');
}
