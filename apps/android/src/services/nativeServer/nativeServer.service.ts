import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import { FALLBACK_APP_VERSION, FALLBACK_VERSION_CODE } from '../../constants';
import type { LocalVaultInfo } from '../../types';

const { DevDropServerModule } = NativeModules;

export interface DirectFileEvent {
  fileName: string;
  filePath: string;
  fileSize: number;
  senderName: string;
  timestamp: number;
}

export interface DirectTextEvent {
  text: string;
  senderName: string;
  timestamp: number;
}

export interface DirectProgressEvent {
  bytesRead: number;
  totalBytes: number;
  percentage: number;
}

export interface AppVersionInfo {
  versionName: string;
  versionCode: number;
  packageName: string;
}

class NativeServerService {
  private emitter: NativeEventEmitter | null = null;
  private isAvailable: boolean = false;

  constructor() {
    if (Platform.OS === 'android' && DevDropServerModule) {
      this.isAvailable = true;
      this.emitter = new NativeEventEmitter(DevDropServerModule);
    }
  }

  async startServer(
    port: number = 4545,
    deviceName: string = 'Android Device'
  ): Promise<{ success: boolean; port: number; isRunning: boolean }> {
    if (!this.isAvailable || !DevDropServerModule) {
      return { success: false, port: 0, isRunning: false };
    }
    return await DevDropServerModule.startServer(port, deviceName);
  }

  async stopServer(): Promise<{ success: boolean; isRunning: boolean }> {
    if (!this.isAvailable || !DevDropServerModule) {
      return { success: false, isRunning: false };
    }
    return await DevDropServerModule.stopServer();
  }

  async updateDeviceName(deviceName: string): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule?.updateDeviceName) return false;
    return await DevDropServerModule.updateDeviceName(deviceName);
  }

  async getStatus(): Promise<{ isRunning: boolean; port: number }> {
    if (!this.isAvailable || !DevDropServerModule) {
      return { isRunning: false, port: 0 };
    }
    return await DevDropServerModule.getStatus();
  }

  async getAppVersionInfo(): Promise<AppVersionInfo> {
    if (!this.isAvailable || !DevDropServerModule?.getAppVersionInfo) {
      return {
        versionName: FALLBACK_APP_VERSION,
        versionCode: FALLBACK_VERSION_CODE,
        packageName: 'com.devdrop.android',
      };
    }
    try {
      return await DevDropServerModule.getAppVersionInfo();
    } catch {
      return {
        versionName: FALLBACK_APP_VERSION,
        versionCode: FALLBACK_VERSION_CODE,
        packageName: 'com.devdrop.android',
      };
    }
  }

  async canRequestPackageInstalls(): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule?.canRequestPackageInstalls) return true;
    try {
      return await DevDropServerModule.canRequestPackageInstalls();
    } catch {
      return false;
    }
  }

  async openInstallPermissionSettings(): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule?.openInstallPermissionSettings) return false;
    return await DevDropServerModule.openInstallPermissionSettings();
  }

  async installApk(apkPath: string): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule) return false;
    return await DevDropServerModule.installApk(apkPath);
  }

  async copyToClipboard(text: string): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule?.copyToClipboard) return false;
    return await DevDropServerModule.copyToClipboard(text);
  }

  async getClipboardText(): Promise<string> {
    if (!this.isAvailable || !DevDropServerModule?.getClipboardText) return '';
    return await DevDropServerModule.getClipboardText();
  }

  async listLocalFiles(): Promise<LocalVaultInfo> {
    if (!this.isAvailable || !DevDropServerModule?.listLocalFiles) {
      return { directory: 'Downloads/DevDrop', count: 0, totalBytes: 0, files: [] };
    }
    return await DevDropServerModule.listLocalFiles();
  }

  async openLocalFile(filePath: string, mimeType?: string): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule?.openLocalFile) return false;
    return await DevDropServerModule.openLocalFile(filePath, mimeType || null);
  }

  async deleteLocalFile(filePath: string): Promise<boolean> {
    if (!this.isAvailable || !DevDropServerModule?.deleteLocalFile) return false;
    return await DevDropServerModule.deleteLocalFile(filePath);
  }

  onFileReceived(callback: (event: DirectFileEvent) => void) {
    if (!this.emitter) return () => {};
    const sub = this.emitter.addListener('onDirectFileReceived', (evt: any) => callback(evt as DirectFileEvent));
    return () => sub.remove();
  }

  onTextReceived(callback: (event: DirectTextEvent) => void) {
    if (!this.emitter) return () => {};
    const sub = this.emitter.addListener('onDirectTextReceived', (evt: any) => callback(evt as DirectTextEvent));
    return () => sub.remove();
  }

  onProgress(callback: (event: DirectProgressEvent) => void) {
    if (!this.emitter) return () => {};
    const sub = this.emitter.addListener('onDirectTransferProgress', (evt: any) => callback(evt as DirectProgressEvent));
    return () => sub.remove();
  }
}

export const nativeServer = new NativeServerService();
