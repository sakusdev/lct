import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import App from './App'

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

describe('application shell', () => {
  it('shows the local-first home experience', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: /素材を入れる/ })).toBeInTheDocument()
    expect(screen.getByText('アップロードなし')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /画像を整える/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /動画を整える/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /3Dモデルを確認/ })).toBeInTheDocument()
  })
})
