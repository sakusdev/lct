import { AudioLines, Box, Boxes, Clapperboard, Image, Menu, Moon, PackageCheck, Sun, X } from 'lucide-react'
import { useState } from 'react'
import type { Theme, Workspace } from '../types'

interface HeaderProps {
  workspace: Workspace
  theme: Theme
  onTheme: () => void
  onNavigate: (workspace: Workspace) => void
}

export function Header({ workspace, theme, onTheme, onNavigate }: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = (target: Workspace) => {
    onNavigate(target)
    setMenuOpen(false)
  }

  return (
    <header className="app-header">
      <button className="brand" type="button" onClick={() => navigate('home')} aria-label="ホームへ戻る">
        <span className="brand__mark" aria-hidden="true">
          <Box />
        </span>
        <span>
          <strong>Local Creator</strong>
          <small>TOOLKIT</small>
        </span>
      </button>

      <nav className={`main-nav ${menuOpen ? 'is-open' : ''}`} aria-label="メインナビゲーション">
        <button className={workspace === 'image' ? 'is-active' : ''} onClick={() => navigate('image')}>
          <Image /> 画像
        </button>
        <button className={workspace === 'audio' ? 'is-active' : ''} onClick={() => navigate('audio')}>
          <AudioLines /> 音声
        </button>
        <button className={workspace === 'video' ? 'is-active' : ''} onClick={() => navigate('video')}>
          <Clapperboard /> 動画
        </button>
        <button className={workspace === 'model' ? 'is-active' : ''} onClick={() => navigate('model')}>
          <Boxes /> 3D
        </button>
        <button className={workspace === 'package' ? 'is-active' : ''} onClick={() => navigate('package')}>
          <PackageCheck /> 配布パック
        </button>
      </nav>

      <div className="header-actions">
        <span className="local-chip"><span className="status-dot" /> LOCAL ONLY</span>
        <button className="icon-button" type="button" onClick={onTheme} aria-label="テーマを切り替える">
          {theme === 'light' ? <Moon /> : <Sun />}
        </button>
        <button
          className="icon-button menu-button"
          type="button"
          onClick={() => setMenuOpen((value) => !value)}
          aria-label="メニューを開く"
          aria-expanded={menuOpen}
        >
          {menuOpen ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  )
}
