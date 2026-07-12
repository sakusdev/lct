import {
  AlertTriangle,
  Boxes,
  BoxSelect,
  Camera,
  Check,
  ChevronRight,
  CircleGauge,
  Download,
  Eye,
  FileBox,
  Grid3X3,
  Info,
  Layers3,
  LoaderCircle,
  Maximize2,
  PackageOpen,
  Play,
  Rotate3D,
  ScanSearch,
  Sparkles,
  Trash2,
  Triangle,
  WandSparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { FileDrop } from '../../components/FileDrop'
import { WorkspaceShell } from '../../components/WorkspaceShell'
import type { ToastMessage } from '../../types'
import { baseName, downloadBlob, formatBytes, sanitizeFilename } from '../../utils/format'
import { ModelViewport } from './ModelViewport'
import {
  exportGlb,
  inspectModel,
  loadModel,
  type LoadedModel,
  type ModelExportSettings,
  type ModelStats,
} from './modelProcessor'

interface ModelWorkspaceProps {
  initialFiles?: File[]
  onBack: () => void
  notify: (title: string, detail?: string, tone?: ToastMessage['tone']) => void
}

type InspectorTab = 'overview' | 'structure' | 'export'

const defaultExport: ModelExportSettings = {
  simplifyRatio: 1,
  maxTextureSize: 0,
  removeInvisible: true,
  scale: 1,
  keepAnimations: true,
  filename: 'optimized-model',
}

function disposeScene(scene: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>()
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry?.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    materials.filter(Boolean).forEach((material) => {
      Object.values(material).forEach((value) => { if (value instanceof THREE.Texture) textures.add(value) })
      material.dispose()
    })
  })
  textures.forEach((texture) => texture.dispose())
}

export function ModelWorkspace({ initialFiles = [], onBack, notify }: ModelWorkspaceProps) {
  const [files, setFiles] = useState<File[]>([])
  const [model, setModel] = useState<LoadedModel | null>(null)
  const [stats, setStats] = useState<ModelStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<InspectorTab>('overview')
  const [autoRotate, setAutoRotate] = useState(true)
  const [wireframe, setWireframe] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [background, setBackground] = useState('#272722')
  const [animationIndex, setAnimationIndex] = useState(0)
  const [viewportCanvas, setViewportCanvas] = useState<HTMLCanvasElement | null>(null)
  const [exportSettings, setExportSettings] = useState(defaultExport)
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [exportResult, setExportResult] = useState<{ blob: Blob; filename: string; stats: ModelStats } | null>(null)
  const initialized = useRef(false)
  const modelRef = useRef<LoadedModel | null>(null)

  const receiveFiles = async (incoming: File[]) => {
    const modelFiles = incoming.filter((file) => /\.(glb|gltf|obj|mtl|bin|png|jpe?g|webp|ktx2?)$/i.test(file.name) || file.type.startsWith('image/'))
    if (!modelFiles.some((file) => /\.(glb|gltf|obj)$/i.test(file.name))) {
      notify('3Dモデルが見つかりません', 'GLB、glTF、OBJと、必要なら関連テクスチャを一緒に選択してください。', 'warning')
      return
    }
    setLoading(true)
    setExportResult(null)
    try {
      const loaded = await loadModel(modelFiles)
      if (modelRef.current) disposeScene(modelRef.current.scene)
      modelRef.current = loaded
      setFiles(modelFiles)
      setModel(loaded)
      const inspected = inspectModel(loaded.scene, loaded.animations)
      setStats(inspected)
      setAnimationIndex(0)
      setExportSettings((value) => ({ ...value, filename: `${sanitizeFilename(baseName(loaded.sourceName))}-optimized` }))
      notify('3Dモデルを読み込みました', `${inspected.triangles.toLocaleString()} tris · ${inspected.materials.length} materials`, 'success')
    } catch (error) {
      notify('3Dモデルを読み込めませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (initialized.current || !initialFiles.length) return
    initialized.current = true
    void receiveFiles(initialFiles)
  // Initial file handoff is consumed only once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles])

  useEffect(() => () => {
    if (modelRef.current) disposeScene(modelRef.current.scene)
  }, [])

  const clearModel = () => {
    if (modelRef.current) disposeScene(modelRef.current.scene)
    modelRef.current = null
    setFiles([])
    setModel(null)
    setStats(null)
    setExportResult(null)
  }

  const saveScreenshot = () => {
    if (!viewportCanvas || !model) return
    viewportCanvas.toBlob((blob) => {
      if (!blob) return
      downloadBlob(blob, `${sanitizeFilename(baseName(model.sourceName))}-preview.png`)
      notify('3Dプレビュー画像を保存しました', undefined, 'success')
    }, 'image/png')
  }

  const runExport = async () => {
    if (!model) return
    setExporting(true)
    setProgress(0)
    try {
      const output = await exportGlb(model, exportSettings, setProgress)
      setExportResult(output)
      downloadBlob(output.blob, output.filename)
      notify('GLBを書き出しました', `${formatBytes(output.blob.size)} · ${output.stats.triangles.toLocaleString()} tris`, 'success')
    } catch (error) {
      notify('GLBを書き出せませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setExporting(false)
      setProgress(0)
    }
  }

  const canvasCallback = useCallback((canvas: HTMLCanvasElement | null) => setViewportCanvas(canvas), [])
  const viewportError = useCallback((message: string) => notify('3Dプレビューを開始できません', message, 'danger'), [notify])
  const reduction = exportResult && stats ? Math.round((1 - exportResult.stats.triangles / Math.max(1, stats.triangles)) * 100) : 0
  const largestTexture = useMemo(() => stats?.textures.reduce((largest, texture) => Math.max(largest, texture.width, texture.height), 0) ?? 0, [stats])

  return (
    <WorkspaceShell eyebrow="3D INSPECTOR" title="開いて、調べて、軽くする。" description="GLB・glTF・OBJをブラウザで確認。頂点・マテリアル・テクスチャ・アニメーションを検査し、軽量なGLBへ書き出します。" onBack={onBack} actions={model ? <button className="button" onClick={saveScreenshot}><Camera /> プレビュー画像</button> : undefined}>
      {!model ? <div className="model-empty page-width"><div className="model-drop-card">{loading ? <div className="empty-state"><div><span className="empty-state__icon"><LoaderCircle className="spin-icon" /></span><h2>モデルを解析しています</h2><p>メッシュ、マテリアル、テクスチャ、アニメーションを端末内で読み込んでいます。</p></div></div> : <><FileDrop onFiles={(next) => void receiveFiles(next)} accept=".glb,.gltf,.obj,.mtl,.bin,image/*" title="3Dモデルと関連ファイルをドロップ" description="GLB・glTF・OBJ・テクスチャに対応" icon={<Boxes />} /><div className="model-folder-option"><FileDrop compact directory onFiles={(next) => void receiveFiles(next)} title="モデルのフォルダを選択" description="外部テクスチャをまとめて読み込む" /></div><div className="trust-row"><span><Eye /> WebGLプレビュー</span><span><ScanSearch /> 構造を自動検査</span><span><PackageOpen /> GLBへ書き出し</span></div></>}</div></div> : <div className="model-workspace">
        <aside className="model-files-panel">
          <div className="panel-heading"><div><h2>モデル素材</h2><p>{files.length}ファイル</p></div><FileBox /></div>
          <FileDrop compact directory onFiles={(next) => void receiveFiles(next)} title="入れ替える" description="モデルフォルダ" />
          <div className="model-source-summary"><span className="file-row__icon"><Boxes /></span><div><strong>{model.sourceName}</strong><small>{formatBytes(model.sourceBytes)}</small></div><button className="mini-button" onClick={clearModel}><Trash2 /></button></div>
          <div className="panel-divider" />
          <div className="model-file-list">{files.slice(0, 30).map((file) => <div key={`${file.name}-${file.lastModified}`}><span>{/\.(glb|gltf|obj)$/i.test(file.name) ? <FileBox /> : <Layers3 />}</span><div><strong>{file.webkitRelativePath || file.name}</strong><small>{formatBytes(file.size)}</small></div></div>)}{files.length > 30 && <p>ほか{files.length - 30}ファイル</p>}</div>
          <div className="panel-divider" />
          <div className="helper-note"><Info /> glTFの外部テクスチャはモデルと同じフォルダを選ぶと自動で関連付けます。</div>
        </aside>

        <section className="model-stage-panel">
          <div className="model-toolbar"><button className={`toolbar-button ${autoRotate ? 'is-active' : ''}`} onClick={() => setAutoRotate((value) => !value)}><Rotate3D /> 自動回転</button><button className={`toolbar-button ${wireframe ? 'is-active' : ''}`} onClick={() => setWireframe((value) => !value)}><Triangle /> ワイヤー</button><button className={`toolbar-button ${showGrid ? 'is-active' : ''}`} onClick={() => setShowGrid((value) => !value)}><Grid3X3 /> グリッド</button><label className="model-bg-picker">背景 <input type="color" value={background} onChange={(event) => setBackground(event.target.value)} /></label><button className="toolbar-button" onClick={saveScreenshot}><Camera /> 撮影</button></div>
          <ModelViewport model={model} autoRotate={autoRotate} wireframe={wireframe} showGrid={showGrid} animationIndex={animationIndex} background={background} onCanvas={canvasCallback} onError={viewportError} />
          {model.animations.length > 0 && <div className="model-animation-bar"><Play /><span>Animation</span><select value={animationIndex} onChange={(event) => setAnimationIndex(Number(event.target.value))}>{model.animations.map((clip, index) => <option key={`${clip.name}-${index}`} value={index}>{clip.name || `Animation ${index + 1}`} · {clip.duration.toFixed(2)}s</option>)}</select></div>}
          {exportResult && <div className="video-result-card"><div><span className="success-note helper-note"><Check /> GLB生成済み</span><strong>{exportResult.filename}</strong><p>{formatBytes(exportResult.blob.size)} · {exportResult.stats.triangles.toLocaleString()} tris {reduction > 0 ? `· −${reduction}%` : ''}</p></div><button className="button button--primary" onClick={() => downloadBlob(exportResult.blob, exportResult.filename)}><Download /> 保存</button></div>}
        </section>

        <aside className="model-inspector-panel">
          <div className="inspector-tabs"><button className={tab === 'overview' ? 'is-active' : ''} onClick={() => setTab('overview')}>検査</button><button className={tab === 'structure' ? 'is-active' : ''} onClick={() => setTab('structure')}>構造</button><button className={tab === 'export' ? 'is-active' : ''} onClick={() => setTab('export')}>軽量化</button></div>
          {stats && tab === 'overview' && <div className="model-inspector-body"><div className="model-stat-grid"><div><Triangle /><strong>{stats.triangles.toLocaleString()}</strong><span>Triangles</span></div><div><BoxSelect /><strong>{stats.vertices.toLocaleString()}</strong><span>Vertices</span></div><div><Layers3 /><strong>{stats.materials.length}</strong><span>Materials</span></div><div><Maximize2 /><strong>{largestTexture || '—'}</strong><span>Max texture</span></div></div><div className="model-dimensions"><span>BOUNDING SIZE</span><strong>{stats.dimensions.x.toFixed(2)} × {stats.dimensions.y.toFixed(2)} × {stats.dimensions.z.toFixed(2)}</strong></div><div className="panel-divider" /><div className="panel-heading"><div><h3>モデル診断</h3><p>{stats.warnings.length ? `${stats.warnings.length}件の確認項目` : '問題は見つかりませんでした'}</p></div><CircleGauge /></div><div className="scan-list">{stats.warnings.map((warning) => <div className="scan-item" key={warning}><AlertTriangle /> {warning}</div>)}{!stats.warnings.length && <div className="helper-note success-note"><Check /> 基本的な構造チェックを通過しました。</div>}</div><div className="panel-divider" /><h3>テクスチャ</h3><div className="texture-list">{stats.textures.length ? stats.textures.map((texture) => <div key={texture.name}><span>{texture.name}</span><small>{texture.width}×{texture.height}</small></div>) : <p>埋め込みテクスチャなし</p>}</div><h3>マテリアル</h3><div className="texture-list">{stats.materials.map((material) => <div key={`${material.name}-${material.type}`}><span>{material.name}</span><small>{material.type}{material.transparent ? ' · Alpha' : ''}</small></div>)}</div></div>}
          {stats && tab === 'structure' && <div className="model-inspector-body"><div className="selection-card"><div><span>ノード</span><strong>{stats.nodes}</strong></div><div><span>メッシュ</span><strong>{stats.meshes}</strong></div><div><span>アニメーション</span><strong>{stats.animations}</strong></div><div><span>関連ファイル</span><strong>{files.length}</strong></div></div><div className="hierarchy-list">{stats.hierarchy.map((node) => <div key={node.id} style={{ paddingLeft: `${node.depth * 12 + 7}px` }}><ChevronRight /><span>{node.name}</span><small>{node.type}</small></div>)}</div>{stats.hierarchy.length >= 300 && <div className="helper-note"><Info /> 最初の300ノードを表示しています。</div>}</div>}
          {tab === 'export' && <div className="model-inspector-body"><div className="panel-heading"><div><h3>GLBへ軽量化</h3><p>元データは変更しません</p></div><WandSparkles /></div><div className="field"><label>メッシュ品質</label><select value={exportSettings.simplifyRatio} onChange={(event) => setExportSettings((value) => ({ ...value, simplifyRatio: Number(event.target.value) as ModelExportSettings['simplifyRatio'] }))}><option value="1">元の形状を維持</option><option value="0.75">軽量化 75%</option><option value="0.5">強めの軽量化 50%</option></select></div><div className="field"><label>テクスチャ最大辺</label><select value={exportSettings.maxTextureSize} onChange={(event) => setExportSettings((value) => ({ ...value, maxTextureSize: Number(event.target.value) as ModelExportSettings['maxTextureSize'] }))}><option value="0">元のサイズ</option><option value="2048">2048px</option><option value="1024">1024px</option><option value="512">512px</option></select></div><div className="field"><label>単位スケール</label><div className="input-with-unit"><input type="number" min="0.0001" max="10000" step="0.01" value={exportSettings.scale} onChange={(event) => setExportSettings((value) => ({ ...value, scale: Number(event.target.value) }))} /><span>×</span></div></div><div className="check-row"><span>非表示ノードを削除</span><label className="switch"><input type="checkbox" checked={exportSettings.removeInvisible} onChange={(event) => setExportSettings((value) => ({ ...value, removeInvisible: event.target.checked }))} /><span /></label></div><div className="check-row"><span>アニメーションを保持</span><label className="switch"><input type="checkbox" checked={exportSettings.keepAnimations} onChange={(event) => setExportSettings((value) => ({ ...value, keepAnimations: event.target.checked }))} /><span /></label></div><div className="field"><label>出力ファイル名</label><input value={exportSettings.filename} onChange={(event) => setExportSettings((value) => ({ ...value, filename: event.target.value }))} /></div><div className="helper-note"><Info /> スキン・モーフ付きメッシュは破損防止のため形状簡略化を行いません。</div>{exporting ? <div><div className="progress-copy"><span>GLBを生成中</span><span>{Math.round(progress * 100)}%</span></div><div className="progress-bar"><span style={{ width: `${progress * 100}%` }} /></div></div> : <button className="button button--accent button--wide" onClick={() => void runExport()}><Download /> GLBを書き出す</button>}{exportResult && <div className="helper-note success-note"><Sparkles /> {formatBytes(model.sourceBytes)} → {formatBytes(exportResult.blob.size)}</div>}</div>}
        </aside>
      </div>}
    </WorkspaceShell>
  )
}
