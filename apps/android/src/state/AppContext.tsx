import React, { createContext, useContext, useEffect, useReducer, useCallback, useRef } from 'react';
import { AppState as RNAppState, type AppStateStatus } from 'react-native';
import Constants from 'expo-constants';
import {
  getCredentials,
  clearCredentials,
  getAppPreferences,
  saveAppPreferences,
} from '../services/storage/secureStore';
import { fetchTransfers, checkServerHealth } from '../services/api/client';
import { socketService, type SocketStatus } from '../services/sockets/socket.service';
import { nativeServer, type DirectFileEvent, type DirectTextEvent } from '../services/nativeServer/nativeServer.service';
import { peerDiscovery, type DiscoveredPeer } from '../services/network/peerDiscovery.service';
import { updateService, type UpdateInfo } from '../services/updates/update.service';
import type { AppPreferences, ServerConnectionConfig, Transfer } from '../types';

interface AppState {
  isInitialized: boolean;
  isPaired: boolean;
  credentials: ServerConnectionConfig | null;
  preferences: AppPreferences;
  serverOnline: boolean;
  socketStatus: SocketStatus;
  transfers: Transfer[];
  isLoadingTransfers: boolean;
  error: string | null;
  localIp: string | null;
  listeningPort: number;
  isServerRunning: boolean;
  nearbyPeers: DiscoveredPeer[];
  isScanningPeers: boolean;
  latestDirectDrop: { type: 'file' | 'text'; name?: string; text?: string; sender: string; timestamp: number } | null;
  // Auto-update state
  updateInfo: UpdateInfo | null;
  isCheckingUpdate: boolean;
  isDownloadingUpdate: boolean;
  updateProgress: number;
  updateError: string | null;
}

type AppAction =
  | { type: 'INIT_SUCCESS'; payload: { creds: ServerConnectionConfig | null; prefs: AppPreferences } }
  | { type: 'SET_PREFERENCES'; payload: Partial<AppPreferences> }
  | { type: 'SET_DEVICE_NAME'; payload: string }
  | { type: 'SET_SERVER_STATUS'; payload: boolean }
  | { type: 'SET_SOCKET_STATUS'; payload: SocketStatus }
  | { type: 'SET_TRANSFERS'; payload: Transfer[] }
  | { type: 'UPDATE_TRANSFER'; payload: Transfer }
  | { type: 'TRANSFER_PROGRESS'; payload: { transferId: string; bytesTransferred: number; percentage: number } }
  | { type: 'UNPAIR' }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SET_P2P_INFO'; payload: { localIp: string | null; port: number; isRunning: boolean } }
  | { type: 'SET_NEARBY_PEERS'; payload: DiscoveredPeer[] }
  | { type: 'SET_SCANNING_PEERS'; payload: boolean }
  | { type: 'SET_LATEST_DIRECT_DROP'; payload: AppState['latestDirectDrop'] }
  | { type: 'SET_UPDATE_INFO'; payload: UpdateInfo | null }
  | { type: 'SET_CHECKING_UPDATE'; payload: boolean }
  | { type: 'SET_DOWNLOADING_UPDATE'; payload: boolean }
  | { type: 'SET_UPDATE_PROGRESS'; payload: number }
  | { type: 'SET_UPDATE_ERROR'; payload: string | null };

const defaultPreferences: AppPreferences = {
  autoCheckUpdates: true,
  autoDownloadUpdates: false,
  lastUpdateCheckAt: null,
  skippedVersion: null,
  customDeviceName: null,
};

const initialState: AppState = {
  isInitialized: false,
  isPaired: false,
  credentials: null,
  preferences: defaultPreferences,
  serverOnline: false,
  socketStatus: 'disconnected',
  transfers: [],
  isLoadingTransfers: false,
  error: null,
  localIp: null,
  listeningPort: 4545,
  isServerRunning: false,
  nearbyPeers: [],
  isScanningPeers: false,
  latestDirectDrop: null,
  updateInfo: null,
  isCheckingUpdate: false,
  isDownloadingUpdate: false,
  updateProgress: 0,
  updateError: null,
};

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'INIT_SUCCESS':
      return {
        ...state,
        isInitialized: true,
        isPaired: !!action.payload.creds,
        credentials: action.payload.creds,
        preferences: action.payload.prefs,
      };
    case 'SET_PREFERENCES':
      return {
        ...state,
        preferences: { ...state.preferences, ...action.payload },
      };
    case 'SET_DEVICE_NAME':
      return {
        ...state,
        preferences: { ...state.preferences, customDeviceName: action.payload },
        credentials: state.credentials
          ? { ...state.credentials, deviceName: action.payload }
          : state.credentials,
      };
    case 'SET_SERVER_STATUS':
      return { ...state, serverOnline: action.payload };
    case 'SET_SOCKET_STATUS':
      return { ...state, socketStatus: action.payload };
    case 'SET_TRANSFERS':
      return { ...state, transfers: action.payload, isLoadingTransfers: false };
    case 'UPDATE_TRANSFER': {
      const exists = state.transfers.some((t) => t.id === action.payload.id);
      const updated = exists
        ? state.transfers.map((t) => (t.id === action.payload.id ? action.payload : t))
        : [action.payload, ...state.transfers];
      return { ...state, transfers: updated };
    }
    case 'TRANSFER_PROGRESS': {
      const updated = state.transfers.map((t) =>
        t.id === action.payload.transferId
          ? { ...t, bytesTransferred: action.payload.bytesTransferred }
          : t
      );
      return { ...state, transfers: updated };
    }
    case 'UNPAIR':
      return {
        ...state,
        isPaired: false,
        credentials: null,
        serverOnline: false,
        socketStatus: 'disconnected',
        transfers: [],
      };
    case 'SET_ERROR':
      return { ...state, error: action.payload };
    case 'SET_P2P_INFO':
      return {
        ...state,
        localIp: action.payload.localIp,
        listeningPort: action.payload.port,
        isServerRunning: action.payload.isRunning,
      };
    case 'SET_NEARBY_PEERS':
      return { ...state, nearbyPeers: action.payload };
    case 'SET_SCANNING_PEERS':
      return { ...state, isScanningPeers: action.payload };
    case 'SET_LATEST_DIRECT_DROP':
      return { ...state, latestDirectDrop: action.payload };
    case 'SET_UPDATE_INFO':
      return { ...state, updateInfo: action.payload };
    case 'SET_CHECKING_UPDATE':
      return { ...state, isCheckingUpdate: action.payload };
    case 'SET_DOWNLOADING_UPDATE':
      return { ...state, isDownloadingUpdate: action.payload };
    case 'SET_UPDATE_PROGRESS':
      return { ...state, updateProgress: action.payload };
    case 'SET_UPDATE_ERROR':
      return { ...state, updateError: action.payload };
    default:
      return state;
  }
}

interface AppContextValue extends AppState {
  effectiveDeviceName: string;
  refreshTransfers: () => Promise<void>;
  unpairDevice: () => Promise<void>;
  checkConnection: () => Promise<boolean>;
  setCredentialsAfterPairing: (creds: ServerConnectionConfig) => void;
  scanNearbyPeers: () => Promise<void>;
  startMobileHost: () => Promise<number>;
  stopMobileHost: () => Promise<void>;
  clearLatestDirectDrop: () => void;
  updatePreferences: (partial: Partial<AppPreferences>) => Promise<void>;
  setCustomDeviceName: (name: string) => Promise<void>;
  checkForAppUpdate: (options?: { ignoreSkipped?: boolean; autoDownload?: boolean }) => Promise<UpdateInfo | null>;
  installAvailableUpdate: (info?: UpdateInfo) => Promise<boolean>;
  dismissUpdateVersion: (version: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const appStateRef = useRef<AppStateStatus>((RNAppState.currentState || 'active') as AppStateStatus);
  const hasAutoCheckedRef = useRef(false);

  const effectiveDeviceName =
    state.preferences.customDeviceName ||
    state.credentials?.deviceName ||
    Constants.deviceName ||
    'Android Device';

  const checkConnection = useCallback(async (): Promise<boolean> => {
    if (!state.credentials?.serverUrl) return false;
    try {
      await checkServerHealth(state.credentials.serverUrl);
      dispatch({ type: 'SET_SERVER_STATUS', payload: true });
      return true;
    } catch {
      dispatch({ type: 'SET_SERVER_STATUS', payload: false });
      return false;
    }
  }, [state.credentials?.serverUrl]);

  const refreshTransfers = useCallback(async () => {
    if (!state.isPaired) return;
    try {
      const list = await fetchTransfers();
      dispatch({ type: 'SET_TRANSFERS', payload: list });
    } catch {
      // ignore transient network errors
    }
  }, [state.isPaired]);

  const unpairDevice = useCallback(async () => {
    socketService.disconnect();
    await clearCredentials();
    dispatch({ type: 'UNPAIR' });
  }, []);

  const setCredentialsAfterPairing = useCallback((creds: ServerConnectionConfig) => {
    dispatch({
      type: 'INIT_SUCCESS',
      payload: { creds, prefs: state.preferences },
    });
    nativeServer.updateDeviceName(creds.deviceName).catch(() => {});
    socketService.connect(creds.serverUrl, creds.deviceToken);
  }, [state.preferences]);

  const scanNearbyPeers = useCallback(async () => {
    dispatch({ type: 'SET_SCANNING_PEERS', payload: true });
    try {
      const peers = await peerDiscovery.scanSubnet(4545, () => {
        dispatch({
          type: 'SET_NEARBY_PEERS',
          payload: peerDiscovery.getCachedPeers(),
        });
      });
      dispatch({ type: 'SET_NEARBY_PEERS', payload: peers });
    } finally {
      dispatch({ type: 'SET_SCANNING_PEERS', payload: false });
    }
  }, []);

  const startMobileHost = useCallback(async (): Promise<number> => {
    const res = await nativeServer.startServer(4545, effectiveDeviceName);
    const ip = await peerDiscovery.getLocalIp();
    dispatch({
      type: 'SET_P2P_INFO',
      payload: { localIp: ip, port: res.port, isRunning: res.isRunning },
    });
    return res.port;
  }, [effectiveDeviceName]);

  const stopMobileHost = useCallback(async () => {
    const res = await nativeServer.stopServer();
    dispatch({
      type: 'SET_P2P_INFO',
      payload: { localIp: state.localIp, port: state.listeningPort, isRunning: res.isRunning },
    });
  }, [state.localIp, state.listeningPort]);

  const clearLatestDirectDrop = useCallback(() => {
    dispatch({ type: 'SET_LATEST_DIRECT_DROP', payload: null });
  }, []);

  const updatePreferences = useCallback(async (partial: Partial<AppPreferences>) => {
    await saveAppPreferences(partial);
    dispatch({ type: 'SET_PREFERENCES', payload: partial });
  }, []);

  const setCustomDeviceName = useCallback(async (rawName: string) => {
    const clean = rawName.trim() || 'Android Device';
    await saveAppPreferences({ customDeviceName: clean });
    await nativeServer.updateDeviceName(clean).catch(() => {});
    dispatch({ type: 'SET_DEVICE_NAME', payload: clean });
  }, []);

  const installAvailableUpdate = useCallback(
    async (explicitInfo?: UpdateInfo): Promise<boolean> => {
      const target = explicitInfo || state.updateInfo;
      if (!target?.downloadUrl) return false;
      dispatch({ type: 'SET_DOWNLOADING_UPDATE', payload: true });
      dispatch({ type: 'SET_UPDATE_ERROR', payload: null });
      dispatch({ type: 'SET_UPDATE_PROGRESS', payload: target.downloadedUri ? 100 : 0 });

      try {
        const result = await updateService.downloadAndInstallUpdate(target, ({ percentage }) => {
          dispatch({ type: 'SET_UPDATE_PROGRESS', payload: percentage });
        });
        const cachedUri = await updateService.getDownloadedApkIfReady(target.version);
        if (cachedUri) {
          dispatch({ type: 'SET_UPDATE_INFO', payload: { ...target, downloadedUri: cachedUri } });
        }
        return result;
      } catch (err: any) {
        dispatch({ type: 'SET_UPDATE_ERROR', payload: err?.message || 'Update installation failed' });
        throw err;
      } finally {
        dispatch({ type: 'SET_DOWNLOADING_UPDATE', payload: false });
      }
    },
    [state.updateInfo]
  );

  const checkForAppUpdate = useCallback(
    async (options?: { ignoreSkipped?: boolean; autoDownload?: boolean }): Promise<UpdateInfo | null> => {
      dispatch({ type: 'SET_CHECKING_UPDATE', payload: true });
      dispatch({ type: 'SET_UPDATE_ERROR', payload: null });

      try {
        const info = await updateService.checkForUpdates(state.credentials?.serverUrl);
        dispatch({ type: 'SET_PREFERENCES', payload: { lastUpdateCheckAt: Date.now() } });

        if (!info || !info.hasUpdate) {
          dispatch({ type: 'SET_UPDATE_INFO', payload: null });
          return null;
        }

        if (!options?.ignoreSkipped && state.preferences.skippedVersion === info.version) {
          return null;
        }

        dispatch({ type: 'SET_UPDATE_INFO', payload: info });

        const shouldAutoDownload =
          (options?.autoDownload ?? state.preferences.autoDownloadUpdates) && !info.downloadedUri;

        if (shouldAutoDownload) {
          dispatch({ type: 'SET_DOWNLOADING_UPDATE', payload: true });
          dispatch({ type: 'SET_UPDATE_PROGRESS', payload: 0 });
          try {
            const cachedUri = await updateService.downloadUpdateApk(info, ({ percentage }) => {
              dispatch({ type: 'SET_UPDATE_PROGRESS', payload: percentage });
            });
            const updatedInfo = { ...info, downloadedUri: cachedUri };
            dispatch({ type: 'SET_UPDATE_INFO', payload: updatedInfo });
            return updatedInfo;
          } finally {
            dispatch({ type: 'SET_DOWNLOADING_UPDATE', payload: false });
          }
        }

        return info;
      } finally {
        dispatch({ type: 'SET_CHECKING_UPDATE', payload: false });
      }
    },
    [state.credentials?.serverUrl, state.preferences.autoDownloadUpdates, state.preferences.skippedVersion]
  );

  const dismissUpdateVersion = useCallback(
    async (version: string) => {
      await updatePreferences({ skippedVersion: version });
      dispatch({ type: 'SET_UPDATE_INFO', payload: null });
    },
    [updatePreferences]
  );

  // Initialize SecureStore credentials & preferences + start native listener
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [creds, prefs] = await Promise.all([
        getCredentials().catch(() => null),
        getAppPreferences().catch(() => defaultPreferences),
      ]);

      if (!mounted) return;
      dispatch({ type: 'INIT_SUCCESS', payload: { creds, prefs } });

      const broadcastName = prefs.customDeviceName || creds?.deviceName || Constants.deviceName || 'Android Device';

      try {
        const ip = await peerDiscovery.getLocalIp();
        const serverStatus = await nativeServer.startServer(4545, broadcastName);
        if (mounted) {
          dispatch({
            type: 'SET_P2P_INFO',
            payload: {
              localIp: ip,
              port: serverStatus.port || 4545,
              isRunning: serverStatus.isRunning,
            },
          });
        }
      } catch (err) {
        console.warn('Native server auto-start note:', err);
      }

      if (creds) {
        socketService.connect(creds.serverUrl, creds.deviceToken);
        try {
          await checkServerHealth(creds.serverUrl);
          if (mounted) dispatch({ type: 'SET_SERVER_STATUS', payload: true });
        } catch {
          if (mounted) dispatch({ type: 'SET_SERVER_STATUS', payload: false });
        }
      }
    })();

    const unsubFile = nativeServer.onFileReceived((evt: DirectFileEvent) => {
      const directTransfer: Transfer = {
        id: `direct-file-${Date.now()}`,
        fileName: evt.fileName,
        fileSize: evt.fileSize,
        mimeType: 'application/octet-stream',
        direction: 'mobile-to-pc',
        status: 'completed',
        bytesTransferred: evt.fileSize,
        createdAt: new Date(evt.timestamp).toISOString(),
        completedAt: new Date(evt.timestamp).toISOString(),
        sourceDeviceId: evt.senderName,
        destinationDeviceId: 'me',
        storagePath: evt.filePath,
      } as Transfer;
      dispatch({ type: 'UPDATE_TRANSFER', payload: directTransfer });
      dispatch({
        type: 'SET_LATEST_DIRECT_DROP',
        payload: {
          type: 'file',
          name: evt.fileName,
          sender: evt.senderName,
          timestamp: evt.timestamp,
        },
      });
    });

    const unsubText = nativeServer.onTextReceived((evt: DirectTextEvent) => {
      dispatch({
        type: 'SET_LATEST_DIRECT_DROP',
        payload: {
          type: 'text',
          text: evt.text,
          sender: evt.senderName,
          timestamp: evt.timestamp,
        },
      });
    });

    return () => {
      mounted = false;
      unsubFile();
      unsubText();
      socketService.disconnect();
    };
  }, []);

  // Trigger silent auto-update check once initialized when enabled
  useEffect(() => {
    if (!state.isInitialized || hasAutoCheckedRef.current) return;
    hasAutoCheckedRef.current = true;
    if (state.preferences.autoCheckUpdates) {
      checkForAppUpdate().catch(() => {});
    }
  }, [state.isInitialized, state.preferences.autoCheckUpdates, checkForAppUpdate]);

  // Socket event subscriptions
  useEffect(() => {
    socketService.setCallbacks({
      onStatusChange: (status) => {
        dispatch({ type: 'SET_SOCKET_STATUS', payload: status });
        if (status === 'connected') {
          dispatch({ type: 'SET_SERVER_STATUS', payload: true });
        }
      },
      onTransferCreated: (transfer) => dispatch({ type: 'UPDATE_TRANSFER', payload: transfer }),
      onTransferAvailable: (transfer) => dispatch({ type: 'UPDATE_TRANSFER', payload: transfer }),
      onTransferCompleted: (transfer) => dispatch({ type: 'UPDATE_TRANSFER', payload: transfer }),
      onTransferProgress: (progress) => dispatch({ type: 'TRANSFER_PROGRESS', payload: progress }),
    });
  }, []);

  // Socket-aware & foreground-only transfer sync
  useEffect(() => {
    if (!state.isPaired) return;

    const syncIfActive = () => {
      if (appStateRef.current === 'active') {
        refreshTransfers();
        checkConnection();
      }
    };

    syncIfActive();
    const intervalMs = state.socketStatus === 'connected' ? 30_000 : 8_000;
    const interval = setInterval(syncIfActive, intervalMs);
    return () => clearInterval(interval);
  }, [state.isPaired, state.socketStatus, refreshTransfers, checkConnection]);

  // Foreground-only peer discovery scan + instant sync on resume
  useEffect(() => {
    scanNearbyPeers();
    const peerInterval = setInterval(() => {
      if (appStateRef.current === 'active') {
        scanNearbyPeers();
      }
    }, 45_000);

    const sub = RNAppState.addEventListener('change', (nextState) => {
      const wasBackground = appStateRef.current !== 'active';
      appStateRef.current = nextState;
      if (wasBackground && nextState === 'active') {
        scanNearbyPeers();
        if (state.isPaired) {
          refreshTransfers();
          checkConnection();
        }
      }
    });

    return () => {
      clearInterval(peerInterval);
      sub.remove();
    };
  }, [scanNearbyPeers, refreshTransfers, checkConnection, state.isPaired]);

  return (
    <AppContext.Provider
      value={{
        ...state,
        effectiveDeviceName,
        refreshTransfers,
        unpairDevice,
        checkConnection,
        setCredentialsAfterPairing,
        scanNearbyPeers,
        startMobileHost,
        stopMobileHost,
        clearLatestDirectDrop,
        updatePreferences,
        setCustomDeviceName,
        checkForAppUpdate,
        installAvailableUpdate,
        dismissUpdateVersion,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
