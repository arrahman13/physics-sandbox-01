/* GravityWorks — Physics Sandbox
   Vanilla JS 2D physics (verlet position-based dynamics), zero dependencies,
   fully offline. Bodies are particles + distance constraints; collisions are
   point/point with a spatial hash, point/ground and point/walls. */
(function () {
  'use strict';

  var W = 1280, H = 720, GROUND = 660;
  var cv = document.getElementById('cv');
  var ctx = cv.getContext('2d');
  var DPR = Math.min(window.devicePixelRatio || 1, 2);

  // ---------- state ----------
  var particles = [];   // {x,y,px,py,r,invM,body}
  var links = [];       // {a,b,rest,stiff}
  var bodies = [];      // {kind,pts,color,label,extra}
  var fx = [];          // {x,y,vx,vy,life,maxLife,size,color,grav,kind}
  var tool = 'block';
  var paused = false;
  var gravityScale = 1;
  var score = 0, explosions = 0, toppled = 0;
  var shake = 0, shakeX = 0, shakeY = 0;
  var sceneName = 'playground';
  var mouse = { x: -999, y: -999, down: false, grabbed: null, gx: 0, gy: 0 };
  var clouds = [];
  var frame = 0;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function $(id) { return document.getElementById(id); }

  // ---------- particles & links ----------
  function addP(x, y, r, invM, body) {
    var p = { x: x, y: y, px: x, py: y, r: r, invM: invM, body: body || null };
    particles.push(p);
    return p;
  }
  function addL(a, b, stiff) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var l = { a: a, b: b, rest: Math.sqrt(dx * dx + dy * dy) || 0.001, stiff: stiff || 1 };
    links.push(l);
    return l;
  }
  function addBody(kind, pts, color, label, extra) {
    var b = { kind: kind, pts: pts, color: color, label: label || '', extra: extra || {} };
    for (var i = 0; i < pts.length; i++) pts[i].body = b;
    bodies.push(b);
    return b;
  }
  function removeBody(b) {
    for (var i = 0; i < b.pts.length; i++) {
      var p = b.pts[i];
      p.dead = true;
    }
    for (var j = links.length - 1; j >= 0; j--) {
      if (links[j].a.dead || links[j].b.dead) links.splice(j, 1);
    }
    particles = particles.filter(function (p) { return !p.dead; });
    bodies.splice(bodies.indexOf(b), 1);
  }

  // ---------- shape factories ----------
  function makeBox(x, y, w, h, opt) {
    opt = opt || {};
    var hw = w / 2, hh = h / 2, m = opt.mass || 1;
    var inv = 1 / m;
    var pts = [
      addP(x - hw, y - hh, 3, inv), addP(x + hw, y - hh, 3, inv),
      addP(x + hw, y + hh, 3, inv), addP(x - hw, y + hh, 3, inv)
    ];
    addL(pts[0], pts[1]); addL(pts[1], pts[2]); addL(pts[2], pts[3]); addL(pts[3], pts[0]);
    addL(pts[0], pts[2], 0.9); addL(pts[1], pts[3], 0.9);
    return addBody(opt.kind || 'box', pts, opt.color || '#c98a4b', opt.label || '', {
      w: w, h: h, angle: 0, toppled: false, fuse: opt.fuse || 0, fuel: opt.fuel || 0
    });
  }
  function makeBall(x, y, r, opt) {
    opt = opt || {};
    var p = addP(x, y, r, 1 / (opt.mass || 1));
    return addBody('ball', [p], opt.color || pick(['#e5484d', '#0e9bd8', '#f5b301', '#2fb457', '#8b5cf6']), '', { r: r });
  }
  function makeWheel(x, y, r, opt) {
    opt = opt || {};
    var hub = addP(x, y, 7, 1 / (opt.mass || 2));
    var rim = [], n = 8;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2;
      rim.push(addP(x + Math.cos(a) * r, y + Math.sin(a) * r, 5, 1 / (opt.mass || 2)));
    }
    for (var j = 0; j < n; j++) {
      addL(hub, rim[j], 1);
      addL(rim[j], rim[(j + 1) % n], 1);
      addL(rim[j], rim[(j + 4) % n], 0.8);
    }
    var b = addBody('wheel', [hub].concat(rim), '#2b2f36', '', { r: r, hub: hub, rim: rim, motor: opt.motor || 0 });
    b.extra.hub = hub; b.extra.rim = rim;
    return b;
  }
  function makeRocket(x, y, opt) {
    opt = opt || {};
    var b = makeBox(x, y, 30, 54, { kind: 'rocket', color: '#e8eef2', mass: 1.2, fuel: 100 });
    b.extra.thrust = 0;
    return b;
  }
  function makeTNT(x, y, fuseSec) {
    var b = makeBox(x, y, 36, 36, { kind: 'tnt', color: '#d43d2a', mass: 1, fuse: fuseSec || 0.9 });
    b.extra.fuse = fuseSec || 0.9;
    return b;
  }
  function makeCar(x, y, withRocket) {
    var chassis = makeBox(x, y - 18, 96, 26, { kind: 'car', color: '#ff7a1a', mass: 2 });
    var w1 = makeWheel(x - 32, y + 8, 24, { mass: 1.5, motor: 1 });
    var w2 = makeWheel(x + 32, y + 8, 24, { mass: 1.5, motor: 1 });
    addL(chassis.pts[3], w1.extra.hub, 1);
    addL(chassis.pts[2], w2.extra.hub, 1);
    addL(chassis.pts[0], w1.extra.hub, 1);
    addL(chassis.pts[1], w2.extra.hub, 1);
    var rocket = null;
    if (withRocket) {
      rocket = makeRocket(x - 8, y - 58);
      addL(rocket.pts[2], chassis.pts[0], 0.95);
      addL(rocket.pts[3], chassis.pts[1], 0.95);
    }
    chassis.extra.car = { wheels: [w1, w2], rocket: rocket };
    return chassis;
  }
  function makeDominoRow(x, y, n, gap, dir) {
    dir = dir || 1;
    for (var i = 0; i < n; i++) {
      makeBox(x + i * gap * dir, y - 22, 10, 44, { kind: 'domino', color: pick(['#2fb457', '#f5b301', '#0e9bd8', '#e5484d']), mass: 0.6 });
    }
  }
  function makeTower(x, baseY, floors) {
    // Floors spaced exactly one box-height apart (44) so boxes touch and the
    // tower stands on its own; the old 46 spacing left a 2px gap per floor
    // and the offset floors made it pancake by itself within half a second.
    for (var f = 0; f < floors; f++) {
      var y = baseY - 22 - f * 44;
      makeBox(x - 23, y, 46, 44, { kind: 'box', color: f % 3 === 0 ? '#c98a4b' : (f % 3 === 1 ? '#b5773a' : '#d9a05b'), mass: 1 });
      makeBox(x + 23, y, 46, 44, { kind: 'box', color: f % 3 === 0 ? '#b5773a' : (f % 3 === 1 ? '#d9a05b' : '#c98a4b'), mass: 1 });
      if (f % 3 === 2) makeBox(x, y - 22, 96, 12, { kind: 'beam', color: '#8d99ae', mass: 1 });
    }
  }
  function makeWreckingBall(ax, ay, len, r) {
    var anchor = addP(ax, ay, 2, 0); // fixed
    var ball = makeBall(ax + len * 0.4, ay + len, r || 30, { mass: 8, color: '#3a3f47' });
    var prev = anchor, segs = 8;
    for (var i = 1; i <= segs; i++) {
      var t = i / segs;
      var px = ax + (ball.pts[0].x - ax) * t, py = ay + (ball.pts[0].y - ay) * t;
      var p = (i === segs) ? ball.pts[0] : addP(px, py, 3, 1);
      var lk = addL(prev, p, 1);
      lk.chain = true; // drawn as a steel chain, not a body edge
      prev = p;
    }
    // give it a gentle swing toward the tower: velocity is x - px, so px
    // ABOVE x pushes it left (the old px -= 8 pushed it right, away)
    ball.pts[0].px += 8;
    return ball;
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  // ---------- fx ----------
  function spawnFx(x, y, n, opt) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = rand(opt.sp0 || 0.5, opt.sp1 || 3);
      fx.push({
        x: x + rand(-4, 4), y: y + rand(-4, 4),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (opt.up || 0),
        life: 0, maxLife: rand(opt.l0 || 20, opt.l1 || 50),
        size: rand(opt.s0 || 2, opt.s1 || 5),
        color: pick(opt.colors), grav: opt.grav == null ? 0.12 : opt.grav, kind: opt.kind || 'dot'
      });
    }
  }
  function explode(x, y) {
    explosions++;
    score += 100;
    shake = 14;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (p.invM === 0) continue;
      var dx = p.x - x, dy = p.y - y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 280 && d > 1) {
        var f = (1 - d / 280) * 26;
        p.x += (dx / d) * f; p.y += (dy / d) * f - 4;
      }
    }
    spawnFx(x, y, 34, { colors: ['#ffdd55', '#ff7a1a', '#e5484d', '#fff3b0'], sp0: 2, sp1: 9, s0: 3, s1: 9, l0: 18, l1: 45, grav: 0.05, up: 1 });
    spawnFx(x, y, 16, { colors: ['#5a5a5a', '#8a8a8a', '#3d3d3d'], sp0: 0.5, sp1: 2.5, s0: 5, s1: 12, l0: 40, l1: 90, grav: -0.04, up: 1.5 });
    toast('BOOM! +' + 100 + ' pts');
  }

  // ---------- physics step ----------
  var GRAV = 1400; // px/s^2
  function substep(dt) {
    var g = GRAV * gravityScale * dt * dt;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (p.invM === 0) continue;
      var vx = (p.x - p.px) * 0.995, vy = (p.y - p.py) * 0.995;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + g;
    }
    // motors: spin wheel rims
    for (var b = 0; b < bodies.length; b++) {
      var bd = bodies[b];
      if (bd.kind === 'wheel' && bd.extra.motor) {
        var hub = bd.extra.hub, rim = bd.extra.rim, sp = 1.6;
        for (var r = 0; r < rim.length; r++) {
          var rp = rim[r];
          var dx = rp.x - hub.x, dy = rp.y - hub.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
          rp.x += (-dy / d) * sp; rp.y += (dx / d) * sp;
        }
      }
      if (bd.kind === 'rocket' && bd.extra.fuel > 0 && !paused) {
        var pts = bd.pts;
        var cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
        var cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
        var tx = (pts[0].x + pts[1].x) / 2, ty = (pts[0].y + pts[1].y) / 2;
        var ux = cx - tx, uy = cy - ty, ul = Math.sqrt(ux * ux + uy * uy) || 1;
        ux /= ul; uy /= ul; // up vector (top -> bottom is down, so thrust is -up of body? body top is pts0/1)
        // thrust points from bottom to top: up = top-center - center
        var thx = tx - cx, thy = ty - cy, tl = Math.sqrt(thx * thx + thy * thy) || 1;
        thx /= tl; thy /= tl;
        for (var q = 0; q < pts.length; q++) {
          pts[q].x += thx * 1.5; pts[q].y += thy * 1.5;
        }
        bd.extra.fuel -= 0.35;
        var nx = (pts[2].x + pts[3].x) / 2, ny = (pts[2].y + pts[3].y) / 2;
        spawnFx(nx, ny, 2, { colors: ['#ffdd55', '#ff7a1a', '#fff3b0'], sp0: 0.5, sp1: 2, s0: 2, s1: 6, l0: 10, l1: 26, grav: 0, up: 0 });
      } else if (bd.kind === 'rocket') {
        bd.extra.fuel = Math.min(100, bd.extra.fuel + 0.08);
      }
      if (bd.kind === 'tnt') {
        bd.extra.fuse -= dt;
        if (bd.extra.fuse <= 0) {
          var c = bodyCenter(bd);
          removeBody(bd);
          explode(c.x, c.y);
          b--;
        }
      }
    }
    // constraints
    for (var it = 0; it < 10; it++) {
      for (var j = 0; j < links.length; j++) {
        var l = links[j], a = l.a, bb = l.b;
        var dx = bb.x - a.x, dy = bb.y - a.y;
        var d = Math.sqrt(dx * dx + dy * dy) || 0.0001;
        var diff = (d - l.rest) / d;
        var w = a.invM + bb.invM;
        if (w === 0) continue;
        var corr = diff * l.stiff;
        a.x += dx * corr * (a.invM / w); a.y += dy * corr * (a.invM / w);
        bb.x -= dx * corr * (bb.invM / w); bb.y -= dy * corr * (bb.invM / w);
      }
    }
    collide();
  }
  function bodyCenter(b) {
    var x = 0, y = 0;
    for (var i = 0; i < b.pts.length; i++) { x += b.pts[i].x; y += b.pts[i].y; }
    return { x: x / b.pts.length, y: y / b.pts.length };
  }
  function collide() {
    // ground / walls / ceiling
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (p.invM === 0) continue;
      if (p.y > GROUND - p.r) {
        var vy = p.y - p.py;
        p.y = GROUND - p.r;
        p.px = p.x - (p.x - p.px) * 0.6; // ground friction
        if (vy > 6) spawnFx(p.x, p.y + p.r - 2, 2, { colors: ['#d8c49a', '#c9b285'], sp0: 0.3, sp1: 1.2, s0: 2, s1: 4, l0: 12, l1: 26, grav: 0.05 });
      }
      if (p.x < p.r) { p.x = p.r; }
      if (p.x > W - p.r) { p.x = W - p.r; }
      if (p.y < p.r) { p.y = p.r; }
    }
    // point-point via spatial hash
    var cell = 44, grid = {};
    for (var j = 0; j < particles.length; j++) {
      var q = particles[j];
      var key = ((q.x / cell) | 0) + ':' + ((q.y / cell) | 0);
      (grid[key] = grid[key] || []).push(q);
    }
    for (var k = 0; k < particles.length; k++) {
      var a = particles[k];
      var cx = (a.x / cell) | 0, cy = (a.y / cell) | 0;
      for (var ox = -1; ox <= 1; ox++) {
        for (var oy = -1; oy <= 1; oy++) {
          var bucket = grid[(cx + ox) + ':' + (cy + oy)];
          if (!bucket) continue;
          for (var m = 0; m < bucket.length; m++) {
            var b = bucket[m];
            if (b === a) continue;
            var dx = b.x - a.x, dy = b.y - a.y;
            var rr = a.r + b.r, d2 = dx * dx + dy * dy;
            if (d2 < rr * rr && d2 > 0.0001) {
              var d = Math.sqrt(d2), overlap = (rr - d) / d;
              var w = a.invM + b.invM;
              if (w === 0) continue;
              var push = overlap * 0.5;
              a.x -= dx * push * (a.invM / w); a.y -= dy * push * (a.invM / w);
              b.x += dx * push * (b.invM / w); b.y += dy * push * (b.invM / w);
            }
          }
        }
      }
    }
  }

  // ---------- scenes ----------
  function clearWorld() {
    particles = []; links = []; bodies = []; fx = [];
  }
  function scenePlayground() {
    makeTower(230, GROUND, 6);
    makeWreckingBall(230, 90, 300, 30);
    makeCar(620, GROUND - 30, true);
    makeDominoRow(880, GROUND, 14, 30, 1);
    makeBall(860, GROUND - 120, 20);
    makeBall(1060, GROUND - 60, 16);
    makeBox(1080, GROUND - 100, 46, 44, { color: '#c98a4b' });
    makeBox(1126, GROUND - 100, 46, 44, { color: '#b5773a' });
    makeBox(1103, GROUND - 145, 92, 12, { kind: 'beam', color: '#8d99ae' });
    // ramp
    for (var i = 0; i < 5; i++) {
      makeBox(500 + i * 40, GROUND - 12 - i * 14, 44, 12, { kind: 'beam', color: '#8d99ae', mass: 0.01 });
      // pin ramp planks in place by zeroing inverse mass
      var bp = bodies[bodies.length - 1];
      for (var q = 0; q < bp.pts.length; q++) bp.pts[q].invM = 0;
    }
  }
  function sceneTower() {
    makeTower(560, GROUND, 12);
    makeTower(760, GROUND, 8);
    makeWreckingBall(640, 80, 420, 34);
    makeBall(200, GROUND - 40, 22);
    makeBall(1080, GROUND - 40, 18);
  }
  function sceneCar() {
    makeCar(220, GROUND - 30, true);
    // jump ramp
    for (var i = 0; i < 6; i++) {
      makeBox(420 + i * 42, GROUND - 12 - i * 16, 46, 12, { kind: 'beam', color: '#8d99ae' });
      var bp = bodies[bodies.length - 1];
      for (var q = 0; q < bp.pts.length; q++) bp.pts[q].invM = 0;
    }
    // landing platform + stack to smash
    makeBox(880, GROUND - 23, 46, 44, { color: '#c98a4b' });
    makeBox(926, GROUND - 23, 46, 44, { color: '#b5773a' });
    makeBox(903, GROUND - 68, 92, 12, { kind: 'beam', color: '#8d99ae' });
    makeBox(880, GROUND - 90, 46, 44, { color: '#d9a05b' });
    makeBox(926, GROUND - 90, 46, 44, { color: '#c98a4b' });
    // long fuse: the car must reach it first — it must not blow up on its own timer
    makeTNT(990, GROUND - 20, 3.0);
  }
  function sceneDomino() {
    // winding rally: straight rows + a turn
    makeDominoRow(120, GROUND, 26, 30, 1);
    makeDominoRow(120, GROUND - 90, 26, 30, 1); // second level on a shelf
    for (var i = 0; i < 26; i++) {
      makeBox(120 + i * 30, GROUND - 96, 34, 10, { kind: 'beam', color: '#8d99ae' });
      var bp = bodies[bodies.length - 1];
      for (var q = 0; q < bp.pts.length; q++) bp.pts[q].invM = 0;
    }
    // trigger ball at the top of a slope
    makeBall(110, GROUND - 160, 20);
    makeDominoRow(900, GROUND, 12, 30, 1);
    // long fuse: the chain reaction must reach it first
    makeTNT(1180, GROUND - 20, 3.0);
  }
  function sceneBridge() {
    // pillars — heavy (mass 2) so the deck's weight doesn't tip them over
    var topL = null, topR = null;
    for (var i = 0; i < 5; i++) {
      topL = makeBox(430, GROUND - 23 - i * 46, 46, 44, { color: '#9aa5b1', mass: 2 });
      topR = makeBox(850, GROUND - 23 - i * 46, 46, 44, { color: '#9aa5b1', mass: 2 });
    }
    // plank bridge: planks rest exactly on the pillar tops (top edge of the
    // top pillar box is GROUND-229, so plank centre is GROUND-235) and are
    // linked edge-to-edge into one deck that sags and avalanches under load
    var planks = [];
    for (var j = 0; j < 9; j++) {
      planks.push(makeBox(478 + j * 46, GROUND - 235, 44, 12, { kind: 'beam', color: '#c98a4b' }));
    }
    for (var k = 0; k < planks.length - 1; k++) {
      addL(planks[k].pts[1], planks[k + 1].pts[0], 0.7);
      addL(planks[k].pts[2], planks[k + 1].pts[3], 0.7);
    }
    addL(planks[0].pts[0], topL.pts[1], 0.5);
    addL(planks[0].pts[3], topL.pts[2], 0.5);
    addL(planks[8].pts[1], topR.pts[0], 0.5);
    addL(planks[8].pts[2], topR.pts[3], 0.5);
    // heavy steel ball above the bridge, held then dropped by gravity
    makeBall(664, GROUND - 420, 30, { mass: 10, color: '#3a3f47' });
    // a couple of loose balls for the aftermath — NO car here: the
    // auto-driving car used to ram the left pillar and drop the deck
    // before the steel ball ever arrived
    makeBall(180, GROUND - 40, 20);
    makeBall(240, GROUND - 40, 16);
    makeDominoRow(960, GROUND, 8, 30, 1);
  }
  var scenes = {
    playground: scenePlayground, tower: sceneTower, car: sceneCar,
    domino: sceneDomino, bridge: sceneBridge
  };
  var sceneTitles = {
    playground: ['PLAYGROUND', 'Tower + rocket car + dominoes — everything is already moving'],
    tower: ['TOWER SMASH', 'The wrecking ball is swinging — build it taller, then break it'],
    car: ['ROCKET CAR', 'Full throttle over the ramp — smash the stack, mind the TNT'],
    domino: ['DOMINO RALLY', 'One ball, 64 dominoes — watch the chain reaction roll'],
    bridge: ['BRIDGE TEST', 'A 10-ton ball is falling — will your bridge hold?']
  };
  function loadScene(name) {
    sceneName = name;
    clearWorld();
    scenes[name]();
    $('statScene').textContent = name;
    toast(sceneTitles[name][0] + ' — ' + sceneTitles[name][1]);
  }

  // ---------- spawning / tools ----------
  function spawnAt(x, y) {
    if (bodies.length > 150) { removeBody(bodies[0]); }
    switch (tool) {
      case 'block': makeBox(x, y, 46, 44, {}); break;
      case 'beam': makeBox(x, y, 110, 14, { kind: 'beam', color: '#8d99ae' }); break;
      case 'ball': makeBall(x, y, rand(16, 26)); break;
      case 'wheel': makeWheel(x, y, 26); break;
      case 'rocket': makeRocket(x, y); break;
      case 'tnt': makeTNT(x, y); break;
      case 'car': makeCar(x, y, true); break;
      case 'domino': makeDominoRow(x - 150, y, 12, 30, 1); break;
    }
  }
  function nearestBody(x, y, maxD) {
    var best = null, bd = 1e9;
    for (var i = 0; i < bodies.length; i++) {
      var c = bodyCenter(bodies[i]);
      var d = Math.hypot(c.x - x, c.y - y);
      if (d < bd && d < maxD) { bd = d; best = bodies[i]; }
    }
    return best;
  }
  function nearestParticle(x, y, maxD) {
    var best = null, bd = 1e9;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (p.invM === 0) continue;
      var d = Math.hypot(p.x - x, p.y - y);
      if (d < bd && d < maxD) { bd = d; best = p; }
    }
    return best;
  }

  // ---------- input ----------
  function canvasPos(e) {
    var r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }
  cv.addEventListener('pointerdown', function (e) {
    var pos = canvasPos(e);
    mouse.x = pos.x; mouse.y = pos.y; mouse.down = true;
    if (tool === 'grab') {
      mouse.grabbed = nearestParticle(pos.x, pos.y, 60);
    } else if (tool === 'erase') {
      var b = nearestBody(pos.x, pos.y, 70);
      if (b) { removeBody(b); toast('Removed'); }
    } else {
      spawnAt(pos.x, pos.y);
    }
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', function (e) {
    var pos = canvasPos(e);
    mouse.x = pos.x; mouse.y = pos.y;
    if (mouse.down && mouse.grabbed) {
      mouse.gx = pos.x; mouse.gy = pos.y;
    }
  });
  cv.addEventListener('pointerup', function () { mouse.down = false; mouse.grabbed = null; });
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.querySelectorAll('[data-tool]').forEach(function (btn) {
    btn.addEventListener('click', function () { setTool(btn.getAttribute('data-tool')); });
  });
  document.querySelectorAll('[data-scene]').forEach(function (btn) {
    btn.addEventListener('click', function () { loadScene(btn.getAttribute('data-scene')); });
  });
  function setTool(t) {
    tool = t;
    document.querySelectorAll('[data-tool]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tool') === t);
    });
    cv.style.cursor = (t === 'grab') ? 'grab' : (t === 'erase') ? 'not-allowed' : 'crosshair';
  }
  $('btnPause').addEventListener('click', togglePause);
  $('btnClear').addEventListener('click', function () { clearWorld(); toast('World cleared — build something new'); });
  $('grav').addEventListener('input', function (e) {
    gravityScale = parseFloat(e.target.value);
    $('hudGrav').textContent = gravityScale.toFixed(1) + '×';
  });
  function togglePause() {
    paused = !paused;
    $('btnPause').innerHTML = paused ? '▶ Resume <small>(Space)</small>' : '⏸ Pause <small>(Space)</small>';
  }
  var toastTimer = null;
  var noToast = false; // ?shot=1 suppresses toasts for clean screenshots
  function toast(msg) {
    if (noToast) return;
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  document.addEventListener('keydown', function (e) {
    var keys = { '1': 'block', '2': 'beam', '3': 'ball', '4': 'wheel', '5': 'rocket', '6': 'tnt', '7': 'car', '8': 'domino' };
    if (keys[e.key]) setTool(keys[e.key]);
    else if (e.key === ' ') { e.preventDefault(); togglePause(); }
    else if (e.key === 'r' || e.key === 'R') loadScene(sceneName);
    else if (e.key === 'c' || e.key === 'C') { clearWorld(); }
    else if (e.key === 'g' || e.key === 'G') {
      gravityScale = gravityScale >= 1.9 ? 0.5 : +(gravityScale + 0.5).toFixed(1);
      $('grav').value = gravityScale;
      $('hudGrav').textContent = gravityScale.toFixed(1) + '×';
    }
  });

  // ---------- rendering ----------
  function initClouds() {
    for (var i = 0; i < 6; i++) {
      clouds.push({ x: rand(0, W), y: rand(30, 170), s: rand(0.6, 1.3), v: rand(0.08, 0.25) });
    }
  }
  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#7ec3ee'); g.addColorStop(0.55, '#bfe3f7'); g.addColorStop(0.8, '#ffe9b8'); g.addColorStop(1, '#ffd98f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // sun
    ctx.save();
    ctx.fillStyle = 'rgba(255, 214, 90, 0.35)';
    ctx.beginPath(); ctx.arc(1090, 92, 66, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd65a';
    ctx.beginPath(); ctx.arc(1090, 92, 44, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // clouds
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, 46 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + 30 * c.s, c.y + 6 * c.s, 34 * c.s, 13 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x - 32 * c.s, c.y + 7 * c.s, 30 * c.s, 12 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // mountains
    ctx.fillStyle = '#8fb8d8';
    ctx.beginPath();
    ctx.moveTo(0, GROUND);
    ctx.lineTo(180, 470); ctx.lineTo(330, GROUND);
    ctx.lineTo(520, 430); ctx.lineTo(700, GROUND);
    ctx.lineTo(900, 480); ctx.lineTo(1060, GROUND);
    ctx.lineTo(1200, 440); ctx.lineTo(W, GROUND);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a8cbe4';
    ctx.beginPath();
    ctx.moveTo(0, GROUND);
    ctx.lineTo(260, 520); ctx.lineTo(480, GROUND);
    ctx.lineTo(760, 500); ctx.lineTo(980, GROUND);
    ctx.lineTo(W, 540); ctx.lineTo(W, GROUND);
    ctx.closePath(); ctx.fill();
    // ground
    var gg = ctx.createLinearGradient(0, GROUND, 0, H);
    gg.addColorStop(0, '#69b455'); gg.addColorStop(0.25, '#4f9a41'); gg.addColorStop(1, '#3c7d31');
    ctx.fillStyle = gg;
    ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = '#7cc465';
    ctx.fillRect(0, GROUND, W, 6);
    // grass tufts
    ctx.strokeStyle = '#2f6b26'; ctx.lineWidth = 2;
    for (var gx = 12; gx < W; gx += 46) {
      ctx.beginPath();
      ctx.moveTo(gx, GROUND + 8); ctx.lineTo(gx - 3, GROUND - 2);
      ctx.moveTo(gx + 8, GROUND + 8); ctx.lineTo(gx + 11, GROUND - 3);
      ctx.stroke();
    }
  }
  function drawBody(b) {
    var pts = b.pts;
    ctx.save();
    if (b.kind === 'ball') {
      var p = pts[0], r = b.extra.r;
      var g = ctx.createRadialGradient(p.x - r * 0.3, p.y - r * 0.3, r * 0.1, p.x, p.y, r);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, b.color); g.addColorStop(1, '#222');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; ctx.stroke();
      return ctx.restore();
    }
    if (b.kind === 'wheel') {
      var hub = b.extra.hub, r = b.extra.r;
      ctx.fillStyle = '#22252b';
      ctx.beginPath(); ctx.arc(hub.x, hub.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#565d66'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(hub.x, hub.y, r - 4, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#c8ccd2'; ctx.lineWidth = 3;
      for (var i = 0; i < b.extra.rim.length; i++) {
        ctx.beginPath(); ctx.moveTo(hub.x, hub.y); ctx.lineTo(b.extra.rim[i].x, b.extra.rim[i].y); ctx.stroke();
      }
      ctx.fillStyle = '#e8eef2';
      ctx.beginPath(); ctx.arc(hub.x, hub.y, 7, 0, Math.PI * 2); ctx.fill();
      return ctx.restore();
    }
    // polygon bodies
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = b.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    if (b.kind === 'box' || b.kind === 'domino') {
      // plank lines
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo((pts[0].x + pts[3].x) / 2, (pts[0].y + pts[3].y) / 2);
      ctx.lineTo((pts[1].x + pts[2].x) / 2, (pts[1].y + pts[2].y) / 2);
      ctx.stroke();
    }
    if (b.kind === 'beam') {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      for (var j = 0; j < pts.length; j++) {
        ctx.beginPath(); ctx.arc(pts[j].x, pts[j].y, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (b.kind === 'rocket') {
      // window + fins
      var c = bodyCenter(b);
      ctx.fillStyle = '#0e9bd8';
      ctx.beginPath(); ctx.arc(c.x, c.y - 6, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pts[3].x, pts[3].y); ctx.lineTo(pts[3].x - 10, pts[3].y + 12);
      ctx.moveTo(pts[2].x, pts[2].y); ctx.lineTo(pts[2].x + 10, pts[2].y + 12);
      ctx.stroke();
      if (b.extra.fuel > 0) {
        ctx.fillStyle = '#ff7a1a';
        ctx.beginPath();
        ctx.moveTo((pts[2].x + pts[3].x) / 2 - 7, (pts[2].y + pts[3].y) / 2);
        ctx.lineTo((pts[2].x + pts[3].x) / 2 + 7, (pts[2].y + pts[3].y) / 2);
        ctx.lineTo((pts[2].x + pts[3].x) / 2, (pts[2].y + pts[3].y) / 2 + 16 + Math.random() * 14);
        ctx.closePath(); ctx.fill();
      }
    }
    if (b.kind === 'tnt') {
      var cc = bodyCenter(b);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px Arial';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var ang = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      ctx.save(); ctx.translate(cc.x, cc.y); ctx.rotate(ang);
      ctx.fillText('TNT', 0, 0);
      ctx.restore();
    }
    if (b.kind === 'car') {
      var c2 = bodyCenter(b);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(c2.x - 18, c2.y - 8, 22, 10);
    }
    ctx.restore();
  }
  function drawFx() {
    for (var i = 0; i < fx.length; i++) {
      var f = fx[i];
      var a = 1 - f.life / f.maxLife;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = f.color;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawChains() {
    // wrecking-ball chains only (links flagged chain:true); fixed ramp/shelf
    // planks also have invM 0 particles and must NOT be drawn as chains
    ctx.strokeStyle = '#5a5a5a'; ctx.lineWidth = 3;
    for (var i = 0; i < links.length; i++) {
      var l = links[i];
      if (l.chain) {
        ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
      }
    }
  }
  function drawBanner() {
    var t = sceneTitles[sceneName];
    ctx.save();
    ctx.fillStyle = 'rgba(13,44,72,0.82)';
    ctx.beginPath();
    ctx.roundRect(14, 12, 560, 52, 10);
    ctx.fill();
    ctx.fillStyle = '#ffcf5c';
    ctx.font = '800 20px Arial';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(t[0], 28, 30);
    ctx.fillStyle = '#dceefb';
    ctx.font = '13px Arial';
    ctx.fillText(t[1], 28, 51);
    ctx.restore();
  }
  function render() {
    ctx.save();
    if (shake > 0) {
      shakeX = rand(-shake, shake) * 0.5; shakeY = rand(-shake, shake) * 0.5;
      ctx.translate(shakeX, shakeY);
      shake *= 0.88;
      if (shake < 0.4) shake = 0;
    }
    drawBackground();
    drawChains();
    for (var i = 0; i < bodies.length; i++) drawBody(bodies[i]);
    drawFx();
    drawBanner();
    ctx.restore();
  }

  // ---------- HUD ----------
  var hudTimer = 0;
  function updateHud() {
    var standing = 0;
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.kind === 'box' || b.kind === 'domino') {
        var c = bodyCenter(b);
        var ang = Math.atan2(b.pts[1].y - b.pts[0].y, b.pts[1].x - b.pts[0].x);
        if (Math.abs(ang) < 0.35 && c.y < GROUND - 10) standing++;
        if (b.kind === 'domino' && !b.extra.toppled && Math.abs(ang) > 0.45) {
          b.extra.toppled = true; toppled++; score += 10;
        }
      }
    }
    $('hudParts').textContent = particles.length;
    $('hudStanding').textContent = standing;
    $('hudScore').textContent = score;
    $('statBodies').textContent = bodies.length;
    $('statParts').textContent = particles.length;
  }

  // ---------- main loop ----------
  function stepFrame() {
    for (var i = 0; i < clouds.length; i++) {
      clouds[i].x += clouds[i].v;
      if (clouds[i].x > W + 80) clouds[i].x = -80;
    }
    if (!paused) {
      // mouse grab spring
      if (mouse.grabbed) {
        var g = mouse.grabbed;
        g.x += (mouse.gx - g.x) * 0.45;
        g.y += (mouse.gy - g.y) * 0.45;
      }
      var sub = 1 / 120;
      substep(sub); substep(sub);
      // fx update
      for (var f = fx.length - 1; f >= 0; f--) {
        var p = fx[f];
        p.life++;
        p.x += p.vx; p.y += p.vy;
        p.vy += p.grav;
        if (p.life >= p.maxLife) fx.splice(f, 1);
      }
    }
    if (frame % 12 === 0) updateHud();
  }
  var last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    frame++;
    stepFrame();
    render();
  }

  // ---------- boot ----------
  function boot() {
    initClouds();
    var params = new URLSearchParams(location.search);
    noToast = params.get('shot') === '1';
    var s = params.get('scene') || 'playground';
    if (!scenes[s]) s = 'playground';
    loadScene(s);
    setTool('block');
    // Deterministic screenshot mode: ?frames=N runs exactly N fixed 60fps
    // steps synchronously, ?freeze=1 renders once and stops (no rAF loop).
    // This makes captures reproducible regardless of headless rAF speed.
    var frames = parseInt(params.get('frames') || '0', 10);
    if (frames > 0) {
      for (var f = 0; f < frames; f++) { frame++; stepFrame(); }
      updateHud();
    }
    if (params.get('freeze') === '1') {
      render();
      window.GravityWorks = {
        version: '1.0.0', loadScene: loadScene, clearWorld: clearWorld, frozen: true,
        get bodies() { return bodies.length; },
        get particles() { return particles.length; },
        get score() { return score; }
      };
      return;
    }
    requestAnimationFrame(loop);
    window.GravityWorks = {
      version: '1.0.0', loadScene: loadScene, clearWorld: clearWorld,
      get bodies() { return bodies.length; },
      get particles() { return particles.length; },
      get score() { return score; }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
