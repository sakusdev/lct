import { describe, expect, it } from 'vitest'
import { applyFade, deleteRange, detectSilences, normalizeTrack, type AudioTrack } from './audioProcessing'
import { encodeWav } from './audioEncoders'

function track(samples: number[], sampleRate = 10): AudioTrack {
  return {
    id: 'test',
    name: 'test.wav',
    channels: [Float32Array.from(samples)],
    sampleRate,
    offset: 0,
    gain: 1,
    muted: false,
    solo: false,
    color: 'coral',
    sourceBytes: 0,
  }
}

describe('audio editing', () => {
  it('deletes a selected range', () => {
    const edited = deleteRange(track([0, 1, 2, 3, 4]), { start: 0.1, end: 0.3 })
    expect([...edited.channels[0]]).toEqual([0, 3, 4])
  })

  it('applies fades and normalisation', () => {
    const faded = applyFade(track([1, 1, 1]), { start: 0, end: 0.3 }, 'in')
    expect(faded.channels[0][0]).toBe(0)
    const normalised = normalizeTrack(track([0.25, -0.5]), 0)
    expect(normalised.channels[0][1]).toBeCloseTo(-1)
  })

  it('detects sustained silence', () => {
    const ranges = detectSilences(track([0, 0, 0, 0, 1]), { thresholdDb: -40, minimumDuration: 0.3, padding: 0 })
    expect(ranges).toEqual([{ start: 0, end: 0.4 }])
  })

  it('writes a valid PCM WAV container', async () => {
    const blob = encodeWav({ channels: [Float32Array.from([0, 0.5, -0.5])], sampleRate: 48_000, length: 3, duration: 3 / 48_000 }, 16)
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(blob)
    })
    const bytes = new Uint8Array(buffer)
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(bytes.slice(8, 12))).toBe('WAVE')
  })
})
