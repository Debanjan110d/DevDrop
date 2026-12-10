const BASE_URL = 'http://localhost:4545';
const HEALTH_TIMEOUT_MS = 1500;
const METADATA_TIMEOUT_MS = 2000;

export interface DeviceInfo {
  id: string;
  name: string;
  platform: string;
  status: 'online' | 'offline';
}

export interface HealthResult {
  ok: boolean;
  address?: string | undefined;
  networkAddress?: string | undefined;
  version?: string | undefined;
  devices?: DeviceInfo[] | undefined;
  storageDir?: string | undefined;
  error?: string | undefined;
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function checkHealth(): Promise<HealthResult> {
  try {
    const healthRes = await fetchWithTimeout(`${BASE_URL}/api/health`, HEALTH_TIMEOUT_MS);

    if (!healthRes.ok) {
      return { ok: false, error: `HTTP ${healthRes.status}` };
    }

    // Fetch metadata and devices concurrently instead of sequentially
    const [infoOutcome, devOutcome] = await Promise.allSettled([
      fetchWithTimeout(`${BASE_URL}/api/server/info`, METADATA_TIMEOUT_MS).then((r) =>
        r.ok ? r.json() : null
      ),
      fetchWithTimeout(`${BASE_URL}/api/devices`, METADATA_TIMEOUT_MS).then((r) =>
        r.ok ? r.json() : null
      ),
    ]);

    const infoData = infoOutcome.status === 'fulfilled' ? infoOutcome.value : null;
    const devData = devOutcome.status === 'fulfilled' ? devOutcome.value : null;

    const networkAddress: string | undefined = infoData?.data?.networkAddress;
    const version: string = infoData?.data?.version ?? '1.0.0';
    const storageDir: string | undefined = infoData?.data?.storageDir;

    const devices: DeviceInfo[] = Array.isArray(devData?.data)
      ? devData.data.map((d: any) => ({
          id: d.id,
          name: d.name,
          platform: d.platform,
          status: d.status ?? 'offline',
        }))
      : [];

    return {
      ok: true,
      address: BASE_URL,
      networkAddress,
      version,
      devices,
      storageDir,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Connection failed';
    return { ok: false, error: message };
  }
}
