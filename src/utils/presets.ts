import type { CustomPreset } from '../types'

const KEY = 'lct-custom-presets-v1'

export function loadPresets<T = unknown>(): CustomPreset<T>[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as CustomPreset<T>[]) : []
  } catch {
    return []
  }
}

export function savePresets(presets: CustomPreset<unknown>[]): void {
  localStorage.setItem(KEY, JSON.stringify(presets))
}

export function exportPresets(presets: CustomPreset<unknown>[]): Blob {
  return new Blob([JSON.stringify({ version: 1, presets }, null, 2)], { type: 'application/json' })
}

export async function importPresets<T = unknown>(file: File): Promise<CustomPreset<T>[]> {
  const parsed: unknown = JSON.parse(await file.text())
  if (!parsed || typeof parsed !== 'object' || !('presets' in parsed) || !Array.isArray(parsed.presets)) {
    throw new Error('Local Creator ToolkitのプリセットJSONではありません。')
  }
  return parsed.presets.filter(
    (preset): preset is CustomPreset<T> =>
      Boolean(
        preset &&
          typeof preset === 'object' &&
          'id' in preset &&
          'name' in preset &&
          'kind' in preset &&
          'settings' in preset,
      ),
  )
}
