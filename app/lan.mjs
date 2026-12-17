import { isIPv4 } from 'node:net';

export function privateIPv4(value) {
  return isIPv4(value) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(value);
}

// Ignore bridges and tunnels rather than opening a listener on every interface.
export function lanAddress(interfaces, platform = process.platform) {
  const windows = platform === 'win32';
  const candidates = Object.entries(interfaces).flatMap(([name, entries]) =>
    (entries || [])
      .filter((i) => !i.internal && i.family === 'IPv4' && privateIPv4(i.address))
      .map((i) => ({ name, address: i.address })),
  );
  if (!windows) return candidates.find((i) => /^en\d+$/.test(i.name))?.address;
  const physical = candidates.filter(
    (i) =>
      !/vethernet|virtual|vmware|vbox|vpn|tunnel|loopback|bluetooth|wireguard|tailscale|wsl|zerotier|hyper-v|docker|wi-fi direct/i.test(
        i.name,
      ),
  );
  return (physical.find((i) => /^(wi-?fi|ethernet|이더넷|무선|wlan)/i.test(i.name)) || physical[0])?.address;
}
