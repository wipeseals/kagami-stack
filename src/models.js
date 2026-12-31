// 鏡餅、三方、臼と杵、屏風などの形。
import * as THREE from 'three';
import * as TX from './textures.js';

import { MOCHI_TYPES, ITEM_TYPES, TOY_TYPES } from './kinds.js';
import { mochiMaterial, makePiece, makeToy, prewarmPieces } from './pieces.js';

export { MOCHI_TYPES, ITEM_TYPES, TOY_TYPES, mochiMaterial, makePiece, makeToy, prewarmPieces };
// 前の名前のまま使っているところ向け
export const makeMochi = (kind, o) => makePiece(kind, o);

let woodHinoki, woodKeyaki;
function hinoki() {
  if (!woodHinoki) {
    const t = TX.woodTextures('hinoki');
    woodHinoki = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.62, metalness: 0 });
    woodHinoki.normalScale.set(0.4, 0.4);
  }
  return woodHinoki;
}
function keyaki() {
  if (!woodKeyaki) {
    const t = TX.woodTextures('keyaki');
    woodKeyaki = new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 });
    woodKeyaki.normalScale.set(0.8, 0.8);
  }
  return woodKeyaki;
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// 三方。上が折敷 (お盆)、下が穴のあいた台。
export function makeSanbo() {
  const g = new THREE.Group();
  const mat = hinoki();
  const W = 3.4, legH = 1.25, legW = 2.4, t = 0.07;
  // 台の側板。前と左右に刳り抜きの穴。
  const panel = (holed) => {
    const s = new THREE.Shape();
    s.moveTo(-legW / 2, 0);
    s.lineTo(legW / 2, 0);
    s.lineTo(legW / 2, legH);
    s.lineTo(-legW / 2, legH);
    s.closePath();
    if (holed) {
      const hole = new THREE.Path();
      const hw = 0.55, hh = 0.42, cy = legH * 0.48;
      hole.moveTo(-hw, cy);
      hole.quadraticCurveTo(0, cy + hh * 1.6, hw, cy);
      hole.quadraticCurveTo(0, cy - hh * 1.6, -hw, cy);
      s.holes.push(hole);
    }
    const geo = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
    geo.translate(0, 0, -t / 2);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  const front = panel(true); front.position.z = legW / 2; g.add(front);
  const back = panel(false); back.position.z = -legW / 2; g.add(back);
  const left = panel(true); left.rotation.y = Math.PI / 2; left.position.x = -legW / 2; g.add(left);
  const right = panel(true); right.rotation.y = Math.PI / 2; right.position.x = legW / 2; g.add(right);
  g.add(box(legW + 0.24, 0.08, legW + 0.24, mat, 0, 0.04, 0));
  g.add(box(legW + 0.12, 0.06, legW + 0.12, mat, 0, legH - 0.03, 0));
  // 折敷
  const plateY = legH;
  g.add(box(W, 0.1, W, mat, 0, plateY + 0.05, 0));
  const rimH = 0.26;
  g.add(box(W, rimH, t, mat, 0, plateY + 0.1 + rimH / 2, W / 2 - t / 2));
  g.add(box(W, rimH, t, mat, 0, plateY + 0.1 + rimH / 2, -W / 2 + t / 2));
  g.add(box(t, rimH, W, mat, W / 2 - t / 2, plateY + 0.1 + rimH / 2, 0));
  g.add(box(t, rimH, W, mat, -W / 2 + t / 2, plateY + 0.1 + rimH / 2, 0));
  // 四方紅
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.2, W - 0.2),
    new THREE.MeshStandardMaterial({ map: TX.paperTexture(), roughness: 0.9 }),
  );
  paper.rotation.x = -Math.PI / 2;
  paper.position.y = plateY + 0.105;
  paper.receiveShadow = true;
  g.add(paper);
  g.userData.topY = plateY + 0.11;
  return g;
}

// 臼。外は胴のくびれた形、内側は鉢状。
export function makeUsu() {
  const g = new THREE.Group();
  const p = [
    [0.0001, 0], [1.5, 0], [1.56, 0.08], [1.5, 0.2], [1.32, 0.7], [1.3, 0.95], [1.4, 1.4],
    [1.6, 1.7], [1.64, 1.8], [1.56, 1.86], [1.38, 1.84], [1.2, 1.7], [0.9, 1.48], [0.5, 1.36], [0.0001, 1.33],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(p, 64);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, keyaki());
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  // 箍 (たが)
  const hoopMat = new THREE.MeshStandardMaterial({ color: '#2a1a12', roughness: 0.5, metalness: 0.3 });
  for (const y of [0.28, 1.55]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(y < 1 ? 1.48 : 1.5, 0.04, 8, 64), hoopMat);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = y;
    g.add(hoop);
  }
  // 臼の中の餅
  const blobMat = mochiMaterial('shiro');
  const blob = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), blobMat);
  blob.scale.set(1.05, 0.38, 1.0);
  blob.castShadow = true;
  const blobG = new THREE.Group();
  blobG.position.y = 1.42;
  blobG.add(blob);
  g.add(blobG);
  g.userData = { blob: blobG, blobMesh: blob, rimY: 1.86, mochiTop: 1.8 };
  return g;
}

// 杵。手元を回転の中心にして、頭の平らな面で餅を打つ。
export function makeKine() {
  const pivot = new THREE.Group();
  const mat = keyaki();
  const L = 2.7;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, L, 16), mat);
  handle.rotation.z = Math.PI / 2;
  handle.position.x = L / 2;
  handle.castShadow = true;
  pivot.add(handle);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.15, 32), mat);
  head.position.x = L;
  head.castShadow = true;
  pivot.add(head);
  const capMat = new THREE.MeshStandardMaterial({ color: '#d8c3a0', roughness: 0.7 });
  for (const s of [1, -1]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 32), capMat);
    cap.position.set(L, s * 0.55, 0);
    pivot.add(cap);
  }
  pivot.userData = { headLen: 1.15, reach: L };
  return pivot;
}

// 返し手。紅白の袖と手。
export function makeHand() {
  const g = new THREE.Group();
  const skin = new THREE.MeshPhysicalMaterial({ color: '#f0c3a0', roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color('#ffd9c0') });
  const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.35, 6, 16), skin);
  palm.rotation.z = Math.PI / 2;
  palm.scale.set(1, 1, 0.55);
  palm.castShadow = true;
  g.add(palm);
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.22, 4, 8), skin);
  thumb.position.set(-0.05, 0.05, 0.22);
  thumb.rotation.set(0.4, 0, 0.8);
  g.add(thumb);
  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.42, 2.2, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: '#c3121f', roughness: 0.8, side: THREE.DoubleSide }),
  );
  sleeve.rotation.z = Math.PI / 2;
  sleeve.position.x = 1.55;
  sleeve.castShadow = true;
  g.add(sleeve);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.06, 8, 24), new THREE.MeshStandardMaterial({ color: '#fbf6ea', roughness: 0.8 }));
  cuff.rotation.y = Math.PI / 2;
  cuff.position.x = 0.48;
  g.add(cuff);
  return g;
}

export function makeDaidai() {
  const g = new THREE.Group();
  const t = TX.daidaiTextures();
  const m = new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3 });
  m.normalScale.set(0.25, 0.25);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 48, 32), m);
  body.scale.y = 0.86;
  body.position.y = 0.47;
  body.castShadow = true;
  g.add(body);
  const leafMat = new THREE.MeshPhysicalMaterial({ color: '#2f6b2a', roughness: 0.35, clearcoat: 0.5, side: THREE.DoubleSide });
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.quadraticCurveTo(0.22, 0.12, 0.55, 0);
  leafShape.quadraticCurveTo(0.22, -0.12, 0, 0);
  for (const a of [0.3, 2.6]) {
    const leaf = new THREE.Mesh(new THREE.ExtrudeGeometry(leafShape, { depth: 0.01, bevelEnabled: false }), leafMat);
    leaf.position.y = 0.92;
    leaf.rotation.set(-Math.PI / 2 + 0.35, 0, a);
    leaf.castShadow = true;
    g.add(leaf);
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.1, 8), new THREE.MeshStandardMaterial({ color: '#4a3a1c' }));
  stem.position.y = 0.95;
  g.add(stem);
  g.userData = { h: 0.95, r: 0.55, kind: 'daidai' };
  return g;
}

// 舞台: 畳、緋毛氈、金屏風、奥の壁。
export function makeStage() {
  const g = new THREE.Group();
  const tat = TX.tatamiTextures();
  tat.map.repeat.set(6, 6);
  tat.normalMap.repeat.set(6, 6);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ map: tat.map, normalMap: tat.normalMap, roughness: 0.85 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  const felt = TX.feltTextures();
  felt.map.repeat.set(4, 3);
  felt.normalMap.repeat.set(4, 3);
  const mosen = new THREE.Mesh(
    new THREE.BoxGeometry(12, 0.06, 7),
    new THREE.MeshStandardMaterial({ map: felt.map, normalMap: felt.normalMap, roughness: 0.95 }),
  );
  mosen.position.set(0, 0.03, 0.6);
  mosen.receiveShadow = true;
  g.add(mosen);

  // 屏風。六曲をジグザグに折る。
  const bt = TX.byobuTextures();
  const byobuMat = new THREE.MeshStandardMaterial({
    map: bt.map, metalnessMap: bt.metalnessMap, roughnessMap: bt.roughnessMap, metalness: 1, roughness: 1,
    envMapIntensity: 1.4,
  });
  const frameMat = new THREE.MeshPhysicalMaterial({ color: '#1b0c08', roughness: 0.25, clearcoat: 1 });
  const panels = 6, total = 17, H = 6.2, fold = 0.32;
  const pw = total / panels / Math.cos(fold);
  const scr = new THREE.Group();
  let x = -total / 2;
  for (let i = 0; i < panels; i++) {
    const geo = new THREE.PlaneGeometry(pw, H);
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / panels);
    const p = new THREE.Mesh(geo, byobuMat);
    const ang = i % 2 ? -fold : fold;
    const dx = (pw * Math.cos(fold)) / 2;
    p.position.set(x + dx, H / 2 + 0.1, i % 2 ? 0 : 0);
    p.rotation.y = ang;
    p.position.z = (i % 2 ? -1 : 1) * Math.sin(fold) * pw * 0.0;
    p.receiveShadow = true;
    // 折り目どうしが合うように奥行きをずらす
    p.position.z = i % 2 ? -Math.sin(fold) * pw * 0.5 + Math.sin(fold) * pw * 0.5 : 0;
    scr.add(p);
    const top = box(pw + 0.04, 0.12, 0.08, frameMat, x + dx, H + 0.16, p.position.z);
    top.rotation.y = ang;
    scr.add(top);
    const bot = box(pw + 0.04, 0.12, 0.08, frameMat, x + dx, 0.06, p.position.z);
    bot.rotation.y = ang;
    scr.add(bot);
    x += pw * Math.cos(fold);
  }
  scr.position.set(0, 0, -4.6);
  g.add(scr);

  const wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), new THREE.MeshStandardMaterial({ color: '#3a0f0c', roughness: 0.9 }));
  wall.position.set(0, 18, -14);
  g.add(wall);
  // 屏風の上に見える紅白幕。塔が高くなっても背景が寂しくならないように。
  const maku = TX.makuTexture();
  maku.repeat.set(5, 1);
  const makuMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 26),
    new THREE.MeshStandardMaterial({ map: maku, color: '#9a8a86', roughness: 0.85 }),
  );
  makuMesh.position.set(0, 16, -13.9);
  g.add(makuMesh);
  return g;
}
