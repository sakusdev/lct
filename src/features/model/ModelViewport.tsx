import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { LoadedModel } from './modelProcessor'

interface ModelViewportProps {
  model: LoadedModel
  autoRotate: boolean
  wireframe: boolean
  showGrid: boolean
  animationIndex: number
  background: string
  onCanvas: (canvas: HTMLCanvasElement | null) => void
  onError: (message: string) => void
}

export function ModelViewport({ model, autoRotate, wireframe, showGrid, animationIndex, background, onCanvas, onError }: ModelViewportProps) {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = container.current
    if (!host) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    } catch {
      onError('WebGLを開始できませんでした。ブラウザのハードウェアアクセラレーションを確認してください。')
      return
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.1
    host.replaceChildren(renderer.domElement)
    onCanvas(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(background)
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 100_000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.autoRotate = autoRotate
    controls.autoRotateSpeed = 1.4
    controls.screenSpacePanning = true

    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x544d42, 2.2)
    const key = new THREE.DirectionalLight(0xffffff, 3.2)
    key.position.set(4, 7, 5)
    const rim = new THREE.DirectionalLight(0x90a9ff, 1.8)
    rim.position.set(-5, 3, -4)
    scene.add(hemisphere, key, rim)

    const root = model.scene
    scene.add(root)
    const bounds = new THREE.Box3().setFromObject(root)
    const center = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3())
    const size = bounds.isEmpty() ? new THREE.Vector3(1, 1, 1) : bounds.getSize(new THREE.Vector3())
    const radius = Math.max(size.length() * 0.62, 0.1)
    camera.position.copy(center).add(new THREE.Vector3(radius * 1.25, radius * 0.8, radius * 1.55))
    camera.near = Math.max(radius / 1000, 0.001)
    camera.far = Math.max(radius * 100, 100)
    camera.updateProjectionMatrix()
    controls.target.copy(center)
    controls.minDistance = radius * 0.15
    controls.maxDistance = radius * 12
    controls.update()

    const grid = new THREE.GridHelper(Math.max(size.x, size.z, 1) * 3, 20, 0x66645d, 0x393832)
    grid.position.y = bounds.min.y
    grid.visible = showGrid
    scene.add(grid)

    root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || !mesh.material) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach((material) => { if ('wireframe' in material) (material as THREE.MeshStandardMaterial).wireframe = wireframe })
    })

    const mixer = model.animations.length ? new THREE.AnimationMixer(root) : null
    const clip = model.animations[animationIndex]
    if (mixer && clip) mixer.clipAction(clip).reset().play()
    const clock = new THREE.Clock()
    let frame = 0
    const resize = () => {
      const width = Math.max(1, host.clientWidth)
      const height = Math.max(1, host.clientHeight)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    const animate = () => {
      frame = requestAnimationFrame(animate)
      const delta = Math.min(0.05, clock.getDelta())
      mixer?.update(delta)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      mixer?.stopAllAction()
      controls.dispose()
      scene.remove(root)
      renderer.dispose()
      renderer.forceContextLoss()
      onCanvas(null)
      host.replaceChildren()
    }
  }, [animationIndex, autoRotate, background, model, onCanvas, onError, showGrid, wireframe])

  return <div ref={container} className="model-viewport" aria-label="3Dモデルプレビュー" />
}
