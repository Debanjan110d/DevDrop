import * as Network from 'expo-network';

export interface DiscoveredPeer {
  id: string;
  name: string;
  ip: string;
  port: number;
  nodeType: 'pc' | 'android-peer';
  isOnline: boolean;
  lastSeen: number;
}

const PEER_STALE_MS = 120_000; // Prune peers unreachable for > 2 minutes

export class PeerDiscoveryService {
  private localIp: string | null = null;
  private knownPeers: Map<string, DiscoveredPeer> = new Map();
  private scanInFlight: Promise<DiscoveredPeer[]> | null = null;

  async getLocalIp(): Promise<string | null> {
    try {
      this.localIp = await Network.getIpAddressAsync();
      return this.localIp;
    } catch {
      return null;
    }
  }

  /**
   * Fast, non-blocking subnet scan to discover DevDrop nodes (PC or other phones)
   * on the current Wi-Fi network. Deduplicates overlapping calls.
   */
  async scanSubnet(
    targetPort: number = 4545,
    onPeerFound?: (peer: DiscoveredPeer) => void
  ): Promise<DiscoveredPeer[]> {
    if (this.scanInFlight) {
      return this.scanInFlight;
    }

    this.scanInFlight = this.performScan(targetPort, onPeerFound).finally(() => {
      this.scanInFlight = null;
    });
    return this.scanInFlight;
  }

  private async performScan(
    targetPort: number,
    onPeerFound?: (peer: DiscoveredPeer) => void
  ): Promise<DiscoveredPeer[]> {
    const myIp = await this.getLocalIp();
    if (!myIp || !myIp.includes('.')) {
      return this.getCachedPeers();
    }

    const parts = myIp.split('.');
    if (parts.length !== 4) return this.getCachedPeers();
    const subnetBase = `${parts[0]}.${parts[1]}.${parts[2]}.`;
    const myLastOctet = parseInt(parts[3], 10);

    // 1. Re-verify known peers immediately so UI stays responsive before full sweep
    const now = Date.now();
    const knownIps = new Set<string>();
    if (this.knownPeers.size > 0) {
      await Promise.all(
        Array.from(this.knownPeers.values()).map(async (existing) => {
          knownIps.add(existing.ip);
          const refreshed = await this.probeNode(existing.ip, existing.port, 350);
          if (refreshed) {
            this.knownPeers.set(refreshed.id, refreshed);
            onPeerFound?.(refreshed);
          } else if (now - existing.lastSeen > PEER_STALE_MS) {
            this.knownPeers.delete(existing.id);
          }
        })
      );
    }

    // 2. Sweep remaining /24 subnet candidates in 32-IP batches with 300ms LAN timeout
    const candidateIps: string[] = [];
    for (let i = 1; i <= 254; i++) {
      if (i !== myLastOctet) {
        const ip = `${subnetBase}${i}`;
        if (!knownIps.has(ip)) {
          candidateIps.push(ip);
        }
      }
    }

    const batchSize = 32;
    for (let i = 0; i < candidateIps.length; i += batchSize) {
      const batch = candidateIps.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (ip) => {
          const peer = await this.probeNode(ip, targetPort, 300);
          if (peer) {
            this.knownPeers.set(peer.id, peer);
            onPeerFound?.(peer);
          }
        })
      );
    }

    return this.getCachedPeers();
  }

  /**
   * Probes a specific IP and port to check if it's a running DevDrop node.
   */
  async probeNode(ip: string, port: number = 4545, timeoutMs: number = 350): Promise<DiscoveredPeer | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`http://${ip}:${port}/api/health`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      const payload = json?.data ?? json;
      if (
        json &&
        (json.ok === true ||
          json.status === 'ok' ||
          json.success === true ||
          payload?.status === 'ok')
      ) {
        const nodeType = payload?.nodeType === 'android-peer' ? 'android-peer' : 'pc';
        const isMobilePeer = nodeType === 'android-peer';
        const name =
          payload?.deviceName || (isMobilePeer ? `Phone (${ip})` : `PC Host (${ip})`);
        return {
          id: `${ip}:${port}`,
          name,
          ip,
          port,
          nodeType,
          isOnline: true,
          lastSeen: Date.now(),
        };
      }
    } catch {
      clearTimeout(timeout);
    }
    return null;
  }

  getCachedPeers(): DiscoveredPeer[] {
    return Array.from(this.knownPeers.values());
  }
}

export const peerDiscovery = new PeerDiscoveryService();
