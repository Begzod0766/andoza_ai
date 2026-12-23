import * as THREE from "three"

// Reconstruct points in metres, relative to the eye. Sampling a cube keeps
// the neighbourhood continuous through the panorama seam and both poles.
export const CONTACT_SHADOWS = /* glsl */`
  #include <packing>
  uniform samplerCube roomDepth;
  vec3 pointAt(vec3 ray) {
    // Sample packed bytes without filtering across carries. Use the ray
    // through that texel's centre, otherwise flat plaster looks corrugated.
    vec3 m = abs(ray);
    ray /= max(m.x, max(m.y, m.z));
    vec3 grid = (clamp(floor((ray + 1.0) * 256.0), 0.0, 511.0) + 0.5) / 256.0 - 1.0;
    ray = mix(grid, ray, step(vec3(0.999999), abs(ray)));
    float d = unpackRGBAToDepth(textureCube(roomDepth, ray));
    vec3 a = abs(ray);
    return ray * (-perspectiveDepthToViewZ(d, 0.05, 100.0) / max(a.x, max(a.y, a.z)));
  }
  vec3 tangentAt(vec3 dir, vec3 centre, vec3 axis) {
    vec3 forward = pointAt(dir + axis * 0.006) - centre;
    vec3 back = centre - pointAt(dir - axis * 0.006);
    return dot(forward, forward) < dot(back, back) ? forward : back;
  }
  float visibility(vec3 dir) {
    vec3 p = pointAt(dir);
    float dist = length(p);
    if (dist > 15.0 || dist < 0.08) return 1.0;
    vec3 u = normalize(cross(dir, abs(dir.y) < 0.98 ? vec3(0,1,0) : vec3(1,0,0)));
    vec3 v = cross(dir, u);
    vec3 n = cross(tangentAt(dir,p,u), tangentAt(dir,p,v));
    if (dot(n,n) < 1e-12) return 1.0;
    n = normalize(n);
    if (dot(n,dir) > 0.0) n = -n;
    float shade = 0.0;
    // Decorrelate the spiral between pixels to avoid projected sample bands.
    float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.005838))));
    // Only nearby surfaces on the exposed side of this face cast a shadow.
    // A small bias rejects the depth quantisation of a flat wall.
    for (int i=0; i<32; ++i) {
      float angle = float(i)*2.399963 + jitter*1.57;
      float r = (float(i)+jitter)/32.0;
      float offset = 0.007 + 0.21*r*r/dist;
      vec3 delta = pointAt(dir + (cos(angle)*u + sin(angle)*v)*offset) - p;
      float len = max(length(delta), 0.001);
      float facing = max((dot(n,delta)-0.0015)/len - 0.13, 0.0);
      shade += facing * (1.0 - smoothstep(0.02,0.40,len));
    }
    return 1.0 - min(0.42, shade * (1.8/32.0));
  }
`

export function captureDepth(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.Vector3) {
  const depth = new THREE.WebGLCubeRenderTarget(512, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
  })
  const camera = new THREE.CubeCamera(0.05, 100, depth)
  camera.position.copy(eye)
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  const { background, overrideMaterial } = scene
  const hidden: THREE.Object3D[] = []
  try {
    // Ignore glass, light sprites and outlines when estimating solid contacts.
    scene.traverseVisible(obj => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        if (mats.some(m => m.visible && m.depthWrite && (!m.transparent || m.opacity > 0.5))) return
      } else if (!(obj instanceof THREE.Sprite || obj instanceof THREE.Line || obj instanceof THREE.Points)) return
      hidden.push(obj)
    })
    for (const obj of hidden) obj.visible = false
    scene.background = new THREE.Color(0xffffff)
    scene.overrideMaterial = material
    camera.update(renderer, scene)
    return depth
  } catch {
    depth.dispose()
    return null
  } finally {
    scene.background = background
    scene.overrideMaterial = overrideMaterial
    for (const obj of hidden) obj.visible = true
    material.dispose()
  }
}
