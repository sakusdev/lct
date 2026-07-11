import { describe, expect, it } from 'vitest'
import { baseName, fileKind, formatBytes, formatDuration, sanitizeFilename } from './format'

describe('format utilities', () => {
  it('formats byte and time values for the UI', () => {
    expect(formatBytes(1_048_576)).toBe('1.0 MB')
    expect(formatDuration(65.125, true)).toBe('01:05.125')
  })

  it('creates safe output names', () => {
    expect(baseName('photo.final.png')).toBe('photo.final')
    expect(sanitizeFilename('  my / unsafe:file  ')).toBe('my-unsafe-file')
  })

  it('recognises file families without inspecting contents', () => {
    expect(fileKind(new File([], 'voice.wav', { type: 'audio/wav' }))).toBe('audio')
    expect(fileKind(new File([], 'scene.glb'))).toBe('model')
  })
})
