import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Header } from './components/Header'
import { Toasts } from './components/Toasts'
import { Home } from './features/home/Home'
import type { Theme, ToastMessage, Workspace } from './types'

const ImageWorkspace = lazy(() => import('./features/image/ImageWorkspace').then((module) => ({ default: module.ImageWorkspace })))
const AudioWorkspace = lazy(() => import('./features/audio/AudioWorkspace').then((module) => ({ default: module.AudioWorkspace })))
const VideoWorkspace = lazy(() => import('./features/video/VideoWorkspace').then((module) => ({ default: module.VideoWorkspace })))
const ModelWorkspace = lazy(() => import('./features/model/ModelWorkspace').then((module) => ({ default: module.ModelWorkspace })))
const PackageWorkspace = lazy(() => import('./features/package/PackageWorkspace').then((module) => ({ default: module.PackageWorkspace })))

const workspaceFromHash = (): Workspace => {
  const value = window.location.hash.slice(1)
  return value === 'image' || value === 'audio' || value === 'video' || value === 'model' || value === 'package' ? value : 'home'
}

export default function App() {
  const [workspace, setWorkspace] = useState<Workspace>(workspaceFromHash)
  const [handoff, setHandoff] = useState<{ id: number; files: File[] } | null>(null)
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('lct-theme') === 'dark' ? 'dark' : 'light'))
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('lct-theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#171713' : '#f5f3ee')
  }, [theme])

  useEffect(() => {
    const onHash = () => setWorkspace(workspaceFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const notify = useCallback((title: string, detail?: string, tone: ToastMessage['tone'] = 'neutral') => {
    const id = Date.now() + Math.random()
    setToasts((messages) => [...messages.slice(-3), { id, title, detail, tone }])
    window.setTimeout(() => setToasts((messages) => messages.filter((message) => message.id !== id)), 5_500)
  }, [])

  const navigate = useCallback((target: Workspace, files?: File[]) => {
    window.location.hash = target === 'home' ? '' : target
    setWorkspace(target)
    setHandoff(files?.length ? { id: Date.now(), files } : null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  return (
    <div className="app-shell">
      <Header workspace={workspace} theme={theme} onTheme={() => setTheme((value) => (value === 'light' ? 'dark' : 'light'))} onNavigate={navigate} />
      {workspace === 'home' && <Home onNavigate={navigate} />}
      <Suspense fallback={<div className="route-loading"><span /><strong>ツールを準備しています</strong></div>}>
        {workspace === 'image' && <ImageWorkspace key={`image-${handoff?.id ?? 'empty'}`} initialFiles={handoff?.files} onBack={() => navigate('home')} notify={notify} />}
        {workspace === 'audio' && <AudioWorkspace key={`audio-${handoff?.id ?? 'empty'}`} initialFiles={handoff?.files} onBack={() => navigate('home')} notify={notify} />}
        {workspace === 'video' && <VideoWorkspace key={`video-${handoff?.id ?? 'empty'}`} initialFiles={handoff?.files} onBack={() => navigate('home')} notify={notify} />}
        {workspace === 'model' && <ModelWorkspace key={`model-${handoff?.id ?? 'empty'}`} initialFiles={handoff?.files} onBack={() => navigate('home')} notify={notify} />}
        {workspace === 'package' && <PackageWorkspace key={`package-${handoff?.id ?? 'empty'}`} initialFiles={handoff?.files} onBack={() => navigate('home')} notify={notify} />}
      </Suspense>
      <footer className="app-footer page-width"><span>Local Creator Toolkit</span><span>すべての処理は、このブラウザの中で。</span><span>Made for creators.</span></footer>
      <Toasts messages={toasts} onDismiss={(id) => setToasts((messages) => messages.filter((message) => message.id !== id))} />
    </div>
  )
}
