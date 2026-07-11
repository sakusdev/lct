import { baseName, extensionForMime, sanitizeFilename } from '../../utils/format'

export type ImageFormat = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif'
export type ImageFit = 'contain' | 'cover' | 'stretch'
export type TargetStrategy = 'quality' | 'balanced' | 'guarantee'

export interface ImageSettings {
  format: ImageFormat
  resizeMode: 'max' | 'exact' | 'percent'
  maxEdge: number
  width: number
  height: number
  percent: number
  fit: ImageFit
  background: string
  quality: number
  targetBytes: number | null
  targetStrategy: TargetStrategy
  minimumQuality: number
  allowUpscale: boolean
  rotation: 0 | 90 | 180 | 270
  flipHorizontal: boolean
  flipVertical: boolean
  filenameTemplate: string
}

export interface ImageResult {
  id: string
  source: File
  blob: Blob
  filename: string
  originalWidth: number
  originalHeight: number
  width: number
  height: number
  warnings: string[]
}

export interface ImageProbe {
  width: number
  height: number
}

interface LoadedImage extends ImageProbe {
  source: CanvasImageSource
  close: () => void
}

const MAX_CANVAS_EDGE = 16_384

async function loadImage(file: File): Promise<LoadedImage> {
  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() }
  }

  const url = URL.createObjectURL(file)
  const image = new Image()
  image.decoding = 'async'
  image.src = url
  await image.decode()
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
    source: image,
    close: () => URL.revokeObjectURL(url),
  }
}

export async function probeImage(file: File): Promise<ImageProbe> {
  const loaded = await loadImage(file)
  try {
    return { width: loaded.width, height: loaded.height }
  } finally {
    loaded.close()
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

function orientImage(image: LoadedImage, settings: ImageSettings): HTMLCanvasElement {
  const swapsAxes = settings.rotation === 90 || settings.rotation === 270
  const canvas = createCanvas(swapsAxes ? image.height : image.width, swapsAxes ? image.width : image.height)
  const context = canvas.getContext('2d', { alpha: true })
  if (!context) throw new Error('このブラウザではCanvasを利用できません。')

  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((settings.rotation * Math.PI) / 180)
  context.scale(settings.flipHorizontal ? -1 : 1, settings.flipVertical ? -1 : 1)
  context.drawImage(image.source, -image.width / 2, -image.height / 2, image.width, image.height)
  return canvas
}

function boundedDimensions(sourceWidth: number, sourceHeight: number, settings: ImageSettings): [number, number] {
  let width: number
  let height: number

  if (settings.resizeMode === 'exact') {
    width = settings.width
    height = settings.height
  } else if (settings.resizeMode === 'percent') {
    width = sourceWidth * (settings.percent / 100)
    height = sourceHeight * (settings.percent / 100)
  } else {
    const ratio = settings.maxEdge / Math.max(sourceWidth, sourceHeight)
    const scale = settings.allowUpscale ? ratio : Math.min(1, ratio)
    width = sourceWidth * scale
    height = sourceHeight * scale
  }

  if (!settings.allowUpscale && settings.resizeMode === 'exact' && settings.fit !== 'contain') {
    const scale = Math.min(1, sourceWidth / width, sourceHeight / height)
    width *= scale
    height *= scale
  }

  const edgeScale = Math.min(1, MAX_CANVAS_EDGE / Math.max(width, height))
  return [Math.max(1, Math.round(width * edgeScale)), Math.max(1, Math.round(height * edgeScale))]
}

function renderOutput(oriented: HTMLCanvasElement, settings: ImageSettings): HTMLCanvasElement {
  const [width, height] = boundedDimensions(oriented.width, oriented.height, settings)
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d', { alpha: settings.format !== 'image/jpeg' })
  if (!context) throw new Error('画像処理を開始できませんでした。')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'

  if (settings.format === 'image/jpeg' || settings.background !== 'transparent') {
    context.fillStyle = settings.background === 'transparent' ? '#ffffff' : settings.background
    context.fillRect(0, 0, width, height)
  }

  if (settings.resizeMode !== 'exact' || settings.fit === 'stretch') {
    context.drawImage(oriented, 0, 0, width, height)
    return canvas
  }

  const sourceRatio = oriented.width / oriented.height
  const targetRatio = width / height
  if (settings.fit === 'cover') {
    let sx = 0
    let sy = 0
    let sw = oriented.width
    let sh = oriented.height
    if (sourceRatio > targetRatio) {
      sw = oriented.height * targetRatio
      sx = (oriented.width - sw) / 2
    } else {
      sh = oriented.width / targetRatio
      sy = (oriented.height - sh) / 2
    }
    context.drawImage(oriented, sx, sy, sw, sh, 0, 0, width, height)
  } else {
    const scale = Math.min(width / oriented.width, height / oriented.height)
    const drawWidth = oriented.width * scale
    const drawHeight = oriented.height * scale
    context.drawImage(oriented, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)
  }
  return canvas
}

function encodeCanvas(canvas: HTMLCanvasElement, format: ImageFormat, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error(`${extensionForMime(format).toUpperCase()}への変換はこのブラウザで利用できません。`))
        else resolve(blob)
      },
      format,
      quality,
    )
  })
}

function downscaleCanvas(source: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  const canvas = createCanvas(source.width * scale, source.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('画像の縮小に失敗しました。')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function encodeToTarget(
  initialCanvas: HTMLCanvasElement,
  settings: ImageSettings,
): Promise<{ blob: Blob; canvas: HTMLCanvasElement; warnings: string[] }> {
  const warnings: string[] = []
  const target = settings.targetBytes
  let canvas = initialCanvas
  let blob = await encodeCanvas(canvas, settings.format, settings.quality)
  if (!target || blob.size <= target) return { blob, canvas, warnings }

  const lossy = settings.format !== 'image/png'
  if (lossy) {
    let low = settings.minimumQuality
    let high = settings.quality
    let best: Blob | null = null
    for (let iteration = 0; iteration < 8; iteration += 1) {
      const quality = (low + high) / 2
      const candidate = await encodeCanvas(canvas, settings.format, quality)
      if (candidate.size <= target) {
        best = candidate
        low = quality
      } else {
        high = quality
      }
    }
    blob = best ?? (await encodeCanvas(canvas, settings.format, settings.minimumQuality))
    if (blob.size <= target) return { blob, canvas, warnings }
  }

  if (settings.targetStrategy === 'quality') {
    warnings.push('画質優先のため、指定容量を超えています。バランスまたは「必ず収める」を選ぶと解像度も調整します。')
    return { blob, canvas, warnings }
  }

  const scaleStep = settings.targetStrategy === 'guarantee' ? 0.82 : 0.9
  let attempts = 0
  while (blob.size > target && Math.min(canvas.width, canvas.height) > 128 && attempts < 18) {
    const predicted = Math.sqrt(target / blob.size) * 0.98
    const scale = Math.max(0.65, Math.min(scaleStep, predicted))
    canvas = downscaleCanvas(canvas, scale)
    blob = await encodeCanvas(canvas, settings.format, lossy ? settings.minimumQuality : settings.quality)
    attempts += 1
  }

  if (blob.size > target) warnings.push('ブラウザのエンコーダーでは指定容量まで縮小できませんでした。')
  else warnings.push(`指定容量に収めるため、解像度を${canvas.width}×${canvas.height}pxへ調整しました。`)
  return { blob, canvas, warnings }
}

function outputName(sourceName: string, template: string, format: ImageFormat, index: number): string {
  const name = sanitizeFilename(baseName(sourceName))
  const rendered = template
    .replaceAll('{name}', name)
    .replaceAll('{index}', String(index + 1).padStart(2, '0'))
  return `${sanitizeFilename(rendered)}.${extensionForMime(format)}`
}

export async function processImage(file: File, settings: ImageSettings, index = 0): Promise<ImageResult> {
  const loaded = await loadImage(file)
  try {
    if (loaded.width * loaded.height > 100_000_000) {
      throw new Error('1億ピクセルを超える画像は、安全のため処理できません。先に解像度を下げてください。')
    }
    const oriented = orientImage(loaded, settings)
    const output = renderOutput(oriented, settings)
    const encoded = await encodeToTarget(output, settings)
    const warnings = [...encoded.warnings]
    if (file.type === 'image/gif') warnings.push('アニメーションGIFは先頭フレームのみ処理しました。')
    if (output.width >= MAX_CANVAS_EDGE || output.height >= MAX_CANVAS_EDGE) {
      warnings.push(`ブラウザの制限に合わせて最大辺を${MAX_CANVAS_EDGE}pxにしました。`)
    }
    return {
      id: `${file.name}-${file.lastModified}-${index}`,
      source: file,
      blob: encoded.blob,
      filename: outputName(file.name, settings.filenameTemplate, settings.format, index),
      originalWidth: loaded.width,
      originalHeight: loaded.height,
      width: encoded.canvas.width,
      height: encoded.canvas.height,
      warnings,
    }
  } finally {
    loaded.close()
  }
}

export function canEncodeImage(format: ImageFormat): boolean {
  const canvas = createCanvas(1, 1)
  return canvas.toDataURL(format).startsWith(`data:${format}`)
}
