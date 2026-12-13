// The landing page's garage: a real 3D car reversing into bay 14 as you
// scroll. Everything visual here is a real asset, loaded at run time:
//
//   assets/3d/concept-car.glb   Khronos "CarConcept" sample (CC-BY 4.0, see
//                               README credits), logos removed, meshopt-packed
//   assets/3d/env-*.exr         a Poly Haven HDRI (CC0) that lights the car and
//                               shows, blurred, behind it
//
// The only things drawn in code are what a real garage would have painted on
// it (the bay lines and numbers) and the sensor fan, which is a readout, not
// scenery. three.js comes from vendor/three/three-kit.js (see
// tools/three-kit.entry.js).
//
// The page drives it with setProgress(0..1); the car's pose, the camera and
// the readout are all pure functions of that one number, so scrolling back up
// plays it backwards exactly.

import * as K from '../../vendor/three/three-kit.js';

const BAY_W = 2.7, BAY_D = 5.4;          // metres
const BACK_LINE = -BAY_D;                 // the line the car's rear stops at
const WALL_Z = BACK_LINE - 0.55;
const CLEAR_AT = 1.6, STOP_AT = 0.55;     // same zones as the Screen phone's readout

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Floor paint: bay lines, numbers and a worn aisle arrow, on a 32 m square. */
function floorPaint(size, px) {
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d'); const m = px / size;            // pixels per metre
  const X = (x) => (x + size / 2) * m, Z = (z) => (z + size / 2 - 1) * m; // plane centred at z = -1
  g.fillStyle = '#8a8780'; g.fillRect(0, 0, px, px);
  // poured slabs: faint saw-cut joints every 6 m
  g.strokeStyle = 'rgba(40,38,34,.28)'; g.lineWidth = Math.max(1, 0.025 * m);
  for (let v = -size / 2; v <= size / 2; v += 6) { g.beginPath(); g.moveTo(X(v), 0); g.lineTo(X(v), px); g.stroke(); g.beginPath(); g.moveTo(0, Z(v)); g.lineTo(px, Z(v)); g.stroke(); }
  // bay lines: white, slightly translucent like worn paint
  g.fillStyle = 'rgba(238,236,228,.92)';
  for (let i = -3; i <= 3; i++) { const x = (i + 0.5) * BAY_W; g.fillRect(X(x) - 0.06 * m, Z(BACK_LINE), 0.12 * m, BAY_D * m); }
  g.fillRect(X(-3.5 * BAY_W), Z(BACK_LINE) - 0.06 * m, 7 * BAY_W * m, 0.12 * m);
  // bay numbers at the mouth of each bay, readable from the aisle
  g.save(); g.fillStyle = 'rgba(238,236,228,.86)'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = `800 ${0.62 * m}px "Archivo Variable", Archivo, system-ui, sans-serif`;
  for (let i = -3; i <= 2; i++) { const x = (i + 1) * BAY_W; g.save(); g.translate(X(x), Z(-0.45)); g.scale(1.25, 1); g.fillText(String(14 + i + 1), 0, 0); g.restore(); }
  g.restore();
  // the aisle's direction arrow
  g.save(); g.translate(X(-5.2), Z(3.1)); g.fillStyle = 'rgba(238,236,228,.7)';
  g.beginPath(); g.moveTo(-1.2 * m, -0.12 * m); g.lineTo(0.5 * m, -0.12 * m); g.lineTo(0.5 * m, -0.4 * m); g.lineTo(1.2 * m, 0); g.lineTo(0.5 * m, 0.4 * m); g.lineTo(0.5 * m, 0.12 * m); g.lineTo(-1.2 * m, 0.12 * m); g.closePath(); g.fill();
  g.restore();
  // wear: a little grime so the paint isn't vector-perfect
  const img = g.getImageData(0, 0, px, px), d = img.data;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const t = new K.CanvasTexture(c); t.colorSpace = K.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Soft round alpha for edges that fade into the background. */
function radialAlpha(px, inner = 0.35, outer = 0.5) {
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(px / 2, px / 2, px * inner * 0.6, px / 2, px / 2, px * outer);
  grad.addColorStop(0, '#fff'); grad.addColorStop(1, '#000');
  g.fillStyle = grad; g.fillRect(0, 0, px, px);
  return new K.CanvasTexture(c);
}

/** A contact shadow: the dark patch right under a parked car. */
function contactShadow() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 128, 10, 64, 128, 128);
  grad.addColorStop(0, 'rgba(0,0,0,.75)'); grad.addColorStop(0.55, 'rgba(0,0,0,.42)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.save(); g.scale(1, 1); g.fillRect(0, 0, 128, 256); g.restore();
  return new K.CanvasTexture(c);
}

/** The licence plate, in the app's own type. */
function plate() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f1efe8'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#1d2a44'; g.lineWidth = 6; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#1d2a44'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 78px "Archivo Variable", Archivo, system-ui, sans-serif';
  g.fillText('BKUP 14', 256, 70);
  const t = new K.CanvasTexture(c); t.colorSpace = K.SRGBColorSpace; t.flipY = false; return t;
}

/** The parking-sensor fan behind the car: a readout projected on the floor. */
function sensorFan() {
  const geo = new K.CircleGeometry(3.2, 64, -Math.PI / 2 - 0.62, 1.24);
  const mat = new K.ShaderMaterial({
    transparent: true, depthWrite: false, blending: K.AdditiveBlending,
    uniforms: { uColor: { value: new K.Color('#45d283') }, uOpacity: { value: 0 }, uReach: { value: 1 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity, uReach, uTime; varying vec2 vP;
      void main(){
        float r = length(vP) / 3.2;
        float fill = (1. - smoothstep(0.05, uReach, r)) * .55;
        float rings = 0.;
        for (int i = 1; i <= 3; i++) { float at = float(i) * .27 * uReach; rings += smoothstep(.012, .0, abs(r - at)) * .9; }
        float sweep = smoothstep(.05, .0, abs(r - fract(uTime * .45) * uReach)) * .6;
        float edge = 1. - smoothstep(uReach - .04, uReach, r);
        gl_FragColor = vec4(uColor, (fill + rings + sweep) * edge * uOpacity);
      }`,
  });
  const m = new K.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; return m;
}

/** Wheels in the model are posed in place; give each a pivot at its hub so it can spin and steer. */
function rigWheels(model) {
  const wheels = [];
  for (const name of ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR']) {
    const node = model.getObjectByName(name);
    if (!node) continue;
    const box = new K.Box3().setFromObject(node);
    node.parent.updateWorldMatrix(true, false);
    const centre = node.parent.worldToLocal(box.getCenter(new K.Vector3()));
    const steer = new K.Group(); steer.position.copy(centre); steer.rotation.order = 'ZYX';
    const spin = new K.Group(); spin.rotation.order = 'ZYX';
    node.parent.add(steer); steer.add(spin);
    for (const child of [...node.children]) {
      const target = /BrakePad/.test(child.name) ? steer : spin; // calipers don't turn with the wheel
      child.position.sub(centre); target.add(child);
    }
    node.removeFromParent();
    wheels.push({ steer, spin, front: name.includes('Front'), radius: (box.max.y - box.min.y) / 2 || 0.34 });
  }
  return wheels;
}

export async function createGarage(canvas, { env = 'warehouse', onReadout, small = false } = {}) {
  const renderer = new K.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2));
  renderer.outputColorSpace = K.SRGBColorSpace;
  renderer.toneMapping = K.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = K.VSMShadowMap;

  const scene = new K.Scene();
  const camera = new K.PerspectiveCamera(34, 1, 0.1, 120);

  // ---- light: the HDRI does almost all of it; one key light casts the shadow
  const pmrem = new K.PMREMGenerator(renderer);
  const [hdr, gltf] = await Promise.all([
    new K.EXRLoader().loadAsync(new URL(`../../assets/3d/env-${env}.exr`, import.meta.url).href),
    new K.GLTFLoader().setMeshoptDecoder(K.MeshoptDecoder).loadAsync(new URL('../../assets/3d/concept-car.glb', import.meta.url).href),
  ]);
  hdr.mapping = K.EquirectangularReflectionMapping;
  scene.environment = pmrem.fromEquirectangular(hdr).texture;
  scene.background = hdr;
  scene.backgroundBlurriness = 0.42;
  scene.backgroundIntensity = 0.32;
  scene.environmentIntensity = 1.0;
  scene.environmentRotation.y = scene.backgroundRotation.y = 2.2;
  scene.fog = new K.Fog('#2c2d2f', 18, 46);

  const key = new K.DirectionalLight('#fff4e2', 1.6);
  key.position.set(3.5, 9, 3.2); key.target.position.set(0.5, 0, -1.5);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
  key.shadow.radius = 7; key.shadow.blurSamples = 16; key.shadow.bias = -0.0004;
  scene.add(key, key.target);

  // ---- the garage: a painted floor and the back wall, both fading out at the edges
  const FLOOR = 32;
  const floor = new K.Mesh(new K.PlaneGeometry(FLOOR, FLOOR), new K.MeshStandardMaterial({
    map: floorPaint(FLOOR, small ? 2048 : 4096), roughness: 0.78, metalness: 0,
    alphaMap: radialAlpha(256, 0.3, 0.5), transparent: true, depthWrite: true,
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = -1; floor.receiveShadow = true;
  scene.add(floor);

  const wall = new K.Mesh(new K.PlaneGeometry(26, 6), new K.MeshStandardMaterial({ color: '#9b9890', roughness: 0.92, alphaMap: radialAlpha(256, 0.32, 0.5), transparent: true }));
  wall.position.set(0, 1.2, WALL_Z); wall.receiveShadow = true;
  scene.add(wall);
  // a yellow kerb band along the foot of the wall
  const band = new K.Mesh(new K.PlaneGeometry(7 * BAY_W, 0.32), new K.MeshStandardMaterial({ color: '#e7b02a', roughness: 0.7 }));
  band.position.set(0, 0.16, WALL_Z + 0.005); band.receiveShadow = true;
  scene.add(band);

  // ---- the car
  const car = new K.Group();
  const model = gltf.scene;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material;
    if (m.name === 'License') { m.map = plate(); m.needsUpdate = true; }
  });
  // stand it up if the file is Z-up, then sit it on the floor, centred
  const raw = new K.Box3().setFromObject(model); const rs = raw.getSize(new K.Vector3());
  if (rs.z > rs.y * 1.2 && rs.y > rs.z) { /* already Y-up and long along Z */ }
  else if (rs.y > rs.z) model.rotation.x = -Math.PI / 2;
  model.updateMatrixWorld(true);
  const wheels = rigWheels(model);
  const box = new K.Box3().setFromObject(model); const size = box.getSize(new K.Vector3()); const mid = box.getCenter(new K.Vector3());
  model.position.set(-mid.x, -box.min.y, -mid.z);
  car.add(model);
  const LENGTH = Math.max(size.x, size.z);
  const WHEELBASE = LENGTH * 0.6;
  scene.add(car);

  const shadowBlob = new K.Mesh(new K.PlaneGeometry(size.x * 1.25, LENGTH * 1.12), new K.MeshBasicMaterial({ map: contactShadow(), transparent: true, depthWrite: false, opacity: 0.9 }));
  shadowBlob.rotation.x = -Math.PI / 2; shadowBlob.position.y = 0.012; shadowBlob.renderOrder = 1;
  car.add(shadowBlob);

  const fan = sensorFan();
  fan.position.set(0, 0.02, -LENGTH / 2 + 0.05);
  car.add(fan);

  const lamp = {};
  model.traverse((o) => { if (o.isMesh && /^(Brakelight|Headlight|Signallight)$/.test(o.material.name)) lamp[o.material.name] = o.material; });

  // ---- the manoeuvre: drive past the bay, then reverse in along one curve
  const parked = new K.Vector3(0, 0, BACK_LINE + LENGTH / 2 + 0.3);
  const start = new K.Vector3(5.4, 0, 3.0);
  const path = new K.CubicBezierCurve3(start, new K.Vector3(start.x - 3.4, 0, start.z), new K.Vector3(0, 0, parked.z + 3.6), parked);
  const pathLen = path.getLength();
  const pose = (u) => {
    const p = path.getPointAt(u);
    const dir = path.getTangentAt(Math.min(0.999, Math.max(0.001, u))); // direction of travel (backwards)
    const yaw = Math.atan2(-dir.x, -dir.z);                                // the car faces the other way
    return { p, yaw };
  };

  // ---- camera keyframes (position, look-at), one every quarter of the scroll
  const shots = [
    { pos: [10.6, 1.25, 8.4], at: [4.2, 0.55, 2.4] },   // low, front three-quarter, in the aisle
    { pos: [9.0, 2.6, 7.6], at: [2.6, 0.5, 0.4] },      // pull back as it starts to reverse
    { pos: [5.4, 4.3, 6.8], at: [0.6, 0.3, -1.6] },     // rise over the aisle
    { pos: [2.6, 6.9, 4.4], at: [0, 0, -3.0] },         // look down into the bay
  ];
  const v1 = new K.Vector3(), v2 = new K.Vector3(), look = new K.Vector3();
  function placeCamera(t) {
    const n = shots.length - 1, f = Math.min(n - 1e-6, t * n), i = Math.floor(f), k = easeInOut(f - i);
    const a = shots[i], b = shots[i + 1];
    v1.fromArray(a.pos).lerp(v2.fromArray(b.pos), k);
    look.fromArray(a.at).lerp(v2.fromArray(b.at), k);
    // portrait screens: step back and up so the whole car stays in frame
    const tall = Math.max(0, 1 / camera.aspect - 0.75);
    v1.sub(look).multiplyScalar(1 + tall * 0.75).add(look);
    camera.position.copy(v1); camera.lookAt(look);
    frameFor(t);
  }

  // Where the car sits on screen: right of centre beside the copy on wide
  // screens, below the copy on tall ones. Done with a view offset, so the
  // camera still looks straight at the car and the perspective stays honest.
  let W = 1, H = 1, baseFov = 34;
  function frameFor(t) {
    const tall = camera.aspect < 1;
    const k = smooth(0.08, 0.3, t);
    const cx = tall ? 0.5 : 0.69 - 0.07 * k;
    const cy = tall ? 0.7 - 0.06 * k : 0.47;
    const dx = Math.abs(cx - 0.5), dy = Math.abs(cy - 0.5);
    const vw = W * (1 + 2 * dx), vh = H * (1 + 2 * dy);
    const x0 = cx >= 0.5 ? 0 : vw - W, y0 = cy >= 0.5 ? 0 : vh - H;
    // keep the visible field of view the same as without the offset
    camera.fov = 2 * Math.atan(Math.tan((baseFov * Math.PI) / 360) * (vh / H)) * (180 / Math.PI);
    camera.setViewOffset(vw, vh, x0, y0, W, H);
  }

  // ---- state from progress
  let shown = 0, target = 0, raf = 0, last = 0, time = 0;
  const rear = new K.Vector3();
  function apply(t) {
    const drive = easeInOut(smooth(0.1, 0.88, t));
    const { p, yaw } = pose(drive);
    car.position.copy(p); car.rotation.y = yaw;
    // wheels: roll backwards with the distance covered, steer with the curve
    const ahead = pose(Math.min(1, drive + 0.01));
    let dyaw = ahead.yaw - yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const steer = Math.max(-0.55, Math.min(0.55, Math.atan(WHEELBASE * dyaw / (0.01 * pathLen)))) * smooth(0, 0.04, drive) * (1 - smooth(0.93, 1, drive));
    for (const w of wheels) { w.spin.rotation.x = -drive * pathLen / w.radius; if (w.front) w.steer.rotation.z = -steer; }

    // distance from the rear bumper to the back line, along the direction of travel
    rear.set(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(LENGTH / 2).add(p);
    const facing = Math.cos(yaw);                                 // 1 when lined up with the bay
    const dist = facing > 0.35 ? Math.max(0, (rear.z - BACK_LINE) / facing + 0.3) : Infinity;
    const zone = t < 0.1 ? 'off' : dist > CLEAR_AT ? 'clear' : dist > STOP_AT ? 'close' : 'stop';

    const reversing = smooth(0.08, 0.13, t) * (1 - smooth(0.9, 0.96, t));
    fan.material.uniforms.uOpacity.value = reversing * 0.9 + (zone === 'stop' ? 0.25 : 0) * smooth(0.86, 0.95, t);
    fan.material.uniforms.uReach.value = Math.min(1, Number.isFinite(dist) ? 0.25 + dist / 3.2 : 1);
    fan.material.uniforms.uColor.value.set(zone === 'stop' ? '#ff5a46' : zone === 'close' ? '#ffc23a' : '#45d283');
    if (lamp.Brakelight) lamp.Brakelight.emissiveIntensity = 2 + 10 * smooth(0.86, 0.93, t);
    if (lamp.Headlight) lamp.Headlight.emissiveIntensity = 6;

    placeCamera(t);
    onReadout?.({ t, zone, dist: Number.isFinite(dist) ? dist : null });
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now; time += dt;
    shown += (target - shown) * (1 - Math.exp(-dt * 7));          // a little inertia on scroll
    if (Math.abs(target - shown) < 1e-4) shown = target;
    fan.material.uniforms.uTime.value = time;
    apply(shown);
    renderer.render(scene, camera);
    // keep going while catching up, or while the fan is sweeping
    if (shown !== target || fan.material.uniforms.uOpacity.value > 0.01) raf = requestAnimationFrame(frame);
    else last = 0;
  }
  const kick = () => { if (!raf && running) raf = requestAnimationFrame(frame); };

  let running = true;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    W = w; H = h;
    camera.aspect = w / h;
    baseFov = camera.aspect < 0.8 ? 46 : camera.aspect < 1.2 ? 40 : 32;
    apply(shown);
    kick();
  }
  resize();
  // first frame at the current progress, with no easing in from zero
  renderer.compile(scene, camera);

  return {
    setProgress(t, { instant = false } = {}) { target = t; if (instant) shown = t; kick(); },
    resize,
    pause() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; },
    resume() { running = true; kick(); },
    renderNow() { apply(shown); renderer.render(scene, camera); },
  };
}
