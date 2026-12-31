import * as THREE from 'three';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let quality = 1.5;
function resize() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x03030a, 0.012);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);

/* ---------- shared orbit (drag + wheel + touch pinch-lite) ---------- */
const orbit = { theta: 0.6, phi: 1.05, dist: 26, tTheta: 0.6, tPhi: 1.05, tDist: 26, dragging: false, px: 0, py: 0 };
canvas.addEventListener('pointerdown', e => { orbit.dragging = true; orbit.px = e.clientX; orbit.py = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / innerHeight) * 2 + 1;
  if (!orbit.dragging) return;
  orbit.tTheta -= (e.clientX - orbit.px) * 0.005;
  orbit.tPhi = THREE.MathUtils.clamp(orbit.tPhi - (e.clientY - orbit.py) * 0.005, 0.25, 1.45);
  orbit.px = e.clientX; orbit.py = e.clientY;
});
addEventListener('pointerup', () => orbit.dragging = false);
canvas.addEventListener('wheel', e => { orbit.tDist = THREE.MathUtils.clamp(orbit.tDist + e.deltaY * 0.02, 12, 46); }, { passive: true });
const pointer = new THREE.Vector2(0, 0);

/* ---------- starfield ---------- */
function makeStars(n, rMin, rMax, size, color) {
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = rMin + Math.random() * (rMax - rMin);
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.cos(ph) * 0.6;
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false }));
}
scene.add(makeStars(2600, 60, 170, 0.55, 0xbdc6ff));
scene.add(makeStars(900, 50, 150, 0.9, 0xffe2b8));

/* ================================================================
   WORLD 1 — RESONANCE WAVES
   A rotating grid of light points displaced by layered sine waves,
   bending toward the pointer, with generative WebAudio tones.
================================================================ */
const wavesGroup = new THREE.Group();
scene.add(wavesGroup);

const GRID = 240, SPAN = 44;
const waveUniforms = {
  uTime: { value: 0 }, uFlow: { value: 0.9 }, uHeight: { value: 1.6 },
  uPointer: { value: new THREE.Vector2(0, 0) }, uPixelRatio: { value: quality },
  // --- self-evolving state: driven by absolute time, never loops ---
  uFreq: { value: 1.0 }, uSource: { value: new THREE.Vector2(9, -7) },
  uColA: { value: new THREE.Color(0x291aff) }, uColB: { value: new THREE.Color(0xf240a6) },
  uColC: { value: new THREE.Color(0xff9e38) }
};
{
  const pos = new Float32Array(GRID * GRID * 3);
  let i = 0;
  for (let x = 0; x < GRID; x++) for (let z = 0; z < GRID; z++) {
    pos[i++] = (x / (GRID - 1) - 0.5) * SPAN;
    pos[i++] = 0;
    pos[i++] = (z / (GRID - 1) - 0.5) * SPAN;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: waveUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime, uFlow, uHeight, uPixelRatio, uFreq;
      uniform vec2 uSource;
      uniform vec2 uPointer;
      varying float vH; varying float vDist;
      float wave(vec2 p, float t){
        float h = 0.0;
        h += sin(p.x*0.55 + t*1.4) * 0.55;
        h += sin(p.y*0.48 - t*1.1) * 0.55;
        h += sin((p.x+p.y)*0.32 + t*0.8) * 0.7;
        h += sin(length(p)*0.85*uFreq - t*2.2) * 0.85;          // rings rolling outward
        h += sin(length(p-uSource)*1.15*uFreq - t*2.8) * 0.45;  // wandering second source
        vec2 mp = uPointer * vec2(20.0, 13.0);
        float d = length(p - mp);
        h += exp(-d*d*0.045) * sin(d*1.6 - t*6.0) * 1.5;       // pointer ripple
        return h;
      }
      void main(){
        vec3 p = position;
        float h = wave(p.xz, uTime*uFlow);
        float edge = smoothstep(22.0, 13.0, length(p.xz));
        p.y = h * uHeight * edge;
        vH = h; vDist = length(p.xz);
        vec4 mv = modelViewMatrix * vec4(p,1.0);
        gl_PointSize = (2.6 + max(h,0.0)*1.7) * uPixelRatio * (30.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColA, uColB, uColC;
      varying float vH; varying float vDist;
      void main(){
        vec2 uv = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.05, length(uv));
        vec3 deep = uColA;
        vec3 mid  = uColB;
        vec3 hot  = uColC;
        vec3 col = mix(deep, mid, smoothstep(-1.6,0.4,vH));
        col = mix(col, hot, smoothstep(0.7,2.3,vH));
        float fade = smoothstep(23.0,15.0,vDist);
        gl_FragColor = vec4(col, a * fade * 0.9);
      }`
  });
  wavesGroup.add(new THREE.Points(g, mat));
  // glowing core orb hovering over the field
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 48, 48),
    new THREE.MeshBasicMaterial({ color: 0xffa04d })
  );
  orb.name = 'orb'; orb.position.y = 4.6;
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1.9, 48, 48),
    new THREE.MeshBasicMaterial({ color: 0xff4d8d, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  halo.name = 'halo'; halo.position.copy(orb.position);
  wavesGroup.add(orb, halo);
}

/* generative audio: pentatonic plucks whose pitch follows pointer height */
let audio = null, audioOn = false, lastPluck = 0;
const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99];
function ensureAudio() {
  if (audio) return;
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain(); master.gain.value = 0.5;
  const delay = ctx.createDelay(1); delay.delayTime.value = 0.34;
  const fb = ctx.createGain(); fb.gain.value = 0.38;
  const wet = ctx.createGain(); wet.gain.value = 0.35;
  master.connect(ctx.destination); master.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(ctx.destination);
  // soft ambient pad
  [110, 164.81, 220].forEach(f => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; g.gain.value = 0.035;
    o.connect(g); g.connect(master); o.start();
  });
  audio = { ctx, master };
}
function pluck(intensity) {
  if (!audioOn || !audio) return;
  const now = performance.now();
  if (now - lastPluck < 140) return;
  lastPluck = now;
  const { ctx, master } = audio;
  const idx = Math.round(THREE.MathUtils.clamp((pointer.y + 1) / 2, 0, 1) * (SCALE.length - 1));
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.value = SCALE[idx] * (Math.random() < 0.18 ? 2 : 1);
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.16 * intensity + 0.03, ctx.currentTime + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.6);
  o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + 1.7);
}

/* ================================================================
   WORLD 2 — BLACK HOLE COLLISION
   Procedural planets spiral in, collide, explode into debris,
   and gravity pulls the story back to the start. Looping.
================================================================ */
const collisionGroup = new THREE.Group();
collisionGroup.visible = false;
scene.add(collisionGroup);

function planetTexture(base, land, ice) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  const grad = x.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, ice); grad.addColorStop(0.18, base); grad.addColorStop(0.82, base); grad.addColorStop(1, ice);
  x.fillStyle = grad; x.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 2600; i++) { // continents / noise blobs
    const px = Math.random() * 1024, py = 60 + Math.random() * 392, r = 4 + Math.random() * 46;
    x.fillStyle = land[Math.floor(Math.random() * land.length)];
    x.globalAlpha = 0.12 + Math.random() * 0.4;
    x.beginPath(); x.ellipse(px, py, r, r * (0.35 + Math.random() * 0.5), Math.random() * 3, 0, 7); x.fill();
  }
  x.globalAlpha = 0.16; x.fillStyle = '#ffffff'; // clouds
  for (let i = 0; i < 380; i++) {
    const px = Math.random() * 1024, py = Math.random() * 512, r = 10 + Math.random() * 60;
    x.beginPath(); x.ellipse(px, py, r, r * 0.22, 0, 0, 7); x.fill();
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makePlanet(tex, radius, glowColor) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 72, 72),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.05 })
  );
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.09, 72, 72),
    new THREE.ShaderMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
      uniforms: { uColor: { value: new THREE.Color(glowColor) } },
      vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying vec3 vN;
        void main(){ float i = pow(0.72 - dot(vN, vec3(0,0,1.0)), 2.4); gl_FragColor = vec4(uColor, 1.0) * i * 1.5; }`
    })
  );
  m.add(atmo);
  return m;
}
const planetA = makePlanet(planetTexture('#1450a0', ['#2e8b57', '#c2b280', '#1f6f43', '#8a7a4a'], '#eaf6ff'), 2.5, 0x3d8bff);
const planetB = makePlanet(planetTexture('#8a2f14', ['#d2691e', '#5a1f0d', '#e8a04c', '#3d1408'], '#ffd9b0'), 1.9, 0xff7a3c);
collisionGroup.add(planetA, planetB);

/* black hole: event horizon + photon ring + accretion disk */
const hole = new THREE.Group();
hole.add(new THREE.Mesh(new THREE.SphereGeometry(1.55, 64, 64), new THREE.MeshBasicMaterial({ color: 0x000000 })));
const ring = new THREE.Mesh(
  new THREE.TorusGeometry(1.78, 0.07, 24, 180),
  new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
);
ring.rotation.x = Math.PI / 2.25;
hole.add(ring);
const diskUniforms = { uTime: { value: 0 } };
const disk = new THREE.Mesh(
  new THREE.RingGeometry(1.9, 5.6, 220, 1),
  new THREE.ShaderMaterial({
    uniforms: diskUniforms, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; varying vec3 vPos; void main(){ vUv=uv; vPos=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; varying vec3 vPos;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float r = length(vPos.xy);
        float ang = atan(vPos.y, vPos.x);
        float swirl = noise(vec2(ang*3.0 + r*2.2 - uTime*1.6, r*3.5 - uTime*0.7));
        float bands = 0.55 + 0.45*sin(r*9.0 - uTime*2.4 + swirl*4.0);
        vec3 hot = vec3(1.0,0.92,0.75), mid = vec3(1.0,0.55,0.18), cold = vec3(0.45,0.12,0.55);
        vec3 col = mix(hot, mid, smoothstep(1.9,3.4,r));
        col = mix(col, cold, smoothstep(3.6,5.6,r));
        float alpha = smoothstep(1.9,2.25,r) * smoothstep(5.6,4.4,r);
        gl_FragColor = vec4(col * (0.7 + bands*0.9), alpha * 0.85);
      }`
  })
);
disk.rotation.x = -Math.PI / 2.25;
hole.add(disk);
collisionGroup.add(hole);

/* debris burst */
const DEBRIS = 2600;
const debrisPos = new Float32Array(DEBRIS * 3), debrisVel = new Float32Array(DEBRIS * 3);
const debrisGeo = new THREE.BufferGeometry();
debrisGeo.setAttribute('position', new THREE.BufferAttribute(debrisPos, 3));
const debris = new THREE.Points(debrisGeo, new THREE.PointsMaterial({
  color: 0xffb066, size: 0.16, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false
}));
collisionGroup.add(debris);
function seedDebris(origin) {
  for (let i = 0; i < DEBRIS; i++) {
    debrisPos.set([origin.x, origin.y, origin.z], i * 3);
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    const sp = 2 + Math.pow(Math.random(), 2) * 11;
    debrisVel[i * 3] = sp * Math.sin(ph) * Math.cos(th);
    debrisVel[i * 3 + 1] = sp * Math.cos(ph) * 0.55;
    debrisVel[i * 3 + 2] = sp * Math.sin(ph) * Math.sin(th);
  }
  debrisGeo.attributes.position.needsUpdate = true;
}
/* meteors streaking past */
const meteors = [];
for (let i = 0; i < 26; i++) {
  const m = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.12 + Math.random() * 0.3, 0),
    new THREE.MeshStandardMaterial({ color: 0x8a7a68, roughness: 1, flatShading: true })
  );
  m.userData = { r: 13 + Math.random() * 16, sp: 0.05 + Math.random() * 0.16, ph: Math.random() * 7, y: (Math.random() - 0.5) * 9 };
  meteors.push(m); collisionGroup.add(m);
}
/* collision flash */
const flash = new THREE.PointLight(0xffc080, 0, 90, 1.6);
collisionGroup.add(flash);
collisionGroup.add(new THREE.AmbientLight(0x334, 1.4));
const sun = new THREE.DirectionalLight(0xfff2dd, 3.2);
sun.position.set(18, 10, 12);
collisionGroup.add(sun);
const rim = new THREE.PointLight(0xff7a3c, 260, 60, 1.8); // accretion glow
collisionGroup.add(rim);


/* ================================================================
   WORLD 3 — LIVING FORM
   A particle sculpture that morphs between forms (horse -> cat ->
   butterfly -> Earth -> rocket -> whale) every few seconds, while
   one beam of light bends slowly with absolute time: a little
   different every hour, visibly different every day. Nothing is
   pushed or updated — the clock is the master code.
================================================================ */
const livingGroup = new THREE.Group();
livingGroup.visible = false;
scene.add(livingGroup);

const FORM_COUNT = 14000;
function shapeFromEmoji(emoji) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.font = '210px serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(emoji, 128, 138);
  const data = x.getImageData(0, 0, 256, 256).data;
  const pts = [];
  for (let py = 0; py < 256; py += 2) for (let px = 0; px < 256; px += 2) {
    if (data[(py * 256 + px) * 4 + 3] > 90) pts.push([px, py]);
  }
  const out = new Float32Array(FORM_COUNT * 3);
  for (let i = 0; i < FORM_COUNT; i++) {
    const [px, py] = pts[Math.floor(Math.random() * pts.length)] || [128, 128];
    out[i * 3] = (px / 256 - 0.5) * 17 + (Math.random() - 0.5) * 0.22;
    out[i * 3 + 1] = (0.5 - py / 256) * 17 + (Math.random() - 0.5) * 0.22;
    out[i * 3 + 2] = (Math.random() - 0.5) * 2.6; // soft depth so rotation feels 3D
  }
  return out;
}
const FORMS = ['🐴', '🐱', '🦋', '🌍', '🚀', '🐋', '🦉', '🌸'].map(shapeFromEmoji);
const formPos = new Float32Array(FORMS[0]);
const formGeo = new THREE.BufferGeometry();
formGeo.setAttribute('position', new THREE.BufferAttribute(formPos, 3));
const formMat = new THREE.PointsMaterial({
  color: 0xffb066, size: 0.14, transparent: true, opacity: 0.95,
  blending: THREE.AdditiveBlending, depthWrite: false
});
const formPoints = new THREE.Points(formGeo, formMat);
livingGroup.add(formPoints);
let formIndex = 0, formFrom = FORMS[0], formTo = FORMS[0], morphT = 1, morphTimer = 0;
function nextForm() {
  formFrom = new Float32Array(formPos);
  formIndex = (formIndex + 1) % FORMS.length;
  formTo = FORMS[formIndex];
  morphT = 0;
}
/* the bending beam: curvature is a function of absolute time */
const BEAM_N = 420;
const beamPos = new Float32Array(BEAM_N * 3);
const beamGeo = new THREE.BufferGeometry();
beamGeo.setAttribute('position', new THREE.BufferAttribute(beamPos, 3));
const beam = new THREE.Points(beamGeo, new THREE.PointsMaterial({
  color: 0xfff3d6, size: 0.2, transparent: true, opacity: 0.95,
  blending: THREE.AdditiveBlending, depthWrite: false
}));
livingGroup.add(beam);
const beamGlow = new THREE.PointLight(0xffd9a0, 180, 60, 1.8);
livingGroup.add(beamGlow);
livingGroup.add(new THREE.AmbientLight(0x223, 1.2));
function beamBend(epochSec) {
  // ~30-day master cycle + daily drift: never repeats, always creeping
  return Math.sin(epochSec / 86400 * (Math.PI * 2 / 30)) * 7
       + Math.sin(epochSec / 86400 * (Math.PI * 2 / 3.7)) * 1.6;
}

/* ---------- UI wiring ---------- */
let mode = 'waves';
const $ = id => document.getElementById(id);
function setMode(next) {
  mode = next;
  wavesGroup.visible = mode === 'waves';
  collisionGroup.visible = mode === 'collision';
  livingGroup.visible = mode === 'living';
  $('tab-waves').classList.toggle('active', mode === 'waves');
  $('tab-collision').classList.toggle('active', mode === 'collision');
  $('tab-living').classList.toggle('active', mode === 'living');
  $('panel-waves').classList.toggle('hidden', mode !== 'waves');
  $('panel-collision').classList.toggle('hidden', mode !== 'collision');
  $('panel-living').classList.toggle('hidden', mode !== 'living');
  orbit.tDist = mode === 'waves' ? 26 : mode === 'living' ? 25 : 30;
  orbit.tPhi = mode === 'waves' ? 1.05 : 1.12;
}
$('tab-waves').onclick = () => setMode('waves');
$('tab-collision').onclick = () => setMode('collision');
$('tab-living').onclick = () => setMode('living');
$('morphBtn').onclick = () => { nextForm(); morphTimer = 0; };
$('flow').oninput = e => waveUniforms.uFlow.value = 0.15 + e.target.value / 100 * 1.7;
$('height').oninput = e => waveUniforms.uHeight.value = e.target.value / 100 * 3;
waveUniforms.uFlow.value = 0.15 + 45 / 100 * 1.7;
waveUniforms.uHeight.value = 55 / 100 * 3;
$('audioBtn').onclick = () => {
  ensureAudio(); audio.ctx.resume();
  audioOn = !audioOn;
  $('audioBtn').textContent = audioOn ? '⏸ Sound on' : '▶ Start sound';
};
let collisionT = 0, collisionSpeed = 1, exploded = false;
$('speed').oninput = e => collisionSpeed = e.target.value / 100;
$('replayBtn').onclick = () => { collisionT = 0; exploded = false; };
$('quality').onchange = e => { quality = parseFloat(e.target.value); waveUniforms.uPixelRatio.value = quality; resize(); };
addEventListener('resize', resize);
resize();

/* ---------- animation ---------- */
const clock = new THREE.Clock();
let frames = 0, fpsAt = performance.now();
const easeIn = t => t * t * t;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  // smooth orbit + slow auto-rotation when not dragging
  if (!orbit.dragging) orbit.tTheta += dt * 0.045;
  orbit.theta += (orbit.tTheta - orbit.theta) * 0.06;
  orbit.phi += (orbit.tPhi - orbit.phi) * 0.06;
  orbit.dist += (orbit.tDist - orbit.dist) * 0.06;
  camera.position.set(
    orbit.dist * Math.sin(orbit.phi) * Math.sin(orbit.theta),
    orbit.dist * Math.cos(orbit.phi),
    orbit.dist * Math.sin(orbit.phi) * Math.cos(orbit.theta)
  );
  camera.lookAt(0, mode === 'waves' ? 0.6 : 0, 0);

  const epoch = Date.now() / 1000; // absolute time: the master code
  if (mode === 'waves') {
    waveUniforms.uTime.value = t;
    /* --- self-evolution: palette, frequency and the second wave
       source all drift on hour/day cycles. No two visits match,
       and it never loops back to the same state. --- */
    const hue = (epoch / 21600) % 1;                    // full colour cycle / 6h
    waveUniforms.uColA.value.setHSL(hue, 0.9, 0.42);
    waveUniforms.uColB.value.setHSL((hue + 0.16) % 1, 0.9, 0.55);
    waveUniforms.uColC.value.setHSL((hue + 0.33) % 1, 1.0, 0.62);
    waveUniforms.uFreq.value = 1 + Math.sin(epoch / 5400) * 0.35
                                  + Math.sin(epoch / 86400 * 6.283) * 0.2;
    waveUniforms.uSource.value.set(
      Math.sin(epoch / 3600) * 11, Math.cos(epoch / 4700) * 9);
    waveUniforms.uPointer.value.lerp(pointer, 0.08);
    const orb = wavesGroup.getObjectByName('orb'), halo = wavesGroup.getObjectByName('halo');
    orb.position.y = 4.6 + Math.sin(t * 1.3) * 0.45;
    halo.position.y = orb.position.y;
    const s = 1 + Math.sin(t * 2.4) * 0.08;
    halo.scale.setScalar(s);
    if (audioOn && Math.random() < 0.5) pluck(0.5 + Math.abs(pointer.x) * 0.5);
  } else if (mode === 'collision') {
    diskUniforms.uTime.value = t;
    hole.rotation.y = t * 0.12;
    meteors.forEach(m => {
      const u = m.userData, a = u.ph + t * u.sp;
      m.position.set(Math.cos(a) * u.r, u.y + Math.sin(t * 0.4 + u.ph) * 0.8, Math.sin(a) * u.r);
      m.rotation.x += dt * 0.7; m.rotation.y += dt * 0.5;
    });

    /* 16s loop: 0-9 spiral in · 9-9.4 impact · 9.4-13 debris · 13-16 reform */
    collisionT = (collisionT + dt * collisionSpeed) % 16;
    const ct = collisionT;
    if (ct < 9) {
      const k = easeIn(ct / 9);
      const ang = 0.4 + ct * (0.55 + k * 1.5);
      const radA = THREE.MathUtils.lerp(13.5, 3.1, k), radB = THREE.MathUtils.lerp(15.5, 3.4, k);
      planetA.position.set(Math.cos(ang) * radA, Math.sin(ct * 0.7) * (1 - k) * 1.6, Math.sin(ang) * radA);
      planetB.position.set(Math.cos(ang + Math.PI) * radB, Math.cos(ct * 0.6) * (1 - k) * 1.8, Math.sin(ang + Math.PI) * radB);
      const squash = 1 - Math.max(0, k - 0.92) * 2.2; // tidal stretch near impact
      planetA.scale.set(1, squash, 1); planetB.scale.set(1, squash, 1);
      planetA.visible = planetB.visible = true;
      debris.material.opacity = Math.max(0, debris.material.opacity - dt);
      flash.intensity = Math.max(0, flash.intensity - dt * 900);
      exploded = false;
    } else if (ct < 13) {
      if (!exploded) {
        exploded = true;
        const mid = planetA.position.clone().add(planetB.position).multiplyScalar(0.5);
        seedDebris(mid);
        flash.position.copy(mid);
        flash.intensity = 1400;
        planetA.visible = planetB.visible = false;
        debris.material.opacity = 1;
      }
      const age = ct - 9;
      for (let i = 0; i < DEBRIS; i++) {
        const j = i * 3;
        // gravity bends debris back toward the hole
        const px = debrisPos[j], py = debrisPos[j + 1], pz = debrisPos[j + 2];
        const d2 = px * px + py * py + pz * pz + 4;
        const pull = 26 / d2;
        debrisVel[j] -= px * pull * dt; debrisVel[j + 1] -= py * pull * dt; debrisVel[j + 2] -= pz * pull * dt;
        debrisPos[j] += debrisVel[j] * dt; debrisPos[j + 1] += debrisVel[j + 1] * dt; debrisPos[j + 2] += debrisVel[j + 2] * dt;
      }
      debrisGeo.attributes.position.needsUpdate = true;
      debris.material.opacity = Math.max(0, 1 - age / 4);
      flash.intensity = Math.max(0, flash.intensity - dt * 700);
    } else {
      // reform: planets fade/scale back in at their start orbits
      const k = (ct - 13) / 3;
      planetA.visible = planetB.visible = true;
      planetA.scale.setScalar(0.2 + 0.8 * k); planetB.scale.setScalar(0.2 + 0.8 * k);
      planetA.position.set(Math.cos(0.4) * 13.5, 0, Math.sin(0.4) * 13.5);
      planetB.position.set(Math.cos(0.4 + Math.PI) * 15.5, 0, Math.sin(0.4 + Math.PI) * 15.5);
      debris.material.opacity = 0;
    }
    planetA.rotation.y += dt * 0.25;
    planetB.rotation.y -= dt * 0.32;
  } else if (mode === 'living') {
    morphTimer += dt;
    if (morphTimer > 7 && morphT >= 1) { nextForm(); morphTimer = 0; }
    if (morphT < 1) {
      morphT = Math.min(1, morphT + dt / 2.6);
      const k = morphT * morphT * (3 - 2 * morphT);       // smoothstep
      const swirl = Math.sin(k * Math.PI) * 2.4;          // particles bloom mid-morph
      for (let i = 0; i < FORM_COUNT; i++) {
        const j = i * 3;
        const a = swirl * (0.4 + (i % 97) / 97);
        const x = formFrom[j] + (formTo[j] - formFrom[j]) * k;
        const y = formFrom[j + 1] + (formTo[j + 1] - formFrom[j + 1]) * k;
        formPos[j] = x * Math.cos(a * 0.35) - y * Math.sin(a * 0.35);
        formPos[j + 1] = x * Math.sin(a * 0.35) + y * Math.cos(a * 0.35);
        formPos[j + 2] = formFrom[j + 2] + (formTo[j + 2] - formFrom[j + 2]) * k
                       + Math.sin(k * Math.PI + i) * 1.4;
      }
      formGeo.attributes.position.needsUpdate = true;
    }
    formPoints.rotation.y = Math.sin(t * 0.22) * 0.55;
    formPoints.position.y = Math.sin(t * 0.8) * 0.35;
    formMat.color.setHSL((epoch / 14400) % 1, 0.85, 0.66);  // colour drifts / 4h
    /* beam: straight-ish today, bent tomorrow — curvature from the clock */
    const bend = beamBend(epoch);
    for (let i = 0; i < BEAM_N; i++) {
      const u = i / (BEAM_N - 1);
      beamPos[i * 3] = -19 + u * 38;
      beamPos[i * 3 + 1] = 7.5 - Math.sin(u * Math.PI) * bend
                         + Math.sin(u * 22 - t * 3) * 0.08;
      beamPos[i * 3 + 2] = Math.sin(u * Math.PI) * bend * 0.35 - 3;
    }
    beamGeo.attributes.position.needsUpdate = true;
    beamGlow.position.set(0, 7.5 - bend, -3);
    if ((frames & 31) === 0) {
      const names = ['Horse','Cat','Butterfly','Earth','Rocket','Whale','Owl','Blossom'];
      $('livingStats').textContent =
        `Now forming: ${names[formIndex]} · Beam bend today: ${bend.toFixed(2)}° · ` +
        `Day ${Math.floor(epoch / 86400) % 365} of its life — drag to orbit`;
    }
  }

  renderer.render(scene, camera);
  frames++;
  if (performance.now() - fpsAt > 600) {
    $('fps').textContent = Math.round(frames * 1000 / (performance.now() - fpsAt)) + ' FPS';
    frames = 0; fpsAt = performance.now();
  }
}
setMode('waves');
animate();
setTimeout(() => document.getElementById('loader').classList.add('done'), 500);
