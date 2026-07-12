import { baseName, sanitizeFilename } from '../../utils/format'
import { GIFEncoder, applyPalette, quantize } from 'gifenc'

export type VideoContainer = 'webm' | 'mp4'
export type VideoCodec = 'vp9' | 'vp8' | 'h264'

export interface VideoMetadata {
  duration: number
  width: number
  height: number
  size: number
  type: string
}

export interface VideoSettings {
  container: VideoContainer
  codec: VideoCodec
  width: number
  height: number
  keepSourceSize: boolean
  allowUpscale: boolean
  fit: 'contain' | 'cover' | 'stretch'
  rotation: 0 | 90 | 180 | 270
  frameRate: 24 | 30 | 60
  videoBitrate: number
  audioBitrate: number
  mute: boolean
  start: number
  end: number
  background: string
  filenameTemplate: string
}

export interface VideoProcessResult {
  blob: Blob
  filename: string
  mimeType: string
  width: number
  height: number
  duration: number
  warnings: string[]
}

export interface AudioExtractResult {
  blob: Blob
  filename: string
  mimeType: string
}

function once(target: EventTarget, event: string): Promise<Event> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      target.removeEventListener(event, success)
      target.removeEventListener('error', failure)
    }
    const success = (value: Event) => { cleanup(); resolve(value) }
    const failure = () => { cleanup(); reject(new Error('メディアファイルを読み込めませんでした。')) }
    target.addEventListener(event, success, { once: true })
    target.addEventListener('error', failure, { once: true })
  })
}

async function videoElement(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  video.src = url
  video.preload = 'auto'
  video.playsInline = true
  await once(video, 'loadedmetadata')
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await once(video, 'loadeddata')
  return { video, url }
}

export async function probeVideo(file: File): Promise<VideoMetadata> {
  const loaded = await videoElement(file)
  try {
    return {
      duration: loaded.video.duration,
      width: loaded.video.videoWidth,
      height: loaded.video.videoHeight,
      size: file.size,
      type: file.type,
    }
  } finally {
    loaded.video.src = ''
    URL.revokeObjectURL(loaded.url)
  }
}

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value))
  return rounded % 2 === 0 ? rounded : rounded - 1
}

export function outputDimensions(metadata: Pick<VideoMetadata, 'width' | 'height'>, settings: VideoSettings): [number, number] {
  const rotated = settings.rotation === 90 || settings.rotation === 270
  const sourceWidth = rotated ? metadata.height : metadata.width
  const sourceHeight = rotated ? metadata.width : metadata.height
  if (settings.keepSourceSize) return [even(sourceWidth), even(sourceHeight)]
  if (!settings.allowUpscale && settings.width * settings.height > sourceWidth * sourceHeight) {
    const scale = Math.sqrt((sourceWidth * sourceHeight) / (settings.width * settings.height))
    return [even(settings.width * scale), even(settings.height * scale)]
  }
  return [even(settings.width), even(settings.height)]
}

export function calculateTargetVideoBitrate(targetBytes: number, duration: number, audioKbps: number): number {
  if (targetBytes <= 0 || duration <= 0) return 300
  const totalKbps = (targetBytes * 8) / duration / 1000
  return Math.max(300, Math.floor(totalKbps - audioKbps - 24))
}

export function estimatedVideoSize(duration: number, videoKbps: number, audioKbps: number, muted: boolean): number {
  return Math.max(0, duration) * (videoKbps + (muted ? 0 : audioKbps)) * 1000 / 8
}

export function preferredVideoMime(container: VideoContainer, codec: VideoCodec): string | null {
  if (!window.MediaRecorder) return null
  const candidates = container === 'mp4'
    ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/mp4']
    : codec === 'vp8'
      ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8,opus', 'video/webm']
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? null
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 0.01) return Promise.resolve()
  const promise = once(video, 'seeked').then(() => undefined)
  video.currentTime = time
  return promise
}

function drawOriented(
  video: HTMLVideoElement,
  oriented: HTMLCanvasElement,
  output: HTMLCanvasElement,
  settings: VideoSettings,
): void {
  const orientedContext = oriented.getContext('2d')
  const outputContext = output.getContext('2d')
  if (!orientedContext || !outputContext) return
  orientedContext.clearRect(0, 0, oriented.width, oriented.height)
  orientedContext.save()
  orientedContext.translate(oriented.width / 2, oriented.height / 2)
  orientedContext.rotate(settings.rotation * Math.PI / 180)
  const swapsAxes = settings.rotation === 90 || settings.rotation === 270
  const drawWidth = swapsAxes ? oriented.height : oriented.width
  const drawHeight = swapsAxes ? oriented.width : oriented.height
  orientedContext.drawImage(video, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
  orientedContext.restore()

  outputContext.fillStyle = settings.background
  outputContext.fillRect(0, 0, output.width, output.height)
  outputContext.imageSmoothingEnabled = true
  outputContext.imageSmoothingQuality = 'high'
  if (settings.fit === 'stretch') {
    outputContext.drawImage(oriented, 0, 0, output.width, output.height)
    return
  }
  const sourceRatio = oriented.width / oriented.height
  const outputRatio = output.width / output.height
  if (settings.fit === 'cover') {
    let sx = 0
    let sy = 0
    let sw = oriented.width
    let sh = oriented.height
    if (sourceRatio > outputRatio) {
      sw = oriented.height * outputRatio
      sx = (oriented.width - sw) / 2
    } else {
      sh = oriented.width / outputRatio
      sy = (oriented.height - sh) / 2
    }
    outputContext.drawImage(oriented, sx, sy, sw, sh, 0, 0, output.width, output.height)
    return
  }
  const scale = Math.min(output.width / oriented.width, output.height / oriented.height)
  const width = oriented.width * scale
  const height = oriented.height * scale
  outputContext.drawImage(oriented, (output.width - width) / 2, (output.height - height) / 2, width, height)
}

export async function processVideo(
  file: File,
  metadata: VideoMetadata,
  settings: VideoSettings,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
): Promise<VideoProcessResult> {
  if (!HTMLCanvasElement.prototype.captureStream || !window.MediaRecorder) {
    throw new Error('このブラウザはローカル動画変換に必要なMediaStream APIへ対応していません。')
  }
  const mimeType = preferredVideoMime(settings.container, settings.codec)
  if (!mimeType) throw new Error(`${settings.container.toUpperCase()}書き出しは、このブラウザでは利用できません。`)
  const [width, height] = outputDimensions(metadata, settings)
  const loaded = await videoElement(file)
  const { video } = loaded
  const swapsAxes = settings.rotation === 90 || settings.rotation === 270
  const oriented = document.createElement('canvas')
  oriented.width = swapsAxes ? metadata.height : metadata.width
  oriented.height = swapsAxes ? metadata.width : metadata.height
  const output = document.createElement('canvas')
  output.width = width
  output.height = height
  const canvasStream = output.captureStream(settings.frameRate)
  let audioContext: AudioContext | null = null
  let mediaSource: MediaElementAudioSourceNode | null = null
  const streamTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()]
  if (!settings.mute) {
    audioContext = new AudioContext()
    await audioContext.resume()
    mediaSource = audioContext.createMediaElementSource(video)
    const destination = audioContext.createMediaStreamDestination()
    mediaSource.connect(destination)
    streamTracks.push(...destination.stream.getAudioTracks())
  } else {
    video.muted = true
  }
  const outputStream = new MediaStream(streamTracks)
  const recorder = new MediaRecorder(outputStream, {
    mimeType,
    videoBitsPerSecond: settings.videoBitrate * 1000,
    audioBitsPerSecond: settings.audioBitrate * 1000,
  })
  const chunks: Blob[] = []
  const start = Math.max(0, Math.min(settings.start, metadata.duration))
  const end = Math.max(start + 0.05, Math.min(settings.end, metadata.duration))
  let frameRequest = 0
  let interval = 0
  let aborted = false

  try {
    await seek(video, start)
    drawOriented(video, oriented, output, settings)
    const result = await new Promise<Blob>((resolve, reject) => {
      let finishing = false
      const finish = () => {
        if (finishing) return
        finishing = true
        video.pause()
        drawOriented(video, oriented, output, settings)
        if (recorder.state === 'recording') {
          try { recorder.requestData() } catch { /* Some encoders flush only on stop. */ }
          window.setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop() }, 220)
        } else if (recorder.state !== 'inactive') recorder.stop()
      }
      const draw = () => {
        drawOriented(video, oriented, output, settings)
        onProgress?.(Math.min(1, Math.max(0, (video.currentTime - start) / (end - start))))
        if (video.currentTime >= end || video.ended) finish()
        else if ('requestVideoFrameCallback' in video) frameRequest = video.requestVideoFrameCallback(() => draw())
      }
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => reject(new Error('ブラウザの動画エンコーダーが処理を停止しました。'))
      recorder.onstop = () => {
        if (aborted) reject(new DOMException('処理を中断しました。', 'AbortError'))
        else {
          const blob = new Blob(chunks, { type: mimeType })
          if (!blob.size) reject(new Error('動画エンコーダーが空の結果を返しました。解像度または形式を変更して再試行してください。'))
          else resolve(blob)
        }
      }
      signal?.addEventListener('abort', () => { aborted = true; finish() }, { once: true })
      video.addEventListener('ended', finish, { once: true })
      video.addEventListener('timeupdate', () => { if (video.currentTime >= end - 0.02) finish() })
      recorder.start(250)
      if ('requestVideoFrameCallback' in video) frameRequest = video.requestVideoFrameCallback(() => draw())
      else interval = window.setInterval(draw, 1000 / settings.frameRate)
      void video.play().catch(() => reject(new Error('動画の再生を開始できませんでした。画面を操作してから再試行してください。')))
    })
    onProgress?.(1)
    const extension = mimeType.includes('mp4') ? 'mp4' : 'webm'
    const warnings: string[] = []
    if (settings.container === 'mp4' && extension !== 'mp4') warnings.push('MP4が利用できないためWebMで書き出しました。')
    return {
      blob: result,
      filename: `${sanitizeFilename(settings.filenameTemplate.replaceAll('{name}', sanitizeFilename(baseName(file.name))))}.${extension}`,
      mimeType,
      width,
      height,
      duration: end - start,
      warnings,
    }
  } finally {
    if (recorder.state !== 'inactive') {
      try { recorder.stop() } catch { /* Recorder may already be shutting down. */ }
    }
    if (frameRequest && 'cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(frameRequest)
    if (interval) window.clearInterval(interval)
    outputStream.getTracks().forEach((track) => track.stop())
    mediaSource?.disconnect()
    if (audioContext) await audioContext.close()
    video.pause()
    video.src = ''
    URL.revokeObjectURL(loaded.url)
  }
}

export async function captureThumbnail(file: File, time: number, maxWidth = 1280): Promise<Blob> {
  const loaded = await videoElement(file)
  try {
    await seek(loaded.video, Math.max(0, Math.min(time, loaded.video.duration)))
    const scale = Math.min(1, maxWidth / loaded.video.videoWidth)
    const canvas = document.createElement('canvas')
    canvas.width = even(loaded.video.videoWidth * scale)
    canvas.height = even(loaded.video.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('サムネイルを生成できませんでした。')
    context.drawImage(loaded.video, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('サムネイルを生成できませんでした。')), 'image/jpeg', 0.9))
  } finally {
    loaded.video.src = ''
    URL.revokeObjectURL(loaded.url)
  }
}

export async function createGif(
  file: File,
  metadata: VideoMetadata,
  start: number,
  end: number,
  width = 480,
  fps = 10,
  onProgress?: (progress: number) => void,
): Promise<Blob> {
  const safeStart = Math.max(0, Math.min(start, metadata.duration))
  const safeEnd = Math.max(safeStart + 0.05, Math.min(end, metadata.duration))
  const duration = safeEnd - safeStart
  if (duration > 12) throw new Error('GIFは12秒以内の範囲を選択してください。')
  const safeFps = Math.max(2, Math.min(15, fps))
  const frameCount = Math.min(150, Math.max(1, Math.ceil(duration * safeFps)))
  const outputWidth = even(Math.min(800, Math.max(120, width)))
  const outputHeight = even(outputWidth * metadata.height / metadata.width)
  const loaded = await videoElement(file)
  const canvas = document.createElement('canvas')
  canvas.width = outputWidth
  canvas.height = outputHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('GIF用のCanvasを開始できませんでした。')
  const gif = GIFEncoder()
  try {
    for (let index = 0; index < frameCount; index += 1) {
      const time = Math.min(safeEnd - 0.001, safeStart + index / safeFps)
      await seek(loaded.video, time)
      context.drawImage(loaded.video, 0, 0, outputWidth, outputHeight)
      const rgba = context.getImageData(0, 0, outputWidth, outputHeight).data
      const palette = quantize(rgba, 256)
      const indexed = applyPalette(rgba, palette)
      gif.writeFrame(indexed, outputWidth, outputHeight, { palette, delay: Math.round(1000 / safeFps), repeat: 0 })
      onProgress?.((index + 1) / frameCount)
      if (index % 3 === 0) await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
    gif.finish()
    const bytes = gif.bytes()
    return new Blob([bytes.slice().buffer], { type: 'image/gif' })
  } finally {
    loaded.video.src = ''
    URL.revokeObjectURL(loaded.url)
  }
}

export async function extractAudio(
  file: File,
  metadata: VideoMetadata,
  start: number,
  end: number,
  onProgress?: (progress: number) => void,
): Promise<AudioExtractResult> {
  const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type))
  if (!mimeType) throw new Error('このブラウザは動画からの音声書き出しに対応していません。')
  const loaded = await videoElement(file)
  const context = new AudioContext()
  await context.resume()
  const source = context.createMediaElementSource(loaded.video)
  const destination = context.createMediaStreamDestination()
  source.connect(destination)
  const recorder = new MediaRecorder(destination.stream, { mimeType, audioBitsPerSecond: 192_000 })
  const chunks: Blob[] = []
  const safeStart = Math.max(0, Math.min(start, metadata.duration))
  const safeEnd = Math.max(safeStart + 0.05, Math.min(end, metadata.duration))
  try {
    await seek(loaded.video, safeStart)
    const blob = await new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => reject(new Error('音声の抽出中にエンコーダーが停止しました。'))
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
      const update = () => {
        onProgress?.((loaded.video.currentTime - safeStart) / (safeEnd - safeStart))
        if (loaded.video.currentTime >= safeEnd || loaded.video.ended) {
          loaded.video.pause()
          if (recorder.state !== 'inactive') recorder.stop()
        }
      }
      loaded.video.addEventListener('timeupdate', update)
      recorder.start(500)
      void loaded.video.play().catch(() => reject(new Error('動画の再生を開始できませんでした。')))
    })
    const extension = mimeType.includes('ogg') ? 'opus' : mimeType.includes('mp4') ? 'm4a' : 'webm'
    return { blob, mimeType, filename: `${sanitizeFilename(baseName(file.name))}-audio.${extension}` }
  } finally {
    destination.stream.getTracks().forEach((track) => track.stop())
    source.disconnect()
    await context.close()
    loaded.video.pause()
    loaded.video.src = ''
    URL.revokeObjectURL(loaded.url)
  }
}
