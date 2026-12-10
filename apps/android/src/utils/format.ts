export type FileCategory = 'all' | 'image' | 'video' | 'doc' | 'apk' | 'audio' | 'archive' | 'code';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatRelativeTime(timestamp: number | string): string {
  const ts = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp;
  if (!ts || Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function getFileCategory(fileName: string, mimeType?: string): FileCategory {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'svg'].includes(ext) || mimeType?.startsWith('image/')) {
    return 'image';
  }
  if (['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext) || mimeType?.startsWith('video/')) {
    return 'video';
  }
  if (['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a'].includes(ext) || mimeType?.startsWith('audio/')) {
    return 'audio';
  }
  if (ext === 'apk') return 'apk';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext)) return 'archive';
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv'].includes(ext)) {
    return 'doc';
  }
  if (['ts', 'tsx', 'js', 'jsx', 'py', 'kt', 'java', 'json', 'html', 'css', 'xml', 'sh'].includes(ext)) {
    return 'code';
  }
  return 'all';
}

export function getFileBadge(fileName: string, mimeType?: string): { icon: string; color: string; bg: string } {
  const cat = getFileCategory(fileName, mimeType);
  switch (cat) {
    case 'image':
      return { icon: '🖼️', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)' };
    case 'video':
      return { icon: '🎬', color: '#f472b6', bg: 'rgba(244, 114, 182, 0.14)' };
    case 'audio':
      return { icon: '🎵', color: '#a78bfa', bg: 'rgba(167, 139, 250, 0.14)' };
    case 'apk':
      return { icon: '🤖', color: '#34d399', bg: 'rgba(52, 211, 153, 0.14)' };
    case 'archive':
      return { icon: '📦', color: '#fbbf24', bg: 'rgba(251, 191, 36, 0.14)' };
    case 'doc':
      return { icon: '📕', color: '#fb7185', bg: 'rgba(251, 113, 133, 0.14)' };
    case 'code':
      return { icon: '💻', color: '#818cf8', bg: 'rgba(129, 140, 248, 0.14)' };
    default:
      return { icon: '📄', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.14)' };
  }
}
