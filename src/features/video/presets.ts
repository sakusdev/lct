import type { VideoSettings } from './videoProcessor'

export const defaultVideoSettings: VideoSettings = {
  container: 'webm',
  codec: 'vp9',
  width: 1920,
  height: 1080,
  keepSourceSize: false,
  allowUpscale: false,
  fit: 'contain',
  rotation: 0,
  frameRate: 30,
  videoBitrate: 6_000,
  audioBitrate: 192,
  mute: false,
  start: 0,
  end: 0,
  background: '#000000',
  filenameTemplate: '{name}-optimized',
}

export const videoPresets = [
  { id: 'web', label: 'Web掲載用', description: 'フルHD・軽量なWebM', badge: '1080p · 4Mbps', settings: { container: 'webm', codec: 'vp9', width: 1920, height: 1080, videoBitrate: 4_000, audioBitrate: 160, frameRate: 30, fit: 'contain' } },
  { id: 'social', label: 'SNS投稿用', description: '高画質で共有しやすい設定', badge: '1080p · 6Mbps', settings: { container: 'mp4', codec: 'h264', width: 1920, height: 1080, videoBitrate: 6_000, audioBitrate: 192, frameRate: 30, fit: 'contain' } },
  { id: 'chat', label: 'チャット共有用', description: '通信量を抑えた720p', badge: '720p · 1.8Mbps', settings: { container: 'webm', codec: 'vp9', width: 1280, height: 720, videoBitrate: 1_800, audioBitrate: 96, frameRate: 30, fit: 'contain' } },
  { id: 'vertical', label: '縦動画用', description: '中央を9:16へクロップ', badge: '1080 × 1920', settings: { container: 'mp4', codec: 'h264', width: 1080, height: 1920, videoBitrate: 6_000, audioBitrate: 160, frameRate: 30, fit: 'cover' } },
  { id: 'preview', label: '軽量プレビュー', description: '確認用の小さな動画', badge: '480p · 900kbps', settings: { container: 'webm', codec: 'vp8', width: 854, height: 480, videoBitrate: 900, audioBitrate: 64, frameRate: 24, fit: 'contain' } },
] satisfies Array<{ id: string; label: string; description: string; badge: string; settings: Partial<VideoSettings> }>
