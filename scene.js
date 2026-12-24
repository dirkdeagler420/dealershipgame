// The lot, its light and its camera. makeYard(box, CARS) returns {set, talk, party, thumbs, place, redraw, next}.
// Light: one sky model drives the background, the reflections and the ambient light (the finished lot is
// captured into an environment map for every time of day); the sun casts shadows that soften with distance;
// screen-space occlusion darkens contact points; bloom, depth of field and a film response finish the frame.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { makeCast } from './people.js';
import { makeFleet, KIND, lamp, tail } from './cars.js';

const PI = Math.PI, HAND = '"Nanum Pen Script",cursive', SANS = 'Archivo,"Helvetica Neue",Arial,sans-serif', BLUE = '#1f3fd6';
const V = (x, y, z) => new T.Vector3(x, y, z);

/* ---- time of day ----
   top, horizon, haze: sky colours; sun: colour, strength, direction; env: ambient strength; lamps: 0..1; cloud: cover, colour; exp: exposure */
const LOOK = {
  am: { top: '#5f8bb8', hor: '#cfdbe2', haze: '#f3d9b4', sun: '#ffd9a6', pow: 4.6, dir: [-7, 5.2, 6.5], env: .82, lamps: .12, cloud: .42, cc: '#fff2e2', exp: 1.02, fog: '#d5dcdf' },
  noon: { top: '#5585b6', hor: '#c9dae5', haze: '#e6eef0', sun: '#fff1dc', pow: 4.9, dir: [-5.5, 9, 6.5], env: .85, lamps: 0, cloud: .5, cc: '#ffffff', exp: .92, fog: '#cbdbe4' },
  late: { top: '#5a7c9f', hor: '#d3d3cf', haze: '#f7d3a4', sun: '#ffd8ab', pow: 4.8, dir: [-9, 4.3, 5], env: .78, lamps: .2, cloud: .46, cc: '#fff0dc', exp: 1.04, fog: '#d3cfc6' },
  dusk: { top: '#2a3a68', hor: '#b99a94', haze: '#f2a06c', sun: '#ffb380', pow: 2.7, dir: [-10, 2.9, 3.4], env: .8, lamps: .85, cloud: .56, cc: '#c79790', exp: 1.08, fog: '#7f7686' },
  night: { top: '#070b18', hor: '#1c2438', haze: '#3b3a4c', sun: '#d5e0ff', pow: 1.5, dir: [-7, 7, 4.5], env: .5, lamps: 1, cloud: .5, cc: '#1d2536', exp: .98, fog: '#171d2c' },
  rain: { top: '#6d7a86', hor: '#a9b3b9', haze: '#b4bcc0', sun: '#e4ebf0', pow: 1.05, dir: [-3, 10, 6], env: 1.12, lamps: .45, cloud: 1, cc: '#8b959d', exp: 1.08, fog: '#a3adb3' }
};

/* ---- soft shadows: search for what blocks the sun, then blur by how far away it is ---- */
function softShadows(taps) {
  const C = T.ShaderChunk; if (C.month) return; C.month = 1;
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('float getShadow(', `
	float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( .06711056, .00583715 ) ) ) ); }
	vec2 vogel( int i, int n, float a ) { float r = sqrt( ( float( i ) + .5 ) / float( n ) ), t = float( i ) * 2.399963 + a; return r * vec2( cos( t ), sin( t ) ); }
	float sunShadow( sampler2D m, vec2 size, vec3 c ) {
		float a = ign( gl_FragCoord.xy ) * 6.2832, sum = 0., cnt = 0.;
		for ( int i = 0; i < ${taps >> 1}; i ++ ) { vec2 o = vogel( i, ${taps >> 1}, a ) * .0042; float d = unpackRGBAToDepth( texture2D( m, c.xy + o ) ); if ( d < c.z - length( o ) * .55 ) { sum += d; cnt += 1.; } }
		if ( cnt < .5 ) return 1.;
		float r = clamp( ( c.z - sum / cnt ) * .075, 1.1 / size.x, .0062 ), s = 0.;
		for ( int i = 0; i < ${taps}; i ++ ) { vec2 o = vogel( i, ${taps}, a ) * r; s += step( c.z - length( o ) * .55, unpackRGBAToDepth( texture2D( m, c.xy + o ) ) ); }
		return s / ${taps}.;
	}
	float getShadow(`).replace('#if defined( SHADOWMAP_TYPE_PCF )', '#if 1\n\t\t\tshadow = sunShadow( shadowMap, shadowMapSize, shadowCoord.xyz );\n\t\t#elif defined( SHADOWMAP_TYPE_PCF )');
}

export function makeYard(box, CARS, onChange) {
  let R; try { R = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); } catch (e) { return null; }
  if (!R.capabilities.isWebGL2) return null;
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches, small = Math.min(screen.width, screen.height) < 700 || matchMedia('(pointer:coarse)').matches;
  let tier = small ? 1 : 2, dpr = Math.min(devicePixelRatio || 1, small ? 1.75 : 2);
  softShadows(small ? 12 : 22);
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.shadowMap.autoUpdate = true; R.toneMapping = T.AgXToneMapping; R.setPixelRatio(1); R.info.autoReset = false;
  R.domElement.setAttribute('aria-hidden', 'true'); box.append(R.domElement);
  const S = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, .25, 260); RectAreaLightUniformsLib.init();

  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new T.Matrix4().compose(V(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), V(sx, sy, sz));
  const BX = new T.BoxGeometry(1, 1, 1), CY = new T.CylinderGeometry(1, 1, 1, 20), PL = new T.PlaneGeometry(1, 1);
  const tex = (w, h, draw, srgb = 1) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); t.redraw = (...a) => { x.clearRect(0, 0, w, h); draw(x, w, h, ...a); t.needsUpdate = true; }; t.redraw(); return t; };
  const std = o => new T.MeshStandardMaterial(o), add = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; S.add(o); return o; };
  // merges many parts that share a material
  const batch = m => { const l = []; return { add(g, mx) { const q = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(mx); l.push(q); return this; }, done(par = S) { const o = new T.Mesh(mergeGeometries(l), m); o.castShadow = o.receiveShadow = true; par.add(o); return o; } }; };

  /* ---- sky ---- */
  const U = { uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uHaze: { value: new T.Color() }, uSun: { value: new T.Color() }, uCC: { value: new T.Color() }, uDir: { value: V(0, 1, 0) }, uCover: { value: .5 }, uT: { value: 0 }, uWet: { value: 0 }, uMir: { value: null }, uMM: { value: new T.Matrix4() }, uMirOn: { value: 0 } };
  const NOISE = `float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}`;
  const dome = new T.Mesh(new T.SphereGeometry(200, 40, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: U,
    vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 vP;uniform vec3 uTop,uHor,uHaze,uSun,uCC,uDir;uniform float uCover,uT;${NOISE}
    void main(){vec3 d=normalize(vP);float y=max(d.y,0.),c=max(dot(d,uDir),0.);
      vec3 k=mix(uHor,uTop,1.-pow(1.-y,3.2));k=mix(k,uHaze,exp(-y*9.)*(.35+.65*pow(c,2.)));
      k+=uSun*(pow(c,8.)*.16+pow(c,90.)*.5+pow(c,900.)*2.5)*(1.-uCover*.8);
      vec2 q=d.xz/(y+.13)*1.05;float n=fbm(q+uT*.004+fbm(q*1.9+3.)*.7),m=smoothstep(1.-uCover*.92,1.28-uCover*.62,n+.28);
      float lit=clamp(fbm(q-uDir.xz*.22+fbm(q*1.9+3.)*.7)-n+.55,0.,1.);
      vec3 cl=mix(uCC*.52+uTop*.12,uCC*1.12+uSun*.12*pow(c,3.),1.-lit);k=mix(k,cl,m*smoothstep(.01,.16,y)*.9);
      gl_FragColor=vec4(k,1.);}` }));
  dome.frustumCulled = false; dome.renderOrder = -1; S.add(dome); S.fog = new T.Fog(0xffffff, 30, 150);

  /* ---- ground: asphalt with aggregate, stains and, when wet, puddles that mirror the lot ---- */
  const grain = (n, a, b, base) => tex(512, 512, (x, w) => { seed = 11; x.fillStyle = base; x.fillRect(0, 0, w, w); for (let i = 0; i < n; i++) { const v = rnd() < .5 ? a : b; x.fillStyle = v; x.globalAlpha = .25 + rnd() * .5; const r = .5 + rnd() * 1.5; x.beginPath(); x.arc(rnd() * w, rnd() * w, r, 0, 7); x.fill(); } x.globalAlpha = 1; });
  const rep = (t, n) => { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(n, n); return t; };
  const aspC = rep(grain(15000, '#77787a', '#37383b', '#57585b'), 60), aspB = rep(tex(512, 512, (x, w) => { seed = 11; x.fillStyle = '#777'; x.fillRect(0, 0, w, w); for (let i = 0; i < 15000; i++) { x.fillStyle = rnd() < .5 ? '#c8c8c8' : '#333'; x.globalAlpha = .25 + rnd() * .5; const r = .5 + rnd() * 1.5; x.beginPath(); x.arc(rnd() * w, rnd() * w, r, 0, 7); x.fill(); } x.globalAlpha = 1; }, 0), 60);
  const tar = std({ map: aspC, bumpMap: aspB, bumpScale: 1.2, roughness: .93 });
  tar.onBeforeCompile = s => { Object.assign(s.uniforms, { uWet: U.uWet, uMir: U.uMir, uMM: U.uMM, uMirOn: U.uMirOn, uT: U.uT });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uMM;varying vec3 vW;varying vec4 vMir;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 w4=modelMatrix*vec4(transformed,1.);vW=w4.xyz;vMir=uMM*w4;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uWet,uMirOn,uT;uniform sampler2D uMir;varying vec3 vW;varying vec4 vMir;${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float big=fbm(vW.xz*.22+4.),mid=fbm(vW.xz*1.1);diffuseColor.rgb*=.72+.5*big;diffuseColor.rgb*=.9+.2*mid;
        float oil=smoothstep(.66,.78,fbm(vW.xz*.7+31.));diffuseColor.rgb*=1.-.35*oil;
        float pud=smoothstep(.5,.6,fbm(vW.xz*.42+9.))*uWet;float damp=uWet*(.65+.35*mid);diffuseColor.rgb*=1.-.55*damp;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(roughness,.42,damp),.03,pud);')
      .replace('#include <normal_fragment_maps>', '#ifndef MONTH\nvec3 flatN=normal;\n#endif\n#include <normal_fragment_maps>\nnormal=normalize(mix(normal,flatN,max(pud,damp*.4)));')
      .replace('#include <opaque_fragment>', `if(uMirOn>.5){vec2 q=vMir.xy/vMir.w;float rip=(vn(vW.xz*9.+uT*2.)-.5)*.006*uWet;vec2 j=(vec2(h21(gl_FragCoord.xy),h21(gl_FragCoord.yx+7.))-.5)*(1.-pud)*.05;
        vec3 m=vec3(0.);for(int i=0;i<4;i++)m+=min(texture2D(uMir,q+rip+j*(float(i)-1.5)+vec2(0.,(float(i)-1.5)*.004*(1.-pud))).rgb,vec3(4.));m*=.25;
        float f=.03+.97*pow(1.-saturate(dot(normalize(vViewPosition),flatN)),5.);outgoingLight+=m*f*mix(.55*damp,1.,pud)*1.6;}\n#include <opaque_fragment>`); };
  const ground = add(new T.PlaneGeometry(240, 240, 1, 1), tar, 0, 0, -30, -PI / 2); ground.castShadow = false;
  // worn paint for the bays, plus a kerb and lawn at the back
  const paintT = tex(128, 512, (x, w, h) => { seed = 21; x.fillStyle = '#e9e8e2'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { x.globalAlpha = rnd() * .8; x.beginPath(); x.arc(rnd() * w, rnd() * h, rnd() * 5, 0, 7); x.fill(); } x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; });
  const pb = batch(std({ map: paintT, transparent: true, roughness: .75, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }));
  for (let i = -5; i <= 5; i++) { pb.add(PL, M(i * 2.75, .004, -7.2, -PI / 2, 0, 0, .11, 5.2, 1)); pb.add(PL, M(i * 2.75, .004, -13.4, -PI / 2, 0, 0, .11, 5.2, 1)); } pb.add(PL, M(0, .004, -9.86, -PI / 2, 0, PI / 2, .11, 27.6, 1)); const lines = pb.done(); lines.castShadow = false;

  /* ---- the showroom: dark cladding, timber soffit, a glass front and people-free perfection inside ---- */
  const Z = -19.5, B = (b, x, y, z, w, h, d, ry = 0) => b.add(BX, M(x, y, z, 0, ry, 0, w, h, d));
  const clad = batch(std({ color: '#2b2e33', roughness: .55, metalness: .4 })), white = batch(std({ color: '#d9dad8', roughness: .7 })), conc = batch(std({ color: '#9a9a96', roughness: .9 })), steel = batch(std({ color: '#3a3d42', roughness: .4, metalness: .8 })), wood = batch(std({ color: '#8a5f3c', roughness: .6 })), dark = batch(std({ color: '#16181b', roughness: .6 }));
  B(clad, 0, 5.05, Z + .2, 22, 1.9, 1.6); for (let i = 0; i < 15; i++) B(clad, -10.27 + i * 1.467, 5.05, Z + 1.01, 1.43, 1.86, .05); B(clad, -10.9, 2.1, Z - 4.5, .3, 4.2, 9.6); B(clad, 10.9, 2.1, Z - 4.5, .3, 4.2, 9.6); B(clad, 0, 4.3, Z - 4.5, 22, .3, 10);
  B(white, 0, 2.1, Z - 9.2, 21.6, 4.2, .2); B(wood, 0, 4.08, Z + 1.6, 22, .1, 3.4); B(wood, -7.6, 1.6, Z - 9, 5, 3.2, .16); B(conc, 0, .06, Z - 3.6, 23, .13, 13.4); B(steel, 0, .16, Z + .02, 21.6, .1, .12);
  for (let i = 0; i <= 9; i++) B(steel, -10.8 + i * 2.4, 2.1, Z, .06, 4, .12); [-9.6, 9.6].forEach(x => B(steel, x, 2.05, Z + 3, .2, 4.1, .2));
  B(white, -4.4, .7, Z - 7.4, 3, 1.15, .9); B(dark, -4.4, 1.3, Z - 7.4, 3.1, .05, 1); [[4.2, 0], [6.2, .3], [8, -.2]].forEach(([x, r]) => { B(dark, x, .52, Z - 7.6, 1, .42, .9, r); B(dark, x, .95, Z - 8, 1, .7, .2, r); });
  // service wing and the rest of the strip mall
  B(white, 17, 2, Z - 3, 11.6, 4, 9); B(clad, 17, 4.05, Z - 3, 11.8, .4, 9.2); [13.6, 17, 20.4].forEach(x => { for (let i = 0; i < 6; i++) B(steel, x, .42 + i * .5, Z + 1.55, 2.7, .46, .06); });
  clad.done(); white.done(); conc.done(); steel.done(); wood.done(); dark.done();
  const strips = new T.MeshBasicMaterial({ color: '#ffffff', fog: false }), sb = batch(strips); for (let i = 0; i < 6; i++) sb.add(BX, M(-9 + i * 3.6, 4.1, Z - 4.4, 0, 0, 0, .16, .04, 7.4)); for (let i = 0; i < 9; i++) sb.add(CY, M(-9.6 + i * 2.4, 4.02, Z + 2.2, 0, 0, 0, .07, .03, .07)); const stripM = sb.done(); stripM.castShadow = false;
  const pane = new T.MeshPhysicalMaterial({ color: '#c3d3d6', roughness: .02, metalness: 0, transparent: true, opacity: .16, envMapIntensity: 2.2, specularIntensity: 1, depthWrite: false }); const pn = add(new T.PlaneGeometry(21.6, 3.9), pane, 0, 2.15, Z + .03); pn.castShadow = pn.receiveShadow = false;
  // distant blocks and tree line, faded by the haze
  const far = tex(256, 128, (x, w, h) => { x.fillStyle = '#8f8f8c'; x.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i * 7 + j * 5) % 9 < 2 ? '#d9cfae' : '#4d565e'; x.fillRect(i * 21 + 5, j * 31 + 8, 13, 17); } });
  const fb = batch(std({ map: far, roughness: .9 })); [[-34, 5, 18, 10, -52], [-60, 7, 20, 14, -66], [34, 4, 22, 8, -54], [62, 8, 18, 16, -70], [4, 5, 30, 10, -78], [-14, 3.5, 16, 7, -60]].forEach(([x, y, w, h, z]) => fb.add(BX, M(x, y, z, 0, 0, 0, w, h, 9))); fb.done();

  /* ---- trees: late October, leaf by leaf ---- */
  const leafT = tex(128, 128, (x, w) => { seed = 5; for (let i = 0; i < 17; i++) { x.save(); x.translate(20 + rnd() * 88, 20 + rnd() * 88); x.rotate(rnd() * 7); const v = 170 + rnd() * 85 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.ellipse(0, 0, 9 + rnd() * 5, 5 + rnd() * 3, 0, 0, 7); x.fill(); x.restore(); } });
  const leafM = std({ map: leafT, alphaTest: .45, side: T.DoubleSide, roughness: .75 }), bark = batch(std({ color: '#4a3d33', roughness: .95 })), spots = [[-14.5, -17, 1.5], [-18.5, -22, 1.9], [-23, -16, 1.6], [13.2, -13.5, 1.05], [25.5, -18, 1.8], [-31, -26, 2], [31, -26, 2.1], [-12.4, -30, 2.2], [9, -33, 2.3]];
  const per = small ? 260 : 520, leaves = new T.InstancedMesh(PL, leafM, spots.length * per), q = new T.Object3D(); let li = 0; const hue = ['#8a6a2c', '#a5702a', '#6c6f34', '#97492a', '#7b6b30', '#5f6b36', '#a98332', '#8c5a2b', '#6d6a34'];
  spots.forEach(([x, z, k], t) => { seed = 40 + t; bark.add(CY, M(x, 1.05 * k, z, 0, 0, .03, .07 * k, 2.1 * k, .07 * k)); const blobs = [0, 1, 2, 3, 4, 5, 6].map(i => { const a = i * 2.4, r = i ? .55 + rnd() * .3 : 0; return [Math.cos(a) * r * k, (2.5 + (i % 3) * .42 + rnd() * .3) * k, Math.sin(a) * r * k, (.55 + rnd() * .22) * k]; });
    blobs.forEach(b => { const d = V(b[0], b[1] - 1.8 * k, b[2]), l = d.length(); bark.add(CY, new T.Matrix4().compose(V(x + b[0] / 2, (b[1] + 1.8 * k) / 2, z + b[2] / 2), new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(.025 * k, l, .025 * k))); });
    for (let i = 0; i < per; i++) { const b = blobs[i % 7], u = rnd() * 2 - 1, a = rnd() * 6.283, r = b[3] * Math.cbrt(.25 + rnd() * .75), s = Math.sqrt(1 - u * u); q.position.set(x + b[0] + Math.cos(a) * s * r, b[1] + u * r * .85, z + b[2] + Math.sin(a) * s * r); q.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6); q.scale.setScalar((.3 + rnd() * .22) * Math.sqrt(k) * (small ? 1.35 : 1)); q.updateMatrix(); leaves.setMatrixAt(li, q.matrix); leaves.setColorAt(li++, new T.Color(hue[t]).multiplyScalar(.65 + rnd() * .7)); } });
  bark.done(); leaves.castShadow = leaves.receiveShadow = true; S.add(leaves);
  const fallen = new T.InstancedMesh(PL, new T.MeshStandardMaterial({ map: tex(32, 32, x => { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(16, 16, 14, 7, .6, 0, 7); x.fill(); }), alphaTest: .5, side: T.DoubleSide, roughness: .8 }), 150); seed = 77; for (let i = 0; i < 150; i++) { q.position.set((rnd() - .5) * 26, .022, 4 - rnd() * 21); q.rotation.set(-PI / 2 + (rnd() - .5) * .16, (rnd() - .5) * .16, rnd() * 6); q.scale.setScalar(.07 + rnd() * .07); q.updateMatrix(); fallen.setMatrixAt(i, q.matrix); fallen.setColorAt(i, new T.Color(hue[i % 9]).multiplyScalar(.8 + rnd() * .5)); } fallen.receiveShadow = true; S.add(fallen);

  /* ---- signs ---- */
  const wide = (x, w) => { try { x.letterSpacing = w; } catch (e) { } };
  const lit = (t, k = 1) => new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: k, roughness: .4 });
  const nameT = tex(2048, 160, (x, w, h) => { x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.textAlign = 'center'; x.font = '600 118px ' + SANS; wide(x, '6px'); x.fillText('Lou Fontaine Motors', w / 2, h / 2 + 6); }), nameM = lit(nameT); nameM.transparent = true; const nm = add(new T.PlaneGeometry(12.8, 1), nameM, 0, 5.1, Z + 1.06); nm.castShadow = false;
  const yesT = tex(512, 640, (x, w, h) => { x.fillStyle = '#f4f5f6'; x.fillRect(0, 0, w, h); x.fillStyle = BLUE; x.fillRect(0, h * .64, w, h); x.textAlign = 'left'; x.fillStyle = '#15171b'; x.font = '700 132px ' + SANS; x.fillText('We say', 40, 172); x.font = '800 226px ' + SANS; x.fillText('yes*', 34, 356); x.fillStyle = '#fff'; x.font = '500 38px ' + SANS; ['*subject to credit,', 'terms, fees, weather', 'and Lou'].forEach((l, i) => x.fillText(l, 42, h * .64 + 66 + i * 50)); }), yesM = lit(yesT, .2);
  const pyl = new T.Group(); { const b = batch(std({ color: '#2b2e33', roughness: .5, metalness: .5 })); b.add(BX, M(0, 4.1, 0, 0, 0, 0, 2.9, 3.6, .36)).add(BX, M(-1.05, 1.2, 0, 0, 0, 0, .16, 2.5, .16)).add(BX, M(1.05, 1.2, 0, 0, 0, 0, .16, 2.5, .16)); b.done(pyl); const f = new T.Mesh(new T.PlaneGeometry(2.7, 3.38), yesM); f.position.set(0, 4.1, .19); pyl.add(f); pyl.position.set(-9.4, 0, -10.6); pyl.rotation.y = .3; S.add(pyl); }
  const mqT = tex(1024, 600, (x, w, h, a = 'Month end', b = 'Ten cars or else') => { x.fillStyle = '#f7f8f8'; x.fillRect(0, 0, w, h); x.fillStyle = '#15171b'; x.textAlign = 'left'; const fit = (s, y, z, k, wt) => { x.font = `${wt} ${z}px ${SANS}`; const m = x.measureText(s).width, zz = Math.min(z, z * (w - 110) / m); x.font = `${wt} ${zz}px ${SANS}`; x.fillStyle = k; x.fillText(s, 52, y); }; fit(a, 300, 236, '#15171b', 750); x.fillStyle = '#c9ccd1'; x.fillRect(56, 372, w - 112, 4); fit(b, 510, 112, BLUE, 600); });
  const mqM = lit(mqT, .2), mq = new T.Group(); { const b = batch(std({ color: '#2b2e33', roughness: .5, metalness: .5 })); b.add(BX, M(0, 1.95, -.1, 0, 0, 0, 2.96, 1.8, .2)).add(BX, M(-1.1, .55, -.1, 0, 0, 0, .09, 1.1, .09)).add(BX, M(1.1, .55, -.1, 0, 0, 0, .09, 1.1, .09)).add(BX, M(-1.1, .03, -.1, 0, 0, 0, .3, .06, .7)).add(BX, M(1.1, .03, -.1, 0, 0, 0, .3, .06, .7)); b.done(mq); const f = new T.Mesh(new T.PlaneGeometry(2.82, 1.66), mqM); f.position.set(0, 1.95, .008); mq.add(f); S.add(mq); }
  // lamp posts
  const poles = batch(std({ color: '#5b5f65', roughness: .45, metalness: .7 })), heads = batch(new T.MeshBasicMaterial({ color: '#fff' })); [[-7.9, -3.2], [8.6, -3.9]].forEach(([x, z]) => { poles.add(CY, M(x, 3.4, z, 0, 0, 0, .065, 6.8, .065)); poles.add(BX, M(x + (x > 0 ? -.5 : .5), 6.75, z, 0, 0, 0, 1.2, .07, .22)); poles.add(CY, M(x, .3, z, 0, 0, 0, .22, .6, .22)); heads.add(BX, M(x + (x > 0 ? -.75 : .75), 6.7, z, 0, 0, 0, .6, .03, .18)); }); poles.done(); const headM = heads.done(); headM.castShadow = false;
  // pennants
  const flagM = std({ vertexColors: true, side: T.DoubleSide, roughness: .7 }), flags = []; [[-9.4, 5.9, -10.4, 0, 6.05, -9.6], [0, 6.05, -9.6, 8.6, 6.6, -3.9]].forEach(([x0, y0, z0, x1, y1, z1]) => { const l = [], g = new T.Group(); g.position.set(x0, y0, z0); let p0; const n = 24; for (let i = 0; i <= n; i++) { const t = i / n, p = V((x1 - x0) * t, (y1 - y0) * t - Math.sin(t * PI) * .7, (z1 - z0) * t), paint = (o, c) => { const k = new T.Color(c), a = new Float32Array(o.attributes.position.count * 3); for (let j = 0; j < a.length; j += 3) k.toArray(a, j); o.setAttribute('color', new T.BufferAttribute(a, 3)); l.push(o); }; if (p0) { const d = p.clone().sub(p0), L = d.length(); paint(CY.toNonIndexed().applyMatrix4(new T.Matrix4().compose(p0.clone().add(p).multiplyScalar(.5), new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(.006, L, .006))), '#d8d8d6'); } const s = new T.Shape(); s.moveTo(-.12, 0); s.lineTo(.12, 0); s.lineTo(0, -.34); paint(new T.ShapeGeometry(s).toNonIndexed().applyMatrix4(M(p.x, p.y, p.z, .12, 0, 0)), i % 2 ? '#e8e9ea' : BLUE); p0 = p; } const o = new T.Mesh(mergeGeometries(l), flagM); o.castShadow = true; g.add(o); S.add(g); flags.push(g); });

  /* ---- the tube man: thin nylon, lit from within by the sky ---- */
  const tube = new T.Group(), seg = []; { const ny = new T.MeshPhysicalMaterial({ color: '#2748dc', roughness: .5, sheen: .6, sheenRoughness: .4, sheenColor: new T.Color('#9fb2ff'), side: T.DoubleSide }), y2 = std({ color: '#f1f2f3', roughness: .6 }), bk = std({ color: '#121316', roughness: .6 }); let par = tube; tube.position.set(-4.3, 0, -2.4); tube.scale.setScalar(1.12);
    const m = (g, k, mx) => { const o = new T.Mesh(g, k); o.applyMatrix4(mx); o.castShadow = o.receiveShadow = true; return o; }; tube.add(m(new T.CylinderGeometry(.27, .33, .4, 28), bk, M(0, .2, 0)));
    const ring = (r, a) => new T.LatheGeometry([[r * .9, -.02], [r * 1.02, .06], [r * .97, .15], [r * 1.05, .25], [r * .98, .35], [r * .9, .47]].map(([u, v]) => new T.Vector2(u, v)), 30);
    for (let i = 0; i < 6; i++) { const g = new T.Group(); g.position.y = i ? .45 : .38; const r = .19 - i * .005; g.add(m(ring(r), ny, M()));
      if (i == 4) [-1, 1].forEach(s => { const a = M(s * .16, .32, 0, 0, 0, -s * .9); g.add(m(new T.CylinderGeometry(.05, .085, .85, 18, 1, true), ny, a.clone().multiply(M(0, .4, 0)))); for (let f = -2; f < 3; f++) g.add(m(PL, y2, a.clone().multiply(M(f * .022, .95, 0, 0, 0, -f * .22, .02, .28, 1)))); });
      if (i == 5) { g.add(m(new T.SphereGeometry(1, 26, 12, 0, PI * 2, 0, PI / 2), ny, M(0, .47, 0, 0, 0, 0, r * .9, .09, r * .9))); [-1, 1].forEach(s => { g.add(m(new T.CircleGeometry(.042, 22), y2, M(s * .072, .31, r * .95 + .006, 0, s * .35, 0))); g.add(m(new T.CircleGeometry(.019, 18), bk, M(s * .07, .305, r * .95 + .012, 0, s * .35, 0))); }); g.add(m(new T.TorusGeometry(.075, .011, 8, 22, PI), bk, M(0, .2, r * .97, 0, 0, PI))); for (let f = -3; f < 4; f++) g.add(m(PL, y2, M(f * .04, .66, 0, 0, f, -f * .2, .025, .32, 1))); }
      par.add(g); par = g; seg.push(g); } S.add(tube); }

  /* ---- stock and cast ---- */
  const fleet = makeFleet(CARS, HAND).map(m => { const g = new T.Group(); g.add(m); S.add(g); return g; });
  [[11, -6.6, -.9], [2, .4, -.6], [10, 7, -1]].forEach(([i, x, ry]) => { const g = fleet[i].children[0].clone(); g.children[g.children.length - 1].visible = false; g.position.set(x, .13, Z - 3.6); g.rotation.y = ry; S.add(g); });
  const cast = makeCast(R, () => { if (still) paint(); });

  /* ---- rain, paper confetti ---- */
  const rp = []; seed = 99; for (let i = 0; i < 1100; i++) { const x = (rnd() - .5) * 22, y = rnd() * 9, z = 5.6 - rnd() * 20; rp.push(x, y, z, x + .02, y + .26, z); } const rainM = new T.LineBasicMaterial({ color: '#dfe6ea', transparent: true, opacity: .26, depthWrite: false }), rain = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(rp, 3)), rainM), rain2 = rain.clone(); S.add(rain, rain2);
  const scraps = new T.InstancedMesh(PL, new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .6 }), 80); for (let i = 0; i < 80; i++) scraps.setColorAt(i, new T.Color(['#ffffff', BLUE, '#c9ccd1', '#9fb2ff'][i % 4])); scraps.visible = false; scraps.frustumCulled = false; S.add(scraps);

  /* ---- lights ---- */
  const sun = new T.DirectionalLight('#fff', 4); sun.castShadow = true; const sm = small ? 2048 : 4096; sun.shadow.mapSize.set(sm, sm); sun.shadow.bias = -.0003; sun.shadow.normalBias = .018; Object.assign(sun.shadow.camera, { near: 1, far: 60 }); S.add(sun, sun.target);
  const rim = new T.DirectionalLight('#fff', .5), shopL = new T.RectAreaLight('#ffe2b8', 0, 21, 3.6), signL = new T.RectAreaLight('#f3f6ff', 0, 2.8, 1.6), poleL = [new T.SpotLight('#e6eeff', 0, 26, .95, .8, 1.6), new T.SpotLight('#e6eeff', 0, 26, .95, .8, 1.6)], inside = new T.PointLight('#ffe9cc', 0, 16, 1.4), soft = new T.RectAreaLight('#fff', 0, 2.4, 2.4);
  shopL.position.set(0, 2.2, Z + .3); shopL.lookAt(0, 1.2, 4); signL.position.set(0, 1.95, .05); signL.lookAt(0, 1.95, 5); mq.add(signL); poleL.forEach((l, i) => { l.position.set(i ? 7.85 : -7.15, 6.6, i ? -3.9 : -3.2); l.target.position.set(i ? 2.6 : -2.2, 0, i ? 1 : 1.5); S.add(l, l.target); }); inside.position.set(0, 3.4, Z - 4); S.add(rim, rim.target, shopL, inside, soft);

  /* ---- reflections: photograph the finished lot into an environment map, once per kind of light ---- */
  const pm = new T.PMREMGenerator(R), envs = {};
  function bake(k) {
    if (envs[k]) return envs[k]; const hide = Object.values(cast.people).map(p => p.p && p.p.g).filter(Boolean).concat(tube, rain, rain2, scraps, mq, ...fleet), was = hide.map(o => o.visible), env = S.environment; hide.forEach(o => { o.visible = false; });
    S.environment = null; const amb = new T.HemisphereLight(LOOK[k].hor, '#4a4744', 1.6); S.add(amb); U.uMirOn.value = 0; S.position.set(0, -1.3, -1.5); S.updateMatrixWorld(true); const rt = pm.fromScene(S, 0, .1, 230); S.position.set(0, 0, 0); S.updateMatrixWorld(true); S.remove(amb); S.environment = env; hide.forEach((o, i) => { o.visible = was[i]; }); return envs[k] = rt.texture;
  }

  /* ---- finishing: occlusion, depth of field, bloom, film ---- */
  const hdr = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter }, main = new T.WebGLRenderTarget(4, 4, { ...hdr, samples: 4 }); main.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType);
  const aoA = new T.WebGLRenderTarget(4, 4, { depthBuffer: false }), aoB = aoA.clone(), comp = new T.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false }), mir = new T.WebGLRenderTarget(4, 4, { ...hdr });
  const quad = (fragmentShader, uniforms, o = {}) => new FullScreenQuad(new T.ShaderMaterial({ uniforms, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...o }));
  const DEP = 'uniform sampler2D tD;uniform vec2 px;uniform vec2 nf;uniform vec2 pr;float lz(vec2 u){float d=texture2D(tD,u).x;return nf.x*nf.y/(nf.y-d*(nf.y-nf.x));}vec3 vp(vec2 u){float z=lz(u);return vec3((u*2.-1.)*pr*z,-z);}';
  const cu = { tD: { value: main.depthTexture }, px: { value: new T.Vector2() }, nf: { value: new T.Vector2(cam.near, cam.far) }, pr: { value: new T.Vector2() } };
  const aoQ = quad(`varying vec2 vUv;${DEP}
    float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
    void main(){vec3 p=vp(vUv);if(-p.z>60.){gl_FragColor=vec4(1.);return;}
      vec3 a=vp(vUv+vec2(px.x,0.))-p,b=p-vp(vUv-vec2(px.x,0.)),c=vp(vUv+vec2(0.,px.y))-p,d=p-vp(vUv-vec2(0.,px.y));
      vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));float R=.42+min(-p.z*.02,.5),sr=min(R/(-p.z)/pr.y*.5,.22),g=ign(gl_FragCoord.xy),oc=0.;
      for(int i=0;i<DIRS;i++){float t=(float(i)+g)*3.14159*2./float(DIRS);vec2 dir=vec2(cos(t)*pr.y/pr.x,sin(t));float h=.08;
        for(int j=0;j<4;j++){float f=(float(j)+.35+fract(g*7.+float(i)*.37)*.6)/4.;vec3 v=vp(vUv+dir*sr*f*f*1.1)-p;float l=length(v);float s=dot(v,n)/max(l,1e-4);float w=1.-smoothstep(R*.45,R,l);if(s>h){oc+=(s-h)*w*.9;h=mix(h,s,w);}}}
      gl_FragColor=vec4(pow(clamp(1.-oc/float(DIRS)*1.25,0.,1.),1.35));}`, cu, { defines: { DIRS: small ? 5 : 8 } });
  const blQ = quad(`varying vec2 vUv;uniform sampler2D tA;uniform vec2 dir;${DEP}void main(){float z=lz(vUv),s=0.,w=0.;for(int i=-3;i<=3;i++){vec2 u=vUv+dir*float(i);float k=exp(-float(i*i)*.12)*exp(-abs(lz(u)-z)/(.02*z)*1.);s+=texture2D(tA,u).x*k;w+=k;}gl_FragColor=vec4(s/w);}`, { ...cu, tA: { value: null }, dir: { value: new T.Vector2() } });
  const coQ = quad(`varying vec2 vUv;uniform sampler2D tC,tA;uniform float aoK,dof,fz;${DEP}
    float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
    vec3 at(vec2 u){vec3 c=min(texture2D(tC,u).rgb,vec3(24.));float a=mix(1.,texture2D(tA,u).x,aoK);return c*mix(vec3(a*a*.35+a*.65)*vec3(1.02,1.,.98),vec3(a),.6);}
    float coc(float z){return clamp((z-fz)/z,0.,1.)*dof;}
    void main(){vec3 c=at(vUv);float z=lz(vUv),r=coc(z);if(dof>0.&&r>.0006){vec3 s=c;float w=1.,g=ign(gl_FragCoord.xy)*6.283;for(int i=0;i<TAPS;i++){float q=sqrt((float(i)+.5)/float(TAPS)),t=float(i)*2.39996+g;vec2 u=vUv+vec2(cos(t)*pr.y/pr.x,sin(t))*q*r;float k=coc(lz(u))>q*r*.7?1.:0.;vec3 m=min(at(u),vec3(3.5));k*=1.+min(dot(m,vec3(.3)),3.)*.35;s+=m*k;w+=k;}c=s/w;}gl_FragColor=vec4(c,1.);}`, { ...cu, tC: { value: main.texture }, tA: { value: aoA.texture }, aoK: { value: .95 }, dof: { value: 0 }, fz: { value: 5 } }, { defines: { TAPS: small ? 16 : 40 } });
  const fiQ = quad(`varying vec2 vUv;uniform sampler2D tC;uniform float t,asp,cool;
    #include <common>
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){vec2 d=(vUv-.5)*vec2(asp,1.);float v=1.-dot(d,d)*.2;gl_FragColor=vec4(texture2D(tC,vUv).rgb*v,1.);
      #include <tonemapping_fragment>
      vec3 c=gl_FragColor.rgb;float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.24);c=mix(c,c*c*(3.-2.*c),.34);c=mix(c*vec3(.965,.99,1.045),c*vec3(1.03,1.,.965),smoothstep(.1,.7,l));gl_FragColor.rgb=c;
      #include <colorspace_fragment>
      gl_FragColor.rgb+=(h(gl_FragCoord.xy+t)-.5)*.018;}`, { tC: { value: comp.texture }, t: { value: 0 }, asp: { value: 1 }, cool: { value: 0 } }, { toneMapped: true });
  const bloom = new UnrealBloomPass(new T.Vector2(256, 256), .3, .55, .95), mcam = cam.clone();

  /* ---- staging ---- */
  let D = null, now = 0, talkT = -9, partyT = -9, W = 1, H = 1, L = LOOK.am, cut = 0, aim = V(0, 1, 0), pos = V(0, 1, 9), sweep = 0;
  const TAN = Math.tan(13 * PI / 180), home = i => { const f = i % 2 == 0, s = i / 2 | 0; return [(s - 4) * 2.75, f ? -7.2 : -13.4, -PI / 2 + ((i * 7) % 5 - 2) * .02]; };
  function layout() {
    if (!D) return; const a = W / H, wide = (w, h) => Math.max(h, w / a) / 2 / TAN; cam.aspect = a;
    if (D.mode != 'deal') { const t = D.mode == 'title', tall = a < .95, d = t ? wide(tall ? 5 : 5.9, 3.9) : wide(a < 1.5 ? 4.5 : 5.6, 2.9); pos.set(0, t ? 1.3 : 1.5, 1.6 + d); aim.set(0, t ? 1.62 : a < 1.5 ? 1.42 : 1.22, 1.6); if (!t) D.people.forEach(p => { p.x0 = p.x0 ?? p.x; p.x = p.x0 * (a < 1.5 ? .84 : 1); }); tube.position.set(t ? -2.95 : a < 1.5 ? -2.75 : -3.5, 0, -2.4);
      if (t) { mq.position.set(.35, .5, -2.6); mq.rotation.y = -.06; mq.scale.setScalar(1.3); } else { mq.position.set(5.6, 0, -3); mq.rotation.y = -.42; mq.scale.setScalar(1.1); }
    } else {
      const d = Math.max(2.55, Math.min(3.4, 1.75 / a + 1.5)); pos.set(.12, 1.56, 5.1 + d); aim.set(.04, a < .8 ? 1.3 : 1.38, 5.1); tube.position.set(D.car == null ? 1.55 : 3.4, 0, -3.4); mq.position.set(5.9, 0, -4.2); mq.rotation.y = -.42; mq.scale.setScalar(1.1);
      const v = 2 * d * TAN * a; D.people.forEach(p => { p.x = -Math.min(.23 * v, .62); p.z = 5.1; });
      if (D.car != null) { const f = fleet[D.car], qv = 2 * (d + 7.2) * TAN * a; f.position.set(Math.min(qv * .16, 1.5), 0, -2); f.rotation.y = -.72; }
    }
    cam.position.copy(pos); cam.lookAt(aim); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); cu.pr.value.set(TAN * a, TAN); coQ.material.uniforms.fz.value = D.mode == 'deal' ? pos.z - 5.1 + .55 : pos.z + 4.5;
    // aim the shadow map at what is on screen, so its detail lands on the people
    const c = sun.shadow.camera, w = D.mode == 'deal' ? 11 : 13; Object.assign(c, { left: -w, right: w, top: 9, bottom: -9 }); c.updateProjectionMatrix();
  }
  const TALK = { h: ['gestic_talk_relaxed_01', 'gestic_talk_excited_01'], n: ['gestic_talk_neutral_01', 'gestic_talk_neutral_02'], a: ['gestic_talk_angry_01'], s: ['gestic_talk_sad_01'] }, HEAR = { h: 'gestic_listen_neutral_01', n: 'gestic_listen_neutral_01', a: 'gestic_listen_angry_01', s: 'gestic_listen_sad_01' }, IDLE = ['idle_neutral_01', 'idle_waiting_01', 'idle_neutral_03', 'idle_look_around_01', 'idle_nervous_01'], TENSE = new Set(['kev', 'priya', 'tyler', 'survey']);
  const pick = (l, n) => l[n % l.length], num = s => [...s].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7) >>> 0;
  const rest = (p, d) => d.mode == 'deal' ? (d.cheer ? 'cheer_01' : TENSE.has(p.name) && p.mood == 'n' ? 'gestic_listen_nervous_01' : HEAR[p.mood]) : d.mode == 'title' ? { you: 'idle_waiting_01', lou: 'idle_angry_01', dale: 'idle_neutral_01' }[p.name] : p.mood == 'a' ? 'idle_angry_01' : pick(IDLE, num(p.name));
  const speak = (p, d) => TENSE.has(p.name) && p.mood == 'n' ? 'gestic_talk_nervous_01' : pick(TALK[p.mood], num(d.line || ''));
  function set(d) {
    const old = D; D = d; L = LOOK[d.sky];
    if (!old || old.sky != d.sky) {
      const k = (u, c) => U[u].value.set(c); k('uTop', L.top); k('uHor', L.hor); k('uHaze', L.haze); k('uSun', L.sun); k('uCC', L.cc); U.uCover.value = L.cloud; U.uDir.value.set(...L.dir).normalize(); if (d.sky == 'night') U.uSun.value.multiplyScalar(.12); if (d.sky == 'rain') U.uSun.value.multiplyScalar(.3);
      S.fog.color.set(L.fog); S.fog.near = d.sky == 'rain' ? 16 : 34; S.fog.far = d.sky == 'rain' ? 95 : 170; const l = L.lamps, wet = d.sky == 'rain' ? 1 : 0; U.uWet.value = wet;
      sun.color.set(L.sun); sun.intensity = L.pow; sun.position.set(...L.dir).normalize().multiplyScalar(26).add(V(0, 0, -2)); sun.target.position.set(0, 0, -2); rim.color.set(L.haze); rim.intensity = .5 + L.pow * .16; rim.position.set(6, 5, -6);
      shopL.intensity = .15 + l * 3.4; inside.intensity = 14 + l * 12; poleL.forEach(p => { p.intensity = l > .4 ? l * 210 : 0; }); signL.intensity = l * 2.4; strips.color.set('#fff3e0').multiplyScalar(2.2 + l * 2.6); headM.material.color.set('#eaf1ff').multiplyScalar(l > .4 ? 9 : .7); nameM.emissiveIntensity = .55 + l * 1.5; yesM.emissiveIntensity = mqM.emissiveIntensity = .12 + l * .75; lamp.emissiveIntensity = l * .5; tail.emissiveIntensity = .08 + l * .5; soft.color.set(L.haze).lerp(new T.Color('#fff'), .5);
      rain.visible = rain2.visible = !!wet; S.environment = bake(d.sky); S.environmentIntensity = L.env; R.toneMappingExposure = L.exp; bloom.strength = .1 + l * .13; bloom.threshold = 1.05;
    }
    soft.intensity = d.mode == 'deal' ? .7 + L.lamps * 1.3 : 0; soft.position.set(1.5, 2.2, 8.2); soft.lookAt(-.4, 1.4, 5.1);
    if (!old || old.sign + '' != d.sign + '') mqT.redraw(...d.sign);
    fleet.forEach((f, i) => { f.visible = !d.gone.includes(i) || i === d.car; const [x, z, r] = home(i); f.position.set(x, 0, z); f.rotation.y = r; f.children[0].userData.tag.visible = true; });
    layout();
    const keep = d.people.map(p => p.who); Object.keys(cast.people).forEach(k => { const p = cast.get(k); if (p && !keep.includes(k)) p.g.visible = false; });
    d.people.forEach(q => { const fresh = !old || old.mode != d.mode || !old.people.some(o => o.who == q.who), came = d.mode == 'lot' && old && (old.mode != 'lot' ? q.fresh : fresh);
      cast.load(q.who).then(p => { if (!p || D != d && !D.people.some(o => o.who == q.who)) return; const e = D.people.find(o => o.who == q.who) || q; if (!p.g.parent) S.add(p.g); p.mood = e.m; let first = !p.g.visible || fresh; p.g.visible = true; if (d.mode != 'lot' && p.walking) { p.walking = 0; p.turn = null; first = true; }
        if (came && !still && !p.walking) { p.walking = { from: e.x + (e.x > .5 ? 3.6 : e.x < -.5 ? -3.6 : 4.4) }; p.g.position.x = p.walking.from; cast.play(p, 'walk_neutral_01', { cut: 1 }); }
        else if (!p.walking) { const w = rest(p, D); if (first || p.want != w && !cast.talking(p)) cast.play(p, w, { cut: first || still, at: still ? 1.5 : undefined }); }
        if (d.mode == 'deal' && d.line && d.line != p.line && !still) { p.line = d.line; cast.speak(p, d.line); if (!d.cheer) cast.play(p, speak(p, d), { cut: first, at: 0, fade: .35 }); p.back = 1; }
        if (still) paint(); if (onChange) onChange(); }); });
    cast.trim(keep);
  }
  const v3 = V();
  function place() { // keep the clickable name tags on the people in the scene
    if (!D || D.mode != 'lot') return; D.people.forEach(q => { const e = q.tag && document.getElementById(q.tag); if (!e) return; const c = cast.get(q.who), tall = c ? c.tall : 1.78, s = y => { v3.set(q.x, y, q.z).project(cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H]; }, [x, y1] = s(tall + .06), [, y0] = s(0); e.style.cssText = `left:${x.toFixed(1)}px;top:${y1.toFixed(1)}px;height:${(y0 - y1).toFixed(1)}px;width:${((y0 - y1) * .4).toFixed(1)}px`; });
  }
  function resize() {
    const r = box.getBoundingClientRect(); if (!r.width || !r.height) return; W = r.width; H = r.height; const w = Math.round(W * dpr), h = Math.round(H * dpr), hw = w >> 1, hh = h >> 1; R.setSize(w, h, false);
    [main, comp].forEach(t => t.setSize(w, h)); [aoA, aoB].forEach(t => t.setSize(hw, hh)); mir.setSize(w >> 1, h >> 1); bloom.setSize(hw, hh); cu.px.value.set(1 / hw, 1 / hh); fiQ.material.uniforms.asp.value = W / H; layout(); place(); if (still) paint();
  }
  function mirror() { // the wet ground: draw the lot upside down, as seen from below the tarmac
    U.uMirOn.value = 0; if (!U.uWet.value) return; mcam.copy(cam); mcam.position.set(cam.position.x, -cam.position.y, cam.position.z); mcam.up.set(0, -1, 0); mcam.lookAt(aim.x, -aim.y, aim.z); mcam.updateMatrixWorld(); mcam.projectionMatrix.copy(cam.projectionMatrix);
    U.uMM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(mcam.projectionMatrix).multiply(mcam.matrixWorldInverse);
    ground.visible = lines.visible = false; const s = R.shadowMap.autoUpdate; R.setRenderTarget(mir); R.clear(); R.render(S, mcam); R.shadowMap.autoUpdate = false; ground.visible = lines.visible = true; U.uMir.value = mir.texture; U.uMirOn.value = 1; mirror.s = s;
  }
  let busy = 0, fr = 0, pt0; const paint = () => { clearTimeout(pt0); pt0 = setTimeout(() => { draw(0); box.dataset.ready = D && D.people.every(q => cast.get(q.who) && cast.get(q.who).cur) ? D.mode + D.sky : ''; }, 60); };
  function draw(dt) {
    if (!D || W < 2 || busy) return; busy = 1; const w = still ? 0 : now; U.uT.value = w;
    seg.forEach((g, i) => { g.rotation.z = Math.sin(w * 2.1 - i * .75 + .8) * .14 * (i ? 1 : .35); g.rotation.x = Math.cos(w * 1.6 - i * .6) * .08; }); flags.forEach((g, i) => { g.rotation.x = Math.sin(w * 1.5 + i) * .04; });
    if (rain.visible) { const y = -(w * 10 % 9); rain.position.y = y; rain2.position.y = y + 9; }
    // a hand-held camera: tiny drift, never at rest
    if (!still) { cam.position.set(pos.x + Math.sin(w * .31) * .025, pos.y + Math.sin(w * .43 + 1) * .012, pos.z + Math.sin(w * .19) * .03); cam.lookAt(aim.x + Math.sin(w * .27 + 2) * .012, aim.y + Math.sin(w * .37) * .008, aim.z); } cam.updateMatrixWorld();
    D.people.forEach(q => { const p = cast.get(q.who); if (!p || !p.g.visible) return; p.mood = q.m; let face = Math.atan2(cam.position.x - q.x, cam.position.z - q.z) * .7 + (D.mode == 'deal' ? .1 : 0);
      if (p.walking) { const d = q.x - p.g.position.x, s = Math.sign(d); if (Math.abs(d) < .12) { p.walking = 0; cast.play(p, rest(p, D), { fade: .45 }); } else { p.g.position.x += s * Math.min(Math.abs(d), (p.speed || 1.1) * dt); face = s * 1.45; } p.turn = p.turn ?? face; } else p.g.position.x = q.x;
      p.g.position.z = q.z; p.turn = p.turn == null || still ? face : p.turn + (face - p.turn) * (1 - Math.exp(-dt * 5)); p.g.rotation.y = p.turn;
      if (p.back && !cast.talking(p)) { p.back = 0; if (!D.cheer) cast.play(p, rest(p, D), { fade: .8 }); }
      cast.update(p, dt, cam.position, still); });
    const pt = now - partyT; scraps.visible = pt < 3.6 && !still; if (scraps.visible) { for (let i = 0; i < 80; i++) { const k = (i * 97 % 80) / 80; q.position.set(((i * 37 % 80) / 80 - .5) * 2.6 + Math.sin(w * 2 + i) * .1, 2.5 + k * 1.3 - pt * (.7 + k * .4), 4.2 + (i % 9) * .16); q.rotation.set(w * 3 + i, w * 2 + i * 2, i); q.scale.set(.045, .028, 1); q.updateMatrix(); scraps.setMatrixAt(i, q.matrix); } scraps.instanceMatrix.needsUpdate = true; }
    R.shadowMap.autoUpdate = still || !small || (fr++ & 1) == 0; if (tier > 0) mirror(); else U.uMirOn.value = 0;
    R.setRenderTarget(main); R.clear(); R.render(S, cam);
    const uc = coQ.material.uniforms, go = (q2, t) => { R.setRenderTarget(t); q2.render(R); };
    uc.aoK.value = tier > 0 ? .95 : 0; if (tier > 0) { go(aoQ, aoA); const b = blQ.material.uniforms; b.tA.value = aoA.texture; b.dir.value.set(cu.px.value.x, 0); go(blQ, aoB); b.tA.value = aoB.texture; b.dir.value.set(0, cu.px.value.y); go(blQ, aoA); }
    uc.dof.value = tier > 1 || still ? (D.mode == 'deal' ? .0105 : .0035) : tier > 0 && D.mode == 'deal' ? .007 : 0; go(coQ, comp); if (tier > 0) { bloom.renderToScreen = false; bloom.render(R, null, comp, 0, false); }
    fiQ.material.uniforms.t.value = w % 7; go(fiQ, null); R.info.reset(); busy = 0;
  }
  let last = 0, slow = 0, n = 0;
  function loop(ms) {
    requestAnimationFrame(loop); if (document.hidden) { last = ms; return; } const raw = (ms - last) / 1000, dt = Math.min(.08, raw); last = ms; now += dt; draw(dt);
    // step quality down on machines that struggle: resolution first, then the finishing passes
    if (raw < .5) { slow += raw; if (++n == 45) { if (slow / n > .034 && !busyLoading()) { if (dpr > 1.2) { dpr = Math.max(1, dpr * .75); resize(); } else if (tier > 0) { tier--; } else if (dpr > .65) { dpr *= .8; resize(); } } n = slow = 0; } }
  }
  const busyLoading = () => Object.values(cast.people).some(p => !p.p);
  new ResizeObserver(resize).observe(box);
  const fonts = () => { fleet.forEach(f => f.children[0].userData.redraw()); [nameT, yesT].forEach(t => t.redraw()); if (D) mqT.redraw(...D.sign); shots = null; if (still) paint(); if (onChange) onChange(); };
  if (document.fonts) Promise.all([document.fonts.load('80px "Nanum Pen Script"', '$0'), document.fonts.load('700 80px Archivo'), document.fonts.load('600 80px Archivo')]).then(fonts).catch(() => { });
  if (!still) requestAnimationFrame(t => { last = t; loop(t); });

  /* ---- studio pictures of each car for the picker, taken once with the same models ---- */
  let shots = null;
  function thumbs() {
    if (shots) return shots; const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(400, 210, false); r.toneMapping = T.AgXToneMapping; r.toneMappingExposure = 1.35;
    const s = new T.Scene(), c = new T.PerspectiveCamera(13, 400 / 210, .1, 60), k = new T.DirectionalLight('#fff', 2.2), room = new T.Scene(), pan = (x, y, z, w, h, d, v) => { const o = new T.Mesh(BX, new T.MeshBasicMaterial({ color: new T.Color(v, v, v) })); o.position.set(x, y, z); o.scale.set(w, h, d); room.add(o); };
    room.background = new T.Color(.32, .33, .35); pan(0, 9, 0, 9, .2, 5, 6); pan(-9, 3, 4, .2, 5, 9, 2.4); pan(9, 3, 2, .2, 4, 8, 1.4); pan(0, -3, 0, 40, .1, 40, .5); s.environment = new T.PMREMGenerator(r).fromScene(room, .015).texture; k.position.set(-3, 7, 6); s.add(k); c.position.set(0, 2.7, 13.4); c.lookAt(0, .74, 0);
    const sh = new T.Mesh(PL, new T.MeshBasicMaterial({ transparent: true, map: tex(128, 128, (x, w) => { const g = x.createRadialGradient(64, 64, 8, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(.6, 'rgba(0,0,0,.4)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); }) })); sh.rotation.order = 'YXZ'; s.add(sh);
    shots = fleet.map((f, i) => { const m = f.children[0], K = KIND[CARS[i].ty], t = m.userData.tag; s.add(m); m.rotation.y = -.66; t.visible = false; sh.rotation.set(-PI / 2, -.66, 0); sh.scale.set(K.L * 1.12, K.W * 1.5, 1); sh.position.y = .005; r.render(s, c); const u = r.domElement.toDataURL('image/webp', .88); m.rotation.y = 0; t.visible = true; f.add(m); return u; });
    r.dispose(); r.forceContextLoss(); return shots;
  }
  return { set, place, thumbs, next(l) { l.forEach(k => cast.load(k)); }, party() { partyT = now; }, redraw() { if (still) paint(); }, get tier() { return tier; } };
}
