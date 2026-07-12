import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js'
import { baseName, sanitizeFilename } from '../../utils/format'

export interface LoadedModel {
  scene: THREE.Group
  animations: THREE.AnimationClip[]
  sourceName: string
  sourceBytes: number
}

export interface TextureInfo {
  name: string
  width: number
  height: number
}

export interface MaterialInfo {
  name: string
  type: string
  transparent: boolean
}

export interface ModelStats {
  nodes: number
  meshes: number
  vertices: number
  triangles: number
  materials: MaterialInfo[]
  textures: TextureInfo[]
  animations: number
  dimensions: { x: number; y: number; z: number }
  warnings: string[]
  hierarchy: Array<{ id: string; name: string; type: string; depth: number }>
}

export interface ModelExportSettings {
  simplifyRatio: 1 | 0.75 | 0.5
  maxTextureSize: 0 | 512 | 1024 | 2048
  removeInvisible: boolean
  scale: number
  keepAnimations: boolean
  filename: string
}

function textureSize(texture: THREE.Texture): { width: number; height: number } {
  const image = texture.image as { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | undefined
  return { width: image?.width ?? image?.videoWidth ?? 0, height: image?.height ?? image?.videoHeight ?? 0 }
}

function materialTextures(material: THREE.Material): THREE.Texture[] {
  const textures: THREE.Texture[] = []
  for (const value of Object.values(material)) if (value instanceof THREE.Texture && !textures.includes(value)) textures.push(value)
  return textures
}

export function inspectModel(scene: THREE.Object3D, animations: THREE.AnimationClip[] = []): ModelStats {
  let nodes = 0
  let meshes = 0
  let vertices = 0
  let triangles = 0
  let missingNormals = 0
  let missingUvs = 0
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  const hierarchy: ModelStats['hierarchy'] = []
  scene.traverse((object) => {
    nodes += 1
    let depth = 0
    let parent = object.parent
    while (parent && parent !== scene) { depth += 1; parent = parent.parent }
    if (hierarchy.length < 300) hierarchy.push({ id: object.uuid, name: object.name || '(unnamed)', type: object.type, depth })
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    meshes += 1
    const position = mesh.geometry.getAttribute('position')
    const count = position?.count ?? 0
    vertices += count
    triangles += mesh.geometry.index ? mesh.geometry.index.count / 3 : count / 3
    if (!mesh.geometry.getAttribute('normal')) missingNormals += 1
    if (!mesh.geometry.getAttribute('uv')) missingUvs += 1
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    meshMaterials.filter(Boolean).forEach((material) => {
      materials.add(material)
      materialTextures(material).forEach((texture) => textures.add(texture))
    })
  })
  const bounds = new THREE.Box3().setFromObject(scene)
  const size = bounds.isEmpty() ? new THREE.Vector3() : bounds.getSize(new THREE.Vector3())
  const textureList = [...textures].map((texture, index) => {
    const dimensions = textureSize(texture)
    return { name: texture.name || `Texture ${index + 1}`, ...dimensions }
  })
  const warnings: string[] = []
  if (vertices > 250_000) warnings.push(`頂点数が${vertices.toLocaleString()}あります。Web用途では軽量化を検討してください。`)
  if (missingNormals) warnings.push(`${missingNormals}個のメッシュに法線がありません。`)
  if (missingUvs) warnings.push(`${missingUvs}個のメッシュにUVがありません。`)
  const oversized = textureList.filter((texture) => Math.max(texture.width, texture.height) > 4096)
  if (oversized.length) warnings.push(`${oversized.length}枚のテクスチャが4096pxを超えています。`)
  if (!meshes) warnings.push('表示可能なメッシュが見つかりません。')
  return {
    nodes,
    meshes,
    vertices,
    triangles: Math.round(triangles),
    materials: [...materials].map((material, index) => ({ name: material.name || `Material ${index + 1}`, type: material.type, transparent: material.transparent })),
    textures: textureList,
    animations: animations.length,
    dimensions: { x: size.x, y: size.y, z: size.z },
    warnings,
    hierarchy,
  }
}

function fileLookup(files: File[]): { urls: string[]; find: (url: string) => string } {
  const urls: string[] = []
  const lookup = new Map<string, string>()
  files.forEach((file) => {
    const url = URL.createObjectURL(file)
    urls.push(url)
    const path = (file.webkitRelativePath || file.name).replaceAll('\\', '/')
    lookup.set(path, url)
    lookup.set(file.name, url)
    lookup.set(path.split('/').pop() || file.name, url)
  })
  return {
    urls,
    find: (requested) => {
      const decoded = decodeURIComponent(requested).replace(/^\.\//, '').replaceAll('\\', '/')
      return lookup.get(decoded) ?? lookup.get(decoded.split('/').pop() || '') ?? requested
    },
  }
}

export async function loadModel(files: File[]): Promise<LoadedModel> {
  const source = files.find((file) => /\.(glb|gltf|obj)$/i.test(file.name))
  if (!source) throw new Error('GLB、glTF、OBJファイルが見つかりません。')
  const resources = fileLookup(files)
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(resources.find)
  try {
    if (/\.obj$/i.test(source.name)) {
      const loader = new OBJLoader(manager)
      const mtl = files.find((file) => /\.mtl$/i.test(file.name))
      if (mtl) {
        const creator = new MTLLoader(manager).parse(await mtl.text(), '')
        creator.preload()
        loader.setMaterials(creator)
      }
      const scene = loader.parse(await source.text())
      scene.name = baseName(source.name)
      return { scene, animations: [], sourceName: source.name, sourceBytes: files.reduce((sum, file) => sum + file.size, 0) }
    }
    const loader = new GLTFLoader(manager)
    const data = /\.glb$/i.test(source.name) ? await source.arrayBuffer() : await source.text()
    const gltf = await loader.parseAsync(data, '')
    gltf.scene.name ||= baseName(source.name)
    return { scene: gltf.scene, animations: gltf.animations, sourceName: source.name, sourceBytes: files.reduce((sum, file) => sum + file.size, 0) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/draco/i.test(message)) throw new Error('Draco圧縮モデルを読み込めませんでした。非圧縮GLBとして書き出してから再試行してください。')
    throw new Error(`モデルを読み込めませんでした: ${message}`)
  } finally {
    resources.urls.forEach((url) => URL.revokeObjectURL(url))
  }
}

function cloneForExport(scene: THREE.Group): THREE.Group {
  const clone = scene.clone(true)
  clone.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry = mesh.geometry.clone()
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((material) => material.clone())
    else if (mesh.material) mesh.material = mesh.material.clone()
  })
  return clone
}

function resizeTexture(texture: THREE.Texture, maxSize: number): THREE.Texture {
  const size = textureSize(texture)
  if (!maxSize || !size.width || Math.max(size.width, size.height) <= maxSize) return texture
  const image = texture.image as CanvasImageSource
  const scale = maxSize / Math.max(size.width, size.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(size.width * scale))
  canvas.height = Math.max(1, Math.round(size.height * scale))
  const context = canvas.getContext('2d')
  if (!context) return texture
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const clone = texture.clone()
  clone.image = canvas
  clone.needsUpdate = true
  return clone
}

export async function exportGlb(
  model: LoadedModel,
  settings: ModelExportSettings,
  onProgress?: (progress: number) => void,
): Promise<{ blob: Blob; filename: string; stats: ModelStats }> {
  const scene = cloneForExport(model.scene)
  onProgress?.(0.12)
  if (settings.removeInvisible) {
    const removals: THREE.Object3D[] = []
    scene.traverse((object) => { if (object !== scene && !object.visible) removals.push(object) })
    removals.forEach((object) => object.parent?.remove(object))
  }
  if (settings.scale !== 1) scene.scale.multiplyScalar(settings.scale)
  const modifier = new SimplifyModifier()
  if (settings.simplifyRatio < 1) {
    const meshes: THREE.Mesh[] = []
    scene.traverse((object) => { const mesh = object as THREE.Mesh; if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(mesh) })
    meshes.forEach((mesh, index) => {
      const positions = mesh.geometry.getAttribute('position')
      const removeCount = Math.floor((positions?.count ?? 0) * (1 - settings.simplifyRatio))
      if (removeCount > 10) {
        try { mesh.geometry = modifier.modify(mesh.geometry, removeCount) } catch { /* Keep original geometry when simplification is unsafe. */ }
      }
      onProgress?.(0.12 + (index + 1) / Math.max(1, meshes.length) * 0.35)
    })
  }
  if (settings.maxTextureSize) {
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || !mesh.material) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach((material) => {
        for (const [key, value] of Object.entries(material)) {
          if (value instanceof THREE.Texture) (material as unknown as Record<string, unknown>)[key] = resizeTexture(value, settings.maxTextureSize)
        }
        material.needsUpdate = true
      })
    })
  }
  scene.updateMatrixWorld(true)
  onProgress?.(0.55)
  const exporter = new GLTFExporter()
  const result = await exporter.parseAsync(scene, {
    binary: true,
    onlyVisible: settings.removeInvisible,
    animations: settings.keepAnimations ? model.animations : [],
    trs: false,
  })
  if (!(result instanceof ArrayBuffer)) throw new Error('GLBバイナリを生成できませんでした。')
  onProgress?.(1)
  return {
    blob: new Blob([result], { type: 'model/gltf-binary' }),
    filename: `${sanitizeFilename(settings.filename || baseName(model.sourceName))}.glb`,
    stats: inspectModel(scene, settings.keepAnimations ? model.animations : []),
  }
}
