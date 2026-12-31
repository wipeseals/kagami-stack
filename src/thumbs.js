// 説明の画面に出す小さな絵。ゲームと同じ形を、別の小さな描画先で 1 回だけ描いて画像にする。
import * as THREE from 'three';
import { makePiece, makeToy } from './pieces.js';
import { TOY_TYPES } from './kinds.js';

let done = null;

export function pieceThumbs(keys, size = 96) {
  if (done) return done;
  const out = {};
  let r;
  try {
    const canvas = document.createElement('canvas');
    r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return out;
  }
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.setPixelRatio(1);
  r.setSize(size, size, false);
  r.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x6a3a28, 1.9));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2, 5, 4);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  const box = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3();
  for (const k of keys) {
    const obj = TOY_TYPES[k] ? makeToy(k) : makePiece(k, { yaki: 3 });
    scene.add(obj);
    box.setFromObject(obj);
    box.getCenter(c);
    box.getSize(sz);
    const rad = Math.max(sz.x, sz.y, sz.z) * 0.62;
    const dist = rad / Math.tan((cam.fov * Math.PI) / 360);
    const dir = TOY_TYPES[k] ? new THREE.Vector3(0.25, 0.15, 1) : new THREE.Vector3(0, 0.75, 1);
    cam.position.copy(c).addScaledVector(dir.normalize(), dist);
    cam.lookAt(c);
    r.render(scene, cam);
    out[k] = r.domElement.toDataURL('image/png');
    scene.remove(obj);
  }
  r.dispose();
  r.forceContextLoss();
  done = out;
  return out;
}

// data-thumb のついた img に絵を入れる
export function fillThumbs(root = document) {
  const imgs = [...root.querySelectorAll('img[data-thumb]')];
  if (!imgs.length) return;
  const keys = [...new Set(imgs.map((i) => i.dataset.thumb))];
  const t = pieceThumbs(keys);
  for (const i of imgs) if (t[i.dataset.thumb]) i.src = t[i.dataset.thumb];
}
