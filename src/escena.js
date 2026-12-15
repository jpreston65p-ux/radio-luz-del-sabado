// Escena 3D de la portada: un lago al atardecer entre montañas, con una capilla
// en la orilla. Hecha con three.js (https://github.com/mrdoob/three.js, licencia MIT).
//
// Este archivo es la fuente. La página usa la versión empaquetada en www/js/escena.js:
//   npm run escena
//
// La escena escucha a la página por los atributos de <html>:
//   data-time  = dawn | day | dusk | night   (la paleta del cielo)
//   data-live  = on | off                    (las ventanas de la capilla se encienden)

import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Vector3, SphereGeometry, ShaderMaterial,
  BackSide, Mesh, PlaneGeometry, BoxGeometry, ConeGeometry, CylinderGeometry, Shape, ShapeGeometry,
  ExtrudeGeometry, MeshBasicMaterial, Group, Sprite, SpriteMaterial, CanvasTexture,
  AdditiveBlending, TextureLoader, RepeatWrapping, DataTexture, MathUtils, NoToneMapping,
} from "three";
import { Water } from "three/addons/objects/Water.js";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const root = document.documentElement;
const canvas = document.getElementById("escena");
const params = new URLSearchParams(location.search);
const capture = ["127.0.0.1", "localhost"].includes(location.hostname) ? params.get("captura") : null;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = matchMedia("(pointer: coarse)").matches;
// Equipos sencillos (poca memoria o pocos núcleos): se dibuja con menos detalle desde el principio
const lowEnd = (navigator.deviceMemory && navigator.deviceMemory <= 3) || (coarse && navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
const DEG = Math.PI / 180;

// ---------- paletas (colores en sRGB) ----------
const PALETTES = {
  dusk: {
    zenith: "#2A1A3A", high: "#5E3460", mid: "#C9656B", horizon: "#F2A65E", glow: "#FFB45A",
    haze: "#D27B6C", base: "#3A2140", near: "#1E111B", water: "#1C0E1A", sunColor: "#FFC98A",
    sunEl: 1.9, night: 0, moon: 0,
  },
  dawn: {
    zenith: "#3B2B4E", high: "#7D5478", mid: "#DE9488", horizon: "#F7C894", glow: "#FFDDA0",
    haze: "#E0A08E", base: "#4A3050", near: "#26171F", water: "#281726", sunColor: "#FFE2B0",
    sunEl: 2.8, night: 0, moon: 0,
  },
  day: {
    zenith: "#4E3155", high: "#A0647A", mid: "#E7A27E", horizon: "#F8D29C", glow: "#FFE2A8",
    haze: "#E3AA8A", base: "#56385A", near: "#2A1926", water: "#2C1A2A", sunColor: "#FFE6B8",
    sunEl: 6.5, night: 0, moon: 0,
  },
  night: {
    zenith: "#110B1D", high: "#241736", mid: "#46284A", horizon: "#86425A", glow: "#000000",
    haze: "#52304C", base: "#22162A", near: "#120A13", water: "#100910", sunColor: "#8A735E",
    sunEl: -10, night: 1, moon: 1,
  },
};
const COLOR_KEYS = ["zenith", "high", "mid", "horizon", "glow", "haze", "base", "near", "water", "sunColor"];
const SUN_AZ = 6 * DEG;
const MOON = { az: 15 * DEG, el: 19 * DEG };

function dirFrom(az, el) {
  return new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

function makePalette(name) {
  const p = PALETTES[name] || PALETTES.dusk;
  const out = { sunEl: p.sunEl, night: p.night, moon: p.moon };
  COLOR_KEYS.forEach((k) => { out[k] = new Color(p[k]); });
  return out;
}

// ---------- arranque ----------
let renderer;
try {
  renderer = new WebGLRenderer({
    canvas,
    antialias: (window.devicePixelRatio || 1) < 2,
    powerPreference: "default",
    preserveDrawingBuffer: !!capture,
  });
} catch (e) {
  root.classList.add("sin-3d");
  console.info("Escena 3D no disponible:", e && e.message);
}

if (renderer) start().catch((e) => {
  root.classList.add("sin-3d");
  console.warn("Escena 3D:", e);
});

async function start() {
  renderer.toneMapping = NoToneMapping;
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.5, 9000);
  camera.position.set(0, 3, 0);

  const now = makePalette(root.dataset.time || "dusk");
  let target = makePalette(root.dataset.time || "dusk");
  let from = null; let blend = 1;

  // ---------- cielo ----------
  const sky = new Mesh(
    new SphereGeometry(5000, 64, 32),
    new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: {
        sunDir: { value: new Vector3() }, moonDir: { value: dirFrom(MOON.az, MOON.el) },
        cZenith: { value: new Color() }, cHigh: { value: new Color() }, cMid: { value: new Color() },
        cHorizon: { value: new Color() }, cGlow: { value: new Color() },
        uNight: { value: 0 }, uMoon: { value: 0 }, uTime: { value: 0 }, uSunSize: { value: Math.cos(1.55 * DEG) },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 sunDir, moonDir, cZenith, cHigh, cMid, cHorizon, cGlow;
        uniform float uNight, uMoon, uTime, uSunSize;
        varying vec3 vDir;
        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float s = 0.0, a = 0.5;
          for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
          return s;
        }
        float hash13(vec3 p3) {
          p3 = fract(p3 * 0.1031);
          p3 += dot(p3, p3.zyx + 31.32);
          return fract((p3.x + p3.y) * p3.z);
        }
        void main() {
          vec3 d = normalize(vDir);
          float hp = max(d.y, 0.0);
          vec3 col = mix(cHorizon, cMid, smoothstep(0.0, 0.08, hp));
          col = mix(col, cHigh, smoothstep(0.05, 0.30, hp));
          col = mix(col, cZenith, smoothstep(0.24, 0.90, hp));

          // el horizonte es más cálido del lado del sol
          float toward = dot(normalize(d.xz + 1e-5), normalize(sunDir.xz + 1e-5)) * 0.5 + 0.5;
          float band = exp(-hp * 7.0);
          col = mix(col, col * vec3(0.80, 0.70, 0.86), (1.0 - toward) * band * 0.6);

          // resplandor alrededor del sol
          float cs = max(dot(d, sunDir), 0.0);
          float glow = pow(cs, 5.0) * 0.40 + pow(cs, 40.0) * 0.55 + pow(cs, 700.0) * 1.1;
          col += cGlow * glow * (0.35 + 0.65 * band) * (1.0 - uNight);
          float disc = smoothstep(uSunSize, uSunSize + 0.00010, dot(d, sunDir));
          col = mix(col, vec3(1.0, 0.90, 0.70) * 1.3, disc * (1.0 - uNight));

          // luna
          float cm = max(dot(d, moonDir), 0.0);
          float moon = smoothstep(0.99978, 0.99986, cm);
          col += (vec3(0.98, 0.93, 0.84) * moon * 1.1 + vec3(1.0, 0.82, 0.62) * (pow(cm, 500.0) * 0.26 + pow(cm, 30.0) * 0.045)) * uMoon;

          // nubes finas, iluminadas por debajo con la luz del atardecer
          vec2 cuv = d.xz / (d.y + 0.06);
          float cf = fbm(cuv * vec2(0.55, 1.9) + vec2(uTime * 0.004, 0.0));
          float cover = smoothstep(0.50, 0.78, cf) * smoothstep(0.015, 0.07, hp) * (1.0 - smoothstep(0.30, 0.62, hp));
          float lit = pow(cs, 3.0);
          vec3 cDark = mix(cHigh, cMid, 0.35) * mix(0.78, 0.55, uNight);
          vec3 cLit = mix(cMid, cGlow, 0.65) * 1.25;
          vec3 cloud = mix(cDark, cLit, lit * (1.0 - uNight));
          cloud = mix(cloud, cHorizon * 1.08, smoothstep(0.62, 0.86, cf) * (1.0 - uNight) * (0.3 + 0.7 * toward));
          col = mix(col, cloud, cover * 0.82);

          // estrellas
          vec3 p = d * 170.0;
          vec3 cell = floor(p);
          float r = hash13(cell);
          float star = 0.0;
          if (r > 0.955) {
            vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.9)) - 0.5) * 0.7;
            float tw = 0.65 + 0.35 * sin(uTime * (0.8 + r * 2.4) + r * 91.0);
            star = smoothstep(0.30, 0.0, length(p - c)) * tw * (0.35 + 0.65 * (r - 0.955) / 0.045);
          }
          float vis = smoothstep(0.05, 0.40, hp) * mix(0.12, 1.0, uNight) * (1.0 - smoothstep(0.0, 0.2, glow * (1.0 - uNight)));
          col += vec3(1.0, 0.94, 0.86) * star * vis * 1.5 * (1.0 - cover);

          if (d.y < 0.0) col = cHorizon * 0.5;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // ---------- material de montañas, orillas y capilla ----------
  // Silueta a contraluz: color base, borde iluminado por el sol y neblina abajo
  const landMaterials = [];
  function landMaterial({ hazeMix, mist, rim, near = false }) {
    const m = new ShaderMaterial({
      uniforms: {
        cBase: { value: new Color() }, cHaze: { value: new Color() }, cRim: { value: new Color() },
        sunDir: { value: new Vector3() }, uHazeMix: { value: hazeMix }, uMist: { value: mist }, uRim: { value: rim },
      },
      vertexShader: /* glsl */`
        varying vec3 vN; varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 cBase, cHaze, cRim, sunDir;
        uniform float uHazeMix, uMist, uRim;
        varying vec3 vN; varying vec3 vW;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(cameraPosition - vW);
          vec3 col = cBase * (0.72 + 0.38 * (n.y * 0.5 + 0.5));
          float edge = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          float sunSide = smoothstep(-0.3, 0.7, dot(n, normalize(vec3(sunDir.x, 0.35, sunDir.z))));
          col += cRim * edge * sunSide * uRim * (1.0 - n.y * n.y * 0.9);
          float mist = 1.0 - smoothstep(0.0, uMist, vW.y);
          col = mix(col, cHaze, clamp(uHazeMix + mist * 0.38, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    m.userData.near = near;
    landMaterials.push(m);
    return m;
  }

  // ---------- cordilleras ----------
  const noise = new ImprovedNoise();
  function ridged(x, seed, oct) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      const n = 1 - Math.abs(noise.noise(x * f, seed + i * 7.3, 0.5));
      sum += n * n * a; norm += a; a *= 0.5; f *= 2.03;
    }
    return sum / norm;
  }

  function range({ dist, height, depth, seed, freq, notch, notchWidth, hazeMix, mist, rim, segX = 220 }) {
    const width = dist * 3.2;
    const g = new PlaneGeometry(width, depth, segX, 24);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const ridge = 0.30 + 0.70 * ridged(x * freq, seed, 6);
      const ang = Math.atan2(x, dist) - SUN_AZ;
      const valley = 1 - notch * Math.exp(-((ang / notchWidth) ** 2));
      const zc = noise.noise(x * freq * 0.6, seed + 40, 0) * depth * 0.18;
      const prof = Math.max(0, 1 - ((z - zc) / (depth * 0.5)) ** 2);
      const detail = noise.noise(x * freq * 5, z * freq * 5, seed) * 0.10 + noise.noise(x * freq * 14, z * freq * 14, seed + 3) * 0.04;
      const y = height * ridge * valley * Math.pow(prof, 0.75) * (1 + detail) - height * 0.04;
      pos.setXYZ(i, x, y, z - dist);
    }
    g.computeVertexNormals();
    const mesh = new Mesh(g, landMaterial({ hazeMix, mist, rim }));
    scene.add(mesh);
    return mesh;
  }

  range({ dist: 760, height: 130, depth: 260, seed: 3.1, freq: 0.0042, notch: 0.97, notchWidth: 0.13, hazeMix: 0.60, mist: 45, rim: 0.30 });
  range({ dist: 440, height: 58, depth: 170, seed: 8.7, freq: 0.0070, notch: 0.97, notchWidth: 0.17, hazeMix: 0.36, mist: 18, rim: 0.42 });
  range({ dist: 240, height: 24, depth: 90, seed: 14.2, freq: 0.0125, notch: 0.98, notchWidth: 0.24, hazeMix: 0.16, mist: 6, rim: 0.45 });
  range({ dist: 130, height: 8.5, depth: 46, seed: 21.5, freq: 0.024, notch: 0.99, notchWidth: 0.34, hazeMix: 0.07, mist: 2, rim: 0.40, segX: 260 });

  // ---------- orillas ----------
  const nearMat = landMaterial({ hazeMix: 0.03, mist: 0.35, rim: 0.30, near: true });
  const CHURCH = { x: 13, z: -42 };
  function shoreHeight(x, z) {
    let h = 4.2 * Math.exp(-(((x - 15) ** 2) / 170 + ((z + 43) ** 2) / 90));
    h += 2.6 * Math.exp(-(((x - 34) ** 2) / 420 + ((z + 36) ** 2) / 260));
    h += 1.6 * Math.exp(-(((x - 58) ** 2) / 600 + ((z + 28) ** 2) / 300));
    h += noise.noise(x * 0.18, z * 0.18, 2.2) * 0.35;
    // meseta donde está la capilla
    const dc = Math.hypot(x - CHURCH.x, z - CHURCH.z);
    const k = MathUtils.smoothstep(dc, 2.2, 5.5);
    return MathUtils.lerp(4.15, h, k) - 0.9;
  }
  function leftHeight(x, z) {
    let h = 2.4 * Math.exp(-(((x + 42) ** 2) / 380 + ((z + 34) ** 2) / 160));
    h += 1.3 * Math.exp(-(((x + 22) ** 2) / 120 + ((z + 46) ** 2) / 110));
    h += noise.noise(x * 0.2, z * 0.2, 9.4) * 0.3;
    return h - 0.8;
  }
  function shore(fn, cx, cz, w, d) {
    const g = new PlaneGeometry(w, d, Math.round(w * 1.2), Math.round(d * 1.2));
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
      pos.setXYZ(i, x, fn(x, z), z);
    }
    g.computeVertexNormals();
    scene.add(new Mesh(g, nearMat));
  }
  shore(shoreHeight, 38, -40, 76, 46);
  shore(leftHeight, -40, -40, 56, 40);

  // ---------- pinos ----------
  function pine(h) {
    const parts = [
      new CylinderGeometry(h * 0.025, h * 0.035, h * 0.25, 5).translate(0, h * 0.12, 0),
      new ConeGeometry(h * 0.26, h * 0.46, 7).translate(0, h * 0.40, 0),
      new ConeGeometry(h * 0.20, h * 0.38, 7).translate(0, h * 0.62, 0),
      new ConeGeometry(h * 0.13, h * 0.30, 7).translate(0, h * 0.84, 0),
    ];
    parts.forEach((p) => { p.deleteAttribute("uv"); });
    return mergeGeometries(parts);
  }
  const trees = [];
  const spots = [
    [9.2, -45.5, 2.6], [10.6, -47.6, 3.3], [8.0, -43.0, 1.9], [17.6, -46.2, 3.0], [19.4, -44.0, 2.4],
    [21.0, -47.5, 3.4], [24.5, -41.5, 2.2], [27.0, -44.5, 2.9], [30.5, -39.0, 2.0], [33.0, -42.5, 2.7],
    [37.5, -38.0, 2.3], [42.0, -35.5, 1.9], [46.0, -40.0, 2.6],
    [-30.0, -36.0, 2.1], [-33.5, -38.5, 2.8], [-37.0, -35.0, 1.8], [-24.5, -46.0, 1.6], [-21.5, -47.5, 2.2],
  ];
  spots.forEach(([x, z, h]) => {
    const y = (x > 0 ? shoreHeight(x, z) : leftHeight(x, z)) - 0.15;
    if (y < -0.2) return;
    trees.push(pine(h).translate(x, y, z));
  });
  scene.add(new Mesh(mergeGeometries(trees), nearMat));

  // ---------- la capilla ----------
  const church = new Group();
  const body = new BoxGeometry(3.6, 1.5, 2.0).translate(0, 0.75, 0);
  const roofShape = new Shape();
  roofShape.moveTo(-1.18, 0); roofShape.lineTo(0, 0.95); roofShape.lineTo(1.18, 0); roofShape.closePath();
  const roof = new ExtrudeGeometry(roofShape, { depth: 3.8, bevelEnabled: false })
    .rotateY(Math.PI / 2).translate(-1.9, 1.5, 0);
  const tower = new BoxGeometry(0.95, 3.1, 0.95).translate(-2.15, 1.55, 0);
  const spire = new ConeGeometry(0.72, 1.6, 4).rotateY(Math.PI / 4).translate(-2.15, 3.9, 0);
  const crossV = new BoxGeometry(0.07, 0.62, 0.07).translate(-2.15, 4.95, 0);
  const crossH = new BoxGeometry(0.34, 0.07, 0.07).translate(-2.15, 5.0, 0);
  const pieces = [body, roof, tower, spire, crossV, crossH].map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute("uv");
    return n;
  });
  church.add(new Mesh(mergeGeometries(pieces), nearMat));

  // ventanas con arco: se encienden cuando la radio está al aire
  const winShape = new Shape();
  winShape.moveTo(-0.15, 0); winShape.lineTo(-0.15, 0.42); winShape.absarc(0, 0.42, 0.15, Math.PI, 0, true);
  winShape.lineTo(0.15, 0); winShape.closePath();
  const winGeo = new ShapeGeometry(winShape, 8);
  const winMat = new MeshBasicMaterial({ color: new Color("#FFC56E"), toneMapped: false });
  const glowTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,206,130,1)"); gr.addColorStop(0.35, "rgba(255,170,90,0.35)"); gr.addColorStop(1, "rgba(255,150,80,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new CanvasTexture(c);
  })();
  const glows = [];
  const windows = [[-0.95, 0.45, 1.006], [0.1, 0.45, 1.006], [1.15, 0.45, 1.006], [-2.15, 2.05, 0.481]];
  windows.forEach(([x, y, z], i) => {
    const w = new Mesh(winGeo, winMat);
    w.position.set(x, y, z);
    if (i === 3) w.scale.setScalar(0.85);
    church.add(w);
    const s = new Sprite(new SpriteMaterial({ map: glowTex, color: 0xffffff, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    s.position.set(x, y + 0.25, z + 0.3);
    s.scale.setScalar(1.6);
    church.add(s);
    glows.push(s);
  });
  church.position.set(CHURCH.x, shoreHeight(CHURCH.x, CHURCH.z) - 0.05, CHURCH.z);
  church.rotation.y = -0.38;
  scene.add(church);

  // ---------- el lago ----------
  let normals;
  try {
    normals = await new TextureLoader().loadAsync(new URL("../img/agua-normales.jpg", import.meta.url).href);
  } catch (_) {
    normals = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    normals.needsUpdate = true;
  }
  normals.wrapS = normals.wrapT = RepeatWrapping;
  const mirrorSize = lowEnd ? 256 : coarse ? 384 : 768;
  const water = new Water(new PlaneGeometry(9000, 9000), {
    textureWidth: mirrorSize, textureHeight: mirrorSize, waterNormals: normals,
    sunDirection: new Vector3(), sunColor: new Color(), waterColor: new Color(),
    distortionScale: 0.55, fog: false, alpha: 1,
  });
  // el reflejo un poco más oscuro, como en un lago al anochecer
  water.material.fragmentShader = water.material.fragmentShader.replace(
    "reflectionSample + specularLight, reflectance", "reflectionSample * 0.78 + specularLight, reflectance");
  water.rotation.x = -Math.PI / 2;
  water.material.uniforms.size.value = 4.5;
  scene.add(water);

  // ---------- aplicar paleta ----------
  const U = sky.material.uniforms;
  let sunEl = now.sunEl + (reduceMotion || capture ? 0 : (root.dataset.time === "dawn" ? -2.6 : 3.4));
  let liveGlow = 0; let liveTarget = 0;

  function applyPalette() {
    const sunDir = dirFrom(SUN_AZ, sunEl * DEG);
    U.sunDir.value.copy(sunDir);
    U.cZenith.value.copy(now.zenith); U.cHigh.value.copy(now.high); U.cMid.value.copy(now.mid);
    U.cHorizon.value.copy(now.horizon); U.cGlow.value.copy(now.glow);
    U.uNight.value = now.night; U.uMoon.value = now.moon;
    landMaterials.forEach((m) => {
      m.uniforms.cBase.value.copy(m.userData.near ? now.near : now.base);
      m.uniforms.cHaze.value.copy(now.haze);
      m.uniforms.cRim.value.copy(now.glow).lerp(now.sunColor, now.night);
      m.uniforms.sunDir.value.copy(now.night > 0.5 ? dirFrom(MOON.az, MOON.el) : sunDir);
    });
    const wu = water.material.uniforms;
    wu.waterColor.value.copy(now.water);
    wu.sunColor.value.copy(now.sunColor);
    wu.sunDirection.value.copy(now.night > 0.5 ? dirFrom(MOON.az, MOON.el) : sunDir);
  }

  function lerpPalette(a, b, t) {
    COLOR_KEYS.forEach((k) => now[k].copy(a[k]).lerp(b[k], t));
    now.night = MathUtils.lerp(a.night, b.night, t);
    now.moon = MathUtils.lerp(a.moon, b.moon, t);
    now.sunEl = MathUtils.lerp(a.sunEl, b.sunEl, t);
  }

  function snapshot() {
    const s = { night: now.night, moon: now.moon, sunEl: now.sunEl };
    COLOR_KEYS.forEach((k) => { s[k] = now[k].clone(); });
    return s;
  }

  function readState() {
    const t = root.dataset.time || "dusk";
    const p = makePalette(t);
    if (p.sunEl !== target.sunEl || p.night !== target.night || !p.zenith.equals(target.zenith)) {
      from = snapshot(); target = p; blend = 0;
    }
    const live = root.dataset.live === "on" || root.dataset.state === "playing";
    liveTarget = live ? 1 : (target.night > 0.5 ? 0.45 : 0);
    if (reduceMotion) { liveGlow = liveTarget; if (from) { lerpPalette(from, target, 1); sunEl = now.sunEl; from = null; } requestRender(); }
  }
  new MutationObserver(readState).observe(root, { attributes: true, attributeFilter: ["data-time", "data-live", "data-state"] });
  readState();
  liveGlow = liveTarget * (reduceMotion || capture ? 1 : 0);

  // ---------- tamaño y cámara ----------
  let yaw = 0, pitch = 0, px = 0, py = 0, tx = 0, ty = 0;
  let quality = lowEnd ? 0.8 : 1;
  function resize() {
    const w = capture === "alto" ? 720 : capture === "icono" ? 1024 : capture ? 1600 : canvas.clientWidth;
    const h = capture === "alto" ? 1440 : capture === "icono" ? 1024 : capture ? 900 : canvas.clientHeight;
    if (!w || !h) return;
    // Límite de puntos a dibujar: así una tableta grande no va más lenta que un celular
    const dprMax = coarse ? 1.5 : 1.75;
    const maxPixels = coarse ? 1.7e6 : 3.4e6;
    const dpr = Math.min(window.devicePixelRatio || 1, dprMax, Math.sqrt(maxPixels / (w * h))) * quality;
    renderer.setPixelRatio(capture ? 1 : Math.max(0.6, dpr));
    renderer.setSize(w, h, false);
    const aspect = w / h;
    // siempre al menos 38° de ancho de vista, para que en el móvil se vea la capilla
    camera.fov = Math.max(45, 2 * Math.atan(Math.tan(19.5 * DEG) / aspect) / DEG);
    camera.aspect = aspect;
    const k = MathUtils.clamp((1.25 - aspect) / 0.8, 0, 1); // 0 = PC, 1 = móvil vertical
    yaw = MathUtils.lerp(0, 4, k) * DEG;
    pitch = MathUtils.lerp(3.8, 1.4, k) * DEG;
    if (capture === "icono") { camera.fov = 26; yaw = 10.5 * DEG; pitch = 4.2 * DEG; }
    camera.updateProjectionMatrix();
    requestRender();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  if (!coarse && !reduceMotion && !capture) {
    window.addEventListener("pointermove", (e) => {
      tx = (e.clientX / innerWidth - 0.5) * 2;
      ty = (e.clientY / innerHeight - 0.5) * 2;
    }, { passive: true });
  }

  function aimCamera(t) {
    px += (tx - px) * 0.04; py += (ty - py) * 0.04;
    const breathe = reduceMotion ? 0 : Math.sin(t * 0.25) * 0.04;
    camera.position.set(px * 0.6, 3 + breathe - py * 0.15, 0);
    const a = yaw + px * 0.6 * DEG, b = pitch - py * 0.35 * DEG;
    camera.lookAt(Math.sin(a) * 100, 3 + Math.tan(b) * 100, -Math.cos(a) * 100);
  }

  // ---------- animación ----------
  let raf = 0, last = 0, time = 0, visible = true, rendered = false;
  const minFrame = coarse ? 1000 / 30 : 1000 / 60;

  function step(dt) {
    time += dt;
    if (from) {
      blend = Math.min(1, blend + dt / 3);
      lerpPalette(from, target, MathUtils.smootherstep(blend, 0, 1));
      if (blend >= 1) from = null;
    }
    // al abrir la página el sol baja (o sube al amanecer) hasta su sitio
    sunEl += (now.sunEl - sunEl) * Math.min(1, dt * 0.32);
    liveGlow += (liveTarget - liveGlow) * Math.min(1, dt * 1.5);
  }

  const WIN_OFF = new Color(0.10, 0.06, 0.06), WIN_ON = new Color(1.0, 0.72, 0.36);
  function draw() {
    applyPalette();
    winMat.color.copy(WIN_OFF).lerp(WIN_ON, Math.min(1, liveGlow));
    glows.forEach((g, i) => { g.material.opacity = liveGlow * (0.75 + 0.25 * Math.sin(time * 1.3 + i)); });
    U.uTime.value = time;
    water.material.uniforms.time.value = time * 0.55;
    aimCamera(time);
    renderer.render(scene, camera);
    if (!rendered) { rendered = true; root.classList.add("escena-lista"); }
  }

  // Si el equipo no llega a moverlo con fluidez, se baja el detalle (hasta dos veces)
  let slowFrames = 0, sampled = 0, downgrades = 0;
  function watchSpeed(interval) {
    if (downgrades >= 2 || time < 1.5) return;
    sampled++;
    if (interval > minFrame * 1.6) slowFrames++;
    if (sampled >= 90) {
      if (slowFrames > 45) { downgrades++; quality *= 0.72; resize(); }
      sampled = 0; slowFrames = 0;
    }
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (t - last < minFrame - 1) return;
    const interval = t - last;
    const dt = Math.min(interval / 1000, 0.1);
    last = t;
    step(dt);
    draw();
    watchSpeed(interval);
  }

  function requestRender() {
    if (reduceMotion || capture) requestAnimationFrame(() => draw());
  }

  function play() {
    if (raf || reduceMotion || capture) return;
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }
  function pause() { cancelAnimationFrame(raf); raf = 0; }

  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible && !document.hidden) play(); else pause();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause(); else if (visible) play();
  });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); pause(); root.classList.add("sin-3d"); });

  if (reduceMotion || capture) { time = 12; draw(); } else play();

  // Solo en este PC: guarda una foto de la escena (para la imagen de respaldo y el icono)
  if (capture) {
    for (let i = 0; i < 3; i++) draw();
    canvas.toBlob(async (blob) => {
      const res = await fetch(`/guardar?nombre=${encodeURIComponent(capture + "-" + (root.dataset.time || "dusk"))}`, { method: "POST", body: blob });
      root.dataset.captura = res.ok ? "ok" : "error";
    }, "image/png");
  }
}
