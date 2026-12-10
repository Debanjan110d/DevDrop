import * as FileSystem from 'expo-file-system/legacy';
import { nativeServer } from '../nativeServer/nativeServer.service';
import { saveAppPreferences } from '../storage/secureStore';

export interface UpdateInfo {
  version: string;
  versionCode?: number;
  hasUpdate: boolean;
  downloadUrl: string;
  source: 'lan-server' | 'github';
  apkSize?: number;
  releaseNotes?: string;
  downloadedUri?: string | null;
}

const GITHUB_APP_JSON_URL = 'https://raw.githubusercontent.com/Debanjan110d/DevDrop/main/apps/android/app.json';
const GITHUB_APK_URL = 'https://raw.githubusercontent.com/Debanjan110d/DevDrop/main/apps/web/public/devdrop.apk';

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const maxLen = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < maxLen; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export class UpdateService {
  private getCacheDir(): string {
    return FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
  }

  private getUpdateApkPath(version: string): string {
    const safeVer = version.replace(/[^0-9A-Za-z._-]/g, '_');
    return `${this.getCacheDir()}devdrop_update_v${safeVer}.apk`;
  }

  async cleanupOldUpdateApks(keepPath?: string): Promise<void> {
    try {
      const cacheDir = this.getCacheDir();
      if (!cacheDir) return;
      const entries = await FileSystem.readDirectoryAsync(cacheDir);
      await Promise.all(
        entries
          .filter((name) => name.startsWith('devdrop_update_') && name.endsWith('.apk'))
          .map(async (name) => {
            const fullUri = `${cacheDir}${name}`;
            if (keepPath && fullUri === keepPath) return;
            await FileSystem.deleteAsync(fullUri, { idempotent: true }).catch(() => {});
          })
      );
    } catch {
      // Non-critical cache cleanup
    }
  }

  async getDownloadedApkIfReady(version: string): Promise<string | null> {
    try {
      const path = this.getUpdateApkPath(version);
      const info = await FileSystem.getInfoAsync(path);
      if (info.exists && (info as any).size > 5_000_000) {
        return path;
      }
    } catch {}
    return null;
  }

  /**
   * Checks local LAN server first (fastest), then GitHub repository fallback.
   */
  async checkForUpdates(serverUrl?: string): Promise<UpdateInfo | null> {
    try {
      const current = await nativeServer.getAppVersionInfo();
      await saveAppPreferences({ lastUpdateCheckAt: Date.now() }).catch(() => {});

      // 1. Check connected LAN PC server
      if (serverUrl) {
        const cleanUrl = serverUrl.replace(/\/+$/, '');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const infoRes = await fetch(`${cleanUrl}/api/server/info`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        })
          .catch(() => null)
          .finally(() => clearTimeout(timer));

        if (infoRes && infoRes.ok) {
          const json = await infoRes.json().catch(() => null);
          const payload = json?.data ?? json;
          const remoteVer = payload?.androidVersion || payload?.version;
          const remoteCode: number | undefined = payload?.androidVersionCode;
          const apkAvailable: boolean = payload?.apkAvailable !== false;

          const isNewer =
            apkAvailable &&
            ((remoteCode && remoteCode > current.versionCode) ||
              (remoteVer && compareSemver(String(remoteVer), current.versionName) > 0));

          if (isNewer && remoteVer) {
            const downloadedUri = await this.getDownloadedApkIfReady(String(remoteVer));
            return {
              version: String(remoteVer),
              versionCode: remoteCode,
              hasUpdate: true,
              downloadUrl: `${cleanUrl}${payload?.apkUrl || '/devdrop.apk'}`,
              source: 'lan-server',
              apkSize: payload?.apkSize,
              releaseNotes: payload?.releaseNotes || 'Update available directly from your DevDrop PC over Wi-Fi.',
              downloadedUri,
            };
          }
        }
      }

      // 2. GitHub raw app.json fallback
      const ghController = new AbortController();
      const ghTimer = setTimeout(() => ghController.abort(), 5000);
      const ghRes = await fetch(GITHUB_APP_JSON_URL, {
        headers: { Accept: 'application/json' },
        signal: ghController.signal,
      })
        .catch(() => null)
        .finally(() => clearTimeout(ghTimer));

      if (ghRes && ghRes.ok) {
        const appJson = await ghRes.json().catch(() => null);
        const remoteVer = appJson?.expo?.version;
        if (remoteVer && compareSemver(String(remoteVer), current.versionName) > 0) {
          const downloadedUri = await this.getDownloadedApkIfReady(String(remoteVer));
          return {
            version: String(remoteVer),
            hasUpdate: true,
            downloadUrl: GITHUB_APK_URL,
            source: 'github',
            releaseNotes: 'Official DevDrop GitHub release update.',
            downloadedUri,
          };
        }
      }
    } catch (err) {
      console.warn('Update check note:', err);
    }
    return null;
  }

  /**
   * Downloads APK cleanly to cache and returns local file URI.
   */
  async downloadUpdateApk(
    info: UpdateInfo,
    onProgress?: (progress: { bytesReceived: number; totalBytes: number; percentage: number }) => void
  ): Promise<string> {
    const existing = await this.getDownloadedApkIfReady(info.version);
    if (existing) {
      onProgress?.({ bytesReceived: 1, totalBytes: 1, percentage: 100 });
      return existing;
    }

    const targetFile = this.getUpdateApkPath(info.version);
    await this.cleanupOldUpdateApks(targetFile);

    const downloadTask = FileSystem.createDownloadResumable(
      info.downloadUrl,
      targetFile,
      {},
      (data) => {
        const bytesReceived = data.totalBytesWritten;
        const totalBytes = data.totalBytesExpectedToWrite || info.apkSize || 0;
        const percentage = totalBytes > 0 ? Math.min(100, Math.round((bytesReceived / totalBytes) * 100)) : 0;
        onProgress?.({ bytesReceived, totalBytes, percentage });
      }
    );

    const result = await downloadTask.downloadAsync();
    if (!result?.uri) {
      throw new Error('Failed to download update APK');
    }

    const fileInfo = await FileSystem.getInfoAsync(result.uri);
    if (!fileInfo.exists || ((fileInfo as any).size ?? 0) < 1_000_000) {
      await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
      throw new Error('Downloaded update file appears incomplete or invalid');
    }

    return result.uri;
  }

  /**
   * Downloads (if not cached) and triggers Android Package Installer.
   */
  async downloadAndInstallUpdate(
    infoOrUrl: UpdateInfo | string,
    onProgress?: (progress: { bytesReceived: number; totalBytes: number; percentage: number }) => void
  ): Promise<boolean> {
    const info: UpdateInfo =
      typeof infoOrUrl === 'string'
        ? { version: String(Date.now()), hasUpdate: true, downloadUrl: infoOrUrl, source: 'lan-server' }
        : infoOrUrl;

    const apkUri = await this.downloadUpdateApk(info, onProgress);
    return await nativeServer.installApk(apkUri);
  }
}

export const updateService = new UpdateService();
