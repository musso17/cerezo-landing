// Cerezo.Studio — experiencia 3D + scroll
// Una sola escena WebGL fija (cerezas de laca roja con órbita cromada) que
// acompaña al hero y al cierre. Lenis suaviza el scroll y un único bucle rAF
// actualiza las variables CSS de progreso (--p) y la escena.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = 'assets/models/cereza-cafe.glb';
import Lenis from 'lenis';

const root = document.documentElement;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/* ------------------------------------------------------------------ */
/* Scroll suave                                                        */
/* ------------------------------------------------------------------ */
let lenis = null;
if (!reduceMotion) {
    lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, smoothWheel: true });
    root.classList.add('has-lenis');
}

// Anclas internas (#work, #contact…) con el scroll suave y el alto de la nav
document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    if (id.length < 2) return;
    const target = document.querySelector(id);
    if (!target) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { offset: -72, duration: 1.4 });
    else target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
});

// El modal de video bloquea el scroll de fondo
window.addEventListener('cerezo:modal', (e) => {
    if (!lenis) return;
    e.detail.open ? lenis.stop() : lenis.start();
});

/* ------------------------------------------------------------------ */
/* Progreso de secciones fijadas → variable CSS --p                    */
/* ------------------------------------------------------------------ */
const tracks = [...document.querySelectorAll('[data-track]')];
function sectionProgress(el) {
    const r = el.getBoundingClientRect();
    const total = r.height - window.innerHeight;
    return total > 0 ? clamp(-r.top / total) : clamp(-r.top / window.innerHeight);
}

// Frase revelada palabra por palabra
const statement = document.querySelector('[data-statement]');
let statementWords = [];
if (statement) {
    const walker = document.createTreeWalker(statement, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
        const frag = document.createDocumentFragment();
        node.textContent.split(/(\s+)/).forEach((part) => {
            if (!part.trim()) { frag.append(part); return; }
            const s = document.createElement('span');
            s.className = 'st-word';
            s.textContent = part;
            frag.append(s);
        });
        node.replaceWith(frag);
    });
    statementWords = [...statement.querySelectorAll('.st-word')];
}

// Barra de navegación: se esconde al bajar y vuelve al subir
const nav = document.getElementById('site-nav');
let lastY = 0;

function updateScrollState() {
    const y = window.scrollY;
    tracks.forEach((el) => el.style.setProperty('--p', sectionProgress(el).toFixed(4)));

    if (statementWords.length) {
        const r = statement.getBoundingClientRect();
        const vh = window.innerHeight;
        const t = clamp((vh * 0.85 - r.top) / (r.height + vh * 0.35));
        const n = statementWords.length;
        statementWords.forEach((w, i) => {
            const local = clamp(t * n * 1.15 - i);
            w.style.opacity = (0.14 + 0.86 * local).toFixed(3);
        });
    }

    if (nav) {
        const goingDown = y > lastY && y > 160;
        nav.dataset.hidden = goingDown && !document.body.classList.contains('menu-open') ? 'true' : 'false';
        nav.dataset.solid = y > 40 ? 'true' : 'false';
    }
    lastY = y;
}

/* ------------------------------------------------------------------ */
/* Escena 3D                                                           */
/* ------------------------------------------------------------------ */
const canvas = document.getElementById('cerezo-gl');
const heroAnchor = document.querySelector('[data-gl-anchor="hero"]');
const outroAnchor = document.querySelector('[data-gl-anchor="outro"]');
let scene3d = null;

function webglAvailable() {
    try {
        const c = document.createElement('canvas');
        return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch { return false; }
}

function initScene() {
    if (!canvas || !webglAvailable()) {
        root.dataset.gl = 'off';
        return null;
    }

    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, isCoarse ? 1.5 : 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, 9);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3, 4, 5);
    scene.add(key);
    const rim = new THREE.PointLight(0xff3b30, 40, 12);
    rim.position.set(2.5, -1.5, -2.5);
    scene.add(rim);

    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xe6e6e6, metalness: 1, roughness: 0.12, envMapIntensity: 1.4 });

    const model = new THREE.Group(); // pose controlada por scroll
    const spin = new THREE.Group();  // balanceo continuo
    model.add(spin);
    scene.add(model);

    // Cereza de café modelada en Blender (tools/build_coffee_cherry.py)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    new GLTFLoader().load(MODEL_URL, (gltf) => {
        const obj = gltf.scene;
        obj.traverse((o) => {
            if (!o.isMesh) return;
            const src = o.material;
            const isLeaf = /Hoja/i.test(src.name);
            const isSkin = /Cereza/i.test(src.name);
            const mat = new THREE.MeshPhysicalMaterial({
                map: src.map, roughnessMap: src.roughnessMap, normalMap: src.normalMap,
                color: src.color, roughness: src.roughness, metalness: 0,
                side: isLeaf ? THREE.DoubleSide : THREE.FrontSide,
                envMapIntensity: isSkin ? 0.8 : 0.75,
            });
            if (isSkin) {
                mat.color.setRGB(1.25, 0.82, 0.82); // rojo carmesí más vivo sin rehornear
                Object.assign(mat, { clearcoat: 0.85, clearcoatRoughness: 0.12, sheen: 0.12, sheenRoughness: 0.8 });
                mat.sheenColor = new THREE.Color(0xc0281c);
            }
            if (isLeaf) Object.assign(mat, { clearcoat: 0.7, clearcoatRoughness: 0.15 });
            [mat.map, mat.roughnessMap, mat.normalMap].forEach((t) => { if (t) t.anisotropy = maxAniso; });
            o.material = mat;
            src.dispose();
        });
        // Escala: el fruto mide ~2.2 u en Blender → ~2.1 u en la escena
        obj.scale.setScalar(0.98);
        obj.rotation.y = -0.35;
        const box = new THREE.Box3().setFromObject(obj);
        const center = box.getCenter(new THREE.Vector3());
        obj.position.set(-center.x, -center.y, -center.z);
        spin.add(obj);
        state.modelLoaded = true;
        state.introStart = performance.now();
    }, undefined, () => { root.dataset.gl = 'off'; });

    // Órbita cromada (guiño al anillo del lente)
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.02, 16, 220), chrome);
    orbit.rotation.set(1.18, 0.12, 0.32);
    model.add(orbit);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.065, 32, 16), new THREE.MeshPhysicalMaterial({ color: 0xb10a14, roughness: 0.25, clearcoat: 1 }));
    orbit.add(bead);

    const state = {
        renderer, scene, camera, model, spin, orbit, bead,
        pointer: { x: 0, y: 0, tx: 0, ty: 0 },
        intro: reduceMotion ? 1 : 0,
        introStart: performance.now(),
        visible: true,
        ready: false,
        modelLoaded: false,
    };

    function resize() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }
    resize();
    window.addEventListener('resize', resize);

    if (!isCoarse && !reduceMotion) {
        window.addEventListener('pointermove', (e) => {
            state.pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
            state.pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
        }, { passive: true });
    }

    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); root.dataset.gl = 'off'; });

    return state;
}

// Tamaño visible del plano z=0 en unidades de mundo
function worldViewport(camera) {
    const h = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return { h, w: h * camera.aspect };
}

function anchorInView(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.bottom < -40 || r.top > window.innerHeight + 40) return null;
    return r;
}

function renderScene(now) {
    const s = scene3d;
    if (!s) return;

    const heroRect = anchorInView(heroAnchor);
    const outroRect = heroRect ? null : anchorInView(outroAnchor);
    const rect = heroRect || outroRect;
    canvas.style.visibility = rect ? 'visible' : 'hidden';
    if (!rect) return; // nada que dibujar: ahorrar GPU

    const t = now / 1000;
    const vp = worldViewport(s.camera);
    const pxToWorld = vp.h / window.innerHeight;

    if (!reduceMotion) s.intro = clamp((now - s.introStart) / 1800);
    const introScale = reduceMotion ? 1 : easeOutBack(s.intro);

    s.pointer.x = lerp(s.pointer.x, s.pointer.tx, 0.05);
    s.pointer.y = lerp(s.pointer.y, s.pointer.ty, 0.05);

    // El modelo ocupa ~3.9 unidades; se ajusta al ancla en pantalla
    const fit = Math.min(rect.height * pxToWorld * 0.78, rect.width * pxToWorld * 0.86) / 3.9;
    const cx = (rect.left + rect.width / 2 - window.innerWidth / 2) * pxToWorld;
    const cy = -(rect.top + rect.height / 2 - window.innerHeight / 2) * pxToWorld;

    let p = 0;
    if (heroRect) {
        p = parseFloat(heroAnchor.closest('[data-track]')?.style.getPropertyValue('--p')) || 0;
        const e = easeOutCubic(p);
        const shift = window.innerWidth < 810 ? 0 : vp.w * 0.06;
        s.model.position.set(cx + lerp(0, shift, e), cy + lerp(0, vp.h * 0.03, e), 0);
        s.model.scale.setScalar(fit * introScale * lerp(1, 1.08, e));
        s.model.rotation.set(
            0.12 + s.pointer.y * 0.18 + e * 0.35,
            s.pointer.x * 0.35 + e * Math.PI * 1.15,
            lerp(0, -0.25, e),
        );
    } else {
        s.model.position.set(cx, cy, 0);
        s.model.scale.setScalar(fit);
        s.model.rotation.set(0.1 + s.pointer.y * 0.15, -0.3 + s.pointer.x * 0.3, 0.05);
    }

    if (!reduceMotion) {
        s.spin.rotation.y = Math.sin(t * 0.4) * 0.55;
        s.spin.rotation.z = Math.sin(t * 0.7) * 0.03;
        s.spin.position.y = Math.sin(t * 0.9) * 0.05;
        s.orbit.rotation.z = 0.32 + t * 0.18;
    }
    const ba = (reduceMotion ? 0.8 : t * 0.9);
    s.bead.position.set(Math.cos(ba) * 1.95, Math.sin(ba) * 1.95, 0);

    s.renderer.render(s.scene, s.camera);

    if (!s.ready && s.modelLoaded) {
        s.ready = true;
        root.dataset.gl = 'ready';
    }
}

/* ------------------------------------------------------------------ */
/* Bucle único                                                         */
/* ------------------------------------------------------------------ */
scene3d = initScene();

function frame(now) {
    if (lenis) lenis.raf(now);
    updateScrollState();
    renderScene(now);
    requestAnimationFrame(frame);
}

if (reduceMotion) {
    // Sin animación: un render estático y actualizaciones solo al hacer scroll
    root.dataset.motion = 'static';
    const once = () => { updateScrollState(); renderScene(performance.now()); };
    window.addEventListener('scroll', once, { passive: true });
    window.addEventListener('resize', once);
    once();
} else {
    requestAnimationFrame(frame);
}
