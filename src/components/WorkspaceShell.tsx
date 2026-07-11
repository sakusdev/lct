import { ArrowLeft, Check, CloudOff, Cpu, HardDrive } from 'lucide-react'
import type { ReactNode } from 'react'

interface WorkspaceShellProps {
  eyebrow: string
  title: string
  description: string
  onBack: () => void
  children: ReactNode
  actions?: ReactNode
}

export function WorkspaceShell({ eyebrow, title, description, onBack, children, actions }: WorkspaceShellProps) {
  return (
    <main className="workspace-page">
      <section className="workspace-intro page-width">
        <button className="back-link" type="button" onClick={onBack}>
          <ArrowLeft /> すべてのツール
        </button>
        <div className="workspace-intro__content">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          {actions}
        </div>
        <div className="trust-row" aria-label="処理方針">
          <span><CloudOff /> 外部送信なし</span>
          <span><Cpu /> ブラウザ内処理</span>
          <span><HardDrive /> 元ファイルを変更しない</span>
          <span><Check /> アカウント不要</span>
        </div>
      </section>
      {children}
    </main>
  )
}
