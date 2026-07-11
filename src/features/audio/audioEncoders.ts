import { Mp3Encoder } from '@breezystack/lamejs'
import type { RenderedAudio } from './audioProcessing'

export type AudioOutputFormat = 'wav' | 'mp3' | 'opus'

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index))
}

export function encodeWav(audio: RenderedAudio, bitDepth: 16 | 24 | 32): Blob {
  const channels = audio.channels.length
  const bytesPerSample = bitDepth / 8
  const dataSize = audio.length * channels * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const float = bitDepth === 32

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, float ? 3 : 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, audio.sampleRate, true)
  view.setUint32(28, audio.sampleRate * channels * bytesPerSample, true)
  view.setUint16(32, channels * bytesPerSample, true)
  view.setUint16(34, bitDepth, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let frame = 0; frame < audio.length; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, audio.channels[channel][frame] ?? 0))
      if (bitDepth === 16) {
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      } else if (bitDepth === 24) {
        const integer = Math.round(sample < 0 ? sample * 0x800000 : sample * 0x7fffff)
        view.setUint8(offset, integer & 0xff)
        view.setUint8(offset + 1, (integer >> 8) & 0xff)
        view.setUint8(offset + 2, (integer >> 16) & 0xff)
      } else {
        view.setFloat32(offset, sample, true)
      }
      offset += bytesPerSample
    }
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

function floatToInt16(channel: Float32Array, start: number, length: number): Int16Array {
  const result = new Int16Array(length)
  for (let index = 0; index < length; index += 1) {
    const sample = Math.max(-1, Math.min(1, channel[start + index] ?? 0))
    result[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return result
}

export async function encodeMp3(
  audio: RenderedAudio,
  bitrate: number,
  onProgress?: (progress: number) => void,
): Promise<Blob> {
  const channels = Math.min(2, audio.channels.length)
  const encoder = new Mp3Encoder(channels, audio.sampleRate, bitrate)
  const chunks: Uint8Array[] = []
  const blockSize = 1152
  for (let start = 0; start < audio.length; start += blockSize) {
    const length = Math.min(blockSize, audio.length - start)
    const left = floatToInt16(audio.channels[0], start, length)
    const right = channels === 2 ? floatToInt16(audio.channels[1], start, length) : undefined
    const encoded = encoder.encodeBuffer(left, right)
    if (encoded.length > 0) chunks.push(encoded)
    if (start % (blockSize * 48) === 0) {
      onProgress?.(start / audio.length)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
  }
  const flushed = encoder.flush()
  if (flushed.length > 0) chunks.push(flushed)
  onProgress?.(1)
  return new Blob(chunks, { type: 'audio/mpeg' })
}

function crcTable(): Uint32Array {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index << 24
    for (let bit = 0; bit < 8; bit += 1) value = value & 0x80000000 ? (value << 1) ^ 0x04c11db7 : value << 1
    table[index] = value >>> 0
  }
  return table
}

const OGG_CRC_TABLE = crcTable()

function oggCrc(data: Uint8Array): number {
  let crc = 0
  for (const byte of data) crc = ((crc << 8) ^ OGG_CRC_TABLE[((crc >>> 24) & 0xff) ^ byte]) >>> 0
  return crc
}

function writeUint64LE(view: DataView, offset: number, value: number): void {
  const low = value >>> 0
  const high = Math.floor(value / 0x1_0000_0000) >>> 0
  view.setUint32(offset, low, true)
  view.setUint32(offset + 4, high, true)
}

function oggPage(packet: Uint8Array, granule: number, serial: number, sequence: number, headerType: number): Uint8Array {
  const segments: number[] = []
  let remaining = packet.length
  while (remaining >= 255) {
    segments.push(255)
    remaining -= 255
  }
  segments.push(remaining)
  const page = new Uint8Array(27 + segments.length + packet.length)
  const view = new DataView(page.buffer)
  writeAscii(view, 0, 'OggS')
  view.setUint8(4, 0)
  view.setUint8(5, headerType)
  writeUint64LE(view, 6, granule)
  view.setUint32(14, serial, true)
  view.setUint32(18, sequence, true)
  view.setUint32(22, 0, true)
  view.setUint8(26, segments.length)
  page.set(segments, 27)
  page.set(packet, 27 + segments.length)
  view.setUint32(22, oggCrc(page), true)
  return page
}

function opusHead(channels: number, preSkip: number): Uint8Array {
  const packet = new Uint8Array(19)
  const view = new DataView(packet.buffer)
  writeAscii(view, 0, 'OpusHead')
  view.setUint8(8, 1)
  view.setUint8(9, channels)
  view.setUint16(10, preSkip, true)
  view.setUint32(12, 48_000, true)
  view.setInt16(16, 0, true)
  view.setUint8(18, 0)
  return packet
}

function opusTags(): Uint8Array {
  const vendor = new TextEncoder().encode('Local Creator Toolkit')
  const packet = new Uint8Array(8 + 4 + vendor.length + 4)
  const view = new DataView(packet.buffer)
  writeAscii(view, 0, 'OpusTags')
  view.setUint32(8, vendor.length, true)
  packet.set(vendor, 12)
  view.setUint32(12 + vendor.length, 0, true)
  return packet
}

export async function encodeOpus(
  audio: RenderedAudio,
  bitrate: number,
  onProgress?: (progress: number) => void,
): Promise<Blob> {
  if (!('AudioEncoder' in window) || !('AudioData' in window)) {
    throw new Error('このブラウザはOpus書き出しに必要なWebCodecsへ対応していません。WAVまたはMP3を選択してください。')
  }
  if (audio.sampleRate !== 48_000) throw new Error('Opus書き出しは48kHzで処理してください。')
  const channels = Math.min(2, audio.channels.length)
  const config: AudioEncoderConfig = { codec: 'opus', sampleRate: 48_000, numberOfChannels: channels, bitrate: bitrate * 1000 }
  const support = await AudioEncoder.isConfigSupported(config)
  if (!support.supported) throw new Error('この端末のWebCodecsはOpusエンコードへ対応していません。')

  const packets: Uint8Array[] = []
  let encoderError: Error | null = null
  const encoder = new AudioEncoder({
    output: (chunk) => {
      const packet = new Uint8Array(chunk.byteLength)
      chunk.copyTo(packet)
      packets.push(packet)
    },
    error: (error) => {
      encoderError = error
    },
  })
  encoder.configure(support.config ?? config)
  const frameSize = 960
  for (let start = 0; start < audio.length; start += frameSize) {
    const frames = Math.min(frameSize, audio.length - start)
    const planar = new Float32Array(frames * channels)
    for (let channel = 0; channel < channels; channel += 1) {
      planar.set(audio.channels[channel].subarray(start, start + frames), channel * frames)
    }
    const data = new AudioData({
      format: 'f32-planar',
      sampleRate: 48_000,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((start / 48_000) * 1_000_000),
      data: planar,
    })
    encoder.encode(data)
    data.close()
    if (start % (frameSize * 48) === 0) {
      onProgress?.(start / audio.length)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
  }
  await encoder.flush()
  encoder.close()
  if (encoderError) throw encoderError

  const serial = crypto.getRandomValues(new Uint32Array(1))[0]
  const preSkip = 312
  const pages: Uint8Array[] = [oggPage(opusHead(channels, preSkip), 0, serial, 0, 0x02), oggPage(opusTags(), 0, serial, 1, 0)]
  let granule = preSkip
  packets.forEach((packet, index) => {
    const isLast = index === packets.length - 1
    granule = isLast ? preSkip + audio.length : granule + frameSize
    pages.push(oggPage(packet, granule, serial, index + 2, isLast ? 0x04 : 0))
  })
  onProgress?.(1)
  return new Blob(pages, { type: 'audio/ogg;codecs=opus' })
}
