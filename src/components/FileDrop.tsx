import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { FilePlus2, FolderOpen, Upload } from 'lucide-react'

interface FileDropProps {
  onFiles: (files: File[]) => void
  accept?: string
  multiple?: boolean
  directory?: boolean
  compact?: boolean
  title?: string
  description?: string
  icon?: ReactNode
}

export function FileDrop({
  onFiles,
  accept,
  multiple = true,
  directory = false,
  compact = false,
  title = 'ファイルをここへドロップ',
  description = 'またはクリックして端末から選択',
  icon,
}: FileDropProps) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const receive = (files: FileList | null) => {
    if (!files?.length) return
    onFiles(Array.from(files))
    if (input.current) input.current.value = ''
  }

  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    receive(event.dataTransfer.files)
  }

  return (
    <button
      type="button"
      className={`file-drop ${compact ? 'file-drop--compact' : ''} ${dragging ? 'is-dragging' : ''}`}
      onClick={() => input.current?.click()}
      onDragEnter={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={handleDrop}
    >
      <input
        ref={input}
        className="sr-only"
        type="file"
        accept={accept}
        multiple={multiple}
        {...(directory ? { webkitdirectory: 'true' } : {})}
        onChange={(event) => receive(event.target.files)}
      />
      <span className="file-drop__icon" aria-hidden="true">
        {icon ?? (directory ? <FolderOpen /> : compact ? <FilePlus2 /> : <Upload />)}
      </span>
      <span className="file-drop__copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      {!compact && (
        <span className="file-drop__privacy">
          <span className="status-dot" /> アップロードされません
        </span>
      )}
    </button>
  )
}
