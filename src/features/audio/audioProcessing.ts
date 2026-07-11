import { clamp } from '../../utils/format'

export interface AudioTrack {
  id: string
  name: string
  channels: Float32Array[]
  sampleRate: number
  offset: number
  gain: number
  muted: boolean
  solo: boolean
  color: 'coral' | 'blue'
  sourceBytes: number
}

export interface TimeRange {
  start: number
  end: number
}

export interface SilenceOptions {
  thresholdDb: number
  minimumDuration: number
  padding: number
}

export interface RenderedAudio {
  channels: Float32Array[]
  sampleRate: number
  length: number
  duration: number
}

export function trackDuration(track: AudioTrack): number {
  return (track.channels[0]?.length ?? 0) / track.sampleRate
}

export function timelineDuration(tracks: AudioTrack[]): number {
  return Math.max(0, ...tracks.map((track) => track.offset + trackDuration(track)))
}

export function cloneTracks(tracks: AudioTrack[]): AudioTrack[] {
  return tracks.map((track) => ({ ...track, channels: track.channels.map((channel) => channel.slice()) }))
}

export async function decodeAudioFile(file: File, color: AudioTrack['color'] = 'coral'): Promise<AudioTrack> {
  const AudioContextClass = window.AudioContext
  const context = new AudioContextClass()
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer())
    return {
      id: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
      name: file.name,
      channels: Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) =>
        buffer.getChannelData(index).slice(),
      ),
      sampleRate: buffer.sampleRate,
      offset: 0,
      gain: 1,
      muted: false,
      solo: false,
      color,
      sourceBytes: file.size,
    }
  } catch {
    throw new Error(`${file.name}を読み込めませんでした。対応形式の音声ファイルか確認してください。`)
  } finally {
    await context.close()
  }
}

function localSampleRange(track: AudioTrack, range: TimeRange): [number, number] {
  const start = clamp(Math.round((range.start - track.offset) * track.sampleRate), 0, track.channels[0].length)
  const end = clamp(Math.round((range.end - track.offset) * track.sampleRate), 0, track.channels[0].length)
  return [Math.min(start, end), Math.max(start, end)]
}

export function deleteRange(track: AudioTrack, range: TimeRange): AudioTrack {
  const [start, end] = localSampleRange(track, range)
  if (end <= start) return track
  return {
    ...track,
    channels: track.channels.map((channel) => {
      const result = new Float32Array(channel.length - (end - start))
      result.set(channel.subarray(0, start))
      result.set(channel.subarray(end), start)
      return result
    }),
  }
}

export function trimToRange(track: AudioTrack, range: TimeRange): AudioTrack {
  const [start, end] = localSampleRange(track, range)
  if (end <= start) return track
  return {
    ...track,
    offset: Math.max(0, range.start),
    channels: track.channels.map((channel) => channel.slice(start, end)),
  }
}

export function applyGain(track: AudioTrack, range: TimeRange | null, gainDb: number): AudioTrack {
  const [start, end] = range ? localSampleRange(track, range) : [0, track.channels[0].length]
  const multiplier = 10 ** (gainDb / 20)
  return {
    ...track,
    channels: track.channels.map((channel) => {
      const result = channel.slice()
      for (let index = start; index < end; index += 1) result[index] = clamp(result[index] * multiplier, -1, 1)
      return result
    }),
  }
}

export function normalizeTrack(track: AudioTrack, peakDb = -1): AudioTrack {
  let peak = 0
  for (const channel of track.channels) {
    for (let index = 0; index < channel.length; index += 1) peak = Math.max(peak, Math.abs(channel[index]))
  }
  if (peak <= 0.000001) return track
  const target = 10 ** (peakDb / 20)
  const multiplier = target / peak
  return {
    ...track,
    channels: track.channels.map((channel) => {
      const result = new Float32Array(channel.length)
      for (let index = 0; index < channel.length; index += 1) result[index] = clamp(channel[index] * multiplier, -1, 1)
      return result
    }),
  }
}

export function applyFade(track: AudioTrack, range: TimeRange, direction: 'in' | 'out'): AudioTrack {
  const [start, end] = localSampleRange(track, range)
  const length = end - start
  if (length < 2) return track
  return {
    ...track,
    channels: track.channels.map((channel) => {
      const result = channel.slice()
      for (let index = start; index < end; index += 1) {
        const progress = (index - start) / (length - 1)
        result[index] *= direction === 'in' ? progress : 1 - progress
      }
      return result
    }),
  }
}

export function detectSilences(track: AudioTrack, options: SilenceOptions): TimeRange[] {
  const threshold = 10 ** (options.thresholdDb / 20)
  const minimumSamples = Math.max(1, Math.round(options.minimumDuration * track.sampleRate))
  const ranges: TimeRange[] = []
  let silenceStart = -1
  const length = track.channels[0]?.length ?? 0

  for (let index = 0; index <= length; index += 1) {
    let amplitude = 0
    if (index < length) {
      for (const channel of track.channels) amplitude = Math.max(amplitude, Math.abs(channel[index]))
    }
    const silent = index < length && amplitude < threshold
    if (silent && silenceStart < 0) silenceStart = index
    if ((!silent || index === length) && silenceStart >= 0) {
      if (index - silenceStart >= minimumSamples) {
        ranges.push({
          start: track.offset + silenceStart / track.sampleRate,
          end: track.offset + index / track.sampleRate,
        })
      }
      silenceStart = -1
    }
  }
  return ranges
}

export function removeSilences(
  track: AudioTrack,
  options: SilenceOptions,
): { track: AudioTrack; removed: number; ranges: TimeRange[] } {
  const ranges = detectSilences(track, options)
  if (ranges.length === 0) return { track, removed: 0, ranges }
  const paddingSamples = Math.round(options.padding * track.sampleRate)
  const removeRanges = ranges
    .map((range) => {
      const [start, end] = localSampleRange(track, range)
      return [start + paddingSamples, end - paddingSamples] as const
    })
    .filter(([start, end]) => end > start)

  const channels = track.channels.map((channel) => {
    const removedSamples = removeRanges.reduce((sum, [start, end]) => sum + end - start, 0)
    const result = new Float32Array(channel.length - removedSamples)
    let sourceOffset = 0
    let outputOffset = 0
    for (const [start, end] of removeRanges) {
      const segment = channel.subarray(sourceOffset, start)
      result.set(segment, outputOffset)
      outputOffset += segment.length
      sourceOffset = end
    }
    result.set(channel.subarray(sourceOffset), outputOffset)
    return result
  })
  const removed = removeRanges.reduce((sum, [start, end]) => sum + (end - start) / track.sampleRate, 0)
  return { track: { ...track, channels }, removed, ranges }
}

export function splitTrack(track: AudioTrack, time: number): [AudioTrack, AudioTrack] | null {
  const sample = Math.round((time - track.offset) * track.sampleRate)
  if (sample <= 0 || sample >= track.channels[0].length) return null
  const first: AudioTrack = {
    ...track,
    name: `${track.name} A`,
    channels: track.channels.map((channel) => channel.slice(0, sample)),
  }
  const second: AudioTrack = {
    ...track,
    id: `${track.id}-split-${crypto.randomUUID()}`,
    name: `${track.name} B`,
    channels: track.channels.map((channel) => channel.slice(sample)),
    offset: time,
    color: track.color === 'coral' ? 'blue' : 'coral',
  }
  return [first, second]
}

export function calculatePeak(track: AudioTrack): { peak: number; peakDb: number; clipping: number } {
  let peak = 0
  let clipping = 0
  for (const channel of track.channels) {
    for (let index = 0; index < channel.length; index += 1) {
      const value = Math.abs(channel[index] * track.gain)
      peak = Math.max(peak, value)
      if (value >= 0.999) clipping += 1
    }
  }
  return { peak, peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity, clipping }
}

export async function renderMix(
  tracks: AudioTrack[],
  sampleRate: number,
  channelCount: 1 | 2,
  range?: TimeRange,
): Promise<RenderedAudio> {
  const fullDuration = timelineDuration(tracks)
  const start = clamp(range?.start ?? 0, 0, fullDuration)
  const end = clamp(range?.end ?? fullDuration, start, fullDuration)
  const duration = Math.max(0.001, end - start)
  const length = Math.ceil(duration * sampleRate)
  const context = new OfflineAudioContext(channelCount, length, sampleRate)
  const hasSolo = tracks.some((track) => track.solo)

  for (const track of tracks) {
    if (track.muted || (hasSolo && !track.solo)) continue
    const buffer = context.createBuffer(track.channels.length, track.channels[0].length, track.sampleRate)
    track.channels.forEach((channel, index) => buffer.copyToChannel(channel, index))
    const source = context.createBufferSource()
    const gain = context.createGain()
    gain.gain.value = track.gain
    source.buffer = buffer
    source.connect(gain).connect(context.destination)
    const trackStart = track.offset
    const trackEnd = track.offset + trackDuration(track)
    if (trackEnd <= start || trackStart >= end) continue
    const when = Math.max(0, trackStart - start)
    const offset = Math.max(0, start - trackStart)
    const available = Math.min(trackDuration(track) - offset, duration - when)
    source.start(when, offset, Math.max(0, available))
  }

  const rendered = await context.startRendering()
  return {
    channels: Array.from({ length: channelCount }, (_, index) => rendered.getChannelData(index).slice()),
    sampleRate,
    length: rendered.length,
    duration: rendered.duration,
  }
}
