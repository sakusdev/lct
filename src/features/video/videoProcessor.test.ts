import { describe, expect, it } from 'vitest'
import { calculateTargetVideoBitrate, estimatedVideoSize, outputDimensions, type VideoSettings } from './videoProcessor'
import { defaultVideoSettings } from './presets'

describe('video calculations', () => {
  it('calculates the available video bitrate from a target size', () => {
    expect(calculateTargetVideoBitrate(100_000_000, 120, 192)).toBeGreaterThan(6_000)
  })

  it('estimates output bytes from selected bitrates', () => {
    expect(estimatedVideoSize(10, 1_000, 0, true)).toBe(1_250_000)
  })

  it('swaps source dimensions after a 90 degree rotation', () => {
    const settings: VideoSettings = { ...defaultVideoSettings, keepSourceSize: true, rotation: 90 }
    expect(outputDimensions({ width: 1920, height: 1080 }, settings)).toEqual([1080, 1920])
  })

  it('does not enlarge small source videos by default', () => {
    expect(outputDimensions({ width: 320, height: 180 }, defaultVideoSettings)).toEqual([320, 180])
  })
})
