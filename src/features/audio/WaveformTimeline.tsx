import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { clamp, formatDuration } from '../../utils/format'
import { trackDuration, type AudioTrack, type TimeRange } from './audioProcessing'

interface WaveformCanvasProps {
  track: AudioTrack
  timelineDuration: number
  active: boolean
}

function WaveformCanvas({ track, timelineDuration, active }: WaveformCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(rect.width * ratio))
      canvas.height = Math.max(1, Math.round(rect.height * ratio))
      const context = canvas.getContext('2d')
      if (!context) return
      context.scale(ratio, ratio)
      const width = rect.width
      const height = rect.height
      const styles = getComputedStyle(document.documentElement)
      const line = styles.getPropertyValue('--line').trim()
      const inkFaint = styles.getPropertyValue('--ink-faint').trim()
      const accent = styles.getPropertyValue(track.color === 'coral' ? '--accent' : '--blue').trim()

      context.clearRect(0, 0, width, height)
      context.strokeStyle = line
      context.lineWidth = 1
      context.beginPath()
      context.moveTo(0, height / 2)
      context.lineTo(width, height / 2)
      context.stroke()

      for (let part = 1; part < 4; part += 1) {
        context.globalAlpha = 0.35
        context.beginPath()
        context.moveTo(0, (height * part) / 4)
        context.lineTo(width, (height * part) / 4)
        context.stroke()
      }
      context.globalAlpha = 1

      const startX = (track.offset / timelineDuration) * width
      const drawWidth = (trackDuration(track) / timelineDuration) * width
      const samples = track.channels[0]?.length ?? 0
      const pixels = Math.max(1, Math.floor(drawWidth))
      context.strokeStyle = accent || inkFaint
      context.globalAlpha = active ? 0.94 : 0.62
      context.lineWidth = 1
      context.beginPath()
      for (let pixel = 0; pixel < pixels; pixel += 1) {
        const sampleStart = Math.floor((pixel / pixels) * samples)
        const sampleEnd = Math.max(sampleStart + 1, Math.floor(((pixel + 1) / pixels) * samples))
        let min = 1
        let max = -1
        for (let sample = sampleStart; sample < sampleEnd; sample += 1) {
          let value = 0
          for (const channel of track.channels) value += channel[sample] / track.channels.length
          min = Math.min(min, value)
          max = Math.max(max, value)
        }
        const x = startX + pixel
        context.moveTo(x, height / 2 + min * height * 0.43)
        context.lineTo(x, height / 2 + max * height * 0.43)
      }
      context.stroke()
      context.globalAlpha = 1
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [track, timelineDuration, active])

  return <canvas ref={ref} aria-label={`${track.name}の波形`} />
}

interface WaveformTimelineProps {
  tracks: AudioTrack[]
  duration: number
  activeId: string | null
  selection: TimeRange | null
  currentTime: number
  onActive: (id: string) => void
  onSelection: (selection: TimeRange | null) => void
  onSeek: (time: number) => void
}

export function WaveformTimeline({ tracks, duration, activeId, selection, currentTime, onActive, onSelection, onSeek }: WaveformTimelineProps) {
  const stack = useRef<HTMLDivElement>(null)
  const [dragStart, setDragStart] = useState<number | null>(null)
  const safeDuration = Math.max(0.01, duration)

  const timeFromPointer = (event: ReactPointerEvent): number => {
    const rect = stack.current?.getBoundingClientRect()
    if (!rect) return 0
    return clamp(((event.clientX - rect.left) / rect.width) * safeDuration, 0, safeDuration)
  }

  const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const time = timeFromPointer(event)
    setDragStart(time)
    onSelection({ start: time, end: time })
  }

  const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStart === null) return
    const time = timeFromPointer(event)
    onSelection({ start: Math.min(dragStart, time), end: Math.max(dragStart, time) })
  }

  const pointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStart === null) return
    const time = timeFromPointer(event)
    if (Math.abs(time - dragStart) < safeDuration * 0.004) {
      onSelection(null)
      onSeek(time)
    } else {
      onSeek(Math.min(dragStart, time))
    }
    setDragStart(null)
  }

  const marks = Array.from({ length: 6 }, (_, index) => (safeDuration * index) / 5)
  return (
    <div className="audio-timeline">
      <div className="timeline-ruler"><div className="timeline-ruler__marks">{marks.map((time) => <span key={time}>{formatDuration(time)}</span>)}</div></div>
      <div ref={stack} className="waveform-stack" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}>
        {selection && selection.end > selection.start && <div className="timeline-selection" style={{ left: `${(selection.start / safeDuration) * 100}%`, width: `${((selection.end - selection.start) / safeDuration) * 100}%` }} />}
        <div className="timeline-playhead" style={{ left: `${(currentTime / safeDuration) * 100}%` }} />
        {tracks.map((track) => (
          <div key={track.id} className={`waveform-track ${track.id === activeId ? 'is-active' : ''}`} onPointerDown={() => onActive(track.id)}>
            <span className="waveform-track__label">{track.name} · {track.sampleRate / 1000}kHz</span>
            <WaveformCanvas track={track} timelineDuration={safeDuration} active={track.id === activeId} />
          </div>
        ))}
      </div>
    </div>
  )
}
