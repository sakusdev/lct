/// <reference types="vite/client" />

interface Navigator {
  deviceMemory?: number
}

interface HTMLInputElement {
  webkitdirectory: boolean
}

interface HTMLCanvasElement {
  captureStream(frameRate?: number): MediaStream
}
