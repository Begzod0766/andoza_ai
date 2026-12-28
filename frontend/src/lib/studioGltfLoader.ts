import type * as THREE from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { studioBasis } from './studioBasis'

// A separate manager keeps the application decoder out of the user's texture URL remapping.
let draco: DRACOLoader | undefined

export function makeGltfLoader(manager?: THREE.LoadingManager): GLTFLoader {
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
  draco ??= new DRACOLoader().setDecoderPath('/draco/gltf165/').setWorkerLimit(2)
  loader.setDRACOLoader(draco)
  const basis = studioBasis()
  return basis ? loader.setKTX2Loader(basis) : loader
}
