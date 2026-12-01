/* Home hero: Indian kushti (akhara) sand pit — hover to orbit. */
(function (root) {
  'use strict';

  var THREE = root.THREE;
  if (!THREE) return;

  var stage, canvas, renderer, scene, camera, pit, dust, heat;
  var sandMesh = null;
  var sandBase = null;
  var target = { th: 0.35, ph: 0.48 };
  var cur = { th: 0.35, ph: 0.48 };
  var hovering = false;
  var reduced = false;
  var raf = 0;
  var clock = { t: 0 };
  var look = new THREE.Vector3(0, 0.05, 0);
  var sandMat = null;
  var CAM_R = 11.2;

  function tex(draw, w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }

  function sandMaps() {
    var color = tex(function (ctx, w, h) {
      var g = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.05, w * 0.5, h * 0.5, w * 0.55);
      g.addColorStop(0, '#ecc48a');
      g.addColorStop(0.35, '#d4a060');
      g.addColorStop(0.7, '#b8793f');
      g.addColorStop(1, '#8a5228');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (var i = 0; i < 28000; i++) {
        var x = Math.random() * w, y = Math.random() * h;
        var r = 0.35 + Math.random() * 1.8;
        var tone = 95 + Math.random() * 120;
        var a = 0.06 + Math.random() * 0.32;
        ctx.fillStyle = 'rgba(' + (tone + 35) + ',' + (tone * 0.7) + ',' + (tone * 0.36) + ',' + a + ')';
        ctx.fillRect(x, y, r, r * (0.45 + Math.random()));
      }
      ctx.globalAlpha = 0.14;
      for (var k = 0; k < 40; k++) {
        ctx.beginPath();
        ctx.ellipse(
          w * (0.18 + Math.random() * 0.64),
          h * (0.18 + Math.random() * 0.64),
          5 + Math.random() * 22,
          2 + Math.random() * 9,
          Math.random() * Math.PI,
          0, Math.PI * 2
        );
        ctx.fillStyle = Math.random() > 0.5 ? '#5e3418' : '#f3d09a';
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(78, 40, 16, 0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, w * 0.15, 0, Math.PI * 2);
      ctx.stroke();
    }, 1024, 1024);

    var bump = tex(function (ctx, w, h) {
      ctx.fillStyle = '#787878';
      ctx.fillRect(0, 0, w, h);
      for (var i = 0; i < 32000; i++) {
        var v = 55 + (Math.random() * 140) | 0;
        ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
        ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.2, 1 + Math.random());
      }
    }, 512, 512);
    bump.encoding = THREE.LinearEncoding;

    color.repeat.set(1.2, 1.2);
    bump.repeat.set(3.2, 3.2);
    return { color: color, bump: bump };
  }

  function makeLabel() {
    var c = document.createElement('canvas');
    c.width = 1024; c.height = 256;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 1024, 256);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(58, 30, 12, 0.58)';
    ctx.font = '700 88px Outfit, system-ui, sans-serif';
    ctx.fillText('FIGHTCHAINS', 512, 112);
    ctx.font = '600 26px Outfit, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(110, 66, 26, 0.5)';
    ctx.fillText('AKHARA  ·  KUSHTI', 512, 176);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    var m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.85 });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.04;
    return mesh;
  }

  function makeDust() {
    var n = 1400;
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(n * 3);
    var vel = new Float32Array(n * 3);
    var col = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var r = Math.sqrt(Math.random()) * 2.2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = 0.02 + Math.random() * 0.85;
      pos[i * 3 + 2] = Math.sin(a) * r;
      vel[i * 3] = (Math.random() - 0.5) * 0.18;
      vel[i * 3 + 1] = 0.05 + Math.random() * 0.14;
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.18;
      var warm = 0.78 + Math.random() * 0.22;
      col[i * 3] = warm;
      col[i * 3 + 1] = warm * 0.7;
      col[i * 3 + 2] = warm * 0.38;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.userData.vel = vel;
    var mat = new THREE.PointsMaterial({
      size: 0.048,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    });
    return new THREE.Points(geo, mat);
  }

  function makeHeat() {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(128, 128, 20, 128, 128, 120);
    g.addColorStop(0, 'rgba(255, 210, 140, 0.35)');
    g.addColorStop(0.55, 'rgba(230, 160, 80, 0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    var m = new THREE.MeshBasicMaterial({
      map: t, transparent: true, depthWrite: false, opacity: 0.55,
      blending: THREE.AdditiveBlending
    });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.08;
    return mesh;
  }

  function buildPit() {
    var g = new THREE.Group();
    var maps = sandMaps();
    sandMat = new THREE.MeshStandardMaterial({
      map: maps.color,
      bumpMap: maps.bump,
      bumpScale: 0.07,
      roughness: 0.9,
      metalness: 0.04,
      color: '#d8a66c',
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 1
    });

    var sandGeo = new THREE.CircleGeometry(2.55, 128);
    sandBase = new Float32Array(sandGeo.attributes.position.count);
    var pos = sandGeo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), z = pos.getY(i);
      var d = Math.sqrt(x * x + z * z) / 2.55;
      var z0 = -0.1 * d * d;
      pos.setZ(i, z0);
      sandBase[i] = z0;
    }
    sandGeo.computeVertexNormals();
    sandMesh = new THREE.Mesh(sandGeo, sandMat);
    sandMesh.rotation.x = -Math.PI / 2;
    sandMesh.receiveShadow = true;
    g.add(sandMesh);

    heat = makeHeat();
    g.add(heat);
    dust = makeDust();
    g.add(dust);
    g.add(makeLabel());
    return g;
  }

  function lights(s) {
    s.add(new THREE.HemisphereLight('#fff4e0', '#7a5230', 0.9));
    var sun = new THREE.DirectionalLight('#ffe6b8', 1.2);
    sun.position.set(5.5, 9, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 30;
    sun.shadow.camera.left = -8;
    sun.shadow.camera.right = 8;
    sun.shadow.camera.top = 8;
    sun.shadow.camera.bottom = -8;
    sun.shadow.bias = -0.0005;
    s.add(sun);
    var rim = new THREE.DirectionalLight('#d7e7ff', 0.22);
    rim.position.set(-4, 3, -5);
    s.add(rim);
    var warm = new THREE.PointLight('#ffc878', 0.55, 12, 2);
    warm.position.set(0.4, 1.6, 0.2);
    s.add(warm);
  }

  function setCam() {
    var r = CAM_R;
    var x = r * Math.sin(cur.ph) * Math.sin(cur.th);
    var y = r * Math.cos(cur.ph) + 0.55;
    var z = r * Math.sin(cur.ph) * Math.cos(cur.th);
    camera.position.set(x, y, z);
    camera.lookAt(look);
  }

  function onMove(e) {
    if (!stage) return;
    var rect = stage.getBoundingClientRect();
    var nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    var ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    target.th = nx * 0.7;
    target.ph = 0.48 + ny * -0.18;
    target.ph = Math.max(0.28, Math.min(0.7, target.ph));
  }

  function onEnter() {
    hovering = true;
    if (stage) stage.classList.add('is-hover');
  }
  function onLeave() {
    hovering = false;
    if (stage) stage.classList.remove('is-hover');
    target.th = 0.35;
    target.ph = 0.48;
  }

  function resize() {
    if (!stage || !renderer) return;
    var w = stage.clientWidth, h = stage.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function tickSand(t) {
    if (!sandMesh || !sandBase) return;
    // Soft undulation without recomputing normals every frame
    if ((t * 20 | 0) % 2 === 0) {
      var pos = sandMesh.geometry.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), y = pos.getY(i);
        var wave = Math.sin(x * 2.8 + t * 1.2) * Math.cos(y * 2.4 - t * 0.9) * 0.018
          + Math.sin((x + y) * 4.6 + t * 1.8) * 0.008;
        pos.setZ(i, sandBase[i] + wave);
      }
      pos.needsUpdate = true;
    }

    if (sandMat) {
      sandMat.bumpScale = 0.06 + Math.sin(t * 1.7) * 0.025;
      sandMat.emissive = sandMat.emissive || new THREE.Color('#000000');
      sandMat.emissive.setRGB(0.08 + Math.sin(t * 1.1) * 0.03, 0.045, 0.015);
      if (sandMat.map) {
        sandMat.map.offset.x = Math.sin(t * 0.14) * 0.018;
        sandMat.map.offset.y = Math.cos(t * 0.11) * 0.016;
        sandMat.map.rotation = Math.sin(t * 0.05) * 0.02;
      }
      if (sandMat.bumpMap) {
        sandMat.bumpMap.offset.x = t * 0.022;
        sandMat.bumpMap.offset.y = -t * 0.018;
      }
    }
  }

  function tickDust(dt) {
    if (!dust) return;
    var pos = dust.geometry.attributes.position.array;
    var vel = dust.geometry.userData.vel;
    for (var i = 0; i < vel.length / 3; i++) {
      var ix = i * 3;
      pos[ix] += vel[ix] * dt;
      pos[ix + 1] += vel[ix + 1] * dt;
      pos[ix + 2] += vel[ix + 2] * dt;
      var rr = pos[ix] * pos[ix] + pos[ix + 2] * pos[ix + 2];
      if (pos[ix + 1] > 0.7 || rr > 5.2) {
        var a = Math.random() * Math.PI * 2;
        var r = Math.sqrt(Math.random()) * 2.0;
        pos[ix] = Math.cos(a) * r;
        pos[ix + 1] = 0.01 + Math.random() * 0.08;
        pos[ix + 2] = Math.sin(a) * r;
      }
    }
    dust.geometry.attributes.position.needsUpdate = true;
    dust.material.opacity = 0.28 + Math.sin(clock.t * 0.9) * 0.12;
    dust.rotation.y += dt * 0.05;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - (clock.prev || now)) / 1000);
    clock.prev = now;
    clock.t += dt;
    var t = clock.t;

    if (!hovering && !reduced) {
      target.th = 0.35 + Math.sin(t * 0.22) * 0.28;
      target.ph = 0.48 + Math.sin(t * 0.16) * 0.03;
    }

    var k = hovering ? 0.12 : 0.04;
    cur.th += (target.th - cur.th) * k;
    cur.ph += (target.ph - cur.ph) * k;
    setCam();

    if (!reduced) {
      tickSand(t);
      tickDust(dt);
      if (heat) {
        heat.material.opacity = 0.35 + Math.sin(t * 1.3) * 0.18;
        heat.scale.setScalar(1 + Math.sin(t * 0.7) * 0.04);
        heat.rotation.z = Math.sin(t * 0.25) * 0.08;
      }
    }

    if (pit) pit.rotation.y = Math.sin(t * 0.06) * 0.015;
    renderer.render(scene, camera);
  }

  function mount(el) {
    if (!el || !THREE) return false;
    stage = el;
    canvas = el.querySelector('canvas') || document.createElement('canvas');
    if (!canvas.parentNode) el.appendChild(canvas);

    reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    lights(scene);
    pit = buildPit();
    scene.add(pit);
    setCam();

    stage.addEventListener('pointerenter', onEnter);
    stage.addEventListener('pointerleave', onLeave);
    stage.addEventListener('pointermove', onMove);
    root.addEventListener('resize', resize);
    resize();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
    return true;
  }

  function init() {
    var el = document.getElementById('akhara-stage');
    if (!el) return false;
    return mount(el);
  }

  root.Kushti = { init: init, mount: mount, resize: resize };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
