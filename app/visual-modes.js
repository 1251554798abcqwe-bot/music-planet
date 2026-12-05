// Extra centre-pieces for the 3D scene: 星系 (galaxy) and 极光 (aurora).
//
// Both follow the same rule as the orb: only the kick and the bass MOVE things
// (one swell per kick); mids, highs, snares and hats only change LIGHT. Both
// take their two colours from the album cover, and both fade in and out through
// a 0..1 `presence`, so switching modes is a blend, never a cut.
//
// Each factory returns { object, update(m), setPresence(p) } where m is
//   { dt, time, kick, bass, mid, high, bassPulse, light, speed, colorA, colorB, pxScale }.

/** Deterministic random so the layout is the same on every launch. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 0..1 ease used for presence (no overshoot). */
export function easePresence(p) {
  const x = Math.min(1, Math.max(0, p));
  return x * x * (3 - 2 * x);
}

/**
 * Spiral-galaxy layout: returns Float32Arrays { radius, theta, rnd } for n stars.
 * 70% sit on `arms` spiral arms (tighter near the core), 30% form a faint disc.
 */
export function galaxyLayout(n, { arms = 3, maxR = 1.9, twist = 2.7, seed = 7 } = {}) {
  const rand = mulberry32(seed);
  const gauss = () => (rand() + rand() + rand() + rand() - 2) / 2;   // ~N(0, 0.29)
  const radius = new Float32Array(n), theta = new Float32Array(n), rnd = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = 0.05 + (maxR - 0.05) * Math.pow(rand(), 1.12);
    radius[i] = r;
    if (rand() < 0.7) {
      const arm = Math.floor(rand() * arms);
      const spread = 0.16 + 0.34 * (1 - r / maxR);
      theta[i] = arm * (Math.PI * 2 / arms) + r * twist + gauss() * spread * 2;
    } else {
      theta[i] = rand() * Math.PI * 2;
    }
    rnd[i * 3] = gauss() * 2;              // height above/below the disc
    rnd[i * 3 + 1] = 0.55 + rand() * rand() * 2.2;   // size: mostly small, a few bright
    rnd[i * 3 + 2] = rand() * Math.PI * 2;  // twinkle phase
  }
  return { radius, theta, rnd };
}

const GALAXY_VERT = `
  attribute float aRadius;
  attribute float aTheta;
  attribute vec3 aRnd;
  uniform float uPhase, uTime, uKick, uBass, uMid, uHigh, uLight, uPresence, uPx;
  varying float vBright;
  varying float vMix;
  varying float vHue;
  varying float vPop;
  void main() {
    float r = aRadius;
    // Colour: each spiral arm leans to its own neighbouring hue, drifting gently with radius.
    float armAngle = aTheta - r * 2.7;
    vHue = sin(armAngle) * 0.95 + sin(r * 2.1 + armAngle * 2.0) * 0.25;
    vPop = fract(aRnd.z * 7.31);
    // Differential rotation: the core turns faster than the rim.
    float ang = aTheta + uPhase / (0.35 + r * 0.9);
    // One swell per kick, strongest near the core, easing out toward the rim.
    float swell = 1.0 + uKick * (1.05 - 0.38 * r / 1.9);
    float rr = r * swell * mix(0.04, 1.0, uPresence);
    float thick = (0.07 + 0.20 * exp(-r * 2.2)) * (1.0 + uKick * 1.4);
    vec3 p = vec3(cos(ang) * rr, aRnd.x * thick * uPresence, sin(ang) * rr);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // Light: bass lights the core, mids the arms, highs the rim.
    float t = clamp(r / 1.9, 0.0, 1.0);
    float level = uBass * (1.0 - smoothstep(0.0, 0.45, t))
                + uMid * (smoothstep(0.15, 0.5, t) * (1.0 - smoothstep(0.55, 0.9, t)))
                + uHigh * smoothstep(0.55, 1.0, t);
    float twinkle = 0.86 + 0.14 * sin(uTime * (0.9 + aRnd.y * 0.5) + aRnd.z);
    // Stars overlap heavily near the core, so each one is dimmer there.
    float thin = mix(0.34, 1.0, smoothstep(0.0, 0.7, r));
    vBright = (0.85 + level * 0.75 + uKick * 0.9 * exp(-r * 1.1) + uLight * 0.2) * twinkle * thin;
    vMix = smoothstep(0.08, 1.5, r);
    gl_PointSize = clamp(aRnd.y * (1.0 + level * 0.35) * uPx / max(-mv.z, 0.6), 1.0, 28.0);
  }
`;
const GALAXY_FRAG = `
  uniform vec3 uColorA, uColorB, uColorC;
  uniform float uPresence;
  varying float vBright;
  varying float vMix;
  varying float vHue;
  varying float vPop;
  // Rotate a colour's hue by a radians (around the grey axis), then lift its saturation a little.
  vec3 hueRot(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a), sa = sin(a); return c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca); }
  vec3 vivid(vec3 c, float s) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return max(mix(vec3(l), c, s), 0.0); }
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = pow(1.0 - d * 2.0, 1.6);
    // Warm-white heart → main colour through the arms → second colour at the rim.
    vec3 core = mix(uColorA, vec3(1.0, 0.96, 0.9), 0.5);
    // Then: main colour → the cover's second colour mid-way → the surrounding colour at the rim,
    // each arm turned toward its own neighbouring hue.
    float arm = smoothstep(0.05, 0.4, vMix);            // the heart stays warm white
    vec3 a = vivid(hueRot(uColorA, vHue * arm), 1.25);
    vec3 c = vivid(hueRot(uColorC, vHue * 0.7), 1.3);
    vec3 b = vivid(hueRot(uColorB, -vHue * 0.8), 1.2);
    vec3 col = mix(core, a, smoothstep(0.0, 0.3, vMix));
    col = mix(col, c, smoothstep(0.25, 0.6, vMix) * 0.75);
    col = mix(col, b, smoothstep(0.6, 1.0, vMix));
    // A quarter of the stars keep a colour of their own, like real ones: blue-white, gold, rose.
    vec3 own = vPop < 0.10 ? vec3(0.72, 0.84, 1.0) : (vPop < 0.18 ? vec3(1.0, 0.82, 0.52) : vec3(1.0, 0.56, 0.72));
    col = mix(col, own * (0.6 + 0.4 * length(col)), step(vPop, 0.25) * 0.6 * arm);
    // Bright colours flash less: the lighter a star already is, the smaller its share of the beat's light.
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float flash = max(vBright - 0.85, 0.0) * mix(1.0, 0.4, smoothstep(0.3, 0.75, lum));
    gl_FragColor = vec4(col * (min(vBright, 0.85) + flash), soft * 0.8 * uPresence);
  }
`;

export function createGalaxy(THREE, { count = 9000, glowTexture = null } = {}) {
  const lay = galaxyLayout(count);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aRadius', new THREE.BufferAttribute(lay.radius, 1));
  geo.setAttribute('aTheta', new THREE.BufferAttribute(lay.theta, 1));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(lay.rnd, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
  const uniforms = {
    uPhase: { value: 0 }, uTime: { value: 0 }, uKick: { value: 0 }, uBass: { value: 0 }, uMid: { value: 0 },
    uHigh: { value: 0 }, uLight: { value: 0 }, uPresence: { value: 0 }, uPx: { value: 300 },
    uColorA: { value: new THREE.Color(0xb070ff) }, uColorB: { value: new THREE.Color(0x4838a8) }, uColorC: { value: new THREE.Color(0xff70c0) },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: GALAXY_VERT, fragmentShader: GALAXY_FRAG, uniforms,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
  const stars = new THREE.Points(geo, mat);
  stars.frustumCulled = false;
  const group = new THREE.Group();
  group.add(stars);
  // Tilted toward the viewer so it reads as a disc, not a line.
  group.rotation.set(0.62, 0, 0.22);
  group.scale.setScalar(1.45);
  let core = null;
  if (glowTexture) {
    core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: 0xffffff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
    group.add(core);
  }
  // Soft luminous body under the stars (what makes a galaxy read as one object
  // rather than scattered points): a faint disc in the main colour.
  let haze = null;
  if (glowTexture) {
    haze = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTexture, color: 0xffffff,
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, side: THREE.DoubleSide }));
    haze.rotation.x = -Math.PI / 2;
    haze.renderOrder = -1;
    group.add(haze);
  }
  group.visible = false;
  let presence = 0, tilt = 0;
  const tmp = new THREE.Color();
  return {
    object: group,
    setPresence(p) { presence = easePresence(p); uniforms.uPresence.value = presence; group.visible = presence > 0.003; },
    /** Listener drag: turn the disc (radians) and tip it a little; the tilt eases back in update(). */
    nudge(turn, tip) { uniforms.uPhase.value += turn * 0.8; tilt = Math.max(-0.5, Math.min(0.5, tilt + tip)); },
    update(m) {
      if (!group.visible) return;
      tilt *= Math.exp(-m.dt / 2.5);
      group.rotation.x = 0.62 + tilt;
      // Steady turn; each kick carries it a little further, always the same way.
      uniforms.uPhase.value += m.dt * (0.16 * m.speed + m.kick * 1.6);
      uniforms.uTime.value = m.time;
      uniforms.uKick.value = m.kick;
      uniforms.uBass.value = m.bass; uniforms.uMid.value = m.mid; uniforms.uHigh.value = m.high;
      uniforms.uLight.value = m.light;
      uniforms.uPx.value = m.pxScale * 0.0125;
      uniforms.uColorA.value.copy(m.colorA); uniforms.uColorB.value.copy(m.colorB); uniforms.uColorC.value.copy(m.colorC || m.colorA);
      group.rotation.z = 0.22 + Math.sin(m.time * 0.05) * 0.06;
      if (haze) {
        haze.material.color.copy(m.colorA).lerp(m.colorB, 0.35);
        haze.material.opacity = presence * Math.min(0.42, 0.2 + m.bass * 0.10 + m.kick * 0.3);
        haze.scale.setScalar(4.6 * (1 + m.kick * 0.5) * presence + 0.001);
      }
      if (core) {
        core.material.color.copy(tmp.copy(m.colorA).lerp(tmp.clone().set(0xffffff), 0.45));
        core.material.opacity = presence * Math.min(0.46, 0.22 + m.bass * 0.10 + m.kick * 0.5);
        core.scale.setScalar((0.8 + m.bassPulse * 1.5 + m.kick * 1.2) * presence);
      }
    },
  };
}

const AURORA_VERT = `
  uniform float uTime, uKick, uPresence, uSeed, uDepth, uBassPulse, uReflect;
  varying vec2 vUv;
  varying float vFold;
  void main() {
    vUv = uv;
    float u = uv.x - 0.5;
    float t = uTime;
    // Slow folds travelling along the curtain (two sines, different speeds).
    float fold = sin(u * 7.0 + t * 0.21 + uSeed) * 0.55 + sin(u * 15.0 - t * 0.13 + uSeed * 2.3) * 0.22;
    float lift = 0.78 + 0.22 * sin(u * 4.0 + t * 0.09 + uSeed * 1.7);
    vec3 p = position;
    p.z += fold * (1.1 + uDepth * 0.5) + u * u * 2.2;
    // The lower hem itself undulates, so it never reads as a straight line.
    float hemWave = sin(u * 5.0 + t * 0.10 + uSeed * 0.7) * 0.34 + sin(u * 11.0 - t * 0.07 + uSeed) * 0.12;
    // Height: the curtain rises once on each kick and with the bass line.
    float h = lift * (1.0 + uKick * 0.9 + uBassPulse * 0.9) * mix(0.25, 1.0, uPresence);
    p.y = position.y * h + hemWave;
    p.x += sin(uv.y * 2.4 + t * 0.17 + uSeed) * 0.10 * uv.y;
    vFold = fold;
    // The reflection (the same curtain mirrored onto still water): small ripples push it sideways,
    // more the further it is from the shoreline.
    p.x += uReflect * (sin(position.y * 26.0 + uTime * 0.9 + uSeed) * 0.05 + sin(position.y * 61.0 - uTime * 1.4) * 0.02) * (0.3 + uv.y * 1.6);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const AURORA_FRAG = `
  uniform vec3 uColorA, uColorB, uColorC;
  uniform float uTime, uKick, uBass, uMid, uHigh, uLight, uPresence, uSeed, uGain, uReflect;
  // Rotate a colour's hue by a radians (around the grey axis), then lift its saturation a little.
  vec3 hueRot(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a), sa = sin(a); return c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca); }
  vec3 vivid(vec3 c, float s) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return max(mix(vec3(l), c, s), 0.0); }

  varying vec2 vUv;
  varying float vFold;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
  void main() {
    float u = vUv.x, v = vUv.y;
    // Vertical rays: fine streaks drifting sideways; highs sharpen them (light only).
    float rays = noise(u * 46.0 + uSeed * 9.0 + uTime * 0.11) * 0.6 + noise(u * 121.0 - uTime * 0.07 + uSeed) * 0.4;
    rays = mix(0.6, rays * 1.7, 0.6 + uHigh * 0.3);
    // Bright lower hem that fades upward, soft at the very bottom edge.
    float body = pow(1.0 - v, 1.5) * smoothstep(0.0, 0.10, v);
    float hem = exp(-v * 9.0) * 0.30 * smoothstep(0.0, 0.04, v);
    float sides = smoothstep(0.0, 0.26, u) * smoothstep(1.0, 0.74, u);
    // Patchy arcs: some stretches of each curtain glow, others rest, drifting slowly.
    float glowPatch = smoothstep(0.25, 0.75, noise(u * 3.2 + uSeed * 4.0 + uTime * 0.03));
    sides *= 0.18 + 0.82 * glowPatch;
    // Colour: bands of neighbouring hues drift slowly along each curtain (time only, never the
    // beat), and the light changes colour with height like a real aurora: main colour low down,
    // the cover's second colour through the middle, the surrounding colour at the top, and a
    // thin fringe of a further hue along the hem.
    float band = noise(u * 2.6 + uSeed * 3.1 + uTime * 0.018) + 0.35 * noise(u * 7.0 - uTime * 0.011 + uSeed * 1.7) - 0.675;
    float hue = band * 2.6 + (uSeed - 4.5) * 0.14;
    // Pale covers get a stronger saturation lift, so the curtains are never just grey-blue.
    float mx = max(uColorA.r, max(uColorA.g, uColorA.b)), mn = min(uColorA.r, min(uColorA.g, uColorA.b));
    float pale = 1.0 - smoothstep(0.25, 0.6, (mx - mn) / max(mx, 0.001));
    float lift = 1.0 + pale * 0.9;
    vec3 low = vivid(hueRot(uColorA, hue), 1.3 * lift) * 0.9;
    vec3 midc = vivid(hueRot(uColorC, hue * 0.6 - 0.3), 1.35 * lift) * 0.42;   // dimmer than the hem: four curtains add up
    vec3 top = vivid(hueRot(uColorB, -hue * 0.8 + 0.5), 1.25 * lift);
    vec3 col = mix(low, midc, smoothstep(0.04, 0.42, v));
    col = mix(col, top, smoothstep(0.38, 1.0, v));
    float fringe = exp(-v * 16.0) * smoothstep(0.0, 0.03, v);
    col = mix(col, vivid(hueRot(uColorA, hue + 1.5), 1.4), fringe * 0.75);
    col = mix(col, vec3(1.0), hem * 0.12);
    // Light: a steady base plus the music's share, which has a soft ceiling and is smaller
    // for colours that are already bright, so a beat brightens the curtain without a white flash.
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float beat = uBass * 0.4 + uKick * 0.55 + uMid * 0.15 + uLight * 0.12;
    beat = 0.7 * (1.0 - exp(-beat / 0.7)) * mix(1.0, 0.45, smoothstep(0.3, 0.75, lum));
    float energy = 0.42 + beat;   // base raised from 0.34: after the flash limit the curtains read a little dark
    float a = (body + hem) * rays * sides * energy * uGain * uPresence * (0.86 + 0.14 * vFold);
    // On the water the light is much fainter, brightest at the shoreline, and fades with distance.
    a *= mix(1.0, 0.30 * exp(-v * 2.6), uReflect);
    gl_FragColor = vec4(col * a, a);
  }
`;

export function createAurora(THREE, { curtains = 4, reflection = true } = {}) {
  const group = new THREE.Group();
  const mats = [], mirrors = [];
  for (let i = 0; i < curtains; i++) {
    const depth = i / (curtains - 1);            // 0 = nearest, 1 = farthest
    const w = 8 + depth * 9, h = 3.0 + depth * 2.4;
    const geo = new THREE.PlaneGeometry(w, h, 140, 10);
    geo.translate(0, h / 2, 0);                  // y = 0 is the lower hem
    const uniforms = {
      uTime: { value: 0 }, uKick: { value: 0 }, uBass: { value: 0 }, uMid: { value: 0 }, uHigh: { value: 0 },
      uLight: { value: 0 }, uPresence: { value: 0 }, uBassPulse: { value: 0 },
      uSeed: { value: 1.3 + i * 2.17 }, uDepth: { value: depth }, uGain: { value: 0.70 - depth * 0.28 },
      uColorA: { value: new THREE.Color(0xb070ff) }, uColorB: { value: new THREE.Color(0x4838a8) }, uColorC: { value: new THREE.Color(0xff70c0) },
      uReflect: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: AURORA_VERT, fragmentShader: AURORA_FRAG, uniforms,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      side: THREE.DoubleSide, premultipliedAlpha: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((i % 2 ? 1 : -1) * (0.6 + depth * 1.6), -0.55 + depth * 0.9, -1.6 - depth * 8.0);
    mesh.frustumCulled = false;
    mesh.renderOrder = -curtains + i;
    group.add(mesh);
    mats.push(mat);
    // Its reflection on still water: the same curtain, flipped below its own hem and flattened.
    // It shares every uniform with the curtain (same objects), so it moves and colours with it.
    if (reflection) {
      const rmat = new THREE.ShaderMaterial({
        vertexShader: AURORA_VERT, fragmentShader: AURORA_FRAG, uniforms: { ...uniforms, uReflect: { value: 1 } },
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
        side: THREE.DoubleSide, premultipliedAlpha: true,
      });
      const mirror = new THREE.Mesh(geo, rmat);
      mirror.position.copy(mesh.position);
      mirror.position.y -= 0.04;
      mirror.scale.y = -0.5;
      mirror.frustumCulled = false;
      mirror.renderOrder = mesh.renderOrder - curtains;
      group.add(mirror);
      mirrors.push(mirror);
    }
  }
  group.visible = false;
  let presence = 0, clock = 0;
  return {
    object: group, mirrors,
    setPresence(p) { presence = easePresence(p); for (const m of mats) m.uniforms.uPresence.value = presence; group.visible = presence > 0.003; },
    update(m) {
      if (!group.visible) return;
      clock += m.dt * m.speed;                   // flow follows the playback speed
      for (const mat of mats) {
        const u = mat.uniforms;
        u.uTime.value = clock * 3.0;
        u.uKick.value = m.kick; u.uBass.value = m.bass; u.uMid.value = m.mid; u.uHigh.value = m.high;
        u.uLight.value = m.light; u.uBassPulse.value = m.bassPulse;
        u.uColorA.value.copy(m.colorA); u.uColorB.value.copy(m.colorB); u.uColorC.value.copy(m.colorC || m.colorA);
      }
    },
  };
}
