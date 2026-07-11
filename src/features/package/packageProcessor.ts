import JSZip from 'jszip'
import { sanitizeFilename } from '../../utils/format'

export interface PackageAsset {
  id: string
  file: File
  path: string
  excluded: boolean
  autoExcluded: boolean
}

export interface PrivacyFinding {
  id: string
  assetId: string
  severity: 'warning' | 'danger'
  kind: 'hidden' | 'backup' | 'email' | 'secret' | 'path' | 'temporary'
  message: string
}

export interface RenameSettings {
  prefix: string
  suffix: string
  find: string
  replace: string
  caseMode: 'keep' | 'lower' | 'kebab'
  sequence: boolean
  sequenceStart: number
}

export interface PackageMeta {
  projectName: string
  version: string
  description: string
  author: string
  usage: string
  license: 'none' | 'arr' | 'mit' | 'cc0'
  includeReadme: boolean
  includeChecksums: boolean
  includeFileList: boolean
}

const excludedNames = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX|\.git)(\/|$)/i
const backupNames = /(\.bak|\.tmp|\.temp|\.old|\.orig|~)$/i

export function assetFromFile(file: File, index: number, path?: string): PackageAsset {
  const resolvedPath = (path || file.webkitRelativePath || file.name).replaceAll('\\', '/')
  const autoExcluded = excludedNames.test(resolvedPath) || backupNames.test(resolvedPath)
  return {
    id: `${resolvedPath}-${file.lastModified}-${index}-${crypto.randomUUID()}`,
    file,
    path: resolvedPath,
    excluded: autoExcluded,
    autoExcluded,
  }
}

export async function expandArchives(files: File[]): Promise<{ files: Array<{ file: File; path: string }>; archives: number }> {
  const expanded: Array<{ file: File; path: string }> = []
  let archives = 0
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      expanded.push({ file, path: file.webkitRelativePath || file.name })
      continue
    }
    try {
      const zip = await JSZip.loadAsync(file)
      archives += 1
      const entries = Object.values(zip.files).filter((entry) => !entry.dir)
      for (const entry of entries) {
        const blob = await entry.async('blob')
        const name = entry.name.split('/').pop() || 'file'
        expanded.push({ file: new File([blob], name, { type: blob.type, lastModified: file.lastModified }), path: entry.name })
      }
    } catch {
      expanded.push({ file, path: file.name })
    }
  }
  return { files: expanded, archives }
}

function finding(asset: PackageAsset, kind: PrivacyFinding['kind'], message: string, severity: PrivacyFinding['severity'] = 'warning'): PrivacyFinding {
  return { id: `${asset.id}-${kind}-${message}`, assetId: asset.id, kind, message, severity }
}

export async function scanAsset(asset: PackageAsset): Promise<PrivacyFinding[]> {
  const results: PrivacyFinding[] = []
  if (excludedNames.test(asset.path)) results.push(finding(asset, 'hidden', '隠しファイルまたはOS生成ファイルです。'))
  if (backupNames.test(asset.path)) results.push(finding(asset, 'backup', 'バックアップ・一時ファイルの可能性があります。'))
  if (/^(~\$|\.~lock\.)/i.test(asset.file.name)) results.push(finding(asset, 'temporary', '編集中に作られた一時ファイルの可能性があります。'))

  const textLike = asset.file.type.startsWith('text/') || /\.(md|txt|json|ya?ml|toml|ini|env|js|ts|tsx|jsx|html|css|xml|csv|log)$/i.test(asset.file.name)
  if (!textLike || asset.file.size > 2_000_000) return results
  let text: string
  try { text = await asset.file.text() } catch { return results }
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)) results.push(finding(asset, 'email', 'メールアドレスらしい文字列が含まれています。'))
  if (/(?:sk-[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/.test(text)) results.push(finding(asset, 'secret', 'APIキーまたは秘密鍵らしい文字列が含まれています。', 'danger'))
  if (/(?:[A-Z]:\\Users\\[^\\\s]+|\/(?:Users|home)\/[^/\s]+)\//i.test(text)) results.push(finding(asset, 'path', 'OSユーザー名を含むローカルパスらしい文字列があります。'))
  return results
}

export async function scanPackage(assets: PackageAsset[]): Promise<PrivacyFinding[]> {
  const groups = await Promise.all(assets.map(scanAsset))
  return groups.flat()
}

function transformName(filename: string, index: number, settings: RenameSettings): string {
  const dot = filename.lastIndexOf('.')
  const extension = dot > 0 ? filename.slice(dot).toLowerCase() : ''
  let name = dot > 0 ? filename.slice(0, dot) : filename
  if (settings.find) name = name.replaceAll(settings.find, settings.replace)
  if (settings.caseMode === 'lower') name = name.toLowerCase()
  if (settings.caseMode === 'kebab') name = sanitizeFilename(name).toLowerCase()
  const sequence = settings.sequence ? `-${String(settings.sequenceStart + index).padStart(3, '0')}` : ''
  return `${settings.prefix}${name}${settings.suffix}${sequence}${extension}`
}

export function outputPath(asset: PackageAsset, index: number, settings: RenameSettings): string {
  const parts = asset.path.split('/')
  const filename = parts.pop() || asset.file.name
  const transformed = transformName(filename, index, settings)
  const dot = transformed.lastIndexOf('.')
  const extension = dot > 0 ? transformed.slice(dot).toLowerCase() : ''
  const stem = dot > 0 ? transformed.slice(0, dot) : transformed
  return [...parts.map(sanitizeFilename), sanitizeFilename(stem) + extension].filter(Boolean).join('/')
}

function readme(meta: PackageMeta, filePaths: string[]): string {
  const usage = meta.usage.trim() || 'ファイルを展開し、目的の素材を開いてください。'
  return `# ${meta.projectName}\n\n${meta.description.trim() || '配布パッケージ'}\n\n## バージョン\n\n${meta.version}\n\n## 使い方\n\n${usage}\n\n## 内容\n\n${filePaths.map((path) => `- \`${path}\``).join('\n')}\n\n## ライセンス\n\n${licenseLabel(meta.license)}\n${meta.author ? `\n© ${new Date().getFullYear()} ${meta.author}\n` : ''}\n`
}

function licenseLabel(license: PackageMeta['license']): string {
  if (license === 'mit') return 'MIT License'
  if (license === 'cc0') return 'CC0 1.0 Universal'
  if (license === 'arr') return 'All rights reserved. 無断での転載・再配布を禁止します。'
  return 'ライセンスは同梱されていません。'
}

function licenseText(meta: PackageMeta): string | null {
  const year = new Date().getFullYear()
  if (meta.license === 'none') return null
  if (meta.license === 'arr') return `Copyright (c) ${year} ${meta.author || meta.projectName}\n\nAll rights reserved.\n`
  if (meta.license === 'cc0') return `CC0 1.0 Universal\n\nTo the extent possible under law, ${meta.author || 'the author'} has waived all copyright and related or neighboring rights to this work.\nhttps://creativecommons.org/publicdomain/zero/1.0/\n`
  return `MIT License\n\nCopyright (c) ${year} ${meta.author || meta.projectName}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.\n`
}

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function buildPackage(
  assets: PackageAsset[],
  rename: RenameSettings,
  meta: PackageMeta,
  onProgress?: (value: number) => void,
): Promise<{ blob: Blob; filename: string; included: number }> {
  const zip = new JSZip()
  const rootName = sanitizeFilename(meta.projectName || 'creator-package')
  const root = zip.folder(rootName)
  if (!root) throw new Error('ZIPの作成を開始できませんでした。')
  const included = assets.filter((asset) => !asset.excluded)
  const paths = included.map((asset, index) => outputPath(asset, index, rename))
  const checksums: string[] = []
  for (let index = 0; index < included.length; index += 1) {
    const asset = included[index]
    const path = paths[index]
    root.file(path, asset.file)
    if (meta.includeChecksums) checksums.push(`${await sha256(asset.file)}  ${path}`)
    onProgress?.((index + 1) / Math.max(1, included.length) * 0.7)
  }
  if (meta.includeReadme) root.file('README.md', readme(meta, paths))
  const license = licenseText(meta)
  if (license) root.file('LICENSE.txt', license)
  if (meta.includeFileList) root.file('FILELIST.txt', paths.join('\n') + '\n')
  if (meta.includeChecksums) root.file('SHA256SUMS.txt', checksums.join('\n') + '\n')
  root.file('CHANGELOG.md', `# Changelog\n\n## ${meta.version} — ${new Date().toISOString().slice(0, 10)}\n\n- Initial package\n`)
  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (metadata) => onProgress?.(0.7 + metadata.percent / 100 * 0.3),
  )
  return { blob, filename: `${rootName}-${sanitizeFilename(meta.version)}.zip`, included: included.length }
}
