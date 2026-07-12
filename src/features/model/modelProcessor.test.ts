import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { inspectModel } from './modelProcessor'

describe('3D model inspection', () => {
  it('counts geometry and bounding dimensions', () => {
    const group = new THREE.Group()
    group.add(new THREE.Mesh(new THREE.BoxGeometry(2, 4, 6), new THREE.MeshStandardMaterial()))
    const stats = inspectModel(group)
    expect(stats.meshes).toBe(1)
    expect(stats.triangles).toBe(12)
    expect(stats.dimensions).toEqual({ x: 2, y: 4, z: 6 })
  })
})
