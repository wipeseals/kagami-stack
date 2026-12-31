// 描画まわり: レンダラ、光、ブルーム、カメラのゆれと追従。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Spring, clamp } from './util.js';
import { makeStage } from './models.js';

export function createWorld(canvas, { quality = 'high' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2a0907');
  scene.fog = new THREE.Fog('#2a0907', 22, 48);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.35;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);

  // 光。正面上から暖かい主光、横から白い補助光、後ろから赤い縁の光。
  const hemi = new THREE.HemisphereLight('#fff4e0', '#5a1610', 0.4);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#ffe7c4', 1.9);
  key.position.set(4, 12, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -8;
  key.shadow.camera.right = 8;
  key.shadow.camera.top = 14;
  key.shadow.camera.bottom = -4;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  scene.add(key.target);
  const fill = new THREE.DirectionalLight('#dfe8ff', 0.6);
  fill.position.set(-8, 5, 6);
  scene.add(fill);
  const rim = new THREE.DirectionalLight('#ff5a3a', 1.4);
  rim.position.set(-3, 7, -8);
  scene.add(rim);

  const stage = makeStage();
  scene.add(stage);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.4, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // カメラは見る点と距離をばねで追い、ゆれ (trauma) を足す。
  const cam = {
    tx: new Spring(0, 60, 12), ty: new Spring(2, 60, 12), tz: new Spring(0, 60, 12),
    dist: new Spring(14, 40, 11), yaw: new Spring(0, 40, 10), pitch: new Spring(0.32, 40, 10),
    fov: new Spring(38, 120, 14), trauma: 0, punch: new Spring(0, 260, 10), t: 0,
  };
  function aim(x, y, z, dist, { yaw, pitch, fov, snap = false } = {}) {
    for (const [s, v] of [[cam.tx, x], [cam.ty, y], [cam.tz, z], [cam.dist, dist], [cam.yaw, yaw], [cam.pitch, pitch], [cam.fov, fov]]) {
      if (v === undefined) continue;
      if (snap) s.set(v);
      else s.target = v;
    }
  }
  function shake(amount) {
    cam.trauma = clamp(cam.trauma + amount, 0, 1);
  }
  // 画面全体がぐっと寄って戻る。着地や打撃の手ごたえ用。
  function punch(amount) {
    cam.punch.kick(amount);
  }

  let quality_ = quality;
  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const maxDpr = quality_ === 'high' ? 2 : quality_ === 'mid' ? 1.5 : 1;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function setQuality(q) {
    quality_ = q;
    renderer.shadowMap.enabled = q !== 'low';
    bloom.enabled = q !== 'low';
    resize();
  }

  const tmp = new THREE.Vector3();
  function update(dt) {
    cam.t += dt;
    for (const k of ['tx', 'ty', 'tz', 'dist', 'yaw', 'pitch', 'fov', 'punch']) cam[k].step(dt);
    cam.trauma = Math.max(0, cam.trauma - dt * 1.6);
    const s = cam.trauma * cam.trauma;
    const n = (f, o) => Math.sin(cam.t * f + o) * 0.6 + Math.sin(cam.t * f * 2.3 + o * 1.7) * 0.4;
    const d = cam.dist.x * (1 - cam.punch.x * 0.08);
    const yaw = cam.yaw.x + s * 0.03 * n(31, 1);
    const pitch = cam.pitch.x + s * 0.03 * n(27, 2);
    tmp.set(cam.tx.x, cam.ty.x, cam.tz.x);
    camera.position.set(
      tmp.x + Math.sin(yaw) * Math.cos(pitch) * d + s * 0.35 * n(40, 3),
      tmp.y + Math.sin(pitch) * d + s * 0.35 * n(37, 4),
      tmp.z + Math.cos(yaw) * Math.cos(pitch) * d,
    );
    camera.lookAt(tmp);
    camera.rotation.z += s * 0.05 * n(23, 5);
    if (Math.abs(camera.fov - cam.fov.x) > 0.01) {
      camera.fov = cam.fov.x;
      camera.updateProjectionMatrix();
    }
    // 影の範囲を見る点に合わせて動かす
    key.target.position.set(cam.tx.x, cam.ty.x - 2, 0);
    key.position.set(cam.tx.x + 4, cam.ty.x + 10, 9);
  }

  function render() {
    if (bloom.enabled) composer.render();
    else renderer.render(scene, camera);
  }

  resize();
  return { renderer, scene, camera, composer, bloom, stage, aim, shake, punch, update, render, resize, setQuality, cam, lights: { key, fill, rim, hemi } };
}
