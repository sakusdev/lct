export type Workspace = 'home' | 'image' | 'audio' | 'video' | 'model' | 'package'
export type Mode = 'basic' | 'advanced'
export type Theme = 'light' | 'dark'

export interface ToastMessage {
  id: number
  title: string
  detail?: string
  tone?: 'success' | 'warning' | 'danger' | 'neutral'
}

export interface CustomPreset<T = unknown> {
  id: string
  name: string
  kind: 'image' | 'audio'
  createdAt: string
  settings: T
}
