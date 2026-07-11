import type { ImageSettings } from './imageProcessor'

export const defaultImageSettings: ImageSettings = {
  format: 'image/webp',
  resizeMode: 'max',
  maxEdge: 1920,
  width: 1280,
  height: 720,
  percent: 100,
  fit: 'cover',
  background: 'transparent',
  quality: 0.84,
  targetBytes: null,
  targetStrategy: 'balanced',
  minimumQuality: 0.62,
  allowUpscale: false,
  rotation: 0,
  flipHorizontal: false,
  flipVertical: false,
  filenameTemplate: '{name}-optimized',
}

export interface ImagePreset {
  id: string
  label: string
  description: string
  badge: string
  settings: Partial<ImageSettings>
}

export const imagePresets: ImagePreset[] = [
  {
    id: 'web',
    label: 'Web掲載用',
    description: '見た目を保ちながら軽量なWebPへ',
    badge: '1920px · WebP',
    settings: { format: 'image/webp', maxEdge: 1920, quality: 0.82, targetBytes: null },
  },
  {
    id: 'social',
    label: 'SNS投稿用',
    description: '大きすぎる画像を投稿しやすいサイズへ',
    badge: '2048px · 高画質',
    settings: { format: 'image/jpeg', maxEdge: 2048, quality: 0.88, background: '#ffffff', targetBytes: null },
  },
  {
    id: 'mail',
    label: 'メール添付用',
    description: '複数枚でも送りやすい1MB以下を目標',
    badge: '≤ 1 MB',
    settings: {
      format: 'image/jpeg',
      maxEdge: 1600,
      quality: 0.78,
      background: '#ffffff',
      targetBytes: 1_000_000,
      targetStrategy: 'guarantee',
    },
  },
  {
    id: 'thumbnail',
    label: 'サムネイル用',
    description: '中央を16:9で切り抜いて統一',
    badge: '1280 × 720',
    settings: {
      format: 'image/webp',
      resizeMode: 'exact',
      width: 1280,
      height: 720,
      fit: 'cover',
      quality: 0.86,
      targetBytes: null,
    },
  },
  {
    id: 'archive',
    label: '高画質保存用',
    description: '解像度を保ち、高品質で再保存',
    badge: '原寸 · 94%',
    settings: { format: 'image/webp', maxEdge: 99_999, quality: 0.94, targetBytes: null },
  },
]
