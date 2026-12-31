// How Duck Crossing draws: every model is one instanced batch filled afresh each frame, and every lamp, headlight and
// lantern is painted into one small top-down light map that all the materials read. So lights cost next to nothing.
import * as THREE from 'three';

export const VIEW = new THREE.Vector2(30, 44);     // the ground the light map covers, in tiles
const LIGHT_PX = [240, 352] as const;

export const shared = {
  uLight: { value: null as THREE.Texture | null }, uLightAt: { value: new THREE.Vector2() }, uLightSize: { value: VIEW },
  uTime: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 1 }, uRain: { value: 1 }, uNoise: { value: null as THREE.Texture | null },
  uMirror: { value: null as THREE.Texture | null }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorOn: { value: 1 }
};

const PARS = /* glsl */`
varying vec3 vWorld;
uniform sampler2D uLight, uNoise; uniform vec2 uLightAt, uLightSize; uniform float uTime, uSnow, uWet, uRain;
vec4 lightAt(vec2 p){ return texture2D(uLight, (p - uLightAt) / uLightSize + 0.5); }
`;
const WORLD = /* glsl */`
#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
wp = instanceMatrix * wp;
#endif
vWorld = (modelMatrix * wp).xyz; }
`;

/** The one material every model uses: colour and surface come from the vertices, the paint tint from the instance. */
export function modelMaterial(snow: number) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, envMapIntensity: 1 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, { uHold: { value: snow } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 tone; attribute vec4 surf; varying vec3 vTone; varying vec4 vSurf; varying vec3 vWorld;')
      .replace('#include <color_vertex>', 'vColor = vec4(1.0); vSurf = surf; vTone = tone * tone;\n#ifdef USE_INSTANCING_COLOR\nvTone *= mix(vec3(1.0), instanceColor.rgb, surf.w);\n#endif')
      .replace('#include <project_vertex>', WORLD);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vTone; varying vec4 vSurf; uniform float uHold;${PARS}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTone;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float up = smoothstep(0.35, 0.8, wn.y);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.62, up * uWet);      // rain sits on what faces up
        float snow = uSnow * uHold * up * (1.0 - vSurf.z) * smoothstep(0.2, 0.5, texture2D(uNoise, vWorld.xz * 0.6).r + 0.15);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.76), snow); metalnessFactor *= 1.0 - snow; roughnessFactor = mix(roughnessFactor, 0.85, snow);
        totalEmissiveRadiance += vTone * vSurf.z * 3.2;`)
      .replace('#include <opaque_fragment>', /* glsl */`
        vec3 lamp = min(lightAt(vWorld.xz + wn.xz * 0.35).rgb, vec3(1.7)) * exp(-max(vWorld.y - 0.4, 0.0) * 0.55);
        outgoingLight += (diffuseColor.rgb * (1.0 - metalnessFactor * 0.6) + 0.03 * (1.0 - roughnessFactor)) * lamp * (0.5 + 0.5 * max(wn.y, 0.0) + 0.25 * max(wn.z, 0.0));
        #include <opaque_fragment>`);
  };
  return m;
}

/** Ground: a picture tiled in world space, puddles, rain rings and a mirror of the street. `water` makes it a canal. */
export function groundMaterial(map: THREE.Texture, look: { wet: number; rough: number; snow?: number; water?: boolean; curb?: string }) {
  const m = new THREE.MeshStandardMaterial({ roughness: look.rough, map: null });
  m.customProgramCacheKey = () => `duck-ground-${look.water ? 1 : 0}`;
  const own = { uMap: { value: map }, uLook: { value: new THREE.Vector3(look.wet, look.rough, look.snow ?? 0) }, uCurb: { value: new THREE.Color(look.curb ?? '#3a3d40') } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec4 vMirror; uniform mat4 uMirrorMatrix;').replace('#include <project_vertex>', `${WORLD}\nvMirror = uMirrorMatrix * vec4(vWorld, 1.0);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      ${look.water ? '#define WATER' : ''}
      varying vec4 vMirror; uniform sampler2D uMap, uMirror; uniform float uMirrorOn; uniform vec3 uLook; uniform vec3 uCurb;${PARS}
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      // one drop per cell: a ring that opens and fades, then falls somewhere else
      vec3 rings(vec2 p){ vec2 cell = floor(p), f = fract(p) - 0.5; float h = hash(cell), t = uTime * 1.6 + h * 17.0, n = floor(t); t -= n;
        vec2 o = (vec2(hash(cell + n), hash(cell - n)) - 0.5) * 0.5; vec2 d = f - o; float r = length(d), w = exp(-pow((r - t * 0.34) * 34.0, 2.0)) * (1.0 - t) * step(h, 0.75); return vec3(normalize(d + 1e-4) * w, w); }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 gp = vWorld.xz; vec4 cloud = texture2D(uNoise, gp * 0.045); float side = step(vNormal.y, -2.0);
        vec3 pic = texture2D(uMap, vec2(gp.x * 0.25, 0.5 - gp.y)).rgb; pic *= 0.72 + 0.56 * texture2D(uNoise, gp * 0.021 + 0.3).r;
        vec3 ring = rings(gp * 2.6) * uRain; float puddle = 0.0; vec2 bend;
        #ifdef WATER
          vec4 a = texture2D(uNoise, gp * vec2(0.16, 0.3) + vec2(uTime * 0.05, uTime * 0.016)), b = texture2D(uNoise, gp * vec2(0.37, 0.61) - vec2(uTime * 0.04, -uTime * 0.03));
          bend = (a.rg + b.rg - 1.0) * 1.5 + ring.xy * 0.5; puddle = 1.0; pic = mix(vec3(0.004, 0.022, 0.026), vec3(0.012, 0.07, 0.07), a.r * b.g * 1.6);
        #else
          puddle = smoothstep(0.53, 0.62, cloud.g) * uLook.x * uWet; bend = (texture2D(uNoise, gp * 0.9).rg - 0.5) * mix(0.5, 0.1, puddle) + ring.xy * mix(0.12, 0.6, puddle);
          pic *= 1.0 - 0.42 * uLook.x * uWet * (0.5 + 0.5 * puddle);
        #endif
        diffuseColor.rgb = pic;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(uLook.y * (1.0 - 0.45 * uWet * uLook.x), 0.08, puddle);')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        vec3 wn = inverseTransformDirection(normal, viewMatrix); bool top = wn.y > 0.5;
        if (!top) { diffuseColor.rgb = uCurb * uCurb; puddle = 0.0; roughnessFactor = 0.6; }
        else normal = normalize(normal + (viewMatrix * vec4(bend.x, 0.0, bend.y, 0.0)).xyz * (puddle > 0.5 ? 0.35 : 0.12));
        #ifndef WATER
        float snow = top ? uSnow * smoothstep(0.32, 0.55, cloud.r * 0.5 + texture2D(uNoise, gp * 0.35).g * 0.6) * (1.0 - 0.55 * puddle) * uLook.z : 0.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.56, 0.64), snow); puddle *= 1.0 - snow; roughnessFactor = mix(roughnessFactor, 0.85, snow);
        #else
        float snow = 0.0;
        #endif`)
      .replace('#include <opaque_fragment>', /* glsl */`
        vec4 lit = lightAt(gp + bend * 0.12);
        outgoingLight = outgoingLight * (1.0 - 0.72 * clamp(lit.a, 0.0, 1.0)) + diffuseColor.rgb * lit.rgb * 1.15;
        float shine = top ? (1.0 - snow) * mix(0.3 * uLook.x * (0.35 + 0.65 * uWet), 0.62, puddle) : 0.0;
        #ifdef WATER
          shine = 0.6; float sparkle = pow(max(0.0, bend.x + bend.y - 0.1), 3.0); outgoingLight += lit.rgb * (0.02 + sparkle * 0.9);
        #endif
        outgoingLight += lit.rgb * (0.012 + ring.z * mix(0.05, 0.16, puddle)) * shine * 2.0;
        if (uMirrorOn > 0.5) {
          vec2 uv = vMirror.xy / vMirror.w + bend * vec2(0.022, 0.05); float blur = mix(0.016, 0.003, puddle);
          vec3 seen = (texture2D(uMirror, uv).rgb * 2.0 + texture2D(uMirror, uv + vec2(0.0, blur)).rgb + texture2D(uMirror, uv - vec2(0.0, blur)).rgb + texture2D(uMirror, uv + vec2(blur * 0.4, blur * 2.0)).rgb + texture2D(uMirror, uv - vec2(blur * 0.4, blur * 2.0)).rgb) / 6.0;
          outgoingLight = outgoingLight * (1.0 - shine * 0.5) + min(seen, vec3(3.0)) * shine;
        }
        #include <opaque_fragment>`);
  };
  return m;
}

type Parts = { position: THREE.BufferAttribute; normal: THREE.BufferAttribute; tone: THREE.BufferAttribute; surf: THREE.BufferAttribute; index: THREE.BufferAttribute | null; scale: number };
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), white = new THREE.Color(1, 1, 1);

/** One model, drawn as many times as `put` is called between `clear`s. */
class Batch {
  mesh: THREE.InstancedMesh; scale: number; cap = 16;
  constructor(public scene: THREE.Object3D, public geometry: THREE.BufferGeometry, public material: THREE.Material, scale = 1, private shadows = true) { this.scale = scale; this.mesh = this.make(); }
  private make() {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.cap); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.castShadow = this.shadows; mesh.receiveShadow = true; mesh.count = 0; mesh.visible = false; this.scene.add(mesh); return mesh;
  }
  add(matrix: THREE.Matrix4, color: THREE.Color = white) {
    if (this.mesh.count === this.cap) {
      const old = this.mesh; this.cap *= 2; this.mesh = this.make(); this.mesh.count = old.count; this.mesh.visible = true;
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array); this.mesh.instanceColor!.array.set(old.instanceColor!.array); this.scene.remove(old); old.dispose();
    }
    const i = this.mesh.count++; this.mesh.visible = true; this.mesh.setMatrixAt(i, matrix); this.mesh.instanceColor!.setXYZ(i, color.r, color.g, color.b);
  }
  clear() { this.mesh.count = 0; this.mesh.visible = false; }
  flush() { if (this.mesh.count) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; } }
  dispose() { this.scene.remove(this.mesh); this.mesh.dispose(); this.geometry.dispose(); }
}

/** A box with the same vertex data as the Blender models, for lane dashes, ropes and feathers. */
function plainBox(w: number, h: number, d: number, color: string, rough: number) {
  const g = new THREE.BoxGeometry(w, h, d), n = g.attributes.position.count, c = new THREE.Color(color), tone = new Float32Array(n * 3), surf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { tone.set([Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b)], i * 3); surf.set([rough, 0, 0, 1], i * 4); }
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 3)); g.setAttribute('surf', new THREE.BufferAttribute(surf, 4)); return g;
}

export async function loadModels(url: string, scene: THREE.Object3D) {
  const response = await fetch(url); if (!response.ok) throw new Error(`Models: ${response.status}`);
  const data = await response.arrayBuffer(), headLength = new DataView(data).getUint32(0, true), base = 4 + headLength;
  const table = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headLength))) as Record<string, [number, number, number, number]>;
  // snow settles on the street's things, thinly on warm cars, and never hides a bird or something to pick up
  const material = modelMaterial(0.8), cars = modelMaterial(0.12), bare = modelMaterial(0), batches: Record<string, Batch> = {};
  for (const [name, [at, verts, count, scale]] of Object.entries(table)) {
    const g = new THREE.BufferGeometry(), o = base + at;
    g.setAttribute('position', new THREE.BufferAttribute(new Int16Array(data, o, verts * 4), 4, true)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(data, o + verts * 8, verts * 4), 4, true));
    g.setAttribute('tone', new THREE.BufferAttribute(new Uint8Array(data, o + verts * 12, verts * 4), 4, true)); g.setAttribute('surf', new THREE.BufferAttribute(new Uint8Array(data, o + verts * 16, verts * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, o + verts * 20, count), 1)); batches[name] = new Batch(scene, g, /duck|hen|chick|feather|nest|hawk|umbrella|whistle|bread|boots|turtle|lantern|lotus|lily/.test(name) ? bare : /taxi|sedan|police|suv|truck|bus|scooter|train/.test(name) ? cars : material, scale);
  }
  batches.dash = new Batch(scene, plainBox(1, 0.012, 0.07, '#8f928c', 0.55), bare, 1, false);
  batches.rope = new Batch(scene, plainBox(1, 0.02, 0.02, '#15110f', 0.9), material, 1, false);
  const matrixOf = (x: number, y: number, z: number, turn = 0, size = 1, tilt = 0, roll = 0) => m4.compose(p3.set(x, y, z), q.setFromEuler(e.set(roll, turn, tilt)), s3.setScalar(size));
  const scaled = new THREE.Matrix4(), view = { x: 0, reach: 20 };     // nothing further off to the side than this is drawn
  return {
    view,
    has: (name: string) => name in batches,
    /** tilt lifts the nose (models face +X), roll leans sideways */
    put(name: string, x: number, y: number, z: number, turn = 0, size = 1, tint?: THREE.Color, tilt = 0, roll = 0) { if (Math.abs(x - view.x) > view.reach) return; const b = batches[name]; b.add(matrixOf(x, y, z, turn, size * b.scale, tilt, roll), tint); },
    putMatrix(name: string, matrix: THREE.Matrix4, tint?: THREE.Color) { const b = batches[name]; b.add(scaled.copy(matrix).scale(s3.setScalar(b.scale)), tint); },
    clear() { for (const b of Object.values(batches)) b.clear(); }, flush() { for (const b of Object.values(batches)) b.flush(); },
    dispose() { for (const b of Object.values(batches)) b.dispose(); for (const m of [material, cars, bare]) m.dispose(); }
  };
}
export type Models = Awaited<ReturnType<typeof loadModels>>;

/** The light map: pools (lamps), beams (headlights) and dark patches under things. */
export function createLights(renderer: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(LIGHT_PX[0], LIGHT_PX[1], { type: THREE.HalfFloatType, depthBuffer: false }), scene = new THREE.Scene(), camera = new THREE.Camera();
  shared.uLight.value = target.texture;
  const quad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const make = (body: string) => new Batch(scene, quad.clone(), new THREE.ShaderMaterial({
    uniforms: { uLightAt: shared.uLightAt, uLightSize: shared.uLightSize }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: 'varying vec2 u; varying vec3 c; uniform vec2 uLightAt, uLightSize; void main(){ u = position.xz; c = instanceColor; vec4 w = instanceMatrix * vec4(position, 1.0); gl_Position = vec4((w.xz - uLightAt) / uLightSize * 2.0, 0.0, 1.0); }',
    fragmentShader: `varying vec2 u; varying vec3 c; void main(){ ${body} }`
  }), 1, false);
  const pools = make('float d = max(0.0, 1.0 - length(u)); gl_FragColor = vec4(c * d * d * (0.6 + 0.8 * d), 0.0);');
  const beams = make('float t = u.x * 0.5 + 0.5, w = 0.16 + t * 0.6, k = exp(-pow(u.y / w, 2.0) * 2.2) * smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.6); gl_FragColor = vec4(c * k, 0.0);');
  const shades = make('vec2 a = smoothstep(vec2(1.0), vec2(0.55), abs(u)); gl_FragColor = vec4(0.0, 0.0, 0.0, a.x * a.y * c.r);');
  const all = [pools, beams, shades], tint = new THREE.Color();
  const flat = (x: number, z: number, turn: number, sx: number, sz: number) => m4.compose(p3.set(x, 0, z), q.setFromEuler(e.set(0, turn, 0)), s3.set(sx, 1, sz));
  return {
    pool(x: number, z: number, radius: number, color: THREE.Color, power = 1) { pools.add(flat(x, z, 0, radius, radius), tint.copy(color).multiplyScalar(power)); },
    beam(x: number, z: number, dir: number, length: number, width: number, color: THREE.Color, power = 1) { beams.add(flat(x + dir * length / 2, z, dir < 0 ? Math.PI : 0, length / 2, width), tint.copy(color).multiplyScalar(power)); },
    shade(x: number, z: number, w: number, d: number, power = 1) { shades.add(flat(x, z, 0, w, d), tint.setRGB(power, 0, 0)); },
    clear() { for (const b of all) b.clear(); },
    render() { for (const b of all) b.flush(); const old = renderer.getClearAlpha(); renderer.setClearAlpha(0); renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.setClearAlpha(old); },
    dispose() { for (const b of all) { b.dispose(); b.material.dispose(); } target.dispose(); quad.dispose(); }
  };
}

/** Bulbs, sparkles and steam: soft discs that always face the camera and add light. */
export function createGlows(scene: THREE.Scene) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 u; varying vec3 c; void main(){ u = position.xy; c = instanceColor; vec4 v = modelViewMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)); float s = instanceMatrix[0][0]; v.xy += position.xy * s; v.z += 0.12; gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying vec2 u; varying vec3 c; void main(){ float d = max(0.0, 1.0 - length(u)); gl_FragColor = vec4(c * (d * d * d * 0.55 + pow(d, 9.0) * 1.8), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
  });
  // ripples: thin rings lying flat on the water or a wet street
  const flat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 u; varying vec3 c; void main(){ u = position.xz; c = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * (instanceMatrix * vec4(position, 1.0)); }',
    fragmentShader: 'varying vec2 u; varying vec3 c; void main(){ float d = length(u); gl_FragColor = vec4(c * (exp(-pow((d - 0.88) * 26.0, 2.0)) + 0.4 * exp(-pow((d - 0.6) * 22.0, 2.0))), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
  });
  const batch = new Batch(scene, new THREE.PlaneGeometry(2, 2), material, 1, false), ripples = new Batch(scene, new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), flat, 1, false), tint = new THREE.Color();
  return {
    add(x: number, y: number, z: number, size: number, color: THREE.Color, power = 1) { if (power > 0.003) batch.add(m4.makeScale(size, size, size).setPosition(x, y, z), tint.copy(color).multiplyScalar(power)); },
    ripple(x: number, y: number, z: number, size: number, color: THREE.Color, power = 1) { if (power > 0.003) ripples.add(m4.makeScale(size, 1, size).setPosition(x, y, z), tint.copy(color).multiplyScalar(power)); },
    clear: () => { batch.clear(); ripples.clear(); }, flush: () => { batch.flush(); ripples.flush(); batch.mesh.renderOrder = 5; ripples.mesh.renderOrder = 4; batch.mesh.receiveShadow = ripples.mesh.receiveShadow = false; }, dispose() { batch.dispose(); ripples.dispose(); material.dispose(); flat.dispose(); }
  };
}

/** Rain (or snow) falling through a box that follows the camera; all of it moves on the graphics chip. */
export function createWeather(scene: THREE.Scene) {
  const N = 1100, g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(N * 4);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = N;
  const uniforms = { uTime: shared.uTime, uAt: { value: new THREE.Vector3() }, uFlake: { value: 0 }, uAmount: { value: 1 }, uTint: { value: new THREE.Color('#a9c4d6') } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 seed; uniform float uTime, uFlake, uAmount; uniform vec3 uAt; varying float a; varying vec2 u;
      void main(){ vec3 box = vec3(22.0, 9.0, 34.0); float fall = mix(13.0 + seed.w * 5.0, 0.9 + seed.w * 0.7, uFlake);
      vec3 p = seed.xyz * box; p.y = box.y - mod(p.y + uTime * fall, box.y); p.x += (box.y - p.y) * 0.13 * (1.0 - uFlake) + sin(uTime * 0.9 + seed.w * 40.0) * 0.5 * uFlake;
      p.xz = mod(p.xz - uAt.xz, box.xz) - box.xz * 0.5 + uAt.xz; vec4 v = viewMatrix * vec4(p, 1.0); vec4 w = viewMatrix * vec4(p + vec3(-0.13, 1.0, 0.0) * (0.42 + seed.w * 0.3), 1.0);
      if (uFlake > 0.5) v.xy += (position.xy - vec2(0.0, 0.5)) * vec2(1.0, 2.0) * (0.022 + seed.w * 0.025); else { v = mix(v, w, position.y); v.x += position.x * 0.0085; }
      u = position.xy; a = step(seed.w * 0.999, uAmount) * mix(0.14 + seed.x * 0.22, 0.8, uFlake); gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying float a; varying vec2 u; uniform float uFlake; uniform vec3 uTint; void main(){ float s = uFlake > 0.5 ? smoothstep(1.0, 0.3, length(vec2(u.x, u.y * 2.0 - 1.0))) : sin(u.y * 3.14); gl_FragColor = vec4(uTint, a * s); }`
  });
  const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.renderOrder = 6; scene.add(mesh);
  return { mesh, uniforms, dispose() { scene.remove(mesh); g.dispose(); material.dispose(); } };
}

/** The street upside down, drawn small, for the wet ground to show back. */
export function createMirror(renderer: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), camera = new THREE.PerspectiveCamera(), level = -0.09, look = new THREE.Vector3();
  shared.uMirror.value = target.texture;
  return {
    size(w: number, h: number) { target.setSize(Math.max(4, Math.round(w)), Math.max(4, Math.round(h))); },
    render(scene: THREE.Scene, main: THREE.PerspectiveCamera, at: THREE.Vector3, hide: THREE.Object3D[]) {
      camera.fov = main.fov; camera.aspect = main.aspect; camera.near = main.near; camera.far = main.far; camera.updateProjectionMatrix();
      camera.position.set(main.position.x, 2 * level - main.position.y, main.position.z); camera.up.set(0, -1, 0); camera.lookAt(look.set(at.x, 2 * level - at.y, at.z)); camera.updateMatrixWorld();
      shared.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      const shown = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; });
      renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null); hide.forEach((o, i) => { o.visible = shown[i]; });
    },
    dispose() { target.dispose(); }
  };
}

// ---------------------------------------------------------------- pictures
function picture(w: number, h: number, paint: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; paint(canvas.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Soft tiling noise, four different fields in the four channels. */
export function noiseTexture() {
  const N = 256, data = new Uint8Array(N * N * 4);
  for (let ch = 0; ch < 4; ch++) {
    const sum = new Float32Array(N * N);
    for (let oct = 0, cells = 6, amp = 1; oct < 5; oct++, cells *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: cells * cells }, Math.random), at = (x: number, y: number) => g[(y % cells) * cells + (x % cells)];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = x / N * cells, v = y / N * cells, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, fa = a * a * (3 - 2 * a), fb = b * b * (3 - 2 * b);
        sum[y * N + x] += amp * ((at(i, j) * (1 - fa) + at(i + 1, j) * fa) * (1 - fb) + (at(i, j + 1) * (1 - fa) + at(i + 1, j + 1) * fa) * fb);
      }
    }
    let lo = Infinity, hi = -Infinity; for (const v of sum) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < sum.length; i++) data[i * 4 + ch] = (sum[i] - lo) / (hi - lo) * 255;
  }
  const t = new THREE.DataTexture(data, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const R = Math.random;
function speckle(c: CanvasRenderingContext2D, w: number, h: number, n: number, colors: string[], lo: number, hi: number) {
  for (let i = 0; i < n; i++) { c.fillStyle = colors[Math.floor(R() * colors.length)]; const r = lo + R() * (hi - lo), x = R() * w, y = R() * h; for (const dx of [0, -w, w]) for (const dy of [0, -h, h]) { if (x + dx < -r || x + dx > w + r || y + dy < -r || y + dy > h + r) continue; c.beginPath(); c.ellipse(x + dx, y + dy, r, r * (0.6 + R() * 0.4), R() * 3, 0, 7); c.fill(); } }
}
function cracks(c: CanvasRenderingContext2D, w: number, h: number, n: number, color: string) {
  c.strokeStyle = color; for (let i = 0; i < n; i++) { let x = w * 0.08 + R() * w * 0.84, y = h * (0.1 + R() * 0.8), a = R() * 7; c.lineWidth = 0.8 + R() * 1.6; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 9; k++) { a += (R() - 0.5) * 1.5; x += Math.cos(a) * 13; y = Math.max(3, Math.min(h - 3, y + Math.sin(a) * 11)); c.lineTo(x, y); } c.stroke(); }
}
export function groundPictures() {
  const W = 1024, H = 256;
  const bricks = (base: string[], mortar: string) => picture(W, H, (c, w, h) => {
    c.fillStyle = mortar; c.fillRect(0, 0, w, h); const bw = 64, bh = 32;
    for (let y = 0; y < h / bh; y++) for (let x = -1; x < w / bw; x++) { c.fillStyle = base[Math.floor(R() * base.length)]; const px = x * bw + (y % 2 ? bw / 2 : 0); if (x === -1 && y % 2 === 0) continue; c.fillRect(px + 2, y * bh + 2, bw - 4, bh - 4); c.fillStyle = '#ffffff0c'; c.fillRect(px + 2, y * bh + 2, bw - 4, 3); }
    speckle(c, w, h, 2600, ['#00000026', '#ffffff10'], 0.6, 2.2);
  });
  return {
    road: picture(W, H, (c, w, h) => { c.fillStyle = '#3f4347'; c.fillRect(0, 0, w, h); speckle(c, w, h, 16000, ['#ffffff12', '#0000002c', '#8f9aa01c', '#00000018'], 0.5, 1.9); c.fillStyle = '#0000001c'; c.fillRect(0, h * 0.2, w, h * 0.16); c.fillRect(0, h * 0.64, w, h * 0.16); cracks(c, w, h, 12, '#17191bb0'); }),
    walk: picture(W, H, (c, w, h) => {
      for (let i = 0; i < 4; i++) { const v = 84 + R() * 16; c.fillStyle = `rgb(${v},${v + 3},${v + 5})`; c.fillRect(i * 256, 0, 256, h); }
      speckle(c, w, h, 9000, ['#ffffff12', '#00000022', '#00000014'], 0.6, 2.4); speckle(c, w, h, 40, ['#1a1a1a55'], 2, 5);
      c.strokeStyle = '#1b1e20'; c.lineWidth = 4; for (let i = 0; i < 4; i++) c.strokeRect(i * 256, 0, 256, h); c.strokeStyle = '#ffffff1c'; c.lineWidth = 1.5; for (let i = 0; i < 4; i++) c.strokeRect(i * 256 + 4, 4, 248, h - 8); cracks(c, w, h, 3, '#1b1e2090');
    }),
    works: picture(W, H, (c, w, h) => { c.fillStyle = '#5b5046'; c.fillRect(0, 0, w, h); speckle(c, w, h, 9000, ['#ffffff14', '#00000030', '#8d7a6040', '#3a322b50'], 0.8, 4); speckle(c, w, h, 260, ['#7d7468', '#6a6158', '#4a433b'], 2, 6); }),
    rail: picture(W, H, (c, w, h) => { c.fillStyle = '#2f2f30'; c.fillRect(0, 0, w, h); speckle(c, w, h, 7000, ['#5a5856', '#454443', '#6b6763', '#37363a', '#4d4844'], 2.5, 6.5); }),
    grass: picture(W, H, (c, w, h) => { c.fillStyle = '#3a5320'; c.fillRect(0, 0, w, h); const g = ['#4b6a28', '#587a30', '#33491b', '#6a8a38', '#2c4017']; for (let i = 0; i < 26000; i++) { c.strokeStyle = g[Math.floor(R() * 5)]; c.lineWidth = 1 + R(); const x = R() * w, y = R() * h; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (R() - 0.5) * 7, y - 5 - R() * 7); c.stroke(); } speckle(c, w, h, 90, ['#b87a28', '#8f5a1c', '#c99a3a'], 2, 4.5); }),
    bike: bricks(['#6b4a42', '#72504a', '#5f433c', '#7a5548'], '#2b2422'), market: bricks(['#6a3a34', '#74423a', '#5d332f', '#7d483c'], '#251a18'), river: picture(4, 4, c => { c.fillStyle = '#123'; c.fillRect(0, 0, 4, 4); })
  };
}

/** What shiny things reflect: a dark sky, a paler horizon and a few long lights overhead. */
export function nightSky(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), trash: { dispose(): void }[] = [];
  const add = (g: THREE.BufferGeometry, color: string, power: number, x = 0, y = 0, z = 0, side: THREE.Side = THREE.DoubleSide) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side }), mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.lookAt(0, 0, 0); trash.push(g, m); scene.add(mesh); };
  add(new THREE.SphereGeometry(20, 24, 12), '#24384a', 0.6, 0, 0, 0, THREE.BackSide); add(new THREE.PlaneGeometry(26, 7), '#7d9fb8', 1.5, 0, 9, -14); add(new THREE.PlaneGeometry(3, 1), '#ffd9a0', 14, -7, 11, 2); add(new THREE.PlaneGeometry(3, 1), '#d5e6ff', 12, 8, 11, -3); add(new THREE.PlaneGeometry(12, 0.8), '#b9d4ea', 5, 0, 13, 4); add(new THREE.PlaneGeometry(9, 3), '#ffb45c', 1.6, 13, 3, 6);
  const target = pm.fromScene(scene, 0.03); pm.dispose(); trash.forEach(t => t.dispose()); return target;
}
