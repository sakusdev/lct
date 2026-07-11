import {
  AudioLines,
  CircleStop,
  Clock3,
  Split,
  Download,
  Eraser,
  TrendingDown,
  TrendingUp,
  Gauge,
  Info,
  Mic,
  Pause,
  Play,
  Redo2,
  Save,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
  WandSparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileDrop } from '../../components/FileDrop'
import { WorkspaceShell } from '../../components/WorkspaceShell'
import type { ToastMessage } from '../../types'
import { baseName, clamp, downloadBlob, formatBytes, formatDuration, sanitizeFilename } from '../../utils/format'
import { encodeMp3, encodeOpus, encodeWav, type AudioOutputFormat } from './audioEncoders'
import {
  applyFade,
  applyGain,
  calculatePeak,
  cloneTracks,
  decodeAudioFile,
  deleteRange,
  normalizeTrack,
  removeSilences,
  renderMix,
  splitTrack,
  timelineDuration,
  trackDuration,
  trimToRange,
  type AudioTrack,
  type TimeRange,
} from './audioProcessing'
import { WaveformTimeline } from './WaveformTimeline'

interface AudioWorkspaceProps {
  initialFiles?: File[]
  onBack: () => void
  notify: (title: string, detail?: string, tone?: ToastMessage['tone']) => void
}

type InspectorTab = 'effects' | 'properties' | 'output'

interface ExportSettings {
  format: AudioOutputFormat
  bitrate: number
  sampleRate: 44_100 | 48_000
  bitDepth: 16 | 24 | 32
  channels: 1 | 2
  range: 'all' | 'selection'
  filename: string
}

const initialExport: ExportSettings = {
  format: 'wav',
  bitrate: 192,
  sampleRate: 48_000,
  bitDepth: 24,
  channels: 2,
  range: 'all',
  filename: 'edited-audio',
}

export function AudioWorkspace({ initialFiles = [], onBack, notify }: AudioWorkspaceProps) {
  const [tracks, setTracks] = useState<AudioTrack[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [selection, setSelection] = useState<TimeRange | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [past, setPast] = useState<AudioTrack[][]>([])
  const [future, setFuture] = useState<AudioTrack[][]>([])
  const [tab, setTab] = useState<InspectorTab>('effects')
  const [gainDb, setGainDb] = useState(3)
  const [silence, setSilence] = useState({ thresholdDb: -45, minimumDuration: 0.5, padding: 0.15 })
  const [exportSettings, setExportSettings] = useState(initialExport)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [recording, setRecording] = useState(false)
  const [recordingLevel, setRecordingLevel] = useState(0)
  const [countdown, setCountdown] = useState<number | null>(null)
  const loadedInitial = useRef(false)
  const audioContext = useRef<AudioContext | null>(null)
  const sources = useRef<AudioBufferSourceNode[]>([])
  const animationFrame = useRef(0)
  const playStarted = useRef({ contextTime: 0, timelineTime: 0, limit: 0 })
  const recorder = useRef<MediaRecorder | null>(null)
  const recordingStream = useRef<MediaStream | null>(null)
  const recordingChunks = useRef<Blob[]>([])
  const meterTimer = useRef<number | null>(null)

  const duration = useMemo(() => timelineDuration(tracks), [tracks])
  const activeTrack = tracks.find((track) => track.id === activeId) ?? tracks[0]
  const peak = useMemo(() => (activeTrack ? calculatePeak(activeTrack) : null), [activeTrack])
  const hasSelection = Boolean(selection && selection.end - selection.start > 0.001)

  const loadFiles = useCallback(async (files: File[]) => {
    const audioFiles = files.filter((file) => file.type.startsWith('audio/') || /\.(wav|mp3|ogg|opus|m4a|aac|flac|webm)$/i.test(file.name))
    const available = Math.max(0, 2 - tracks.length)
    if (!audioFiles.length) {
      notify('音声ファイルが見つかりません', 'WAV、MP3、Ogg、Opus、AACなどを選択してください。', 'warning')
      return
    }
    if (audioFiles.length > available) notify('MVPでは2トラックまでです', `先頭の${available}ファイルを読み込みます。`, 'warning')
    const loaded: AudioTrack[] = []
    for (const file of audioFiles.slice(0, available)) {
      try {
        loaded.push(await decodeAudioFile(file, tracks.length + loaded.length === 0 ? 'coral' : 'blue'))
      } catch (error) {
        notify('音声を読み込めませんでした', error instanceof Error ? error.message : file.name, 'danger')
      }
    }
    if (loaded.length) {
      setTracks((items) => [...items, ...loaded])
      setActiveId((id) => id ?? loaded[0].id)
      setExportSettings((value) => ({ ...value, filename: sanitizeFilename(baseName(loaded[0].name)) + '-edited' }))
      notify(`${loaded.length}トラックを読み込みました`, '波形上をドラッグすると範囲を選択できます。', 'success')
    }
  }, [notify, tracks.length])

  useEffect(() => {
    if (loadedInitial.current || !initialFiles.length) return
    loadedInitial.current = true
    void loadFiles(initialFiles)
  }, [initialFiles, loadFiles])

  const stopSources = useCallback(() => {
    cancelAnimationFrame(animationFrame.current)
    sources.current.forEach((source) => {
      try { source.stop() } catch { /* already stopped */ }
    })
    sources.current = []
    setPlaying(false)
  }, [])

  useEffect(() => () => {
    stopSources()
    void audioContext.current?.close()
    recordingStream.current?.getTracks().forEach((track) => track.stop())
    if (meterTimer.current) window.clearInterval(meterTimer.current)
  }, [stopSources])

  const pausePlayback = useCallback(() => {
    const context = audioContext.current
    if (context && playing) {
      const elapsed = context.currentTime - playStarted.current.contextTime
      setCurrentTime(clamp(playStarted.current.timelineTime + elapsed, 0, duration))
    }
    stopSources()
  }, [duration, playing, stopSources])

  const play = useCallback(async () => {
    if (!tracks.length) return
    if (playing) {
      pausePlayback()
      return
    }
    let context = audioContext.current
    if (!context || context.state === 'closed') {
      context = new AudioContext()
      audioContext.current = context
    }
    await context.resume()
    const start = currentTime >= duration - 0.01 ? 0 : currentTime
    const limit = selection && start >= selection.start && start < selection.end ? selection.end : duration
    const hasSolo = tracks.some((track) => track.solo)
    const nextSources: AudioBufferSourceNode[] = []
    tracks.forEach((track) => {
      if (track.muted || (hasSolo && !track.solo)) return
      const end = track.offset + trackDuration(track)
      if (end <= start || track.offset >= limit) return
      const buffer = context.createBuffer(track.channels.length, track.channels[0].length, track.sampleRate)
      track.channels.forEach((channel, index) => buffer.copyToChannel(channel, index))
      const source = context.createBufferSource()
      const gain = context.createGain()
      gain.gain.value = track.gain
      source.buffer = buffer
      source.connect(gain).connect(context.destination)
      const when = context.currentTime + Math.max(0, track.offset - start)
      const offset = Math.max(0, start - track.offset)
      const playDuration = Math.min(trackDuration(track) - offset, limit - Math.max(start, track.offset))
      source.start(when, offset, Math.max(0, playDuration))
      nextSources.push(source)
    })
    sources.current = nextSources
    playStarted.current = { contextTime: context.currentTime, timelineTime: start, limit }
    setCurrentTime(start)
    setPlaying(true)
    const tick = () => {
      if (!audioContext.current) return
      const next = start + (audioContext.current.currentTime - playStarted.current.contextTime)
      if (next >= limit) {
        setCurrentTime(limit >= duration ? 0 : limit)
        stopSources()
        return
      }
      setCurrentTime(next)
      animationFrame.current = requestAnimationFrame(tick)
    }
    animationFrame.current = requestAnimationFrame(tick)
  }, [currentTime, duration, pausePlayback, playing, selection, stopSources, tracks])

  const commitTracks = (next: AudioTrack[], message?: string) => {
    stopSources()
    setPast((items) => [...items.slice(-11), cloneTracks(tracks)])
    setFuture([])
    setTracks(next)
    setCurrentTime((time) => clamp(time, 0, timelineDuration(next)))
    if (message) notify(message, undefined, 'success')
  }

  const updateActive = (operation: (track: AudioTrack) => AudioTrack, message?: string) => {
    if (!activeTrack) return
    commitTracks(tracks.map((track) => (track.id === activeTrack.id ? operation(track) : track)), message)
  }

  const undo = useCallback(() => {
    if (!past.length) return
    stopSources()
    const previous = past[past.length - 1]
    setFuture((items) => [cloneTracks(tracks), ...items].slice(0, 12))
    setTracks(cloneTracks(previous))
    setPast((items) => items.slice(0, -1))
  }, [past, stopSources, tracks])

  const redo = useCallback(() => {
    if (!future.length) return
    stopSources()
    const next = future[0]
    setPast((items) => [...items, cloneTracks(tracks)].slice(-12))
    setTracks(cloneTracks(next))
    setFuture((items) => items.slice(1))
  }, [future, stopSources, tracks])

  const deleteSelection = useCallback(() => {
    if (!activeTrack || !selection || !hasSelection) return
    updateActive((track) => deleteRange(track, selection), '選択範囲を削除しました')
    setSelection(null)
  // updateActive is intentionally scoped to the latest render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrack, selection, hasSelection])

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (/INPUT|TEXTAREA|SELECT/.test(target.tagName)) return
      if (event.code === 'Space') { event.preventDefault(); void play() }
      if ((event.key === 'Delete' || event.key === 'Backspace') && hasSelection) { event.preventDefault(); deleteSelection() }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [deleteSelection, hasSelection, play, redo, undo])

  const trim = () => {
    if (!selection || !activeTrack || !hasSelection) return
    updateActive((track) => trimToRange(track, selection), '選択範囲でトリミングしました')
    setCurrentTime(selection.start)
    setSelection(null)
  }

  const split = () => {
    if (!activeTrack) return
    if (tracks.length >= 2) { notify('分割には空きトラックが必要です', 'MVPでは最大2トラックです。', 'warning'); return }
    const pair = splitTrack(activeTrack, currentTime)
    if (!pair) { notify('クリップの内側に再生位置を置いてください', undefined, 'warning'); return }
    commitTracks(tracks.flatMap((track) => (track.id === activeTrack.id ? pair : [track])), '再生位置でクリップを分割しました')
    setActiveId(pair[1].id)
  }

  const applySilenceRemoval = () => {
    if (!activeTrack) return
    const result = removeSilences(activeTrack, silence)
    if (!result.removed) { notify('削除対象の無音は見つかりませんでした', '判定レベルや最短時間を調整してください。', 'neutral'); return }
    updateActive(() => result.track, `${formatDuration(result.removed, true)}の無音を削除しました`)
    setSelection(null)
  }

  const toggleTrack = (id: string, patch: Partial<AudioTrack>) => setTracks((items) => items.map((track) => (track.id === id ? { ...track, ...patch } : track)))

  const removeTrack = (id: string) => {
    const next = tracks.filter((track) => track.id !== id)
    commitTracks(next)
    if (activeId === id) setActiveId(next[0]?.id ?? null)
  }

  const startRecording = async () => {
    if (recording) { recorder.current?.stop(); return }
    if (tracks.length >= 2) { notify('録音用の空きトラックがありません', 'どちらかのトラックを削除してから録音してください。', 'warning'); return }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { notify('このブラウザではマイク録音を利用できません', undefined, 'danger'); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      recordingStream.current = stream
      for (let count = 3; count >= 1; count -= 1) { setCountdown(count); await new Promise((resolve) => window.setTimeout(resolve, 700)) }
      setCountdown(null)
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type))
      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorder.current = mediaRecorder
      recordingChunks.current = []
      mediaRecorder.ondataavailable = (event) => { if (event.data.size) recordingChunks.current.push(event.data) }
      mediaRecorder.onstop = async () => {
        setRecording(false)
        setRecordingLevel(0)
        if (meterTimer.current) window.clearInterval(meterTimer.current)
        stream.getTracks().forEach((track) => track.stop())
        const blob = new Blob(recordingChunks.current, { type: mediaRecorder.mimeType })
        try {
          const file = new File([blob], `recording-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.webm`, { type: mediaRecorder.mimeType })
          const decoded = await decodeAudioFile(file, tracks.length ? 'blue' : 'coral')
          decoded.offset = currentTime
          setTracks((items) => [...items, decoded])
          setActiveId(decoded.id)
          notify('録音を新しいトラックへ追加しました', formatDuration(trackDuration(decoded), true), 'success')
        } catch (error) {
          notify('録音データを読み込めませんでした', error instanceof Error ? error.message : undefined, 'danger')
        }
      }
      const meterContext = new AudioContext()
      const analyser = meterContext.createAnalyser()
      analyser.fftSize = 256
      meterContext.createMediaStreamSource(stream).connect(analyser)
      const values = new Uint8Array(analyser.fftSize)
      meterTimer.current = window.setInterval(() => { analyser.getByteTimeDomainData(values); let level = 0; for (const value of values) level = Math.max(level, Math.abs(value - 128) / 128); setRecordingLevel(level) }, 80)
      mediaRecorder.start(200)
      setRecording(true)
    } catch (error) {
      setCountdown(null)
      recordingStream.current?.getTracks().forEach((track) => track.stop())
      notify('マイクを開始できませんでした', error instanceof Error ? error.message : 'ブラウザの権限を確認してください。', 'danger')
    }
  }

  const exportAudio = async () => {
    if (!tracks.length) return
    if (exportSettings.range === 'selection' && !hasSelection) { notify('書き出す範囲を波形上で選択してください', undefined, 'warning'); return }
    setExporting(true)
    setExportProgress(0.04)
    try {
      const sampleRate = exportSettings.format === 'opus' ? 48_000 : exportSettings.sampleRate
      const rendered = await renderMix(tracks, sampleRate, exportSettings.channels, exportSettings.range === 'selection' && selection ? selection : undefined)
      setExportProgress(0.25)
      let blob: Blob
      if (exportSettings.format === 'wav') {
        blob = encodeWav(rendered, exportSettings.bitDepth)
        setExportProgress(1)
      } else if (exportSettings.format === 'mp3') {
        blob = await encodeMp3(rendered, exportSettings.bitrate, (value) => setExportProgress(0.25 + value * 0.75))
      } else {
        blob = await encodeOpus(rendered, exportSettings.bitrate, (value) => setExportProgress(0.25 + value * 0.75))
      }
      downloadBlob(blob, `${sanitizeFilename(exportSettings.filename)}.${exportSettings.format}`)
      notify('音声を書き出しました', `${formatBytes(blob.size)} · ${sampleRate / 1000}kHz`, 'success')
    } catch (error) {
      notify('音声を書き出せませんでした', error instanceof Error ? error.message : undefined, 'danger')
    } finally {
      setExporting(false)
      setExportProgress(0)
    }
  }

  const estimatedBytes = useMemo(() => {
    const seconds = exportSettings.range === 'selection' && selection ? selection.end - selection.start : duration
    return exportSettings.format === 'wav'
      ? seconds * exportSettings.sampleRate * exportSettings.channels * (exportSettings.bitDepth / 8) + 44
      : seconds * exportSettings.bitrate * 1000 / 8
  }, [duration, exportSettings, selection])

  return (
    <WorkspaceShell eyebrow="AUDIO EDITOR" title="波形を見ながら、音を仕上げる。" description="カット、トリミング、フェード、ノーマライズ、無音削除、2トラックのミックスをブラウザだけで。" onBack={onBack} actions={<button className="button button--primary" disabled={!tracks.length || exporting} onClick={() => setTab('output')}><Save /> 書き出し設定</button>}>
      <div className="audio-workspace">
        <div className="audio-toolbar">
          <div className="toolbar-group"><button className="toolbar-button toolbar-button--play" disabled={!tracks.length} onClick={() => void play()}>{playing ? <Pause /> : <Play />}<span>{playing ? '一時停止' : '再生'}</span></button><button className="toolbar-button" disabled={!tracks.length} onClick={() => { stopSources(); setCurrentTime(0) }}><CircleStop /><span>停止</span></button><button className={`toolbar-button ${recording ? 'recording-pulse' : ''}`} onClick={() => void startRecording()}><Mic /><span>{recording ? '録音停止' : countdown ? `${countdown}` : '録音'}</span></button></div>
          <div className="toolbar-group"><button className="toolbar-button" disabled={!past.length} onClick={undo}><Undo2 /><span>元に戻す</span></button><button className="toolbar-button" disabled={!future.length} onClick={redo}><Redo2 /><span>やり直す</span></button></div>
          <div className="toolbar-group"><button className="toolbar-button" disabled={!hasSelection} onClick={deleteSelection}><Trash2 /><span>削除</span></button><button className="toolbar-button" disabled={!hasSelection} onClick={trim}><Scissors /><span>トリム</span></button><button className="toolbar-button" disabled={!activeTrack} onClick={split}><Split /><span>分割</span></button></div>
          <div className="audio-toolbar__time">{formatDuration(currentTime, true)} / {formatDuration(duration, true)}</div>
        </div>
        {!tracks.length ? (
          <div className="audio-empty"><FileDrop accept="audio/*" onFiles={(files) => void loadFiles(files)} title="音声ファイルをドロップ" description="WAV・MP3・Ogg・Opus・AACなど · 最大2トラック" icon={<AudioLines />} /></div>
        ) : (
          <div className="audio-main">
            <aside className="audio-sidebar">
              <div className="panel-heading"><div><h3>トラック</h3><p>最大2トラック</p></div><span className="panel-heading__count">{tracks.length}/2</span></div>
              <div className="track-list">
                {tracks.map((track) => <div key={track.id} className={`track-control ${track.id === activeTrack?.id ? 'is-active' : ''}`} onClick={() => setActiveId(track.id)}><div className="track-control__head"><span className={`track-color ${track.color === 'blue' ? 'track-color--blue' : ''}`} /><div><strong>{track.name}</strong><small>{formatDuration(trackDuration(track))} · {track.channels.length === 1 ? 'MONO' : 'STEREO'}</small></div><button className="mini-button" onClick={(event) => { event.stopPropagation(); removeTrack(track.id) }}><Trash2 /></button></div><div className="track-buttons"><button className={track.muted ? 'is-active' : ''} onClick={() => toggleTrack(track.id, { muted: !track.muted })}>MUTE</button><button className={track.solo ? 'is-active' : ''} onClick={() => toggleTrack(track.id, { solo: !track.solo })}>SOLO</button></div><label className="track-volume"><Volume2 /><input type="range" min="0" max="1.5" step="0.01" value={track.gain} onChange={(event) => toggleTrack(track.id, { gain: Number(event.target.value) })} /></label></div>)}
              </div>
              {tracks.length < 2 && <FileDrop compact accept="audio/*" onFiles={(files) => void loadFiles(files)} title="トラックを追加" description="重ねてミックス" />}
              {recording && <div className="helper-note warning-note"><Mic /> 録音中 <div className="meter" style={{ flex: 1 }}><span style={{ width: `${recordingLevel * 100}%` }} /></div></div>}
            </aside>
            <WaveformTimeline tracks={tracks} duration={duration} activeId={activeTrack?.id ?? null} selection={selection} currentTime={currentTime} onActive={setActiveId} onSelection={setSelection} onSeek={(time) => { stopSources(); setCurrentTime(time) }} />
            <aside className="audio-inspector">
              <div className="inspector-tabs"><button className={tab === 'effects' ? 'is-active' : ''} onClick={() => setTab('effects')}>エフェクト</button><button className={tab === 'properties' ? 'is-active' : ''} onClick={() => setTab('properties')}>プロパティ</button><button className={tab === 'output' ? 'is-active' : ''} onClick={() => setTab('output')}>出力</button></div>
              <div className="inspector-body">
                {tab === 'effects' && <div><div className="selection-card"><div><span>選択開始</span><strong>{selection ? formatDuration(selection.start, true) : '—'}</strong></div><div><span>選択時間</span><strong>{selection ? formatDuration(selection.end - selection.start, true) : '—'}</strong></div></div><div className="effect-grid"><button className="effect-button" disabled={!hasSelection} onClick={deleteSelection}><Eraser /><strong>選択を削除</strong></button><button className="effect-button" disabled={!hasSelection} onClick={trim}><Scissors /><strong>選択でトリム</strong></button><button className="effect-button" disabled={!hasSelection} onClick={() => selection && updateActive((track) => applyFade(track, selection, 'in'), 'フェードインを適用しました')}><TrendingUp /><strong>フェードイン</strong></button><button className="effect-button" disabled={!hasSelection} onClick={() => selection && updateActive((track) => applyFade(track, selection, 'out'), 'フェードアウトを適用しました')}><TrendingDown /><strong>フェードアウト</strong></button><button className="effect-button" disabled={!activeTrack} onClick={() => updateActive((track) => normalizeTrack(track, -1), 'ピークを−1dBへ正規化しました')}><Gauge /><strong>ノーマライズ</strong></button><button className="effect-button" disabled={!activeTrack} onClick={split}><Split /><strong>再生位置で分割</strong></button></div><div className="panel-divider" /><div className="field"><label>音量変更 <span>{gainDb > 0 ? '+' : ''}{gainDb} dB</span></label><input type="range" min="-18" max="18" step="1" value={gainDb} onChange={(event) => setGainDb(Number(event.target.value))} /></div><button className="button button--wide" onClick={() => updateActive((track) => applyGain(track, hasSelection ? selection : null, gainDb), `${gainDb > 0 ? '+' : ''}${gainDb}dBを適用しました`)}><Volume2 /> {hasSelection ? '選択範囲' : 'トラック全体'}へ適用</button><div className="panel-divider" /><h3>無音を短くする</h3><div className="field-row"><div className="field"><label>判定レベル</label><div className="input-with-unit"><input type="number" min="-80" max="-10" value={silence.thresholdDb} onChange={(event) => setSilence((value) => ({ ...value, thresholdDb: Number(event.target.value) }))} /><span>dB</span></div></div><div className="field"><label>最短時間</label><div className="input-with-unit"><input type="number" min="0.1" max="10" step="0.1" value={silence.minimumDuration} onChange={(event) => setSilence((value) => ({ ...value, minimumDuration: Number(event.target.value) }))} /><span>秒</span></div></div></div><div className="field"><label>前後に残す余白</label><div className="input-with-unit"><input type="number" min="0" max="2" step="0.05" value={silence.padding} onChange={(event) => setSilence((value) => ({ ...value, padding: Number(event.target.value) }))} /><span>秒</span></div></div><button className="button button--accent button--wide" onClick={applySilenceRemoval}><WandSparkles /> 無音を検出して削除</button></div>}
                {tab === 'properties' && activeTrack && <div><div className="panel-heading"><div><h3>{activeTrack.name}</h3><p>選択中のトラック</p></div><SlidersHorizontal /></div><div className="field"><label>開始位置</label><div className="input-with-unit"><input type="number" min="0" step="0.01" value={activeTrack.offset} onChange={(event) => toggleTrack(activeTrack.id, { offset: Math.max(0, Number(event.target.value)) })} /><span>秒</span></div></div><div className="field"><label>トラック音量 <span>{Math.round(activeTrack.gain * 100)}%</span></label><input type="range" min="0" max="1.5" step="0.01" value={activeTrack.gain} onChange={(event) => toggleTrack(activeTrack.id, { gain: Number(event.target.value) })} /></div><div className="panel-divider" /><div className="selection-card"><div><span>サンプルレート</span><strong>{activeTrack.sampleRate / 1000} kHz</strong></div><div><span>チャンネル</span><strong>{activeTrack.channels.length === 1 ? 'MONO' : 'STEREO'}</strong></div><div><span>ピーク</span><strong>{peak?.peakDb === -Infinity ? '−∞' : `${peak?.peakDb.toFixed(1)} dB`}</strong></div><div><span>クリッピング</span><strong>{peak?.clipping ?? 0}</strong></div></div>{peak && peak.clipping > 0 ? <div className="helper-note warning-note"><Info /> クリッピング候補があります。ノーマライズまたは音量調整をおすすめします。</div> : <div className="helper-note success-note"><Sparkles /> 目立つクリッピングは検出されませんでした。</div>}</div>}
                {tab === 'output' && <div><div className="panel-heading"><div><h3>書き出し</h3><p>ミックス結果を保存</p></div><Download /></div><div className="field"><label>ファイル名</label><input value={exportSettings.filename} onChange={(event) => setExportSettings((value) => ({ ...value, filename: event.target.value }))} /></div><div className="field"><label htmlFor="audio-format">形式</label><select id="audio-format" value={exportSettings.format} onChange={(event) => setExportSettings((value) => ({ ...value, format: event.target.value as AudioOutputFormat, sampleRate: event.target.value === 'opus' ? 48_000 : value.sampleRate }))}><option value="wav">WAV（非圧縮）</option><option value="mp3">MP3</option><option value="opus">Ogg Opus</option></select></div>{exportSettings.format === 'wav' ? <div className="field"><label htmlFor="bit-depth">ビット深度</label><select id="bit-depth" value={exportSettings.bitDepth} onChange={(event) => setExportSettings((value) => ({ ...value, bitDepth: Number(event.target.value) as 16 | 24 | 32 }))}><option value="16">16bit PCM</option><option value="24">24bit PCM</option><option value="32">32bit Float</option></select></div> : <div className="field"><label>ビットレート</label><select value={exportSettings.bitrate} onChange={(event) => setExportSettings((value) => ({ ...value, bitrate: Number(event.target.value) }))}>{(exportSettings.format === 'mp3' ? [96,128,160,192,256,320] : [64,96,128,160,192,256]).map((rate) => <option value={rate} key={rate}>{rate} kbps</option>)}</select></div>}<div className="field-row"><div className="field"><label>サンプルレート</label><select disabled={exportSettings.format === 'opus'} value={exportSettings.format === 'opus' ? 48000 : exportSettings.sampleRate} onChange={(event) => setExportSettings((value) => ({ ...value, sampleRate: Number(event.target.value) as 44_100 | 48_000 }))}><option value="44100">44.1 kHz</option><option value="48000">48 kHz</option></select></div><div className="field"><label>チャンネル</label><select value={exportSettings.channels} onChange={(event) => setExportSettings((value) => ({ ...value, channels: Number(event.target.value) as 1 | 2 }))}><option value="1">Mono</option><option value="2">Stereo</option></select></div></div><div className="field"><label>書き出し範囲</label><select value={exportSettings.range} onChange={(event) => setExportSettings((value) => ({ ...value, range: event.target.value as 'all' | 'selection' }))}><option value="all">プロジェクト全体</option><option value="selection" disabled={!hasSelection}>選択範囲</option></select></div><div className="helper-note"><Clock3 /> 推定サイズ: 約{formatBytes(estimatedBytes)}。実際の圧縮結果はエンコーダーにより変わります。</div>{exportSettings.format === 'opus' && <div className="helper-note"><Info /> Opusは仕様上48kHzで書き出します。対応にはWebCodecsが必要です。</div>}{exporting ? <div><div className="progress-copy"><span>音声をエンコード中</span><span>{Math.round(exportProgress * 100)}%</span></div><div className="progress-bar"><span style={{ width: `${exportProgress * 100}%` }} /></div></div> : <button className="button button--accent button--wide" onClick={() => void exportAudio()}><Download /> {exportSettings.format.toUpperCase()}を書き出す</button>}</div>}
              </div>
            </aside>
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
