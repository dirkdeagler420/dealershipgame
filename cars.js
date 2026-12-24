// The stock: each car is a smooth shell lofted along its length, with a painted texture for
// seams and glass, plus wheels, lamps and trim. makeFleet(CARS, hand) returns an array of groups.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const KIND = {
  // length, width, belt, nose, roof, [rear base, rear top, front top, windscreen base], wheel radius, [wheel x], [door seams], sill
  sedan: { L: 4.7, W: 1.84, b: .95, n: .74, r: 1.44, g: [-1.98, -1.05, .3, 1.22], w: .335, x: [-1.42, 1.42], d: [-.42, .82], s: .2 },
  suv: { L: 4.65, W: 1.92, b: 1.1, n: .95, r: 1.74, g: [-2.24, -1.86, .34, 1.1], w: .385, x: [-1.4, 1.4], d: [-.4, .82], s: .28 },
  truck: { L: 5.5, W: 1.98, b: 1.16, n: 1.04, r: 1.86, g: [-.72, -.55, .78, 1.42], w: .41, x: [-1.78, 1.76], d: [.12, 1.16], s: .34 },
  van: { L: 5, W: 1.96, b: 1.04, n: .8, r: 1.78, g: [-2.4, -2.16, .8, 1.86], w: .345, x: [-1.52, 1.58], d: [-1.02, .16, 1.28], s: .2 },
  coupe: { L: 4.45, W: 1.88, b: .87, n: .66, r: 1.26, g: [-1.95, -.75, .1, 1.08], w: .345, x: [-1.36, 1.38], d: [-.46, .8], s: .16 },
  hatch: { L: 4, W: 1.76, b: .95, n: .78, r: 1.5, g: [-1.94, -1.5, .3, 1.12], w: .32, x: [-1.22, 1.24], d: [-.4, .72], s: .19 }
};
const cl = (v, a, b) => Math.max(a, Math.min(b, v)), mixf = (a, b, t) => a + (b - a) * t, ss = (a, b, v) => { const t = cl((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// a grid of points (stations x section) turned into one smooth surface
function skin(rows, uv) {
  const n = rows[0].length, P = [], U = [], I = [];
  rows.forEach((r, i) => r.forEach((q, j) => { P.push(...q); U.push(...uv(q, i, j)); }));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const canvas = (w, h, srgb, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); draw(x, w, h); const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.redraw = () => { x.clearRect(0, 0, w, h); draw(x, w, h); t.needsUpdate = true; }; return t; };
const at = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => g.clone().applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz)));

const rubber = new T.MeshStandardMaterial({ color: '#0d0d0e', roughness: .82 }), plastic = new T.MeshStandardMaterial({ color: '#111214', roughness: .5 }), metal = new T.MeshStandardMaterial({ color: '#c4c8ce', roughness: .24, metalness: 1 });
export const lamp = new T.MeshPhysicalMaterial({ color: '#9aa6b0', roughness: .06, metalness: .55, clearcoat: 1, emissive: '#dfe9ff', emissiveIntensity: 0 });
export const tail = new T.MeshPhysicalMaterial({ color: '#7d0b10', roughness: .12, clearcoat: 1, emissive: '#ff1a1a', emissiveIntensity: .1 });
const BX = new T.BoxGeometry(1, 1, 1), SP = new T.SphereGeometry(1, 24, 16), CY = new T.CylinderGeometry(1, 1, 1, 40);
const lathe = p => new T.LatheGeometry(p.map(([r, y]) => new T.Vector2(r, y)), 44);
const tyre = lathe([[.64, -.1], [.8, -.118], [.94, -.112], [.992, -.08], [1, 0], [.992, .08], [.94, .112], [.8, .118], [.64, .1]].map(([r, y]) => [r, y * 3])), rim = lathe([[.66, .3], [.655, .33], [.62, .33], [.6, .22], [.58, -.2], [.05, -.16]]), hub = lathe([[.001, .27], [.1, .26], [.13, .2], [.13, .1]]);
function wheel(r, spokes) { // axis along z, outer face towards +z
  const sp = []; for (let i = 0; i < spokes; i++) { const a = i / spokes * Math.PI * 2, s = at(BX, 0, .36, .2, .12, 0, 0, spokes > 6 ? .085 : .16, .56, .07); sp.push(at(s, 0, 0, 0, 0, 0, a)); }
  const T1 = g => at(g, 0, 0, 0, Math.PI / 2, 0, 0, r), T2 = g => at(g, 0, 0, 0, 0, 0, 0, r);
  return { rub: T1(tyre), met: mergeGeometries([T1(rim), T1(hub), ...sp.map(T2)].map(g => g.toNonIndexed())), dark: at(CY, 0, 0, -.02 * r, Math.PI / 2, 0, 0, r * .58, .1 * r, r * .58) };
}

function build(c, hand, seed) {
  const k = KIND[c.ty], { L, W, b, n, r, g, w, s: sill } = k, H = L / 2, a = w + .055, G = new T.Group(), truck = c.ty == 'truck', bed = truck ? g[0] - .03 : -99;
  const deck = c.ty == 'sedan' || c.ty == 'coupe' ? .985 : 1;
  const half = x => { const t = Math.abs(x) / H; return W / 2 * (1 - (x > 0 ? .2 : .13) * t ** 5 - .012 * Math.sin(t * 3)); };
  const top = x => { let y = x > g[3] ? mixf(b, n, ((x - g[3]) / (H - g[3])) ** 1.7) : x < g[0] ? b * deck : b; return y - .17 * ss(H - .24, H, Math.abs(x)) ** 2; };
  const arch = x => { let y = -1; for (const e of k.x) { const d = x - e; if (Math.abs(d) < a) y = Math.max(y, w + Math.sqrt(a * a - d * d)); } return y; };
  // stations, denser at the ends and around the arches
  const X = new Set(); for (let i = 0; i <= 44; i++) X.add(+(-H + L * i / 44).toFixed(4));
  [0, .012, .035, .07, .12, .18].forEach(e => { X.add(+(H - e).toFixed(4)); X.add(+(e - H).toFixed(4)); });
  k.x.forEach(e => { for (let i = 0; i <= 22; i++) X.add(+(e - a * Math.cos(i / 22 * Math.PI)).toFixed(4)); X.add(+(e - a - .004).toFixed(4)); X.add(+(e + a + .004).toFixed(4)); });
  const st = [...X].sort((p, q) => p - q);
  const section = x => {
    const e = ss(H - .16, H, Math.abs(x)) ** 1.6, hw = half(x) * (1 - .07 * e), yt = top(x), y0 = Math.max(sill + .1 * e + .05 * ss(H - .5, H, Math.abs(x)), arch(x)), ys = Math.max(yt - .085, y0 + .01), o = [];
    const flare = y => { let f = 0; for (const q of k.x) f = Math.max(f, Math.exp(-((Math.hypot(x - q, y - w) - a) ** 2) / .006) * .028); return f; };
    for (let i = 0; i <= 11; i++) { const y = mixf(y0, ys, i / 11), t = cl((y - sill) / (yt - sill), 0, 1), z = hw * (.945 + .055 * Math.sin(Math.min(1, t * 1.25) * Math.PI * .62) - .03 * ss(.74, 1, t)) + .012 * Math.exp(-((t - .72) ** 2) / .002) + flare(y); o.push([x, y, z]); }
    const zs = o[11][2], cr = .085; for (let i = 1; i <= 5; i++) { const q = i / 5 * Math.PI / 2; o.push([x, ys + (yt - ys) * Math.sin(q), zs - cr * (1 - Math.cos(q))]); }
    const z1 = o[16][2], crown = x > g[3] ? .035 : .015; for (let i = 1; i <= 6; i++) { const t = i / 6, z = z1 * (1 - t); o.push([x, yt + crown * (1 - (z / z1) ** 2) + (x > g[3] ? .012 * Math.exp(-((Math.abs(z) - z1 * .62) ** 2) / .003) : 0), z]); }
    return o;
  };
  const full = o => [...o, ...o.slice(0, -1).reverse().map(([x, y, z]) => [x, y, -z])], rows = st.map(x => full(section(x)));
  // close nose and tail
  [0, rows.length - 1].forEach(e => { const q = rows[e], x = q[0][0] + (e ? .012 : -.012), cy = (q[0][1] + top(x)) / 2, cap = [.82, .4, 0].map((f, i) => q.map(([, y, z]) => [x + (e ? 1 : -1) * i * .004, cy + (y - cy) * f, z * f])); if (e) rows.push(...cap); else rows.unshift(...cap.reverse()); });
  const uvb = q => [q[0] / L + .5, Math.abs(q[2]) > half(q[0]) * .8 ? q[1] / 2.6 : .52 + (q[2] / W + .5) * .46], body = skin(rows, uvb);
  const seams = (x, w2, h2, ink, wide, fill) => {
    const px = v => (v / L + .5) * w2, py = v => h2 - v / 2.6 * h2, pz = v => h2 - (.52 + (v / W + .5) * .46) * h2; x.strokeStyle = ink; x.lineWidth = wide; x.lineJoin = 'round';
    const D = k.d, back = truck ? -.62 : c.ty == 'coupe' ? null : c.ty == 'van' ? -1.98 : D[0] - (c.ty == 'hatch' ? .74 : .86);
    const line = (...p) => { x.beginPath(); p.forEach(([u, v], i) => i ? x.lineTo(px(u), v) : x.moveTo(px(u), v)); x.stroke(); };
    [...D, ...(back == null ? [] : [back])].forEach(d => { const low = Math.max(sill + .1, d < 0 && Math.abs(d - k.x[0]) < a ? arch(d) + .03 : 0); line([d, py(b)], [d + (d > .5 ? .05 : 0), py(b * .6)], [d + (d > .5 ? -.02 : 0), py(low)]); });
    line([Math.min(...D, back ?? 9), py(sill + .09)], [Math.max(...D), py(sill + .09)]);
    const hood = W / 2 - .2; line([g[3] + .02, pz(-hood)], [H - .3, pz(-hood * .92)], [H - .24, pz(0)], [H - .3, pz(hood * .92)], [g[3] + .02, pz(hood)]); // hood
    if (c.ty == 'sedan' || c.ty == 'coupe') line([g[0] - .03, pz(-hood)], [-H + .12, pz(-hood)], [-H + .12, pz(hood)], [g[0] - .03, pz(hood)]);
    if (truck) line([-H + .1, py(b)], [-H + .1, py(sill + .3)]);
    if (fill) { D.slice(0, -1).concat(c.ty == 'van' || c.ty == 'coupe' || truck ? [] : [back]).forEach(d => { x.fillStyle = 'rgba(0,0,0,.4)'; x.fillRect(px(d) + 12, py(b - .13), w2 * .036, h2 * .016); }); }
  };
  const col = canvas(1024, 512, 1, (x, w2, h2) => { x.fillStyle = c.col; x.fillRect(0, 0, w2, h2); const gr = x.createLinearGradient(0, h2 * (1 - (sill + .3) / 2.6), 0, h2); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.45)'); x.fillStyle = gr; x.fillRect(0, h2 * .6, w2, h2 * .4); seams(x, w2, h2, 'rgba(0,0,0,.82)', 2.4, 1); });
  const bump = canvas(1024, 512, 0, (x, w2, h2) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w2, h2); seams(x, w2, h2, '#000', 4); });
  const paint = (map, bm) => new T.MeshPhysicalMaterial({ map, ...(bm ? { bumpMap: bm, bumpScale: 1.4 } : {}), roughness: .36, metalness: .38, clearcoat: 1, clearcoatRoughness: .025, side: T.DoubleSide });
  // cabin: roofline smoothed from four corners, dark glass painted between the pillars
  const line = x => x <= g[0] || x >= g[3] ? b : x < g[1] ? mixf(b, r, (x - g[0]) / (g[1] - g[0])) : x > g[2] ? mixf(r, b, (x - g[2]) / (g[3] - g[2])) : r;
  const rf = (truck ? .09 : .2), roof = x => { let y = 0; for (let i = -6; i <= 6; i++) y += line(x + i / 6 * rf); y /= 13; return y + .025 * Math.sin(cl((x - g[0]) / (g[3] - g[0]), 0, 1) * Math.PI); };
  const cab = [], NX = 46, x0 = g[0] - rf * .5, x1 = g[3] + rf * .5; for (let i = 0; i <= NX; i++) {
    const x = mixf(x0, x1, i / NX), h = Math.max(b - .02, roof(x)), k1 = cl((h - b) / (r - b), 0, 1), hb = half(x) - .065 - .05 * ss(g[2], g[3], x), o = [], tz = y => hb * (1 - .2 * cl((y - b) / (r - b), 0, 1) - .03 * cl((y - b) / (r - b), 0, 1) ** 3), ys = Math.max(b - .05, h - .1 * k1 - .01);
    for (let j = 0; j <= 8; j++) { const y = mixf(b - .05, ys, j / 8); o.push([x, y, tz(y)]); } const zs = tz(ys), cr = .11 * k1 + .015;
    for (let j = 1; j <= 4; j++) { const q = j / 4 * Math.PI / 2; o.push([x, ys + (h - ys) * Math.sin(q), zs - cr * (1 - Math.cos(q))]); } const z1 = o[12][2]; for (let j = 1; j <= 6; j++) { const z = z1 * (1 - j / 6); o.push([x, h + .03 * k1 * (1 - (z / z1) ** 2), z]); } cab.push(full(o));
  }
  const N = cab[0].length, cu = q => (q[0] - x0) / (x1 - x0), cabin = skin(cab, (q, i, j) => { const m = Math.min(j, N - 1 - j); return [cu(q), m <= 8 ? (q[1] - b + .05) / (r - b + .1) * .48 : .5 + (q[2] / W + .5) * .5]; });
  const glassy = (x, w2, h2, col1) => { x.fillStyle = col1; x.fillRect(0, 0, w2, h2); const px = v => (v - x0) / (x1 - x0) * w2, py = y => h2 - (y - b + .05) / (r - b + .1) * .48 * h2, pz = z => h2 - (.5 + (z / W + .5) * .5) * h2;
    // side glass follows the roofline with an even frame
    const lo = g[0] + (c.ty == 'suv' || c.ty == 'van' ? .22 : .34), hi = g[3] - .2; x.fillStyle = '#05070a'; x.beginPath(); x.moveTo(px(lo), py(b + .025)); for (let i = 0; i <= 30; i++) { const u = mixf(lo, hi, i / 30); x.lineTo(px(u), py(Math.max(b + .025, roof(u) - .1 * cl((roof(u) - b) / (r - b), 0, 1) - .055))); } x.lineTo(px(hi), py(b + .025)); x.fill();
    x.strokeStyle = '#15171a'; x.lineWidth = 5; x.stroke(); x.fillStyle = '#15171a'; k.d.slice(0, -1).concat(c.ty == 'sedan' || c.ty == 'suv' || c.ty == 'hatch' ? [g[0] + (c.ty == 'sedan' ? .62 : .6)] : c.ty == 'van' ? [-1.98] : []).forEach((d, i) => { x.fillRect(px(d) - w2 * .012, py(r), w2 * (i ? .012 : .03), h2 * .5); }); x.fillStyle = col1; x.fillRect(0, py(b + .02), w2, h2);
    // windscreen and rear glass
    x.fillStyle = '#05070a'; [[g[2] + .06, g[3] + .02, 1], [g[0], g[1] - .03, -1]].forEach(([u, v, f]) => { const t = f > 0 ? u : v, q = f > 0 ? v : u; x.beginPath(); x.moveTo(px(t), pz(-W * .315)); x.lineTo(px(q), pz(-W * .38)); x.lineTo(px(q), pz(W * .38)); x.lineTo(px(t), pz(W * .315)); x.fill(); });
  };
  const cmap = canvas(1024, 512, 1, (x, w2, h2) => glassy(x, w2, h2, c.col));
  const shell = new T.Mesh(body, paint(col, bump)), cabm = new T.Mesh(cabin, paint(cmap)); cabm.material.roughness = .2;
  // running gear and trim, merged by material
  const rub = [], met = [], drk = [], lmp = [], tl = [], wl = wheel(w, [5, 7, 10][seed % 3]);
  k.x.forEach(x => [-1, 1].forEach(s => { const z = s * (half(x) - .1), ry = s > 0 ? 0 : Math.PI; rub.push(at(wl.rub, x, w, z, 0, ry, 0)); met.push(at(wl.met, x, w, z, 0, ry, seed * .7 + x)); drk.push(at(wl.dark, x, w, z, 0, ry, 0)); drk.push(at(new T.CylinderGeometry(a, a, .5, 26, 1, true, -Math.PI / 2, Math.PI), x, w, s * (half(x) - .27), Math.PI / 2, 0, 0)); }));
  drk.push(at(BX, 0, sill + .15, 0, 0, 0, 0, L - .5, .24, W - .62)); drk.push(at(BX, H - .03, sill + .19, 0, 0, 0, 0, .09, .1, W * .5)); drk.push(at(BX, -H + .03, sill + .19, 0, 0, 0, 0, .09, .1, W * .56));
  const gy = n - .22; drk.push(at(BX, H - .005, gy, 0, 0, 0, -.06, .05, c.ty == 'coupe' ? .1 : .17, W * .4)); for (let i = 0; i < 3; i++) met.push(at(BX, H + .02, gy - .045 + i * .045, 0, 0, 0, 0, .012, .008, W * .38));
  [-1, 1].forEach(s => { const z = s * (W / 2 - .36); drk.push(at(SP, H - .085, gy + .035, z, 0, -s * .36, 0, .09, .07, .25)); lmp.push(at(SP, H - .058, gy + .038, z, 0, -s * .36, 0, .088, .056, .225)); const tz = s * (W / 2 - .33); tl.push(at(BX, -H + .045, b - (truck ? .3 : .2), tz, 0, s * .3, .08, .07, truck || c.ty == 'suv' || c.ty == 'van' ? .24 : .1, .3)); });
  const pl = at(BX, 0, 0, 0, 0, 0, 0, .012, .11, .31); met.push(at(pl, H + .025, sill + .22, 0)); met.push(at(pl, -H - .022, b - .42, 0));
  [-1, 1].forEach(s => { const z = s * (half(g[3]) + .045); drk.push(at(SP, g[3] - .24, b + .095, z - s * .015, 0, s * .15, 0, .06, .055, .095)); });
  if (truck) { drk.push(at(BX, (-H + g[0]) / 2 + .03, b + .012, 0, 0, 0, 0, H + g[0] - .2, .02, W - .36)); [-1, 1].forEach(s => drk.push(at(BX, (-H + g[0]) / 2 + .02, b + .035, s * (W / 2 - .14), 0, 0, 0, H + g[0] - .12, .05, .09))); }
  const M = (l, m) => { const o = new T.Mesh(mergeGeometries(l.map(q => { q = q.index ? q.toNonIndexed() : q; q.deleteAttribute('uv'); return q; })), m); return o; };
  const dm = plastic; dm.side = T.DoubleSide;
  // price, in window marker
  const pt = canvas(256, 110, 1, (x, tw, th) => { x.font = '104px ' + hand; x.textAlign = 'center'; x.fillStyle = '#fff'; x.save(); x.translate(tw / 2, 84); x.rotate(-.05); x.fillText('$' + c.p.toLocaleString('en-US'), 0, 0, tw - 12); x.restore(); });
  const tag = new T.Mesh(new T.PlaneGeometry(1.02, .44), new T.MeshBasicMaterial({ map: pt, transparent: true, depthWrite: false, color: '#e9eef2', polygonOffset: true, polygonOffsetFactor: -2 }));
  const up = new T.Vector3(g[2] - g[3], r - b, 0).normalize(), rt = new T.Vector3(0, 0, -1), no = rt.clone().cross(up); tag.matrixAutoUpdate = false; tag.matrix.makeBasis(rt, up, no).setPosition((g[2] + g[3]) / 2 + no.x * .055, (r + b) / 2 + no.y * .055, 0);
  G.add(shell, cabm, M(rub, rubber), M(met, metal), M(drk, dm), M(lmp, lamp), M(tl, tail)); G.children.forEach(o => { o.castShadow = o.receiveShadow = true; }); G.add(tag);
  G.userData = { tag, redraw: pt.redraw }; return G;
}
export const makeFleet = (CARS, hand) => CARS.map((c, i) => build(c, hand, i));
