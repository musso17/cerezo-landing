// Capa de película 35 mm: grano animado a 24 fps, polvo y pelusas ocasionales,
// y un parpadeo de exposición muy leve. Todo se dibuja en un canvas fijo
// a media resolución (el grano de 35 mm es más grueso que un píxel).

const canvas = document.getElementById('film');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (canvas) {
    const ctx = canvas.getContext('2d');
    const TILE = 256;
    const FRAMES = 6;
    const SCALE = 0.5; // resolución del canvas respecto a la pantalla
    const noGrain = document.getElementById('work');

    // Grano: ruido gaussiano en luminancia con algo de agrupamiento (cristales de haluro)
    function gaussian() {
        let u = 0, v = 0;
        while (u === 0) u = Math.random();
        while (v === 0) v = Math.random();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
    const tiles = [];
    for (let f = 0; f < FRAMES; f++) {
        const c = document.createElement('canvas');
        c.width = c.height = TILE;
        const cx = c.getContext('2d');
        const img = cx.createImageData(TILE, TILE);
        const d = img.data;
        const field = new Float32Array(TILE * TILE);
        for (let i = 0; i < field.length; i++) field[i] = gaussian();
        for (let y = 0; y < TILE; y++) {
            for (let x = 0; x < TILE; x++) {
                const i = y * TILE + x;
                // suaviza con el vecino para que los granos tengan cuerpo
                const n = field[i] * 0.7 + field[y * TILE + ((x + 1) % TILE)] * 0.15 + field[((y + 1) % TILE) * TILE + x] * 0.15;
                const v = Math.max(0, Math.min(255, 128 + n * 46));
                const p = i * 4;
                d[p] = v; d[p + 1] = v; d[p + 2] = v;
                d[p + 3] = 255;
            }
        }
        cx.putImageData(img, 0, 0);
        tiles.push(ctx.createPattern(c, 'repeat'));
    }

    // Polvo y pelusas: partículas que viven 1–3 cuadros
    const dust = [];
    function spawnDust(w, h) {
        if (Math.random() > 0.35) return;
        const hair = Math.random() < 0.18;
        dust.push({
            x: Math.random() * w,
            y: Math.random() * h,
            r: hair ? 0 : 0.4 + Math.random() * 1.6,
            hair,
            len: 8 + Math.random() * 26,
            angle: Math.random() * Math.PI,
            bend: (Math.random() - 0.5) * 14,
            life: 1 + Math.floor(Math.random() * 3),
            light: Math.random() < 0.6, // polvo claro (negativo) u oscuro
        });
    }

    let w = 0, h = 0;
    function resize() {
        w = Math.ceil(window.innerWidth * SCALE);
        h = Math.ceil(window.innerHeight * SCALE);
        canvas.width = w;
        canvas.height = h;
    }
    resize();
    window.addEventListener('resize', resize);

    let frame = 0;
    function draw() {
        ctx.clearRect(0, 0, w, h);

        // grano, desplazado aleatoriamente para que no se repita el patrón
        const pat = tiles[frame % FRAMES];
        const ox = (Math.random() * TILE) | 0;
        const oy = (Math.random() * TILE) | 0;
        ctx.save();
        ctx.translate(-ox, -oy);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w + TILE, h + TILE);
        ctx.restore();

        // parpadeo de exposición
        const flicker = (Math.random() - 0.5) * 0.04;
        ctx.fillStyle = flicker > 0 ? `rgba(255,255,255,${flicker})` : `rgba(0,0,0,${-flicker})`;
        ctx.fillRect(0, 0, w, h);

        if (!reduceMotion) {
            spawnDust(w, h);
            for (let i = dust.length - 1; i >= 0; i--) {
                const p = dust[i];
                ctx.strokeStyle = ctx.fillStyle = p.light ? 'rgba(255,255,255,.9)' : 'rgba(0,0,0,.95)';
                if (p.hair) {
                    ctx.lineWidth = 0.6;
                    ctx.beginPath();
                    const ex = p.x + Math.cos(p.angle) * p.len;
                    const ey = p.y + Math.sin(p.angle) * p.len;
                    ctx.moveTo(p.x, p.y);
                    ctx.quadraticCurveTo((p.x + ex) / 2 + p.bend, (p.y + ey) / 2 - p.bend, ex, ey);
                    ctx.stroke();
                } else {
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                    ctx.fill();
                }
                if (--p.life <= 0) dust.splice(i, 1);
            }
        }
        // El portafolio se ve limpio: sin grano ni polvo sobre su área
        if (noGrain) {
            const r = noGrain.getBoundingClientRect();
            if (r.bottom > 0 && r.top < window.innerHeight) {
                ctx.clearRect(0, Math.floor(r.top * SCALE), w, Math.ceil(r.height * SCALE) + 1);
            }
        }
        frame++;
    }

    if (reduceMotion) {
        draw();
        window.addEventListener('scroll', draw, { passive: true });
    } else {
        let last = 0;
        const loop = (t) => {
            if (t - last >= 1000 / 24) {
                last = t;
                draw();
            }
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }
}
