import { describe, expect, it } from 'vitest'
import { defaultImageSettings } from './presets'

describe('image defaults', () => {
  it('starts with a safe web-oriented configuration', () => {
    expect(defaultImageSettings.format).toBe('image/webp')
    expect(defaultImageSettings.allowUpscale).toBe(false)
    expect(defaultImageSettings.quality).toBeGreaterThan(0.7)
  })
})
