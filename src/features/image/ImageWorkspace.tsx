import JSZip from 'jszip'
import {
  Archive,
  Check,
  ChevronRight,
  Download,
  FileImage,
  Info,
  Play,
  Plus,
  Save,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileDrop } from '../../components/FileDrop'
import { WorkspaceShell } from '../../components/WorkspaceShell'
import type { CustomPreset, Mode, ToastMessage } from '../../types'
import { downloadBlob, formatBytes } from '../../utils/format'
import { exportPresets, importPresets, loadPresets, savePresets } from '../../utils/presets'
import {
  canEncodeImage,
  probeImage,
  processImage,
  type ImageFormat,
  type ImageProbe,
  type ImageResult,
  type ImageSettings,
} from './imageProcessor'
import { defaultImageSettings, imagePresets } from './presets'

interface ImageWorkspaceProps {
  initialFiles?: File[]
  onBack: () => void
  notify: (title: string, detail?: string, tone?: ToastMessage['tone']) => void
}

interface ImageAsset {
  id: string
  file: File
  url: string
  probe?: ImageProbe
  error?: string
}

function makeAssets(files: File[]): ImageAsset[] {
  return files
    .filter((file) => file.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(file.name))
    .slice(0, 60)
    .map((file, index) => ({ id: `${file.name}-${file.lastModified}-${index}-${crypto.randomUUID()}`, file, url: URL.createObjectURL(file) }))
}

export function ImageWorkspace({ initialFiles = [], onBack, notify }: ImageWorkspaceProps) {
  const [assets, setAssets] = useState<ImageAsset[]>(() => makeAssets(initialFiles))
  const [selectedId, setSelectedId] = useState<string | null>(() => assets[0]?.id ?? null)
  const [settings, setSettings] = useState<ImageSettings>(defaultImageSettings)
  const [mode, setMode] = useState<Mode>('basic')
  const [activePreset, setActivePreset] = useState('web')
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<ImageResult[]>([])
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressName, setProgressName] = useState('')
  const [customPresets, setCustomPresets] = useState<CustomPreset<ImageSettings>[]>(() =>
    loadPresets<ImageSettings>().filter((preset) => preset.kind === 'image'),
  )
  const [presetDialog, setPresetDialog] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const presetInput = useRef<HTMLInputElement>(null)

  const selected = assets.find((asset) => asset.id === selectedId) ?? assets[0]
  const selectedResult = results.find((result) => result.id === selected?.id || result.source === selected?.file) ?? results[0]

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      for (const asset of assets.filter((item) => !item.probe && !item.error)) {
        try {
          const dimensions = await probeImage(asset.file)
          if (!cancelled) setAssets((items) => items.map((item) => (item.id === asset.id ? { ...item, probe: dimensions } : item)))
        } catch (error) {
          if (!cancelled) {
            const message = error instanceof Error ? error.message : '画像を解析できませんでした。'
            setAssets((items) => items.map((item) => (item.id === asset.id ? { ...item, error: message } : item)))
          }
        }
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [assets])

  useEffect(() => {
    if (!selectedResult) {
      setResultUrl(null)
      return
    }
    const url = URL.createObjectURL(selectedResult.blob)
    setResultUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedResult])

  useEffect(
    () => () => {
      assets.forEach((asset) => URL.revokeObjectURL(asset.url))
    },
    // Asset URLs live for the workspace lifetime and are revoked when it unmounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const updateSettings = (patch: Partial<ImageSettings>) => {
    setSettings((value) => ({ ...value, ...patch }))
    setResults([])
    setActivePreset('custom')
  }

  const addFiles = (files: File[]) => {
    const additions = makeAssets(files)
    if (!additions.length) {
      notify('画像ファイルが見つかりません', 'JPEG、PNG、WebP、AVIF、GIFを選択してください。', 'warning')
      return
    }
    if (assets.length + additions.length > 60) notify('最大60枚まで追加できます', '超過したファイルは追加されませんでした。', 'warning')
    setAssets((items) => [...items, ...additions].slice(0, 60))
    setSelectedId((current) => current ?? additions[0].id)
    setResults([])
  }

  const removeAsset = (id: string) => {
    const asset = assets.find((item) => item.id === id)
    if (asset) URL.revokeObjectURL(asset.url)
    setAssets((items) => items.filter((item) => item.id !== id))
    setResults((items) => items.filter((item) => item.source !== asset?.file))
    if (selectedId === id) setSelectedId(assets.find((item) => item.id !== id)?.id ?? null)
  }

  const applyPreset = (id: string, presetSettings: Partial<ImageSettings>) => {
    setSettings({ ...defaultImageSettings, ...presetSettings })
    setActivePreset(id)
    setResults([])
  }

  const runProcessing = async () => {
    const validAssets = assets.filter((asset) => !asset.error)
    if (!validAssets.length) return
    setProcessing(true)
    setProgress(0)
    const nextResults: ImageResult[] = []
    let failures = 0
    for (let index = 0; index < validAssets.length; index += 1) {
      const asset = validAssets[index]
      setProgressName(asset.file.name)
      try {
        const result = await processImage(asset.file, settings, index)
        nextResults.push({ ...result, id: asset.id })
      } catch (error) {
        failures += 1
        notify(`${asset.file.name}を処理できませんでした`, error instanceof Error ? error.message : undefined, 'danger')
      }
      setProgress((index + 1) / validAssets.length)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
    setResults(nextResults)
    setProcessing(false)
    setProgressName('')
    if (nextResults.length) {
      notify(`${nextResults.length}枚の画像を仕上げました`, failures ? `${failures}枚は処理できませんでした。` : '結果を確認して保存できます。', failures ? 'warning' : 'success')
    }
  }

  const downloadAll = async () => {
    if (!results.length) return
    if (results.length === 1) {
      downloadBlob(results[0].blob, results[0].filename)
      return
    }
    const zip = new JSZip()
    results.forEach((result) => zip.file(result.filename, result.blob))
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
    downloadBlob(blob, 'local-creator-images.zip')
  }

  const persistPreset = () => {
    const name = presetName.trim()
    if (!name) return
    const preset: CustomPreset<ImageSettings> = {
      id: crypto.randomUUID(),
      name,
      kind: 'image',
      createdAt: new Date().toISOString(),
      settings,
    }
    const allPresets = loadPresets().filter((item) => item.kind !== 'image')
    const next = [...customPresets, preset]
    savePresets([...allPresets, ...next])
    setCustomPresets(next)
    setActivePreset(preset.id)
    setPresetDialog(false)
    setPresetName('')
    notify('カスタムプリセットを保存しました', name, 'success')
  }

  const handlePresetImport = async (file: File) => {
    try {
      const imported = (await importPresets<ImageSettings>(file)).filter((preset) => preset.kind === 'image')
      const merged = [...customPresets, ...imported.filter((preset) => !customPresets.some((item) => item.id === preset.id))]
      savePresets([...loadPresets().filter((preset) => preset.kind !== 'image'), ...merged])
      setCustomPresets(merged)
      notify(`${imported.length}件のプリセットを読み込みました`, undefined, 'success')
    } catch (error) {
      notify('プリセットを読み込めませんでした', error instanceof Error ? error.message : undefined, 'danger')
    }
  }

  const originalTotal = useMemo(() => results.reduce((sum, result) => sum + result.source.size, 0), [results])
  const resultTotal = useMemo(() => results.reduce((sum, result) => sum + result.blob.size, 0), [results])
  const saving = originalTotal > 0 ? Math.round((1 - resultTotal / originalTotal) * 100) : 0
  const matches = (keywords: string) => !search.trim() || keywords.includes(search.trim().toLowerCase())

  return (
    <WorkspaceShell
      eyebrow="IMAGE STUDIO"
      title="画像を、ちょうどよく整える。"
      description="一括リサイズ・形式変換・圧縮・メタデータ削除をまとめて実行。用途を選ぶだけでも、細かく指定しても使えます。"
      onBack={onBack}
      actions={assets.length ? <button className="button" onClick={() => setPresetDialog(true)}><Save /> 設定を保存</button> : undefined}
    >
      <div className="tool-workspace">
        <aside className="workspace-column">
          <div className="panel-heading"><div><h2>素材</h2><p>処理する画像</p></div><span className="panel-heading__count">{assets.length}</span></div>
          <FileDrop compact accept="image/*" onFiles={addFiles} title="画像を追加" description="複数選択できます" />
          <div className="panel-divider" />
          <div className="file-list">
            {assets.map((asset) => (
              <button className={`file-row ${selected?.id === asset.id ? 'is-active' : ''}`} key={asset.id} onClick={() => setSelectedId(asset.id)}>
                <span className="file-row__thumb"><img src={asset.url} alt="" /></span>
                <span className="file-row__copy"><strong>{asset.file.name}</strong><span>{asset.error ?? `${asset.probe ? `${asset.probe.width}×${asset.probe.height} · ` : ''}${formatBytes(asset.file.size)}`}</span></span>
                <span className="file-row__actions"><span className="mini-button" role="button" tabIndex={0} onClick={(event) => { event.stopPropagation(); removeAsset(asset.id) }}><X /></span></span>
              </button>
            ))}
          </div>
          {assets.length > 1 && <button className="button button--ghost button--wide" onClick={() => { assets.forEach((asset) => URL.revokeObjectURL(asset.url)); setAssets([]); setResults([]); setSelectedId(null) }}><Trash2 /> すべてクリア</button>}
        </aside>

        <section className="workspace-column workspace-column--preview">
          {!selected ? (
            <div className="empty-state"><div><span className="empty-state__icon"><FileImage /></span><h2>画像を追加して始めましょう</h2><p>すべて端末内で処理されます。未公開の作品もアップロードされません。</p><FileDrop compact accept="image/*" onFiles={addFiles} title="画像を選択" /></div></div>
          ) : (
            <div className="image-stage">
              <div className="panel-heading"><div><h2>プレビュー</h2><p>{selected.file.name}</p></div>{selectedResult && <span className="success-note helper-note"><Check /> 処理済み</span>}</div>
              <div className="image-comparison">
                <div className="image-preview-card">
                  <div className="image-preview-card__label"><span>BEFORE</span><span>{formatBytes(selected.file.size)}</span></div>
                  <div className="image-preview-card__canvas"><img src={selected.url} alt="元画像のプレビュー" /></div>
                  <div className="image-preview-card__meta">{selected.probe ? `${selected.probe.width} × ${selected.probe.height}px` : '画像を解析中…'}</div>
                </div>
                <div className="image-preview-card">
                  <div className="image-preview-card__label"><span>AFTER</span><span>{selectedResult ? formatBytes(selectedResult.blob.size) : '未処理'}</span></div>
                  <div className="image-preview-card__canvas">{resultUrl ? <img src={resultUrl} alt="処理後画像のプレビュー" /> : <div className="empty-state"><div><span className="empty-state__icon"><WandSparkles /></span><p>設定を選んで「処理を開始」を押すと、ここに結果が表示されます。</p></div></div>}</div>
                  <div className="image-preview-card__meta">{selectedResult ? `${selectedResult.width} × ${selectedResult.height}px · ${selectedResult.filename}` : `${Math.round(settings.quality * 100)}% · ${settings.format.split('/')[1].toUpperCase()}`}</div>
                </div>
              </div>
              {results.length > 0 && (
                <>
                  <div className="result-summary"><div><strong>{results.length}枚の処理が完了</strong><p>{formatBytes(originalTotal)} → {formatBytes(resultTotal)}</p></div><div className="size-delta"><strong>{saving >= 0 ? `−${saving}%` : `+${Math.abs(saving)}%`}</strong><span>容量変化</span></div></div>
                  {selectedResult?.warnings.map((warning) => <div className="helper-note warning-note" key={warning}><Info /> {warning}</div>)}
                </>
              )}
            </div>
          )}
        </section>

        <aside className="workspace-column">
          <div className="panel-heading"><div><h2>出力設定</h2><p>目的または数値で指定</p></div><Settings2 /></div>
          <div className="mode-switch"><button className={mode === 'basic' ? 'is-active' : ''} onClick={() => setMode('basic')}>Basic</button><button className={mode === 'advanced' ? 'is-active' : ''} onClick={() => setMode('advanced')}>Advanced</button></div>
          <div className="panel-divider" />
          {mode === 'basic' ? (
            <>
              <div className="preset-list">
                {imagePresets.map((preset) => <button key={preset.id} className={`preset-button ${activePreset === preset.id ? 'is-active' : ''}`} onClick={() => applyPreset(preset.id, preset.settings)}><strong>{preset.label}</strong><p>{preset.description}</p><small>{preset.badge}</small></button>)}
                {customPresets.map((preset) => <button key={preset.id} className={`preset-button ${activePreset === preset.id ? 'is-active' : ''}`} onClick={() => applyPreset(preset.id, preset.settings)}><strong>{preset.name}</strong><p>保存したカスタム設定</p><small>CUSTOM</small></button>)}
              </div>
              <div className="panel-divider" />
              <div className="field"><label>品質 <span>{Math.round(settings.quality * 100)}%</span></label><input type="range" min="30" max="100" value={Math.round(settings.quality * 100)} onChange={(event) => updateSettings({ quality: Number(event.target.value) / 100 })} /></div>
              <div className="field"><label htmlFor="basic-format">出力形式</label><select id="basic-format" value={settings.format} onChange={(event) => updateSettings({ format: event.target.value as ImageFormat })}><option value="image/webp">WebP（おすすめ）</option><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option>{canEncodeImage('image/avif') && <option value="image/avif">AVIF</option>}</select></div>
            </>
          ) : (
            <>
              <div className="search-field"><Search /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="設定を検索…" aria-label="設定を検索" /></div>
              {matches('形式 フォーマット jpeg png webp avif quality 品質') && <><div className="field"><label htmlFor="format">出力形式</label><select id="format" value={settings.format} onChange={(event) => updateSettings({ format: event.target.value as ImageFormat })}><option value="image/webp">WebP</option><option value="image/jpeg">JPEG</option><option value="image/png">PNG（可逆）</option>{canEncodeImage('image/avif') && <option value="image/avif">AVIF</option>}</select></div><div className="field"><label>品質 <span>{Math.round(settings.quality * 100)}%</span></label><input type="range" min="10" max="100" value={Math.round(settings.quality * 100)} onChange={(event) => updateSettings({ quality: Number(event.target.value) / 100 })} /></div></>}
              {matches('サイズ 解像度 width height 最大辺 倍率 percent 縦横比 クロップ') && <><div className="field"><label htmlFor="resize-mode">サイズ指定</label><select id="resize-mode" value={settings.resizeMode} onChange={(event) => updateSettings({ resizeMode: event.target.value as ImageSettings['resizeMode'] })}><option value="max">最大辺</option><option value="exact">幅 × 高さ</option><option value="percent">倍率（%）</option></select></div>{settings.resizeMode === 'max' && <div className="field"><label>最大辺</label><div className="input-with-unit"><input type="number" min="64" max="16384" value={settings.maxEdge} onChange={(event) => updateSettings({ maxEdge: Number(event.target.value) })} /><span>px</span></div></div>}{settings.resizeMode === 'exact' && <><div className="field-row"><div className="field"><label>幅</label><div className="input-with-unit"><input type="number" min="1" max="16384" value={settings.width} onChange={(event) => updateSettings({ width: Number(event.target.value) })} /><span>px</span></div></div><div className="field"><label>高さ</label><div className="input-with-unit"><input type="number" min="1" max="16384" value={settings.height} onChange={(event) => updateSettings({ height: Number(event.target.value) })} /><span>px</span></div></div></div><div className="field"><label htmlFor="fit">縦横比が違う場合</label><select id="fit" value={settings.fit} onChange={(event) => updateSettings({ fit: event.target.value as ImageSettings['fit'] })}><option value="cover">中央をクロップ</option><option value="contain">余白を追加</option><option value="stretch">引き伸ばす</option></select></div></>}{settings.resizeMode === 'percent' && <div className="field"><label>元画像に対する倍率</label><div className="input-with-unit"><input type="number" min="1" max="400" value={settings.percent} onChange={(event) => updateSettings({ percent: Number(event.target.value) })} /><span>%</span></div></div>}<div className="check-row"><span>小さい画像の拡大を許可</span><label className="switch"><input type="checkbox" checked={settings.allowUpscale} onChange={(event) => updateSettings({ allowUpscale: event.target.checked })} /><span /></label></div></>}
              {matches('容量 ファイルサイズ target 目標 圧縮') && <><div className="field"><label>目標ファイルサイズ <span className="field-hint">0で無効</span></label><div className="input-with-unit"><input type="number" min="0" step="0.1" value={settings.targetBytes ? settings.targetBytes / 1_000_000 : 0} onChange={(event) => updateSettings({ targetBytes: Number(event.target.value) > 0 ? Number(event.target.value) * 1_000_000 : null })} /><span>MB</span></div></div>{settings.targetBytes && <><div className="field"><label htmlFor="strategy">調整方針</label><select id="strategy" value={settings.targetStrategy} onChange={(event) => updateSettings({ targetStrategy: event.target.value as ImageSettings['targetStrategy'] })}><option value="quality">解像度を優先</option><option value="balanced">バランス</option><option value="guarantee">必ず指定容量以下</option></select></div><div className="field"><label>最低品質 <span>{Math.round(settings.minimumQuality * 100)}%</span></label><input type="range" min="20" max="90" value={Math.round(settings.minimumQuality * 100)} onChange={(event) => updateSettings({ minimumQuality: Number(event.target.value) / 100 })} /></div></>}</>}
              {matches('回転 反転 rotate flip 背景 アルファ 透過') && <><div className="field"><label htmlFor="rotation">回転</label><select id="rotation" value={settings.rotation} onChange={(event) => updateSettings({ rotation: Number(event.target.value) as ImageSettings['rotation'] })}><option value="0">回転なし</option><option value="90">右へ90°</option><option value="180">180°</option><option value="270">左へ90°</option></select></div><div className="check-row"><span>左右反転</span><label className="switch"><input type="checkbox" checked={settings.flipHorizontal} onChange={(event) => updateSettings({ flipHorizontal: event.target.checked })} /><span /></label></div><div className="check-row"><span>上下反転</span><label className="switch"><input type="checkbox" checked={settings.flipVertical} onChange={(event) => updateSettings({ flipVertical: event.target.checked })} /><span /></label></div><div className="field"><label>余白・透過の背景色</label><div className="field-row"><select value={settings.background} onChange={(event) => updateSettings({ background: event.target.value })}><option value="transparent">透明</option><option value="#ffffff">白</option><option value="#000000">黒</option></select>{settings.background !== 'transparent' && <input type="color" value={settings.background} onChange={(event) => updateSettings({ background: event.target.value })} />}</div></div></>}
              {matches('名前 ファイル名 命名 template') && <div className="field"><label>ファイル名テンプレート <span className="field-hint">{'{name} {index}'}</span></label><input value={settings.filenameTemplate} onChange={(event) => updateSettings({ filenameTemplate: event.target.value })} /></div>}
              <div className="helper-note"><Info /> Canvasで再生成するため、EXIF・位置情報・編集ソフト固有のメタデータは出力に含まれません。</div>
            </>
          )}
          <div className="panel-divider" />
          {processing ? <div><div className="progress-copy"><span>{progressName}</span><span>{Math.round(progress * 100)}%</span></div><div className="progress-bar"><span style={{ width: `${progress * 100}%` }} /></div></div> : <button className="button button--accent button--wide" disabled={!assets.length} onClick={runProcessing}><Play /> {assets.length > 1 ? `${assets.length}枚を処理` : '処理を開始'}</button>}
          {results.length > 0 && <><button className="button button--primary button--wide" onClick={downloadAll}><Download /> {results.length > 1 ? 'ZIPでまとめて保存' : '画像を保存'}</button><div className="result-list">{results.map((result) => <div className="result-row" key={result.id}><div><strong>{result.filename}</strong><span>{formatBytes(result.source.size)} → {formatBytes(result.blob.size)}</span></div><button className="mini-button" onClick={() => downloadBlob(result.blob, result.filename)} aria-label={`${result.filename}を保存`}><Download /></button></div>)}</div></>}
          <div className="panel-divider" />
          <button className="icon-text-button" onClick={() => setPresetDialog(true)}><Plus /> 現在の設定をプリセット保存</button>
          <input ref={presetInput} className="sr-only" type="file" accept="application/json" onChange={(event) => event.target.files?.[0] && void handlePresetImport(event.target.files[0])} />
          <button className="icon-text-button" onClick={() => presetInput.current?.click()}><Upload /> プリセットを読み込む</button>
          {customPresets.length > 0 && <button className="icon-text-button" onClick={() => downloadBlob(exportPresets(customPresets), 'lct-image-presets.json')}><Archive /> プリセットを書き出す</button>}
        </aside>
      </div>

      {presetDialog && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setPresetDialog(false)}><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="preset-title"><div className="dialog__header"><div><h2 id="preset-title">カスタムプリセットを保存</h2><p>現在の形式・解像度・品質・命名設定を端末に保存します。</p></div><button className="mini-button" onClick={() => setPresetDialog(false)}><X /></button></div><div className="dialog__body"><div className="field"><label htmlFor="preset-name">プリセット名</label><input id="preset-name" autoFocus value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="例: ブログ用 1200px" onKeyDown={(event) => event.key === 'Enter' && persistPreset()} /></div><div className="helper-note"><Sparkles /> プリセットはこのブラウザに保存され、JSONでバックアップできます。</div></div><div className="dialog__footer"><button className="button" onClick={() => setPresetDialog(false)}>キャンセル</button><button className="button button--accent" disabled={!presetName.trim()} onClick={persistPreset}>保存 <ChevronRight /></button></div></div></div>}
    </WorkspaceShell>
  )
}
