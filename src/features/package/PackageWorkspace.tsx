import {
  AlertTriangle,
  Archive,
  Check,
  Download,
  Eye,
  FileArchive,
  FileCheck2,
  FileText,
  FolderOpen,
  Info,
  LockKeyhole,
  PackageCheck,
  RotateCcw,
  SearchCheck,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileDrop } from '../../components/FileDrop'
import { WorkspaceShell } from '../../components/WorkspaceShell'
import type { ToastMessage } from '../../types'
import { downloadBlob, formatBytes } from '../../utils/format'
import {
  assetFromFile,
  buildPackage,
  expandArchives,
  outputPath,
  scanPackage,
  type PackageAsset,
  type PackageMeta,
  type PrivacyFinding,
  type RenameSettings,
} from './packageProcessor'

interface PackageWorkspaceProps {
  initialFiles?: File[]
  onBack: () => void
  notify: (title: string, detail?: string, tone?: ToastMessage['tone']) => void
}

const defaultRename: RenameSettings = { prefix: '', suffix: '', find: '', replace: '', caseMode: 'keep', sequence: false, sequenceStart: 1 }
const defaultMeta: PackageMeta = {
  projectName: 'creator-package',
  version: '1.0.0',
  description: '',
  author: '',
  usage: '',
  license: 'none',
  includeReadme: true,
  includeChecksums: true,
  includeFileList: true,
}

export function PackageWorkspace({ initialFiles = [], onBack, notify }: PackageWorkspaceProps) {
  const [assets, setAssets] = useState<PackageAsset[]>([])
  const [findings, setFindings] = useState<PrivacyFinding[]>([])
  const [scanning, setScanning] = useState(false)
  const [rename, setRename] = useState(defaultRename)
  const [meta, setMeta] = useState(defaultMeta)
  const [building, setBuilding] = useState(false)
  const [progress, setProgress] = useState(0)
  const loadedInitial = useRef(false)

  const addFiles = useCallback(async (files: File[]) => {
    if (!files.length) return
    const expanded = await expandArchives(files)
    const additions = expanded.files.map((entry, index) => assetFromFile(entry.file, assets.length + index, entry.path))
    setAssets((items) => [...items, ...additions])
    if (expanded.archives) notify(`${expanded.archives}個のZIPを端末内で展開しました`, `${additions.length}ファイルを読み込みました。`, 'success')
  }, [assets.length, notify])

  useEffect(() => {
    if (loadedInitial.current || !initialFiles.length) return
    loadedInitial.current = true
    void addFiles(initialFiles)
  }, [addFiles, initialFiles])

  useEffect(() => {
    let cancelled = false
    if (!assets.length) { setFindings([]); return }
    setScanning(true)
    const timer = window.setTimeout(() => {
      void scanPackage(assets).then((results) => {
        if (!cancelled) { setFindings(results); setScanning(false) }
      })
    }, 180)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [assets])

  const included = assets.filter((asset) => !asset.excluded)
  const totalBytes = included.reduce((sum, asset) => sum + asset.file.size, 0)
  const dangerous = findings.filter((finding) => finding.severity === 'danger')
  const score = Math.max(0, 100 - dangerous.length * 30 - (findings.length - dangerous.length) * 8)

  const duplicatePaths = useMemo(() => {
    const counts = new Map<string, number>()
    assets.forEach((asset, index) => {
      const path = outputPath(asset, index, rename).toLowerCase()
      counts.set(path, (counts.get(path) ?? 0) + 1)
    })
    return new Set([...counts].filter(([, count]) => count > 1).map(([path]) => path))
  }, [assets, rename])

  const createZip = async () => {
    if (!included.length) return
    if (duplicatePaths.size) { notify('出力ファイル名が重複しています', 'リネーム設定を変更してください。', 'warning'); return }
    setBuilding(true)
    setProgress(0)
    try {
      const output = await buildPackage(assets, rename, meta, setProgress)
      downloadBlob(output.blob, output.filename)
      notify('配布パッケージを作成しました', `${output.included}ファイル · ${formatBytes(output.blob.size)}`, 'success')
    } catch (error) {
      notify('ZIPを作成できませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setBuilding(false)
      setProgress(0)
    }
  }

  const reset = () => {
    setAssets([])
    setFindings([])
    setRename(defaultRename)
    setMeta(defaultMeta)
  }

  return (
    <WorkspaceShell eyebrow="PACKAGE BUILDER" title="配れる形まで、ひとつの場所で。" description="ファイル名を整え、不要物や秘密情報を確認し、README・ライセンス・チェックサム付きのZIPへまとめます。" onBack={onBack} actions={assets.length ? <button className="button" onClick={reset}><RotateCcw /> 最初から</button> : undefined}>
      {!assets.length ? (
        <div className="page-width" style={{ marginBottom: 80 }}><div className="package-panel"><div className="package-panel__body"><FileDrop onFiles={(files) => void addFiles(files)} title="ファイル・ZIPをドロップ" description="複数ファイルを選択できます" icon={<FolderOpen />} /><div className="package-folder-picker"><FileDrop compact directory onFiles={(files) => void addFiles(files)} title="フォルダを選択" description="フォルダ構造を保って読み込む" /></div><div className="trust-row"><span><Archive /> ZIPは端末内で展開</span><span><SearchCheck /> 公開前チェック</span><span><LockKeyhole /> 外部送信なし</span></div></div></div></div>
      ) : (
        <div className="package-layout">
          <div>
            <section className="package-panel">
              <div className="package-panel__header"><div><h2>パッケージ内容</h2><span className="eyebrow">{included.length} FILES · {formatBytes(totalBytes)}</span></div><div className="package-add-actions"><FileDrop compact onFiles={(files) => void addFiles(files)} title="ファイル追加" description="ZIPにも対応" /><FileDrop compact directory onFiles={(files) => void addFiles(files)} title="フォルダ追加" description="構造を保持" /></div></div>
              <div className="package-panel__body" style={{ overflowX: 'auto' }}>
                <table className="package-file-table"><thead><tr><th>元のファイル</th><th>出力先</th><th>サイズ</th><th>状態</th><th /></tr></thead><tbody>{assets.map((asset, index) => { const assetFindings = findings.filter((finding) => finding.assetId === asset.id); const path = outputPath(asset, index, rename); const duplicated = duplicatePaths.has(path.toLowerCase()); return <tr key={asset.id} style={{ opacity: asset.excluded ? .5 : 1 }}><td>{asset.path}</td><td>{path}</td><td>{formatBytes(asset.file.size)}</td><td>{asset.excluded ? <span className="risk-badge">除外</span> : duplicated ? <span className="risk-badge"><AlertTriangle /> 重複</span> : assetFindings.length ? <span className="risk-badge"><Eye /> 要確認 {assetFindings.length}</span> : <span className="risk-badge ok-badge"><Check /> OK</span>}</td><td><button className="mini-button" title={asset.excluded ? '含める' : '除外する'} onClick={() => setAssets((items) => items.map((item) => item.id === asset.id ? { ...item, excluded: !item.excluded } : item))}>{asset.excluded ? <FileCheck2 /> : <Trash2 />}</button></td></tr>})}</tbody></table>
              </div>
            </section>

            <section className="package-panel" style={{ marginTop: 18 }}>
              <div className="package-panel__header"><div><h2>ファイル名を整える</h2><span className="eyebrow">BATCH RENAME</span></div><SlidersIcon /></div>
              <div className="package-panel__body"><div className="field-row"><div className="field"><label>先頭に追加</label><input value={rename.prefix} onChange={(event) => setRename((value) => ({ ...value, prefix: event.target.value }))} placeholder="web-" /></div><div className="field"><label>末尾に追加</label><input value={rename.suffix} onChange={(event) => setRename((value) => ({ ...value, suffix: event.target.value }))} placeholder="-final" /></div></div><div className="field-row"><div className="field"><label>検索文字列</label><input value={rename.find} onChange={(event) => setRename((value) => ({ ...value, find: event.target.value }))} /></div><div className="field"><label>置換後</label><input value={rename.replace} onChange={(event) => setRename((value) => ({ ...value, replace: event.target.value }))} /></div></div><div className="field-row"><div className="field"><label>表記</label><select value={rename.caseMode} onChange={(event) => setRename((value) => ({ ...value, caseMode: event.target.value as RenameSettings['caseMode'] }))}><option value="keep">そのまま</option><option value="lower">小文字へ</option><option value="kebab">Web向け kebab-case</option></select></div><div><div className="check-row"><span>連番を付ける</span><label className="switch"><input type="checkbox" checked={rename.sequence} onChange={(event) => setRename((value) => ({ ...value, sequence: event.target.checked }))} /><span /></label></div>{rename.sequence && <div className="field"><label>開始番号</label><input type="number" min="0" value={rename.sequenceStart} onChange={(event) => setRename((value) => ({ ...value, sequenceStart: Number(event.target.value) }))} /></div>}</div></div></div>
            </section>

            <section className="package-panel" style={{ marginTop: 18 }}>
              <div className="package-panel__header"><div><h2>READMEと配布情報</h2><span className="eyebrow">DOCUMENTATION</span></div><FileText /></div>
              <div className="package-panel__body"><div className="field-row"><div className="field"><label>プロジェクト名</label><input value={meta.projectName} onChange={(event) => setMeta((value) => ({ ...value, projectName: event.target.value }))} /></div><div className="field"><label>バージョン</label><input value={meta.version} onChange={(event) => setMeta((value) => ({ ...value, version: event.target.value }))} /></div></div><div className="field"><label>概要</label><textarea value={meta.description} onChange={(event) => setMeta((value) => ({ ...value, description: event.target.value }))} placeholder="このパッケージに含まれるものを簡潔に説明…" /></div><div className="field-row"><div className="field"><label>作者・権利者</label><input value={meta.author} onChange={(event) => setMeta((value) => ({ ...value, author: event.target.value }))} /></div><div className="field"><label>ライセンス</label><select value={meta.license} onChange={(event) => setMeta((value) => ({ ...value, license: event.target.value as PackageMeta['license'] }))}><option value="none">追加しない</option><option value="arr">All rights reserved</option><option value="mit">MIT License</option><option value="cc0">CC0 1.0</option></select></div></div><div className="field"><label>使い方</label><textarea value={meta.usage} onChange={(event) => setMeta((value) => ({ ...value, usage: event.target.value }))} placeholder="展開後の使い方や必要な環境…" /></div></div>
            </section>
          </div>

          <aside>
            <section className="package-panel">
              <div className="package-panel__header"><div><h2>公開前チェック</h2><span className="eyebrow">PRIVACY SCAN</span></div><ShieldCheck /></div>
              <div className="package-panel__body">
                <div className="package-score"><div className="package-score__number">{scanning ? '…' : score}</div><div><strong>{score >= 90 ? '公開準備は良好です' : score >= 60 ? 'いくつか確認してください' : '重要な項目があります'}</strong><p>{findings.length}件の確認項目 · ファイル内容は外部送信されません</p></div></div>
                <div className="scan-list">{findings.slice(0, 8).map((finding) => <div className="scan-item" key={finding.id}>{finding.severity === 'danger' ? <AlertTriangle style={{ color: 'var(--danger)' }} /> : <Info />}<span><strong>{assets.find((asset) => asset.id === finding.assetId)?.path}</strong><br />{finding.message}</span></div>)}{!findings.length && !scanning && <div className="helper-note success-note"><Check /> よくある秘密情報・一時ファイルは検出されませんでした。</div>}{findings.length > 8 && <div className="helper-note">ほか{findings.length - 8}件。左の一覧で「要確認」を確認してください。</div>}</div>
                <div className="helper-note"><LockKeyhole /> テキスト系ファイル（2MB以下）だけを端末内で検査します。画像内の文字は解析しません。</div>
              </div>
            </section>

            <section className="package-panel" style={{ marginTop: 18 }}>
              <div className="package-panel__header"><div><h2>ZIP出力</h2><span className="eyebrow">READY TO PACK</span></div><PackageCheck /></div>
              <div className="package-panel__body">
                <div className="check-row"><span>README.mdを生成</span><label className="switch"><input type="checkbox" checked={meta.includeReadme} onChange={(event) => setMeta((value) => ({ ...value, includeReadme: event.target.checked }))} /><span /></label></div>
                <div className="check-row"><span>SHA-256チェックサム</span><label className="switch"><input type="checkbox" checked={meta.includeChecksums} onChange={(event) => setMeta((value) => ({ ...value, includeChecksums: event.target.checked }))} /><span /></label></div>
                <div className="check-row"><span>ファイル一覧を生成</span><label className="switch"><input type="checkbox" checked={meta.includeFileList} onChange={(event) => setMeta((value) => ({ ...value, includeFileList: event.target.checked }))} /><span /></label></div>
                <div className="panel-divider" />
                <div className="selection-card"><div><span>含めるファイル</span><strong>{included.length}</strong></div><div><span>元の合計</span><strong>{formatBytes(totalBytes)}</strong></div></div>
                {duplicatePaths.size > 0 && <div className="helper-note warning-note"><AlertTriangle /> 出力名の重複が{duplicatePaths.size}件あります。</div>}
                {building ? <div><div className="progress-copy"><span>ZIPを作成中</span><span>{Math.round(progress * 100)}%</span></div><div className="progress-bar"><span style={{ width: `${progress * 100}%` }} /></div></div> : <button className="button button--accent button--wide" disabled={!included.length || duplicatePaths.size > 0} onClick={() => void createZip()}><Download /> 配布用ZIPを作成</button>}
                <p style={{ color: 'var(--ink-faint)', fontSize: 9, textAlign: 'center' }}><FileArchive style={{ verticalAlign: 'middle' }} /> CHANGELOGも自動で追加されます</p>
              </div>
            </section>
          </aside>
        </div>
      )}
    </WorkspaceShell>
  )
}

function SlidersIcon() {
  return <SearchCheck />
}
