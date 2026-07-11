import { describe, expect, it } from 'vitest'
import { assetFromFile, outputPath, type RenameSettings } from './packageProcessor'

describe('package naming', () => {
  it('marks common OS files for exclusion', () => {
    expect(assetFromFile(new File([], '.DS_Store'), 0).excluded).toBe(true)
  })

  it('applies rename rules while retaining folders', () => {
    const asset = assetFromFile(new File([], 'My Image.PNG'), 0, 'assets/My Image.PNG')
    const settings: RenameSettings = { prefix: 'web-', suffix: '', find: '', replace: '', caseMode: 'kebab', sequence: true, sequenceStart: 1 }
    expect(outputPath(asset, 0, settings)).toBe('assets/web-my-image-001.png')
  })
})
