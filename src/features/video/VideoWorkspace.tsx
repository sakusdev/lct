import {
  AudioLines,
  Calculator,
  Camera,
  Check,
  Download,
  Film,
  Info,
  Play,
  RotateCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileDrop } from '../../components/FileDrop'
import { WorkspaceShell } from '../../components/WorkspaceShell'
import type { Mode, ToastMessage } from '../../types'
import { downloadBlob, formatBytes, formatDuration } from '../../utils/format'
import { defaultVideoSettings, videoPresets } from './presets'
import {
  calculateTargetVideoBitrate,
  captureThumbnail,
  createGif,
  estimatedVideoSize,
  extractAudio,
  outputDimensions,
  preferredVideoMime,
  probeVideo,
  processVideo,
  type VideoMetadata,
  type VideoProcessResult,
  type VideoSettings,
} from './videoProcessor'

interface VideoWorkspaceProps {
  initialFiles?: File[]
  onBack: () => void
  notify: (title: string, detail?: string, tone?: ToastMessage['tone']) => void
}

export function VideoWorkspace({ initialFiles = [], onBack, notify }: VideoWorkspaceProps) {
  const [file, setFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState<string | null>(null)
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null)
  const [settings, setSettings] = useState<VideoSettings>(defaultVideoSettings)
  const [mode, setMode] = useState<Mode>('basic')
  const [preset, setPreset] = useState('web')
  const [search, setSearch] = useState('')
  const [previewTime, setPreviewTime] = useState(0)
  const [targetMb, setTargetMb] = useState(0)
  const [result, setResult] = useState<VideoProcessResult | null>(null)
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [working, setWorking] = useState<'video' | 'audio' | 'gif' | null>(null)
  const [progress, setProgress] = useState(0)
  const [gifWidth, setGifWidth] = useState(480)
  const [gifFps, setGifFps] = useState(10)
  const abortController = useRef<AbortController | null>(null)
  const preview = useRef<HTMLVideoElement>(null)
  const initialized = useRef(false)
  const mp4Supported = useMemo(() => Boolean(preferredVideoMime('mp4', 'h264')), [])

  const addFiles = async (files: File[]) => {
    const next = files.find((candidate) => candidate.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(candidate.name))
    if (!next) {
      notify('動画ファイルが見つかりません', 'MP4、WebM、MOVなどを選択してください。', 'warning')
      return
    }
    try {
      const info = await probeVideo(next)
      if (!Number.isFinite(info.duration) || info.duration <= 0) throw new Error('動画の長さを取得できません。')
      if (sourceUrl) URL.revokeObjectURL(sourceUrl)
      if (resultUrl) URL.revokeObjectURL(resultUrl)
      const url = URL.createObjectURL(next)
      setFile(next)
      setSourceUrl(url)
      setMetadata(info)
      setPreviewTime(0)
      setSettings((value) => ({ ...value, start: 0, end: info.duration }))
      setResult(null)
      setResultUrl(null)
      notify('動画を読み込みました', `${info.width}×${info.height} · ${formatDuration(info.duration)}`, 'success')
    } catch (error) {
      notify('動画を読み込めませんでした', error instanceof Error ? error.message : undefined, 'danger')
    }
  }

  useEffect(() => {
    if (initialized.current || !initialFiles.length) return
    initialized.current = true
    void addFiles(initialFiles)
  // Initial handoff is consumed once when the workspace mounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles])

  useEffect(() => () => { if (sourceUrl) URL.revokeObjectURL(sourceUrl) }, [sourceUrl])
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl) }, [resultUrl])

  const updateSettings = (patch: Partial<VideoSettings>) => {
    setSettings((value) => ({ ...value, ...patch }))
    setPreset('custom')
    setResult(null)
    if (resultUrl) URL.revokeObjectURL(resultUrl)
    setResultUrl(null)
  }

  const applyPreset = (item: (typeof videoPresets)[number]) => {
    const nextSettings: VideoSettings = { ...defaultVideoSettings, ...item.settings, start: settings.start, end: settings.end }
    if (nextSettings.container === 'mp4' && !mp4Supported) {
      nextSettings.container = 'webm'
      nextSettings.codec = 'vp9'
      notify('このブラウザではMP4エンコードを利用できません', '同等品質のWebM設定へ切り替えました。', 'neutral')
    }
    setSettings(nextSettings)
    setPreset(item.id)
    setResult(null)
    if (resultUrl) URL.revokeObjectURL(resultUrl)
    setResultUrl(null)
  }

  const seekPreview = (time: number) => {
    setPreviewTime(time)
    if (preview.current) preview.current.currentTime = time
  }

  const runVideo = async () => {
    if (!file || !metadata) return
    setWorking('video')
    setProgress(0)
    const controller = new AbortController()
    abortController.current = controller
    try {
      const output = await processVideo(file, metadata, settings, setProgress, controller.signal)
      if (resultUrl) URL.revokeObjectURL(resultUrl)
      const url = URL.createObjectURL(output.blob)
      setResult(output)
      setResultUrl(url)
      notify('動画を書き出しました', `${formatBytes(output.blob.size)} · ${output.width}×${output.height}`, 'success')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') notify('動画処理を中断しました', undefined, 'neutral')
      else notify('動画を処理できませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setWorking(null)
      setProgress(0)
      abortController.current = null
    }
  }

  const makeThumbnail = async () => {
    if (!file) return
    try {
      const blob = await captureThumbnail(file, previewTime)
      downloadBlob(blob, `${file.name.replace(/\.[^.]+$/, '')}-thumbnail.jpg`)
      notify('現在位置のサムネイルを保存しました', formatDuration(previewTime, true), 'success')
    } catch (error) {
      notify('サムネイルを作成できませんでした', error instanceof Error ? error.message : undefined, 'danger')
    }
  }

  const runAudioExtract = async () => {
    if (!file || !metadata) return
    setWorking('audio')
    setProgress(0)
    try {
      const output = await extractAudio(file, metadata, settings.start, settings.end, setProgress)
      downloadBlob(output.blob, output.filename)
      notify('動画から音声を抽出しました', `${formatBytes(output.blob.size)} · Opus`, 'success')
    } catch (error) {
      notify('音声を抽出できませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setWorking(null)
      setProgress(0)
    }
  }

  const runGif = async () => {
    if (!file || !metadata) return
    setWorking('gif')
    setProgress(0)
    try {
      const blob = await createGif(file, metadata, settings.start, settings.end, gifWidth, gifFps, setProgress)
      downloadBlob(blob, `${file.name.replace(/\.[^.]+$/, '')}.gif`)
      notify('GIFを作成しました', `${formatBytes(blob.size)} · ${gifWidth}px · ${gifFps}fps`, 'success')
    } catch (error) {
      notify('GIFを作成できませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setWorking(null)
      setProgress(0)
    }
  }

  const applyTargetSize = () => {
    if (!metadata || targetMb <= 0) return
    const duration = settings.end - settings.start
    const bitrate = calculateTargetVideoBitrate(targetMb * 1_000_000, duration, settings.mute ? 0 : settings.audioBitrate)
    updateSettings({ videoBitrate: bitrate })
    notify('目標容量から映像ビットレートを計算しました', `${bitrate.toLocaleString()}kbps`, 'success')
  }

  const trimDuration = Math.max(0, settings.end - settings.start)
  const estimated = estimatedVideoSize(trimDuration, settings.videoBitrate, settings.audioBitrate, settings.mute)
  const dimensions = metadata ? outputDimensions(metadata, settings) : [settings.width, settings.height]
  const matches = (keywords: string) => !search.trim() || keywords.includes(search.trim().toLowerCase())

  return (
    <WorkspaceShell eyebrow="VIDEO STUDIO" title="切り出して、軽くして、すぐ共有。" description="トリミング、解像度・フレームレート変更、圧縮、回転、音声抽出を端末内のMedia APIだけで実行します。" onBack={onBack}>
      <div className="video-workspace">
        <aside className="video-source-panel">
          <div className="panel-heading"><div><h2>素材</h2><p>処理する動画</p></div><Film /></div>
          <FileDrop compact accept="video/*" multiple={false} onFiles={(files) => void addFiles(files)} title={file ? '動画を入れ替える' : '動画を選択'} description="MP4・WebM・MOV" />
          {file && metadata && <><div className="video-file-card"><span className="file-row__icon"><Film /></span><div><strong>{file.name}</strong><small>{formatBytes(file.size)} · {metadata.width}×{metadata.height}<br />{formatDuration(metadata.duration, true)}</small></div><button className="mini-button" onClick={() => { if (sourceUrl) URL.revokeObjectURL(sourceUrl); if (resultUrl) URL.revokeObjectURL(resultUrl); setFile(null); setSourceUrl(null); setMetadata(null); setResult(null); setResultUrl(null) }}><Trash2 /></button></div><div className="panel-divider" /><h3>クイック出力</h3><button className="button button--wide" disabled={Boolean(working)} onClick={() => void makeThumbnail()}><Camera /> 現在位置を画像保存</button><button className="button button--wide" disabled={Boolean(working)} onClick={() => void runAudioExtract()}><AudioLines /> 選択範囲の音声抽出</button><button className="button button--wide" disabled={Boolean(working)} onClick={() => void runGif()}><Sparkles /> 選択範囲をGIF化</button><div className="helper-note"><Info /> 変換と音声抽出は動画を実時間で再生しながら行います。タブを閉じないでください。</div></>}
        </aside>

        <section className="video-stage-panel">
          {!sourceUrl || !metadata ? <div className="empty-state"><div><span className="empty-state__icon"><Film /></span><h2>動画を追加して始めましょう</h2><p>ファイルはアップロードされず、プレビューも変換もこのブラウザ内で行われます。</p><FileDrop compact accept="video/*" multiple={false} onFiles={(files) => void addFiles(files)} title="動画を選択" /></div></div> : <>
            <div className="video-preview-shell">
              {resultUrl ? <video key={resultUrl} src={resultUrl} controls playsInline /> : <video ref={preview} src={sourceUrl} controls playsInline onTimeUpdate={(event) => setPreviewTime(event.currentTarget.currentTime)} />}
              <span className="video-preview-label">{resultUrl ? 'OUTPUT PREVIEW' : 'SOURCE PREVIEW'}</span>
            </div>
            <div className="video-trimmer">
              <div className="panel-heading"><div><h2>切り出し範囲</h2><p>両端の時刻を指定</p></div><span className="panel-heading__count">{formatDuration(trimDuration, true)}</span></div>
              <div className="trim-track"><span style={{ left: `${metadata.duration ? settings.start / metadata.duration * 100 : 0}%`, right: `${metadata.duration ? 100 - settings.end / metadata.duration * 100 : 0}%` }} /><i style={{ left: `${metadata.duration ? previewTime / metadata.duration * 100 : 0}%` }} /></div>
              <div className="field-row"><div className="field"><label>開始</label><div className="input-with-unit"><input type="number" min="0" max={settings.end - 0.05} step="0.01" value={Number(settings.start.toFixed(2))} onChange={(event) => { const value = Math.min(settings.end - 0.05, Math.max(0, Number(event.target.value))); updateSettings({ start: value }); seekPreview(value) }} /><span>秒</span></div></div><div className="field"><label>終了</label><div className="input-with-unit"><input type="number" min={settings.start + 0.05} max={metadata.duration} step="0.01" value={Number(settings.end.toFixed(2))} onChange={(event) => { const value = Math.max(settings.start + 0.05, Math.min(metadata.duration, Number(event.target.value))); updateSettings({ end: value }); seekPreview(value) }} /><span>秒</span></div></div></div>
              <input className="video-seek-range" type="range" min="0" max={metadata.duration} step="0.01" value={previewTime} onChange={(event) => seekPreview(Number(event.target.value))} aria-label="プレビュー位置" />
            </div>
            {result && <div className="video-result-card"><div><span className="success-note helper-note"><Check /> 完了</span><strong>{result.filename}</strong><p>{result.width}×{result.height} · {formatDuration(result.duration)} · {formatBytes(result.blob.size)}</p></div><button className="button button--primary" onClick={() => downloadBlob(result.blob, result.filename)}><Download /> 保存</button></div>}
          </>}
        </section>

        <aside className="video-settings-panel">
          <div className="panel-heading"><div><h2>出力設定</h2><p>{dimensions[0]}×{dimensions[1]} · 約{formatBytes(estimated)}</p></div><Settings2 /></div>
          <div className="mode-switch"><button className={mode === 'basic' ? 'is-active' : ''} onClick={() => setMode('basic')}>Basic</button><button className={mode === 'advanced' ? 'is-active' : ''} onClick={() => setMode('advanced')}>Advanced</button></div>
          <div className="panel-divider" />
          {mode === 'basic' ? <div className="preset-list">{videoPresets.map((item) => <button key={item.id} className={`preset-button ${preset === item.id ? 'is-active' : ''}`} onClick={() => applyPreset(item)}><strong>{item.label}</strong><p>{item.description}</p><small>{item.badge}</small></button>)}</div> : <>
            <div className="search-field"><Search /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="設定を検索…" /></div>
            {matches('形式 コンテナ codec コーデック mp4 webm vp9 vp8 h264') && <><div className="field"><label>コンテナ形式</label><select value={settings.container} onChange={(event) => { const container = event.target.value as VideoSettings['container']; updateSettings({ container, codec: container === 'mp4' ? 'h264' : 'vp9' }) }}><option value="webm">WebM</option><option value="mp4" disabled={!mp4Supported}>MP4 {!mp4Supported ? '（非対応）' : ''}</option></select></div><div className="field"><label>映像コーデック</label><select value={settings.codec} disabled={settings.container === 'mp4'} onChange={(event) => updateSettings({ codec: event.target.value as VideoSettings['codec'] })}>{settings.container === 'mp4' ? <option value="h264">H.264</option> : <><option value="vp9">VP9</option><option value="vp8">VP8</option></>}</select></div></>}
            {matches('解像度 resolution width height 縦横比 crop fit 拡大 upscale') && <><div className="check-row"><span>元の解像度を維持</span><label className="switch"><input type="checkbox" checked={settings.keepSourceSize} onChange={(event) => updateSettings({ keepSourceSize: event.target.checked })} /><span /></label></div>{!settings.keepSourceSize && <><div className="field-row"><div className="field"><label>幅</label><div className="input-with-unit"><input type="number" min="160" max="7680" value={settings.width} onChange={(event) => updateSettings({ width: Number(event.target.value) })} /><span>px</span></div></div><div className="field"><label>高さ</label><div className="input-with-unit"><input type="number" min="90" max="4320" value={settings.height} onChange={(event) => updateSettings({ height: Number(event.target.value) })} /><span>px</span></div></div></div><div className="field"><label>縦横比が違う場合</label><select value={settings.fit} onChange={(event) => updateSettings({ fit: event.target.value as VideoSettings['fit'] })}><option value="contain">画面内に収める</option><option value="cover">中央をクロップ</option><option value="stretch">引き伸ばす</option></select></div><div className="check-row"><span>元より大きく拡大</span><label className="switch"><input type="checkbox" checked={settings.allowUpscale} onChange={(event) => updateSettings({ allowUpscale: event.target.checked })} /><span /></label></div></>}</>}
            {matches('フレームレート fps bitrate ビットレート 容量 file size') && <><div className="field-row"><div className="field"><label>フレームレート</label><select value={settings.frameRate} onChange={(event) => updateSettings({ frameRate: Number(event.target.value) as VideoSettings['frameRate'] })}><option value="24">24 fps</option><option value="30">30 fps</option><option value="60">60 fps</option></select></div><div className="field"><label>映像ビットレート</label><div className="input-with-unit"><input type="number" min="300" max="50000" step="100" value={settings.videoBitrate} onChange={(event) => updateSettings({ videoBitrate: Number(event.target.value) })} /><span>kbps</span></div></div></div><div className="field"><label>目標容量から計算</label><div className="target-size-row"><div className="input-with-unit"><input type="number" min="0" step="1" value={targetMb} onChange={(event) => setTargetMb(Number(event.target.value))} /><span>MB</span></div><button className="button" onClick={applyTargetSize}><Calculator /> 計算</button></div></div></>}
            {matches('音声 audio mute ミュート bitrate') && <><div className="check-row"><span><VolumeX /> 音声を削除</span><label className="switch"><input type="checkbox" checked={settings.mute} onChange={(event) => updateSettings({ mute: event.target.checked })} /><span /></label></div>{!settings.mute && <div className="field"><label>音声ビットレート</label><select value={settings.audioBitrate} onChange={(event) => updateSettings({ audioBitrate: Number(event.target.value) })}><option value="64">64 kbps</option><option value="96">96 kbps</option><option value="128">128 kbps</option><option value="160">160 kbps</option><option value="192">192 kbps</option><option value="256">256 kbps</option><option value="320">320 kbps</option></select></div>}</>}
            {matches('回転 rotate 背景 background') && <><div className="field"><label><RotateCw /> 回転</label><select value={settings.rotation} onChange={(event) => updateSettings({ rotation: Number(event.target.value) as VideoSettings['rotation'] })}><option value="0">回転なし</option><option value="90">右へ90°</option><option value="180">180°</option><option value="270">左へ90°</option></select></div><div className="field"><label>余白の背景色</label><input type="color" value={settings.background} onChange={(event) => updateSettings({ background: event.target.value })} /></div></>}
            {matches('gif アニメーション フレーム') && <><div className="field-row"><div className="field"><label>GIFの幅</label><div className="input-with-unit"><input type="number" min="120" max="800" step="20" value={gifWidth} onChange={(event) => setGifWidth(Number(event.target.value))} /><span>px</span></div></div><div className="field"><label>GIF FPS</label><select value={gifFps} onChange={(event) => setGifFps(Number(event.target.value))}><option value="6">6 fps</option><option value="10">10 fps</option><option value="12">12 fps</option><option value="15">15 fps</option></select></div></div><button className="button button--wide" disabled={!file || trimDuration > 12 || Boolean(working)} onClick={() => void runGif()}><Sparkles /> GIFを生成</button>{trimDuration > 12 && <div className="helper-note warning-note"><Info /> GIFは12秒以内にトリミングしてください。</div>}</>}
            {matches('ファイル名 name template') && <div className="field"><label>ファイル名 <span className="field-hint">{'{name}'}</span></label><input value={settings.filenameTemplate} onChange={(event) => updateSettings({ filenameTemplate: event.target.value })} /></div>}
          </>}
          <div className="panel-divider" />
          <div className="video-estimate"><span><SlidersHorizontal /> 推定出力</span><strong>{formatBytes(estimated)}</strong><small>{dimensions[0]}×{dimensions[1]} · {settings.frameRate}fps · {settings.videoBitrate.toLocaleString()}kbps</small></div>
          {working ? <><div className="progress-copy"><span>{working === 'video' ? '動画をエンコード中' : working === 'audio' ? '音声を抽出中' : 'GIFを生成中'}</span><span>{Math.round(progress * 100)}%</span></div><div className="progress-bar"><span style={{ width: `${progress * 100}%` }} /></div>{working === 'video' && <button className="button button--danger button--wide" onClick={() => abortController.current?.abort()}><Square /> 中断する</button>}</> : <button className="button button--accent button--wide" disabled={!file || !metadata} onClick={() => void runVideo()}><Play /> 動画処理を開始</button>}
          {!preferredVideoMime(settings.container, settings.codec) && <div className="helper-note warning-note"><Info /> 現在の形式はこのブラウザで書き出せません。WebMを選択してください。</div>}
          {result && <div className="helper-note success-note"><Sparkles /> 元の{formatBytes(file?.size ?? 0)}から{formatBytes(result.blob.size)}になりました。</div>}
        </aside>
      </div>
    </WorkspaceShell>
  )
}
