// The cast. Characters are Microsoft Rocketbox avatars (MIT licence, see people/LICENSE.txt),
// packed into people/<name>.json plus textures; motion/ holds their motion-capture clips.
// makeCast(renderer, onReady) returns {get(name), update(dt), ...}
import * as T from 'three';

const bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; };
const json = u => fetch(u).then(r => { if (!r.ok) throw Error(u); return r.json(); });
const FEMALE = new Set('denise priya marisol barb jo simone anita lucille nadia rhonda angry buyer survey'.split(' '));

/* ---- faces: what each mood looks like, as blends of sculpted expressions ---- */
const MOOD = {
  h: { smile: .46, cheek: .4, squint: .3, browOut: .1 },
  n: { smile: .07, squint: .2, browIn: .08, cheek: .06 },
  a: { browDown: .5, press: .28, frown: .26, squint: .34, sneer: .08 },
  s: { browIn: .55, frown: .36, squint: .24, lookD: .16 }
};
// letters to mouth shapes, for talking
const SHAPE = { a: ['aa', .6], e: ['E', .5], i: ['E', .4], o: ['O', .6], u: ['U', .55], w: ['U', .5], y: ['E', .3], m: ['PP', .8], b: ['PP', .8], p: ['PP', .8], f: ['FF', .7], v: ['FF', .7], s: ['SS', .5], c: ['SS', .4], z: ['SS', .5], x: ['SS', .5], j: ['SS', .5], t: ['DD', .45], d: ['DD', .45], n: ['DD', .4], l: ['DD', .4], r: ['U', .3], g: ['DD', .3], k: ['DD', .3], h: ['aa', .25], q: ['U', .4] };

/* ---- motion ---- */
const clips = {};
function clip(sex, name) {
  const k = sex + '_' + name;
  return clips[k] || (clips[k] = json('motion/' + k + '.json').then(j => {
    const n = j.f + 1, times = new Float32Array(n), tr = []; for (let i = 0; i < n; i++) times[i] = i / 15;
    for (const b in j.t) if (b.startsWith('Bip01')) for (const p in j.t[b]) {
      const a = new Int16Array(bytes(j.t[b][p])), v = Float32Array.from(a, p == 'p' ? x => x / 100 : x => x / 32767), t = v.length == (p == 'p' ? 3 : 4) ? [0] : times;
      tr.push(p == 'p' ? new T.VectorKeyframeTrack(b + '.position', t, v) : new T.QuaternionKeyframeTrack(b + '.quaternion', t, v));
    }
    const c = new T.AnimationClip(k, j.d, tr); c.speed = j.sp; return c;
  }).catch(e => { delete clips[k]; throw e; }));
}

/* ---- skin: light bleeds a little red past the edge of a shadow, as it does through real skin ---- */
const gloss = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;\n#ifdef USE_ROUGHNESSMAP\nroughnessFactor *= 1.12 - .75 * texture2D( roughnessMap, vRoughnessMapUv ).g;\n#endif'); };
const cloth = m => { m.onBeforeCompile = gloss; m.customProgramCacheKey = () => 'cloth'; return m; };
function skin(m) {
  m.onBeforeCompile = s => {
    gloss(s); s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', T.ShaderChunk.lights_physical_pars_fragment.replace(
      /float dotNL = saturate\( dot\( geometryNormal, directLight\.direction \) \);\s*vec3 irradiance = dotNL \* directLight\.color;/,
      `float rawNL = dot( geometryNormal, directLight.direction );
	float dotNL = saturate( rawNL );
	vec3 irradiance = dotNL * directLight.color;
	vec3 wrapW = vec3( .34, .13, .08 );
	vec3 skinIrr = pow( saturate( ( rawNL + wrapW ) / ( 1. + wrapW ) ), vec3( 1.25 ) ) * directLight.color;`)
      .replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert', 'reflectedLight.directDiffuse += skinIrr * BRDF_Lambert'));
  };
  m.customProgramCacheKey = () => 'skin';
  return m;
}

export function makeCast(R, onReady) {
  const people = {}, loader = new T.TextureLoader(), aniso = Math.min(8, R.capabilities.getMaxAnisotropy());
  const map = (name, k, srgb) => new Promise(ok => loader.load(`people/${name}-${k}.webp`, t => { t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = aniso; ok(t); }, undefined, () => ok(null)));

  async function build(name) {
    const J = await json(`people/${name}.json`), g = new T.BufferGeometry(), n = J.n, F = (k, C) => new C(bytes(J[k]));
    const q = F('pos', Int16Array), P = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) P[i] = q[i] / 32767 * J.r + J.c[i % 3];
    g.setAttribute('position', new T.BufferAttribute(P, 3));
    g.setAttribute('normal', new T.BufferAttribute(Float32Array.from(F('nor', Int8Array), x => x / 127), 3));
    g.setAttribute('uv', new T.BufferAttribute(F('uv', Float32Array), 2));
    g.setAttribute('skinIndex', new T.BufferAttribute(F('si', Uint8Array), 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(F('sw', Uint8Array), 4, true));
    const dict = {}, morph = []; for (const k in J.morph) {
      const id = new Uint16Array(bytes(J.morph[k][0])), d = new Int16Array(bytes(J.morph[k][1])), a = new Float32Array(n * 3);
      for (let i = 0; i < id.length; i++) for (let e = 0; e < 3; e++) a[id[i] * 3 + e] = d[i * 3 + e] / 2000;
      dict[k] = morph.length; morph.push(new T.BufferAttribute(a, 3));
    }
    g.morphAttributes.position = morph; g.morphTargetsRelative = true;
    const idx = [], tri = J.tri.map(t => new Uint16Array(bytes(t))), used = [];
    tri.forEach((t, k) => { if (t.length && !(k == 3 && name == 'barb')) { /* her spectacles don't survive the packing */ g.addGroup(idx.length, t.length, used.length); used.push(k); for (const v of t) idx.push(v); } });
    g.setIndex(idx);
    const tx = {}; await Promise.all(J.maps.map(async k => { tx[k] = await map(name, k, /^(head|body|hair|gear)$/.test(k)); }));
    const mats = used.map(k => {
      if (k == 0) return cloth(new T.MeshPhysicalMaterial({ map: tx.body, roughnessMap: tx.bodys, normalMap: tx.bodyn, roughness: .82, specularIntensity: .55, sheen: .22, sheenRoughness: .7, sheenColor: new T.Color(.5, .5, .55) }));
      if (k == 1) return skin(new T.MeshPhysicalMaterial({ map: tx.head, roughnessMap: tx.heads, normalMap: tx.headn, roughness: .56, specularIntensity: .62, normalScale: new T.Vector2(.85, .85) }));
      if (k == 2) return new T.MeshStandardMaterial({ map: tx.hair, roughness: .9, envMapIntensity: .55, transparent: true, alphaTest: .06, side: T.DoubleSide, depthWrite: true, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -8 });
      return new T.MeshPhysicalMaterial({ map: tx.gear, roughness: .4, clearcoat: .5 });
    });
    // skeleton, rebuilt exactly as it was bound
    const nodes = J.bones.map(([nm, , x, y, z, a, b, c, w]) => { const o = new T.Bone(); o.name = nm; o.position.set(x, y, z); o.quaternion.set(a, b, c, w); return o; });
    const root = new T.Group(); J.bones.forEach(([, p], i) => (p < 0 ? root : nodes[p]).add(nodes[i]));
    const by = Object.fromEntries(nodes.map(b => [b.name, b])), inv = new Float32Array(bytes(J.inv));
    const mesh = new T.SkinnedMesh(g, mats); root.add(mesh);
    mesh.bind(new T.Skeleton(J.skin.map(k => by[k]), J.skin.map((_, i) => new T.Matrix4().fromArray(inv, i * 16))), new T.Matrix4().fromArray(J.bind));
    mesh.morphTargetDictionary = dict; mesh.morphTargetInfluences = morph.map(() => 0);
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    root.scale.setScalar(.01);
    const g3 = new T.Group(); g3.add(root); g3.updateMatrixWorld(true);
    const head = by.Bip01_Head, hq = head.getWorldQuaternion(new T.Quaternion()).invert();
    return { name, g: g3, mesh, by, head, neck: by.Bip01_Neck, fwd: new T.Vector3(0, 0, 1).applyQuaternion(hq), tall: head.getWorldPosition(new T.Vector3()).y + .2, hip: by.Bip01.position.y, tx,
      mix: new T.AnimationMixer(root), acts: {}, cur: null, face: {}, mood: 'n', eye: [0, 0, 0], blink: 2 + Math.random() * 3, say: '', sayT: 99, sex: FEMALE.has(name) ? 'f' : 'm', seen: 0 };
  }

  const cast = {
    people,
    load(name) { return people[name] ? people[name].wait : (people[name] = { wait: build(name).then(p => { people[name].p = p; onReady(p); return p; }).catch(e => { delete people[name]; console.warn('character', name, e.message); }) }).wait; },
    get(name) { return people[name] && people[name].p; },
    // forget people who have left, so phones don't fill up
    trim(keep) { const l = Object.keys(people).filter(k => people[k].p && !keep.includes(k)); if (l.length > 5) l.sort((a, b) => people[a].p.seen - people[b].p.seen).slice(0, l.length - 5).forEach(k => { const p = people[k].p; p.g.removeFromParent(); p.mesh.geometry.dispose(); p.mesh.material.forEach(m => m.dispose()); Object.values(p.tx).forEach(t => t && t.dispose()); p.mesh.skeleton.dispose(); delete people[k]; }); },
    async play(p, name, o = {}) { // cross-fade into a clip
      p.want = name; const sex = p.sex; let c; try { c = await clip(sex, name); } catch (e) { return; }
      if (p.want != name) return; let a = p.acts[name];
      if (!a) { // clips were captured on one body: scale the hips to this one
        const s = p.hip / 89.518, tr = c.tracks.map(t => t.name == 'Bip01.position' ? new T.VectorKeyframeTrack(t.name, t.times, t.values.map(v => v * s)) : t);
        a = p.acts[name] = p.mix.clipAction(new T.AnimationClip(c.name + p.name, c.duration, tr));
      }
      p.speed = c.speed * p.hip / 89.518; if (p.cur == a) { onReady(p); return; }
      a.reset(); a.setLoop(o.once ? T.LoopOnce : T.LoopRepeat); a.clampWhenFinished = true; a.time = o.once || o.at === 0 ? 0 : o.at ?? Math.random() * c.duration; a.timeScale = o.rate || 1; a.setEffectiveWeight(1); a.play();
      if (p.cur && !o.cut) p.cur.crossFadeTo(a, o.fade || .55, false); else if (p.cur) p.cur.stop();
      p.cur = a; onReady(p);
    },
    speak(p, text) { p.say = text.toLowerCase().replace(/[^a-z .,!?]/g, ''); p.sayT = 0; },
    talking: p => p.sayT * 15 < p.say.length,
    // one frame: body from the clip, then eyes, face and gaze on top
    update(p, dt, cam, still) {
      p.seen = performance.now(); p.mix.update(dt);
      const W = {}, add = (k, v) => { W[k] = (W[k] || 0) + v; }, m = MOOD[p.mood] || MOOD.n; for (const k in m) add(k, m[k]);
      p.sayT += dt; const at = p.sayT * 15, on = at < p.say.length && !still;
      if (on) { const ch = SHAPE[p.say[at | 0]], nx = SHAPE[p.say[(at | 0) + 1]], f = at % 1; if (ch) add(ch[0], ch[1] * (1 - f * .6)); if (nx) add(nx[0], nx[1] * f * .7); add('browOut', .1 + .14 * Math.sin(p.sayT * 2.3)); }
      // eyes: mostly on you, with small darts away, and lids that follow
      p.eye[2] -= dt; if (p.eye[2] < 0) { const away = Math.random() < .28; p.eye[0] = (Math.random() - .5) * (away ? 1.1 : .16); p.eye[1] = (Math.random() - .5) * (away ? .5 : .1); p.eye[2] = away ? .4 + Math.random() * .6 : .8 + Math.random() * 1.9; }
      // turn the head partly towards the viewer, whatever the clip is doing
      p.g.updateMatrixWorld(true); const hq = p.head.getWorldQuaternion(Q1), f = V1.copy(p.fwd).applyQuaternion(hq), to = V2.copy(cam).sub(p.head.getWorldPosition(V3)); to.y -= .08; to.normalize();
      const off = f.angleTo(to), turn = p.walking ? 0 : Math.min(1, .85 * Math.min(1, .75 / Math.max(off, .01)));
      Q2.setFromUnitVectors(f, to); Q3.identity().slerp(Q2, turn); p.gaze = p.gaze || new T.Quaternion(); if (still) p.gaze.copy(Q3); else p.gaze.slerp(Q3, 1 - Math.exp(-dt * 5));
      [[p.neck, .35], [p.head, .65]].forEach(([b, k]) => { const pq = b.parent.getWorldQuaternion(Q1), d = Q2.identity().slerp(p.gaze, k); b.quaternion.premultiply(Q3.copy(pq).invert().multiply(d).multiply(pq)); b.updateMatrixWorld(true); });
      const ex = still ? 0 : p.eye[0], ey = still ? 0 : p.eye[1]; add(ex > 0 ? 'lookL' : 'lookR', Math.abs(ex) * .7); add(ey > 0 ? 'lookU' : 'lookD', Math.abs(ey) * .6);
      const I = p.mesh.morphTargetInfluences, D = p.mesh.morphTargetDictionary;
      for (const k in D) { const want = Math.min(1, W[k] || 0), quick = /^(aa|E|O|U|PP|FF|SS|DD)$/.test(k) ? 22 : /^look/.test(k) ? 26 : 5; I[D[k]] = still ? want : I[D[k]] + (want - I[D[k]]) * (1 - Math.exp(-dt * quick)); }
      p.blink -= dt; if (p.blink < 0) p.blink = 1.8 + Math.random() * 3.6; const b = p.blink < .16 && !still ? Math.sin(p.blink / .16 * Math.PI) : 0; I[D.blink] = Math.max(b, I[D.blink] * .2);
    }
  };
  return cast;
}
const V1 = new T.Vector3(), V2 = new T.Vector3(), V3 = new T.Vector3(), Q1 = new T.Quaternion(), Q2 = new T.Quaternion(), Q3 = new T.Quaternion();
