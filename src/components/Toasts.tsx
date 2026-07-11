import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import type { ToastMessage } from '../types'

export function Toasts({ messages, onDismiss }: { messages: ToastMessage[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {messages.map((message) => {
        const Icon =
          message.tone === 'success'
            ? CheckCircle2
            : message.tone === 'danger'
              ? XCircle
              : message.tone === 'warning'
                ? AlertTriangle
                : Info
        return (
          <div className={`toast toast--${message.tone ?? 'neutral'}`} key={message.id}>
            <Icon className="toast__icon" />
            <div>
              <strong>{message.title}</strong>
              {message.detail && <p>{message.detail}</p>}
            </div>
            <button type="button" onClick={() => onDismiss(message.id)} aria-label="通知を閉じる"><X /></button>
          </div>
        )
      })}
    </div>
  )
}
