// Volumetric fighters in a lit octagon, driven by the same joint-angle poses as figures.js.
// Pose space: x toward the opponent, y down, ground near y = 0. World space: y up, camera on +z.
(function (root) {
  'use strict';

  var THREE = root.THREE;
  var POSES = root.FightFigures && root.FightFigures.POSES;
  var LEN = { torso: 33, neck: 6.5, head: 8.6, upper: 22, fore: 21, thigh: 24, shin: 23 };
  var KEYS = ['y', 'lean', 'head', 'aFu', 'aFf', 'aBu', 'aBf', 'lFt', 'lFs', 'lBt', 'lBs', 'tw'];
  var R_OCT = 230, FENCE_H = 112, LIFT = 1.6, SH_W = 12.2, HIP_W = 6.4, YAW = 0.22;

  // Shoulder rotation per pose, in degrees. Positive drives the rear shoulder toward the opponent.
  var TWIST = {
    jab: 14, cross: 50, hook: -42, overhand: 56, uppercut: 26, kick: 58, bodykick: 52, lowkick: 38,
    calf: 26, teep: 6, elbow: -30, knee: 30, throw: 40, trip: 24, hit: -16, clinchHit: -10,
    slip: 22, block: -6, stagger: -14, shot: 8, win: 0,
    walk: 8, walk2: -8, mount: 18, sideControl: 36, halfGuard: 12, scramble: -10, bottomBridge: -20
  };
  var SNAP = { jab: 1, cross: 1, hook: 1, overhand: 1, uppercut: 1, kick: 1, teep: 1, lowkick: 1, bodykick: 1, calf: 1, elbow: 1, knee: 1, topPunch: 1, topElbow: 1, shot: 1 };
  var REACT = { hit: 1, clinchHit: 1, bottomHit: 1, slip: 1, block: 1, check: 1, sprawl: 1, stagger: 1 };
  var STANCE = { stance: 1, bounce: 1, wrestleStance: 1, walk: 1, walk2: 1 };
  var GROUND_IDLE = { top: 1, mount: 1, sideControl: 1, halfGuard: 1, bottom: 1, bottomFrame: 1 };

  function supported() {
    if (!THREE || !POSES) return false;
    try {
      var c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch (e) { return false; }
  }

  function dir(deg) { var r = deg * Math.PI / 180; return [Math.sin(r), Math.cos(r)]; }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeBack(t) { var c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
  function easeFall(t) { return t < 0.78 ? Math.pow(t / 0.78, 2.2) : 1 - 0.07 * Math.sin((t - 0.78) / 0.22 * Math.PI); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function poseTw(name, p) { return p && p.tw != null ? p.tw : (TWIST[name] || 0); }
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (v && v.trim()) || fallback;
  }

  function canvasTex(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 8;
    t.userData.redraw = function () { draw(c.getContext('2d'), w, h); t.needsUpdate = true; };
    return t;
  }

  var dotTex = null, blobTex = null;
  function softDot() {
    if (dotTex) return dotTex;
    dotTex = canvasTex(64, 64, function (g, w, h) {
      var grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    return dotTex;
  }
  function blob() {
    if (blobTex) return blobTex;
    blobTex = canvasTex(128, 128, function (g, w, h) {
      var grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(0,0,0,0.75)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.35)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    return blobTex;
  }

  var UP = null, _d = null, _q = null;
  function place(m, a, b) {
    _d.subVectors(b, a);
    var len = _d.length();
    m.position.addVectors(a, b).multiplyScalar(0.5);
    if (len > 1e-6) m.quaternion.setFromUnitVectors(UP, _d.divideScalar(len));
  }

  // ---------- figure ----------
  function Figure(stage, opts) {
    this.stage = stage;
    this.opts = opts;
    this.face = opts.face;
    this.x = opts.x || 0;
    this.pose = Object.assign({ tw: 0 }, POSES.stance);
    this.from = this.pose; this.to = this.pose; this.t0 = 0; this.dur = 1;
    this.fromTw = 0; this.toTw = 0; this.easeFn = easeInOut;
    this.xFrom = this.x; this.xTo = this.x;
    this.idle = true; this.idleK = 1; this.name = 'stance';
    this.flashT = -1e9; this.lastT = 0; this.lastX = this.x;
    this.cond = 1; this.strafe = 0; this.stepAmt = 0; this.stepPhase = 0;
    this.sp = { lean: 0, lv: 0, head: 0, hv: 0, x: 0, xv: 0 };
    this.seed = Math.random() * 1000;

    var g = this.group = new THREE.Group();
    g.scale.x = this.face;
    g.rotation.y = -this.face * YAW;
    stage.scene.add(g);
    stage.figures.push(this);

    var skinBase = new THREE.Color(opts.skin || '#c6865a');
    this.skinBase = skinBase;
    var skin = this.skin = new THREE.MeshPhysicalMaterial({
      color: skinBase.clone(), roughness: 0.48, metalness: 0,
      clearcoat: 0.18, clearcoatRoughness: 0.55, sheen: 0.45, sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#ffd7c0')
    });
    var faceMat = this.faceMat = skin.clone();
    var shorts = new THREE.MeshStandardMaterial({ color: opts.shorts || '#2f9e74', roughness: 0.62, metalness: 0.04 });
    var trim = new THREE.MeshStandardMaterial({ color: opts.trim || '#e8c547', roughness: 0.45, metalness: 0.08 });
    var gloveCol = new THREE.Color(opts.glove || '#1a1b1f');
    var glove = new THREE.MeshPhysicalMaterial({ color: gloveCol, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.35 });
    var glovePad = new THREE.MeshPhysicalMaterial({ color: gloveCol.clone().offsetHSL(0, 0, 0.08), roughness: 0.5, clearcoat: 0.25 });
    var hair = new THREE.MeshStandardMaterial({ color: opts.hair || '#1a1410', roughness: 0.92 });
    var white = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.35 });
    var dark = new THREE.MeshStandardMaterial({ color: '#14110f', roughness: 0.45 });
    var lip = new THREE.MeshStandardMaterial({ color: skinBase.clone().multiplyScalar(0.78), roughness: 0.55 });
    var nail = new THREE.MeshStandardMaterial({ color: '#2a2c32', roughness: 0.7 });

    var parts = this.parts = [];
    function add(geo, mat, parent) {
      var m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      (parent || g).add(m);
      parts.push(m);
      return m;
    }
    function cap(r, len, mat, seg) { return add(new THREE.CapsuleGeometry(r, len, seg || 8, seg ? 16 : 16), mat); }

    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(58, 36), new THREE.MeshBasicMaterial({ map: blob(), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.35;
    g.add(this.shadow);

    // Athletic torso — game-fighter silhouette, not a capsule mannequin.
    this.torso = cap(8.4, LEN.torso, skin, 10);
    this.torso.scale.set(0.78, 1, 1.22);
    this.chest = add(new THREE.SphereGeometry(11.2, 28, 18), skin);
    this.chest.scale.set(0.92, 0.78, 1.55);
    this.pecL = add(new THREE.SphereGeometry(5.4, 16, 12), skin);
    this.pecR = add(new THREE.SphereGeometry(5.4, 16, 12), skin);
    this.pecL.scale.set(1.05, 0.7, 0.85); this.pecR.scale.set(1.05, 0.7, 0.85);
    this.traps = add(new THREE.SphereGeometry(6.8, 16, 12), skin);
    this.traps.scale.set(0.82, 0.5, 1.85);
    this.shorts = add(new THREE.CylinderGeometry(10.4, 11.6, 14, 24), shorts);
    this.shorts.scale.set(0.98, 1, 1.28);
    this.band = add(new THREE.CylinderGeometry(10.8, 10.8, 2.8, 24), trim);
    this.band.scale.set(0.98, 1, 1.26);
    this.neck = cap(4.6, LEN.neck, skin, 8);

    // Human face — eyes, brows, mouth, hairline.
    var head = this.head = new THREE.Group();
    g.add(head);
    var skull = add(new THREE.SphereGeometry(7.6, 32, 24), faceMat, head);
    skull.scale.set(0.94, 1.12, 0.9);
    var hairCap = add(new THREE.SphereGeometry(8.0, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.48), hair, head);
    hairCap.position.set(-0.5, 1.0, 0); hairCap.scale.set(0.98, 1.08, 0.94);
    var jaw = add(new THREE.SphereGeometry(5.6, 20, 16), faceMat, head);
    jaw.position.set(2.1, -4.0, 0); jaw.scale.set(1.05, 0.78, 0.95);
    if (opts.beard) {
      var beard = add(new THREE.SphereGeometry(5.9, 18, 12, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.55), hair, head);
      beard.position.set(2.4, -3.7, 0); beard.scale.set(1.04, 0.88, 1.02);
    }
    var brow = add(new THREE.BoxGeometry(1.6, 1.1, 7.2), hair, head);
    brow.position.set(5.4, 2.5, 0);
    var nose = add(new THREE.SphereGeometry(1.55, 12, 10), faceMat, head);
    nose.position.set(7.2, -0.2, 0); nose.scale.set(1.1, 1.3, 0.75);
    var mouth = add(new THREE.BoxGeometry(1.1, 0.7, 3.4), lip, head);
    mouth.position.set(6.4, -3.2, 0);
    [-1, 1].forEach(function (s) {
      var ear = add(new THREE.SphereGeometry(1.9, 12, 10), faceMat, head);
      ear.position.set(-0.2, 0.1, s * 6.6); ear.scale.set(0.55, 1.05, 0.55);
      var whiteEye = add(new THREE.SphereGeometry(1.15, 12, 10), white, head);
      whiteEye.position.set(6.0, 1.25, s * 2.55); whiteEye.scale.set(0.55, 0.85, 1);
      var pupil = add(new THREE.SphereGeometry(0.55, 10, 8), dark, head);
      pupil.position.set(6.45, 1.25, s * 2.55);
      var lid = add(new THREE.SphereGeometry(1.2, 10, 8), faceMat, head);
      lid.position.set(5.85, 1.85, s * 2.55); lid.scale.set(0.45, 0.35, 0.95);
    });

    function makeGlove() {
      var gg = new THREE.Group();
      g.add(gg);
      // Built along +Y so place() (which aims local up) points the fist at the target.
      var pad = add(new THREE.SphereGeometry(6.4, 18, 14), glovePad, gg);
      pad.position.set(0, 1.5, 0); pad.scale.set(1.15, 1.0, 1.05);
      var fist = add(new THREE.CapsuleGeometry(5.0, 3.2, 8, 14), glove, gg);
      fist.position.set(0, 2.2, 0);
      var wrist = add(new THREE.CylinderGeometry(3.8, 4.4, 5.2, 14), trim, gg);
      wrist.position.set(0, -3.6, 0);
      var thumb = add(new THREE.SphereGeometry(2.4, 12, 10), glove, gg);
      thumb.position.set(0, 1.8, 4.2); thumb.scale.set(1.1, 0.85, 1.3);
      return gg;
    }

    function limb(isArm) {
      var o = {};
      if (isArm) {
        o.delt = add(new THREE.SphereGeometry(6.4, 18, 14), skin);
        o.delt.scale.set(1.05, 0.95, 1.15);
        o.upper = cap(5.0, LEN.upper, skin, 10);
        o.bicep = add(new THREE.SphereGeometry(4.6, 14, 12), skin);
        o.fore = cap(4.1, LEN.fore, skin, 10);
        o.wrap = add(new THREE.CylinderGeometry(4.5, 4.5, 2.6, 14), trim);
        o.glove = makeGlove();
      } else {
        o.trunk = cap(7.8, 7.5, shorts, 10);
        o.thigh = cap(6.8, LEN.thigh, skin, 10);
        o.quad = add(new THREE.SphereGeometry(5.6, 14, 12), skin);
        o.quad.scale.set(0.95, 1.35, 0.9);
        o.shin = cap(4.5, LEN.shin, skin, 10);
        o.calf = add(new THREE.SphereGeometry(5.0, 14, 12), skin);
        o.calf.scale.set(0.95, 1.75, 0.95);
        o.foot = cap(2.7, 6.2, skin, 8);
        o.toe = add(new THREE.SphereGeometry(2.2, 10, 8), nail);
      }
      return o;
    }
    this.aF = limb(true); this.aB = limb(true);
    this.lF = limb(false); this.lB = limb(false);

    var V = THREE.Vector3;
    this.J = {
      hip: new V(), sh: new V(), neck: new V(), headC: new V(), chest: new V(), shorts: new V(), band: new V(), traps: new V(),
      a: [new V(), new V(), new V(), new V(), new V()], b: [new V(), new V(), new V(), new V(), new V()],
      la: [new V(), new V(), new V(), new V()], lb: [new V(), new V(), new V(), new V()],
      t: new V(), u: new V()
    };
    this.q = Object.assign({}, this.pose);
    // Stylized game body is the fighter look. The Mixamo X Bot is a robot mesh — skip it.
  }

  Figure.prototype.set = function (name, ms, x, now) {
    var target = typeof name === 'string' ? POSES[name] : name;
    if (!target) return;
    this.from = Object.assign({}, this.pose);
    this.to = target;
    this.fromTw = this.pose.tw || 0;
    this.toTw = poseTw(name, target);
    this.xFrom = this.x;
    if (x !== undefined) this.xTo = x;
    this.t0 = now; this.dur = Math.max(1, ms);
    this.name = name;
    this.easeFn = name === 'down' ? easeFall : SNAP[name] ? easeOut : REACT[name] ? easeBack : easeInOut;
    this.idle = !!(STANCE[name] || GROUND_IDLE[name] || name === 'clinch');
  };

  Figure.prototype.knock = function (power, kind) {
    var s = this.sp;
    if (kind === 'head') { s.lv -= 85 * power; s.hv -= 170 * power; s.xv += 46 * power; }
    else if (kind === 'body') { s.lv += 75 * power; s.hv += 40 * power; s.xv += 28 * power; }
    else { s.hv -= 90 * power; }
  };

  Figure.prototype.setCondition = function (c) {
    this.cond = clamp01(c);
    var dmg = 1 - this.cond;
    if (this.rig) {
      this.paintFace(dmg);
      this.skin.clearcoat = 0.15 + dmg * 0.6;
      return;
    }
    this.faceMat.color.copy(this.skinBase).lerp(BRUISE, dmg * 0.42);
    this.skin.clearcoat = 0.12 + dmg * 0.55;
    this.faceMat.clearcoat = 0.12 + dmg * 0.6;
  };
  var BRUISE = null;

  Figure.prototype.update = function (now) {
    var dt = this.lastT ? Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000)) : 0.016;
    this.lastT = now;
    var t = Math.min(1, (now - this.t0) / this.dur), e = this.easeFn(t);
    for (var i = 0; i < KEYS.length - 1; i++) {
      var k = KEYS[i];
      this.pose[k] = this.from[k] + (this.to[k] - this.from[k]) * e;
    }
    this.pose.tw = this.fromTw + (this.toTw - this.fromTw) * e;
    this.x = this.xFrom + (this.xTo - this.xFrom) * Math.min(1, this.name === 'down' ? easeOut(t) : e);

    // Damped springs carry hit reactions on top of the keyed pose.
    var s = this.sp, K = 190, D = 15;
    s.lv += (-K * s.lean - D * s.lv) * dt; s.lean += s.lv * dt;
    s.hv += (-K * 1.3 * s.head - D * s.hv) * dt; s.head += s.hv * dt;
    s.xv += (-K * 0.6 * s.x - D * s.xv) * dt; s.x += s.xv * dt;

    var onGround = this.pose.y > -28;
    this.lastX = this.x;
    this.stepAmt = 0;
    this.idleK = lerp(this.idleK, this.idle && t >= 1 ? 1 : 0, 1 - Math.exp(-dt * 6));

    var q = this.q, p = this.pose, fat = 1 - this.cond, ik = this.idleK;
    for (var j = 0; j < KEYS.length; j++) q[KEYS[j]] = p[KEYS[j]];
    var breathe = Math.sin(now / (900 - fat * 420) + this.seed);
    // Idle life is torso/guard only — legs stay planted on the keyed pose.
    if (this.idle && t >= 1 && ik > 0) {
      if (onGround) q.y += Math.sin(now / 480 + this.seed) * 0.3 * ik;
      else q.y += Math.sin(now / 180 + this.face) * 1.0 * ik * (1 - fat * 0.5);
    }
    q.lean += s.lean + Math.sin(now / 720 + this.seed) * 0.9 * ik - fat * 4 * ik;
    q.head += s.head + fat * 6 * ik;
    q.aFu -= fat * 18 * ik; q.aBu -= fat * 14 * ik;
    q.aFf -= fat * 16 * ik; q.aBf -= fat * 12 * ik;
    q.aFu += breathe * 1.0 * ik; q.aBu += breathe * 0.8 * ik;
    if (onGround && ik > 0.5) {
      var gw = Math.sin(now / 420 + this.seed) * ik;
      q.lean += gw * 1.0;
      q.aFu += gw * 1.5;
    }
    this.breathe = breathe;
    var hit = clamp01(1 - (now - this.flashT) / 240);
    if (this.rig) this.skin.emissive.setRGB(0.16 * hit, 0.025 * hit, 0.015 * hit);
    else {
      this.skin.emissive.setRGB(0.4 * hit, 0.05 * hit, 0.03 * hit);
      this.faceMat.emissive.setRGB(0.6 * hit, 0.06 * hit, 0.04 * hit);
    }
    this.draw(q, this.x - this.face * s.x);
  };

  Figure.prototype.hitFlash = function () { this.flashT = performance.now(); };

  Figure.prototype.draw = function (p, x) {
    var J = this.J;
    function set(v, q, z) { v.set(q[0], -q[1] + LIFT, z); return v; }
    function chain(base, a1, l1, a2, l2) {
      var d1 = dir(a1), d2 = dir(a2);
      var m = [base[0] + l1 * d1[0], base[1] + l1 * d1[1]];
      return [base, m, [m[0] + l2 * d2[0], m[1] + l2 * d2[1]], d2];
    }
    var tw = (p.tw || 0) * Math.PI / 180, sT = Math.sin(tw), cT = Math.cos(tw);
    var th = tw * 0.45, sH = Math.sin(th), cH = Math.cos(th);
    var hip = [0, p.y];
    var td = dir(180 - p.lean);
    var sh = [hip[0] + LEN.torso * td[0], hip[1] + LEN.torso * td[1]];
    var hd = dir(180 - p.lean - p.head);
    var nk = [sh[0] + LEN.neck * hd[0], sh[1] + LEN.neck * hd[1]];
    var hc = [sh[0] + (LEN.neck + LEN.head) * hd[0], sh[1] + (LEN.neck + LEN.head) * hd[1]];

    set(J.hip, hip, 0); set(J.sh, sh, 0); set(J.neck, nk, 0);
    place(this.torso, J.hip, J.sh);
    _q.setFromAxisAngle(UP, tw * 0.45);
    this.torso.quaternion.multiply(_q);
    var tq = this.torso.quaternion;
    J.chest.lerpVectors(J.hip, J.sh, 0.7);
    this.chest.position.copy(J.chest);
    this.chest.quaternion.copy(tq);
    _q.setFromAxisAngle(UP, tw * 0.35);
    this.chest.quaternion.multiply(_q);
    var br = 1 + (this.breathe || 0) * 0.018;
    this.chest.scale.set(0.92 * br, 0.78, 1.55 * br);
    if (this.pecL) {
      J.u.lerpVectors(J.hip, J.sh, 0.72);
      this.pecL.position.set(J.u.x, J.u.y + 1.2, -4.2);
      this.pecR.position.set(J.u.x, J.u.y + 1.2, 4.2);
      this.pecL.quaternion.copy(this.chest.quaternion);
      this.pecR.quaternion.copy(this.chest.quaternion);
    }
    J.traps.lerpVectors(J.hip, J.sh, 0.96);
    this.traps.position.copy(J.traps); this.traps.quaternion.copy(this.chest.quaternion);
    set(J.shorts, [hip[0] + 1.2 * td[0], hip[1] + 1.2 * td[1]], 0);
    this.shorts.position.copy(J.shorts); this.shorts.quaternion.copy(this.torso.quaternion);
    set(J.band, [hip[0] + 7.8 * td[0], hip[1] + 7.8 * td[1]], 0);
    this.band.position.copy(J.band); this.band.quaternion.copy(this.torso.quaternion);
    place(this.neck, J.sh, J.neck);
    set(J.headC, hc, 0);
    this.head.position.copy(J.headC);
    J.t.set(hd[0], -hd[1], 0);
    this.head.quaternion.setFromUnitVectors(UP, J.t);

    function arm(o, u, f, front) {
      var bx = sh[0] + (front ? -1 : 1) * SH_W * sT * 0.8;
      var base = [bx, sh[1]];
      var z0 = (front ? -1 : 1) * SH_W * cT;
      var c = chain(base, u, LEN.upper, f, LEN.fore);
      var ext = function (q) { return clamp01((q[0] - bx) / 40); };
      var P = front ? J.a : J.b;
      set(P[0], base, z0);
      set(P[1], c[1], z0 * (1 - 0.35 * ext(c[1])));
      set(P[2], c[2], z0 * (1 - 0.82 * ext(c[2])));
      set(P[3], [c[2][0] + 4.6 * c[3][0], c[2][1] + 4.6 * c[3][1]], P[2].z);
      set(P[4], [c[2][0] - 1.2 * c[3][0], c[2][1] - 1.2 * c[3][1]], P[2].z);
      o.delt.position.copy(P[0]);
      place(o.upper, P[0], P[1]);
      if (o.bicep) { o.bicep.position.lerpVectors(P[0], P[1], 0.45); o.bicep.quaternion.copy(o.upper.quaternion); }
      place(o.fore, P[1], P[2]);
      place(o.glove, P[2], P[3]);
      place(o.wrap, P[4], P[2]);
    }
    function leg(o, a1, a2, front) {
      var bx = hip[0] + (front ? -1 : 1) * HIP_W * sH;
      var base = [bx, hip[1]];
      var z0 = (front ? -1 : 1) * HIP_W * cH;
      var c = chain(base, a1, LEN.thigh, a2, LEN.shin);
      var ext = function (q) { return clamp01((q[0] - bx) / 40); };
      var P = front ? J.la : J.lb;
      set(P[0], base, z0);
      set(P[1], c[1], z0 * (1 - 0.3 * ext(c[1])));
      set(P[2], c[2], z0 * (1 - 0.7 * ext(c[2])));
      var fd = [c[3][1], -c[3][0]];
      set(P[3], [c[2][0] + 6.5 * fd[0], c[2][1] + 6.5 * fd[1]], P[2].z);
      J.u.lerpVectors(P[0], P[1], 0.42);
      place(o.trunk, P[0], J.u);
      place(o.thigh, P[0], P[1]);
      if (o.quad) { o.quad.position.lerpVectors(P[0], P[1], 0.4); o.quad.quaternion.copy(o.thigh.quaternion); }
      place(o.shin, P[1], P[2]);
      o.calf.position.lerpVectors(P[1], P[2], 0.32);
      o.calf.quaternion.copy(o.shin.quaternion);
      place(o.foot, P[2], P[3]);
      if (o.toe) { o.toe.position.copy(P[3]); o.toe.quaternion.copy(o.foot.quaternion); }
    }
    leg(this.lF, p.lFt, p.lFs, true);
    leg(this.lB, p.lBt, p.lBs, false);
    arm(this.aF, p.aFu, p.aFf, true);
    arm(this.aB, p.aBu, p.aBf, false);

    this.shadow.position.x = J.hip.x + (J.sh.x - J.hip.x) * 0.4;
    var lying = clamp01((p.y + 34) / 20);
    this.shadow.scale.set(1 + lying * 1.1, 1, 1 + lying * 0.2);
    this.group.position.x = x;
    if (this.rig) this.driveRig(p);
  };

  Figure.prototype.headWorld = function (out) {
    this.group.updateMatrixWorld(true);
    if (!this.rig) return this.head.getWorldPosition(out);
    this.rb.Head.getWorldPosition(out);
    return out.lerp(this.rb.HeadTop_End.getWorldPosition(_hw), 0.45);
  };
  Figure.prototype.chestWorld = function (out) {
    this.group.updateMatrixWorld(true);
    return (this.rig ? this.rb.Spine2 : this.chest).getWorldPosition(out);
  };

  // ---------- skinned humanoid ----------
  // A Mixamo-rigged mesh replaces the primitive body once it loads. The 2D joint chain still
  // drives everything: each bone is swung so its rest axis points along the matching segment.
  var RIG_BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
    'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
    'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  var RIG_CHILD = {
    Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', Head: 'HeadTop_End',
    LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1',
    RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1',
    LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot'
  };
  var _hw = null, _r1 = null, _r2 = null, _rq = null, _rq2 = null;
  function boneKey(name) { return name.replace(/^mixamorig:?/, ''); }

  function bindPositions(mesh) {
    var out = {}, m = new THREE.Matrix4();
    mesh.skeleton.bones.forEach(function (b, i) {
      m.copy(mesh.skeleton.boneInverses[i]).invert();
      out[boneKey(b.name)] = new THREE.Vector3().setFromMatrixPosition(m);
    });
    return out;
  }

  Figure.prototype.useModel = function (src) {
    if (this.rig || !THREE.SkeletonUtils) return;
    var model = THREE.SkeletonUtils.clone(src);
    var rig = new THREE.Group();
    rig.rotation.y = Math.PI / 2;
    rig.add(model);
    var bones = {}, meshes = [];
    model.traverse(function (o) {
      if (o.isBone) bones[boneKey(o.name)] = o;
      if (o.isSkinnedMesh) meshes.push(o);
    });
    if (!bones.Hips || !bones.LeftUpLeg || !bones.HeadTop_End || !meshes.length) return;

    rig.updateMatrixWorld(true);
    function wp(n) { return bones[n].getWorldPosition(new THREE.Vector3()); }
    var legLen = wp('LeftUpLeg').distanceTo(wp('LeftLeg')) + wp('LeftLeg').distanceTo(wp('LeftFoot'));
    var k = (LEN.thigh + LEN.shin) / legLen;
    this.hipLift = (wp('Hips').y - wp('LeftUpLeg').y) * k;
    rig.scale.setScalar(k);
    rig.updateMatrix();

    var base = rig.matrix.clone(), up = [];
    for (var n = bones.Hips.parent; n && n !== rig; n = n.parent) up.unshift(n);
    up.forEach(function (node) { node.updateMatrix(); base.multiply(node.matrix); });
    this.rigBaseInv = base.clone().invert();
    this.rigBaseQ = new THREE.Quaternion();
    base.decompose(new THREE.Vector3(), this.rigBaseQ, new THREE.Vector3());

    var byName = {}, list = [];
    RIG_BONES.forEach(function (name) {
      var b = bones[name];
      if (!b) return;
      var c = RIG_CHILD[name] && bones[RIG_CHILD[name]];
      var e = { name: name, bone: b, rest: b.quaternion.clone(), dir: c ? c.position.clone().normalize() : null, flq: new THREE.Quaternion(), parent: byName[boneKey(b.parent.name)] || null };
      byName[name] = e;
      list.push(e);
    });
    this.rigBones = list;
    var V = THREE.Vector3;
    this.rigT = {};
    for (var key in RIG_CHILD) this.rigT[key] = { v: new V(), tw: 0 };

    var mat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff', vertexColors: true, roughness: 0.5, metalness: 0,
      clearcoat: 0.15, clearcoatRoughness: 0.42, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffd2b8')
    });
    var self = this;
    this.faceIdx = [];
    meshes.forEach(function (m) {
      m.material = mat;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      self.paintBody(m);
    });

    var keep = [this.aF.glove, this.aF.wrap, this.aB.glove, this.aB.wrap];
    this.parts.forEach(function (m) { if (keep.indexOf(m) < 0) m.visible = false; });
    [this.aF.glove, this.aB.glove].forEach(function (g) { g.scale.set(0.92, 0.9, 0.92); });

    this.group.add(rig);
    this.rig = rig; this.rb = bones; this.rigMeshes = meshes;
    this.skin = mat; this.faceMat = mat;
    this.setCondition(this.cond);
    this.draw(this.q, this.x);
  };

  // Shorts, waistband, hair and beard are painted into vertex colours from the bind pose.
  Figure.prototype.paintBody = function (mesh) {
    var geo = mesh.geometry, pos = geo.attributes.position, n = pos.count;
    var B = bindPositions(mesh), bind = mesh.bindMatrix;
    var col = new Float32Array(n * 3);
    var H = B.Head, T = B.HeadTop_End, N = B.Neck, P = B.Hips, K = B.LeftLeg;
    var fz = (B.LeftEye && B.LeftEye.z !== H.z) ? Math.sign(B.LeftEye.z - H.z) : 1;
    var headR = T.y - H.y, torso = N.y - P.y;
    var waist = P.y + 0.13 * torso, legTop = P.y - 0.5 * (P.y - K.y), band = waist - 0.06 * torso;
    var skin = this.skinBase, shorts = new THREE.Color(this.opts.shorts || '#2f6fd4'), trim = new THREE.Color(this.opts.trim || '#ffffff');
    var hair = new THREE.Color(this.opts.hair || '#14100d');
    var v = new THREE.Vector3(), c = new THREE.Color(), face = [];
    for (var i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(bind);
      var zf = (v.z - H.z) * fz;
      c.copy(skin);
      if (v.y < waist && v.y > legTop) c.copy(v.y > band ? trim : shorts);
      else if (v.y > H.y + 0.6 * headR || (v.y > H.y + 0.08 * headR && zf < -0.12 * headR)) c.copy(hair);
      else if (this.opts.beard && v.y < H.y + 0.02 * headR && v.y > N.y + 0.6 * (H.y - N.y) && zf > 0.1 * headR) c.copy(hair);
      else if (v.y > N.y + 0.5 * (H.y - N.y) && zf > 0) face.push(i);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo = mesh.geometry = geo.clone();
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.faceIdx.push({ attr: geo.attributes.color, idx: face });
  };

  Figure.prototype.paintFace = function (dmg) {
    var c = new THREE.Color().copy(this.skinBase).lerp(BRUISE, dmg * 0.5);
    this.faceIdx.forEach(function (f) {
      for (var i = 0; i < f.idx.length; i++) f.attr.setXYZ(f.idx[i], c.r, c.g, c.b);
      f.attr.needsUpdate = true;
    });
  };

  Figure.prototype.driveRig = function (p) {
    var J = this.J, T = this.rigT, tw = (p.tw || 0) * Math.PI / 180;
    var torso = _r2.subVectors(J.sh, J.hip).normalize();
    function aim(name, a, b, twist) { var t = T[name]; t.v.subVectors(b, a).normalize(); t.tw = twist || 0; }
    T.Hips.v.copy(torso); T.Hips.tw = tw * 0.45;
    T.Spine.v.copy(torso); T.Spine.tw = tw * 0.15;
    T.Spine1.v.copy(torso); T.Spine1.tw = tw * 0.2;
    T.Spine2.v.copy(torso); T.Spine2.tw = tw * 0.2;
    aim('Neck', J.neck, J.headC, -tw * 0.55);
    aim('Head', J.neck, J.headC, -tw * 0.35);
    aim('LeftArm', J.a[0], J.a[1]); aim('LeftForeArm', J.a[1], J.a[2]); aim('LeftHand', J.a[2], J.a[3]);
    aim('RightArm', J.b[0], J.b[1]); aim('RightForeArm', J.b[1], J.b[2]); aim('RightHand', J.b[2], J.b[3]);
    aim('LeftUpLeg', J.la[0], J.la[1]); aim('LeftLeg', J.la[1], J.la[2]);
    aim('RightUpLeg', J.lb[0], J.lb[1]); aim('RightLeg', J.lb[1], J.lb[2]);

    _r1.copy(J.hip).addScaledVector(torso, this.hipLift).applyMatrix4(this.rigBaseInv);
    this.rb.Hips.position.copy(_r1);

    var list = this.rigBones;
    for (var i = 0; i < list.length; i++) {
      var e = list[i], pq = e.parent ? e.parent.flq : this.rigBaseQ, tg = T[e.name];
      e.flq.copy(pq).multiply(e.rest);
      if (tg && e.dir) {
        _r1.copy(e.dir).applyQuaternion(e.flq);
        _rq.setFromUnitVectors(_r1, tg.v);
        e.flq.premultiply(_rq);
        if (tg.tw) { _rq.setFromAxisAngle(tg.v, tg.tw); e.flq.premultiply(_rq); }
      }
      e.bone.quaternion.copy(_rq2.copy(pq).invert().multiply(e.flq));
    }

    this.group.updateMatrixWorld(true);
    this.fitGlove(this.rb.LeftHand, this.rb.LeftHandMiddle1, this.aF);
    this.fitGlove(this.rb.RightHand, this.rb.RightHandMiddle1, this.aB);
  };

  Figure.prototype.fitGlove = function (hand, knuckle, o) {
    if (!hand || !knuckle) return;
    var g = this.group, a = this.J.u, b = this.J.t;
    g.worldToLocal(hand.getWorldPosition(a));
    g.worldToLocal(knuckle.getWorldPosition(b));
    _r1.subVectors(b, a).normalize();
    b.copy(a).addScaledVector(_r1, 6.2);
    a.addScaledVector(_r1, 1.4);
    place(o.glove, a, b);
    _r2.copy(a).addScaledVector(_r1, -3.2);
    place(o.wrap, _r2, a);
  };

  // ---------- stage ----------
  function Stage(host) {
    UP = UP || new THREE.Vector3(0, 1, 0);
    _d = _d || new THREE.Vector3();
    _q = _q || new THREE.Quaternion();
    BRUISE = BRUISE || new THREE.Color('#7a2630');
    _hw = _hw || new THREE.Vector3(); _r1 = _r1 || new THREE.Vector3(); _r2 = _r2 || new THREE.Vector3();
    _rq = _rq || new THREE.Quaternion(); _rq2 = _rq2 || new THREE.Quaternion();
    this.host = host;
    var r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputEncoding = THREE.sRGBEncoding;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(r.domElement);

    var scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b0d12');
    scene.fog = new THREE.Fog('#0b0d12', 460, 1250);
    this.camera = new THREE.PerspectiveCamera(30, 2, 2, 5000);
    this.camera.position.set(0, 96, 320);
    this.camPos = this.camera.position.clone();
    this.lookAt = new THREE.Vector3(0, 50, 0);
    this._base = new THREE.Vector3(); this._baseT = new THREE.Vector3(); this._mp = new THREE.Vector3();
    this.figures = [];
    this.macro = null; this.shake = 0; this.last = 0; this.w = 0; this.h = 0; this.groundK = 0; this.lastMacro = 0;
    this.yawV = 0; this.accent = '#c9a227';
    this.renderer.toneMappingExposure = 0.95;

    this.arena = new THREE.Group();
    scene.add(this.arena);
    this.buildLights();
    this.buildCage();
    this.buildCrowd();
    this.buildSparks();
    // Intentionally not loading Mixamo X Bot — it reads as a robot, not a fighter.

    var self = this;
    if (root.ResizeObserver) new ResizeObserver(function () { self.resize(); }).observe(host);
    this.resize();
  }

  Stage.prototype.loadHumanoid = function (url) {
    if (!THREE.GLTFLoader || !THREE.SkeletonUtils) return;
    var self = this;
    new THREE.GLTFLoader().load(url, function (gltf) {
      self.humanoid = gltf.scene;
      self.figures.forEach(function (f) { f.useModel(gltf.scene); });
    }, undefined, function (err) {
      if (root.console) console.warn('FightArena3D: humanoid model unavailable, using primitive fighters.', err);
    });
  };

  Stage.prototype.buildLights = function () {
    var s = this.scene;
    s.add(new THREE.HemisphereLight('#a9bdd6', '#0a0b0d', 0.35));
    var key = this.key = new THREE.SpotLight('#fff1dc', 1.25, 0, 0.5, 0.55, 1);
    key.position.set(0, 640, 120);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 320;
    key.shadow.camera.far = 900;
    key.shadow.bias = -0.0003;
    s.add(key); s.add(key.target);
    this.cornerA = new THREE.PointLight('#4d8dff', 1.35, 0);
    this.cornerA.position.set(-320, 150, -200);
    this.cornerB = new THREE.PointLight('#ff4747', 1.35, 0);
    this.cornerB.position.set(320, 150, -200);
    s.add(this.cornerA); s.add(this.cornerB);
    var fill = new THREE.DirectionalLight('#c6d6ff', 0.22);
    fill.position.set(0, 140, 420);
    s.add(fill);
  };

  Stage.prototype.buildCage = function () {
    var s = this.arena, R = R_OCT, self = this;
    var verts = [];
    for (var k = 0; k < 8; k++) verts.push(Math.PI / 8 + k * Math.PI / 4);

    var floorTex = this.floorTex = canvasTex(1024, 1024, function (g, w) {
      var c = w / 2, rr = w / 2 - 2, acc = self.accent;
      g.clearRect(0, 0, w, w);
      g.beginPath();
      verts.forEach(function (a, i) { var x = c + rr * Math.sin(a), y = c + rr * Math.cos(a); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.closePath();
      var grad = g.createRadialGradient(c, c, 40, c, c, rr);
      grad.addColorStop(0, '#f7f4ef'); grad.addColorStop(1, '#e6e1d8');
      g.fillStyle = grad; g.fill();
      g.save(); g.clip();
      for (var i = 0; i < 7000; i++) {
        g.fillStyle = 'rgba(40,36,30,' + (Math.random() * 0.03) + ')';
        g.fillRect(Math.random() * w, Math.random() * w, 2, 2);
      }
      for (var m = 0; m < 18; m++) {
        g.fillStyle = 'rgba(61,184,138,' + (0.02 + Math.random() * 0.03) + ')';
        g.beginPath(); g.ellipse(c + (Math.random() - 0.5) * rr * 1.1, c + (Math.random() - 0.5) * rr * 1.1, 16 + Math.random() * 48, 8 + Math.random() * 18, Math.random() * 3, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgba(40,36,30,0.08)'; g.lineWidth = 3;
      g.beginPath();
      verts.forEach(function (a, i) { var x = c + rr * 0.84 * Math.sin(a), y = c + rr * 0.84 * Math.cos(a); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.closePath(); g.stroke();
      g.globalAlpha = 0.7; g.strokeStyle = acc; g.lineWidth = 5;
      g.beginPath(); g.arc(c, c, 150, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 0.28; g.lineWidth = 2;
      g.beginPath(); g.arc(c, c, 168, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(31,36,43,0.72)';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '600 80px Outfit, Inter, sans-serif';
      g.fillText('FIGHTCHAINS', c, c - 6);
      g.font = '500 22px "IBM Plex Mono", monospace';
      g.fillStyle = acc;
      g.fillText('AKHARA  \u2192  OCTAGON', c, c + 52);
      [[0.2, '#3db88a'], [0.8, '#e8879f']].forEach(function (mk) {
        g.fillStyle = mk[1]; g.globalAlpha = 0.7;
        g.fillRect(w * mk[0] - 26, c - 4, 52, 8);
        g.globalAlpha = 1;
      });
      g.restore();
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { floorTex.userData.redraw(); });
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R), new THREE.MeshStandardMaterial({ map: floorTex, transparent: true, alphaTest: 0.5, roughness: 0.92 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);

    var plinth = new THREE.Mesh(new THREE.CylinderGeometry(R + 14, R + 20, 16, 8), new THREE.MeshStandardMaterial({ color: '#d8d3cb', roughness: 0.85 }));
    plinth.rotation.y = Math.PI / 8;
    plinth.position.y = -8.2;
    plinth.receiveShadow = true;
    s.add(plinth);

    var outer = new THREE.Mesh(new THREE.CircleGeometry(1600, 64), new THREE.MeshStandardMaterial({ color: '#e8e4de', roughness: 1 }));
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -16;
    outer.receiveShadow = true;
    this.scene.add(outer);

    var fenceTex = canvasTex(64, 64, function (g, w) {
      g.clearRect(0, 0, w, w);
      g.strokeStyle = 'rgba(90,100,110,0.55)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, w); g.moveTo(w, 0); g.lineTo(0, w); g.stroke();
    });
    fenceTex.wrapS = fenceTex.wrapT = THREE.RepeatWrapping;
    fenceTex.repeat.set(170, 14);
    var fence = new THREE.Mesh(new THREE.CylinderGeometry(R, R, FENCE_H, 8, 1, true), new THREE.MeshBasicMaterial({
      map: fenceTex, transparent: true, opacity: 0.35, side: THREE.BackSide, depthWrite: false, color: '#a8b0ba'
    }));
    fence.rotation.y = Math.PI / 8;
    fence.position.y = FENCE_H / 2;
    s.add(fence);
    var rail = new THREE.Mesh(new THREE.CylinderGeometry(R + 1, R + 1, 7, 8, 1, true), new THREE.MeshStandardMaterial({ color: '#c8c2b8', roughness: 0.55, side: THREE.BackSide }));
    rail.rotation.y = Math.PI / 8;
    rail.position.y = FENCE_H;
    s.add(rail);
    var postMat = new THREE.MeshStandardMaterial({ color: '#c2bbb0', roughness: 0.5 });
    var padMat = new THREE.MeshStandardMaterial({ color: '#ddd8d0', roughness: 0.75 });
    this.posts = [];
    verts.forEach(function (a) {
      var grp = new THREE.Group();
      var post = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, FENCE_H + 8, 14), postMat);
      post.position.set(R * Math.sin(a), FENCE_H / 2, R * Math.cos(a));
      post.castShadow = true;
      grp.add(post);
      var pad = new THREE.Mesh(new THREE.CapsuleGeometry(5.4, FENCE_H - 30, 4, 12), padMat);
      pad.position.set((R - 4) * Math.sin(a), FENCE_H / 2 + 4, (R - 4) * Math.cos(a));
      grp.add(pad);
      s.add(grp);
      self.posts.push({ g: grp, a: a });
    });

    this.shaft = new THREE.Mesh(new THREE.ConeGeometry(310, 640, 48, 1, true), new THREE.MeshBasicMaterial({
      color: '#fff6e0', transparent: true, opacity: 0.04, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
    }));
    this.shaft.position.y = 320;
    this.scene.add(this.shaft);
  };

  Stage.prototype.buildCrowd = function () {
    var N = 900, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), base = new Float32Array(N * 3);
    for (var i = 0; i < N; i++) {
      var a = Math.random() * Math.PI * 2, rad = 440 + Math.random() * 620;
      pos[i * 3] = Math.sin(a) * rad;
      pos[i * 3 + 1] = (rad - 420) * 0.42 + Math.random() * 46;
      pos[i * 3 + 2] = Math.cos(a) * rad;
      var hue = Math.random();
      var b = 0.12 + Math.random() * Math.random() * 0.38;
      // Soft green / yellow / pink crowd speckles.
      if (hue < 0.34) { base[i * 3] = col[i * 3] = b * 0.35; base[i * 3 + 1] = col[i * 3 + 1] = b * 0.95; base[i * 3 + 2] = col[i * 3 + 2] = b * 0.7; }
      else if (hue < 0.62) { base[i * 3] = col[i * 3] = b * 1.0; base[i * 3 + 1] = col[i * 3 + 1] = b * 0.85; base[i * 3 + 2] = col[i * 3 + 2] = b * 0.35; }
      else { base[i * 3] = col[i * 3] = b * 1.0; base[i * 3 + 1] = col[i * 3 + 1] = b * 0.55; base[i * 3 + 2] = col[i * 3 + 2] = b * 0.68; }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 16, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    }));
    this.arena.add(pts);
    this.crowd = { geo: geo, col: col, base: base, n: N };
  };

  function particles(n, mat, parent) {
    var pos = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) pos[i * 3 + 1] = -9999;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    parent.add(pts);
    return { geo: geo, pos: pos, vel: new Float32Array(n * 3), life: new Float32Array(n), n: n, next: 0, mat: mat };
  }

  Stage.prototype.buildSparks = function () {
    this.sparks = particles(240, new THREE.PointsMaterial({
      size: 2.6, map: softDot(), color: '#eef4ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }), this.scene);
    this.blood = particles(260, new THREE.PointsMaterial({
      size: 2.4, map: softDot(), color: '#7a0a0a', transparent: true, opacity: 0.95, depthWrite: false
    }), this.arena);
  };

  Stage.prototype.emit = function (S, p, v, life) {
    var i = S.next; S.next = (S.next + 1) % S.n;
    S.pos[i * 3] = p.x; S.pos[i * 3 + 1] = p.y; S.pos[i * 3 + 2] = p.z;
    S.vel[i * 3] = v.x; S.vel[i * 3 + 1] = v.y; S.vel[i * 3 + 2] = v.z;
    S.life[i] = life;
  };

  Stage.prototype.spray = function (p, dx, n, power) {
    var v = new THREE.Vector3();
    for (var k = 0; k < n; k++) {
      var sp = 40 + Math.random() * 90 * (0.6 + power * 0.5);
      v.set(dx * sp * (0.6 + Math.random() * 0.6), -10 + Math.random() * 70, (Math.random() - 0.5) * 80);
      this.emit(this.sparks, p, v, 0.4 + Math.random() * 0.5);
    }
  };

  Stage.prototype.bleed = function (p, dx, n) {
    var lp = this.arena.worldToLocal(p.clone()), v = new THREE.Vector3(), ay = -this.arena.rotation.y;
    for (var k = 0; k < n; k++) {
      v.set(dx * (30 + Math.random() * 60), Math.random() * 40, (Math.random() - 0.5) * 40).applyAxisAngle(UP, ay);
      this.emit(this.blood, lp, v, 40);
    }
  };

  Stage.prototype.clearMarks = function () {
    var B = this.blood;
    for (var i = 0; i < B.n; i++) { B.life[i] = 0; B.pos[i * 3 + 1] = -9999; }
    B.geo.attributes.position.needsUpdate = true;
  };

  Stage.prototype.setTheme = function () {
    var bg = cssVar('--stage', '#0b0d12'), acc = cssVar('--accent', '#2f6fd4');
    var a = cssVar('--a', '#2f6fd4'), b = cssVar('--b', '#d62828');
    this.scene.background.set(bg);
    this.scene.fog.color.set(bg);
    this.accent = acc;
    this.floorTex.userData.redraw();
    this.shaft.material.color.set('#ffe8c4').lerp(new THREE.Color(acc), 0.25);
    if (this.cornerA) this.cornerA.color.set(a);
    if (this.cornerB) this.cornerB.color.set(b);
  };

  Stage.prototype.focus = function (point, o) {
    o = o || {};
    this.macro = {
      p: point.clone(), t0: performance.now(),
      att: o.att || 140, hold: o.hold || 280, rel: o.rel || 700,
      dist: o.dist || 92, fov: o.fov || 21, lift: o.lift == null ? 5 : o.lift,
      side: o.side != null ? o.side : (Math.random() - 0.5) * 1.0
    };
  };

  var HEAVY = { cross: 1, hook: 1, overhand: 1, uppercut: 1, kick: 1, bodykick: 1, knee: 1, elbow: 1 };
  var BODY = { bodykick: 1, lowkick: 1, calf: 1, knee: 1, teep: 1 };

  Stage.prototype.impact = function (fig, power, move) {
    var head = !BODY[move] && move !== 'ground';
    var p = head || move === 'ground' ? fig.headWorld(new THREE.Vector3()) : fig.chestWorld(new THREE.Vector3());
    if (move === 'lowkick' || move === 'calf') p.y = 30;
    fig.hitFlash();
    fig.knock(Math.min(2.2, power), head ? 'head' : move === 'ground' ? 'ground' : 'body');
    this.spray(p, -fig.face, Math.round(5 + power * 9), power);
    if ((head || move === 'ground') && fig.cond < 0.62 && power > 0.85 && Math.random() < 0.6) this.bleed(p, -fig.face, Math.round(3 + power * 5));
    this.shake = Math.max(this.shake, 0.6 + power * 1.6);
    var t = performance.now();
    if (HEAVY[move] && power > 1.0 && t - this.lastMacro > 2400 && Math.random() < 0.5) {
      this.lastMacro = t;
      this.focus(p);
    }
  };

  Stage.prototype.rocked = function (fig) {
    var p = fig.headWorld(new THREE.Vector3());
    this.lastMacro = performance.now();
    this.shake = Math.max(this.shake, 3);
    this.focus(p, { att: 160, hold: 700, rel: 800, dist: 105, fov: 22 });
  };

  Stage.prototype.knockout = function (fig) {
    var p = fig.headWorld(new THREE.Vector3());
    fig.hitFlash();
    fig.knock(2.6, 'head');
    this.spray(p, -fig.face, 34, 2.4);
    this.bleed(p, -fig.face, 12);
    this.shake = 5.5;
    this.lastMacro = performance.now();
    this.focus(p, { att: 120, hold: 1300, rel: 1100, dist: 78, fov: 19 });
  };

  Stage.prototype.hero = function (fig) {
    var p = fig.chestWorld(new THREE.Vector3());
    this.lastMacro = performance.now();
    this.focus(p, { att: 800, hold: 3200, rel: 1400, dist: 250, fov: 26, lift: 4, side: fig.face * 0.45 });
    this.macro.follow = fig;
    this.macro.followY = 6;
  };

  Stage.prototype.resize = function () {
    var w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) { this.w = 0; return; }
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  function stepParticles(S, dt, floorStick) {
    for (var n = 0; n < S.n; n++) {
      if (S.life[n] <= 0) continue;
      S.life[n] -= dt;
      if (S.life[n] <= 0) { S.pos[n * 3 + 1] = -9999; continue; }
      if (S.vel[n * 3 + 1] === 0 && S.pos[n * 3 + 1] <= 0.6) continue;
      S.vel[n * 3 + 1] -= 260 * dt;
      S.pos[n * 3] += S.vel[n * 3] * dt;
      S.pos[n * 3 + 1] += S.vel[n * 3 + 1] * dt;
      S.pos[n * 3 + 2] += S.vel[n * 3 + 2] * dt;
      if (S.pos[n * 3 + 1] < 0.5) {
        S.pos[n * 3 + 1] = 0.5;
        if (floorStick) { S.vel[n * 3] = S.vel[n * 3 + 1] = S.vel[n * 3 + 2] = 0; }
        else { S.vel[n * 3] *= 0.3; S.vel[n * 3 + 2] *= 0.3; S.vel[n * 3 + 1] = 0; }
      }
    }
    S.geo.attributes.position.needsUpdate = true;
  }

  Stage.prototype.render = function (now) {
    this.resize();
    if (!this.w) return;
    var dt = this.last ? Math.min(0.05, Math.max(0, now - this.last) / 1000) : 0.016;
    this.last = now;
    var f = this.figures, cx = 0, sep = 96, ground = false;
    if (f.length === 2) {
      cx = (f[0].x + f[1].x) / 2;
      sep = Math.abs(f[0].x - f[1].x);
      ground = f[0].pose.y > -30 || f[1].pose.y > -30;
    }
    this.groundK = lerp(this.groundK, ground ? 1 : 0, 1 - Math.exp(-dt * 3));
    var gk = this.groundK;

    // Slow cage orbit for camera interest; fighters keep planted feet.
    var circ = !ground && sep > 70 && sep < 150 ? Math.sin(now / 5600) * 0.09 + Math.sin(now / 2100) * 0.025 : 0;
    this.yawV = lerp(this.yawV, circ, 1 - Math.exp(-dt * 1.8));
    this.arena.rotation.y += this.yawV * dt;
    for (var fi = 0; fi < f.length; fi++) f[fi].strafe = 0;

    var sway = Math.sin(now / 7000) * 0.34 + Math.sin(now / 2900) * 0.05;
    var aspect = this.w / this.h;
    var radius = (300 + Math.max(0, sep - 96) * 1.2 - gk * 36) * Math.max(1, 1.85 / aspect);
    var base = this._base.set(cx * 0.9 + Math.sin(sway) * radius, 98 - gk * 32, Math.cos(sway) * radius);
    var baseT = this._baseT.set(cx, 50 - gk * 30, 0);
    var fov = 30;

    var m = this.macro, k = 0;
    if (m) {
      var e = now - m.t0;
      if (e < m.att) k = easeInOut(e / m.att);
      else if (e < m.att + m.hold) k = 1;
      else if (e < m.att + m.hold + m.rel) k = 1 - easeInOut((e - m.att - m.hold) / m.rel);
      else this.macro = m = null;
      if (m && m.follow) {
        m.follow.chestWorld(m.p);
        m.p.y += m.followY;
      }
      if (m && k > 0) {
        var a = sway + m.side;
        this._mp.set(m.p.x + Math.sin(a) * m.dist, m.p.y + m.lift, m.p.z + Math.cos(a) * m.dist);
        base.lerp(this._mp, k);
        baseT.lerp(m.p, k);
        fov = lerp(30, m.fov, k);
      }
    }
    var rate = m ? 11 : 3.5, s = 1 - Math.exp(-dt * rate);
    this.camPos.lerp(base, s);
    this.lookAt.lerp(baseT, s);
    var cam = this.camera, sh = this.shake;
    cam.position.set(this.camPos.x + (Math.random() - 0.5) * sh * 0.6, this.camPos.y + (Math.random() - 0.5) * sh * 0.6, this.camPos.z);
    cam.lookAt(this.lookAt.x + (Math.random() - 0.5) * sh, this.lookAt.y + (Math.random() - 0.5) * sh, this.lookAt.z);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * s; cam.updateProjectionMatrix(); }
    this.shake *= Math.exp(-dt * 8);

    var cl = Math.hypot(cam.position.x, cam.position.z) || 1, cxn = cam.position.x / cl, czn = cam.position.z / cl, yaw = this.arena.rotation.y;
    for (var pi = 0; pi < this.posts.length; pi++) {
      var wa = this.posts[pi].a + yaw;
      this.posts[pi].g.visible = Math.sin(wa) * cxn + Math.cos(wa) * czn < 0.32;
    }

    var C = this.crowd;
    for (var q = 0; q < 2; q++) {
      if (Math.random() < 0.35) {
        var j = (Math.random() * C.n) | 0;
        C.col[j * 3] = C.col[j * 3 + 1] = C.col[j * 3 + 2] = 1.4;
      }
    }
    for (var i = 0; i < C.n * 3; i++) C.col[i] += (C.base[i] - C.col[i]) * Math.min(1, dt * 7);
    C.geo.attributes.color.needsUpdate = true;

    stepParticles(this.sparks, dt, false);
    stepParticles(this.blood, dt, true);

    this.renderer.render(this.scene, cam);
  };

  root.FightArena3D = { supported: supported, Stage: Stage, Figure: Figure };
})(this);
