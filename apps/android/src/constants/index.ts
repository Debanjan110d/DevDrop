export const STORAGE_KEYS = {
  SERVER_URL: 'devdrop_server_url',
  DEVICE_ID: 'devdrop_device_id',
  DEVICE_TOKEN: 'devdrop_device_token',
  DEVICE_NAME: 'devdrop_device_name',
  PAIRED_AT: 'devdrop_paired_at',
  PC_NAME: 'devdrop_pc_name',
  CUSTOM_DEVICE_NAME: 'devdrop_custom_device_name',
  AUTO_CHECK_UPDATES: 'devdrop_auto_check_updates',
  AUTO_DOWNLOAD_UPDATES: 'devdrop_auto_download_updates',
  LAST_UPDATE_CHECK: 'devdrop_last_update_check',
  SKIPPED_VERSION: 'devdrop_skipped_version',
} as const;

export const DEFAULT_PORT = 4545;
export const FALLBACK_APP_VERSION = '1.2.0';
export const FALLBACK_VERSION_CODE = 2;

export const COLORS = {
  background: '#090d16',
  surface: '#0f1623',
  card: '#111827',
  cardElevated: '#172033',
  cardBorder: '#1f2937',
  text: '#f8fafc',
  textSecondary: '#cbd5e1',
  textMuted: '#94a3b8',
  primary: '#6366f1',
  primaryLight: '#818cf8',
  primaryHover: '#4f46e5',
  accent: '#38bdf8',
  success: '#10b981',
  warning: '#f59e0b',
  chaiGold: '#FFC436',
  chaiInk: '#18181B',
  danger: '#ef4444',
  border: '#334155',
} as const;
