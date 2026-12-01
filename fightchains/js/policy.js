// One multinomial logistic policy per fighter. The bias matches that fighter's
// measured rates. Six input weights shift the action mix for the opponent and
// for damage. Closed form: the rates are the sufficient statistics. No second fit.
(function (root) {
  'use strict';

  var HEADS = {
    dist: ['jab', 'cross', 'hook', 'uppercut', 'overhand', 'teep', 'lowkick', 'bodykick', 'calf', 'kick', 'level'],
    clinch: ['knee', 'elbow', 'cross', 'throw', 'trip'],
    top: ['elbow', 'punch', 'pass', 'sub'],
    bottom: ['shrimp', 'bridge', 'sub']
  };
  var LABEL = {
    jab: 'Jab', cross: 'Cross', hook: 'Hook', uppercut: 'Uppercut', overhand: 'Overhand',
    teep: 'Teep', lowkick: 'Low kick', bodykick: 'Body kick', calf: 'Calf kick', kick: 'Head kick',
    level: 'Level change', knee: 'Knee', elbow: 'Elbow', throw: 'Throw', trip: 'Trip',
    punch: 'Ground strike', pass: 'Pass', sub: 'Submission', shrimp: 'Shrimp', bridge: 'Bridge'
  };
  // Published league anchors. Used only to tilt a fighter's mix off the league rate.
  var ANCHOR = { td: 0.1694, ko: 0.01864, sub: 0.04257, gnp: 0.02074, rev: 0.06077, bottom: 0.5449 };
  var N_FEAT = 6;

  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function tilt(rate, anchor, lo, hi) {
    if (!rate || !anchor) return 1;
    return clamp(rate / anchor, lo, hi);
  }
  function softmax(z) {
    var m = z[0], i;
    for (i = 1; i < z.length; i++) if (z[i] > m) m = z[i];
    var ex = new Array(z.length), s = 0;
    for (i = 0; i < z.length; i++) { ex[i] = Math.exp(z[i] - m); s += ex[i]; }
    for (i = 0; i < z.length; i++) ex[i] /= s;
    return ex;
  }
  function logShares(w) {
    var s = 0, i;
    for (i = 0; i < w.length; i++) s += w[i];
    return w.map(function (v) { return Math.log(Math.max(v, 1e-4) / s); });
  }
  function zeros(n) {
    var W = [];
    for (var i = 0; i < n; i++) W.push([0, 0, 0, 0, 0, 0]);
    return W;
  }
  // kind scales with the fighter's own strength, so a weak tool barely reacts to the opponent.
  function interact(W, i, kind, scale) {
    var g = Math.max(0, scale);
    if (kind === 'long') {
      W[i][0] += 1.15 * g;
      W[i][1] -= 0.35 * g;
      W[i][3] += 0.25 * g;
    } else if (kind === 'power') {
      W[i][0] -= 0.25 * g;
      W[i][3] -= 1.35 * g;
      W[i][4] += 0.45 * g;
      W[i][5] += 1.05 * g;
    } else if (kind === 'wrestle') {
      W[i][0] += 0.7 * g;
      W[i][1] -= 1.7 * g;
      W[i][4] += 0.55 * g;
    } else if (kind === 'sub') {
      W[i][1] += 0.35 * g;
      W[i][2] += 0.45 * g;
      W[i][5] += 0.5 * g;
    }
  }

  function signature(f) {
    var r = f.rates || {}, s = f.strengths || {}, st = f.style || {};
    return [r.td, r.ko_stand, r.sub, r.gnp, r.rev, r.bottom_exit,
      s.striking, s.power, s.wrestling, s.submissions, s.control,
      st.distance, st.clinch].join('|');
  }

  function build(f) {
    var s = f.strengths || {}, st = f.style || {}, r = f.rates || {};
    var strike = num(s.striking, 0.5), power = num(s.power, 0.5), wrestle = num(s.wrestling, 0.5);
    var sub = num(s.submissions, 0.5), control = num(s.control, 0.5);
    var dist = num(st.distance, 0.4), clinch = num(st.clinch, 0.08);
    var tdT = tilt(r.td, ANCHOR.td, 0.4, 2.4);
    var koT = tilt(r.ko_stand, ANCHOR.ko, 0.55, 1.9);
    var subT = tilt(r.sub, ANCHOR.sub, 0.45, 2.4);
    var gnpT = tilt(r.gnp, ANCHOR.gnp, 0.55, 2);
    var revT = tilt(r.rev, ANCHOR.rev, 0.5, 2.2);
    var exitT = tilt(r.bottom_exit, ANCHOR.bottom, 0.6, 1.6);

    var distW = [
      1.5 + strike * 2.4 * (1.2 - 0.65 * power),
      (0.65 + power * 1.7 + strike * 0.35) * koT,
      (0.4 + power * 1.15) * koT,
      (0.12 + power * 0.85) * koT,
      (0.18 + power * 1.05) * koT,
      0.3 + dist * strike * 1.7,
      0.45 + dist * 1.15 + strike * 0.4,
      0.28 + dist * strike * 0.95,
      0.12 + dist * 0.85,
      (0.1 + power * dist * 1.15) * koT,
      (0.12 + wrestle * wrestle * 3.4 * (0.55 + (1 - dist))) * tdT
    ];
    var distKind = ['long', 'power', 'power', 'power', 'power', 'long', 'long', 'long', 'long', 'power', 'wrestle'];
    var distScale = [strike, power, power, power, power, strike, strike, strike, dist, power, wrestle];

    var clinchW = [
      0.8 + strike * 1.6,
      (0.7 + power * 1.5) * koT,
      0.4 + strike * 0.8,
      (0.35 + wrestle * 2.2 + clinch * 1.2) * tdT,
      (0.25 + wrestle * 1.1 + sub * 1.1) * subT
    ];
    var clinchKind = ['long', 'power', 'long', 'wrestle', 'sub'];
    var clinchScale = [strike, power, strike, wrestle, sub];

    var topW = [
      0.45 + sub * 0.35 + power * 0.45,
      (0.6 + strike * 1.35 + power * 0.45) * gnpT,
      0.7 + control * 1.35 + wrestle * 0.7,
      (0.22 + sub * 2.5) * subT
    ];
    var topKind = ['power', 'power', 'wrestle', 'sub'];
    var topScale = [power, strike, wrestle, sub];

    var botW = [
      (0.55 + exitT * 0.9) * (0.6 + (1 - control) * 0.4),
      (0.28 + revT * 0.7) * (0.5 + wrestle * 0.6),
      (0.16 + sub * 1.3) * subT
    ];
    var botKind = ['wrestle', 'wrestle', 'sub'];
    var botScale = [0.45 + exitT * 0.2, wrestle, sub];

    function head(shares, kinds, scales) {
      var W = zeros(shares.length);
      for (var i = 0; i < shares.length; i++) interact(W, i, kinds[i], scales[i]);
      return { b: logShares(shares), W: W };
    }

    return {
      dist: head(distW, distKind, distScale),
      clinch: head(clinchW, clinchKind, clinchScale),
      top: head(topW, topKind, topScale),
      bottom: head(botW, botKind, botScale),
      sig: signature(f)
    };
  }

  function modelOf(f) {
    if (!f) return build({});
    if (!f._policy || f._policy.sig !== signature(f)) f._policy = build(f);
    return f._policy;
  }

  function features(opp, hp) {
    var s = (opp && opp.strengths) || {};
    var selfHurt = hp ? clamp(1 - num(hp.self, 100) / 100, 0, 1) : 0;
    var oppHurt = hp ? clamp(1 - num(hp.opp, 100) / 100, 0, 1) : 0;
    return [
      num(s.striking, 0.5) - 0.5,
      num(s.wrestling, 0.5) - 0.5,
      num(s.submissions, 0.5) - 0.5,
      num(s.durability, 0.5) - 0.5,
      selfHurt,
      oppHurt
    ];
  }

  function logits(f, opp, pos, hp) {
    var head = modelOf(f)[pos] || modelOf(f).dist;
    var x = features(opp, hp);
    return head.b.map(function (b, i) {
      var z = b, w = head.W[i], k;
      for (k = 0; k < N_FEAT; k++) z += w[k] * x[k];
      return z;
    });
  }

  function distribution(f, opp, pos, hp) {
    var names = HEADS[pos] || HEADS.dist;
    var p = softmax(logits(f, opp, pos, hp));
    return names.map(function (name, i) { return { name: name, label: LABEL[name] || name, p: p[i] }; });
  }

  function pick(rows, rnd, allow) {
    var bag = allow ? rows.filter(function (r) { return allow.indexOf(r.name) >= 0; }) : rows;
    if (!bag.length) bag = rows;
    var sum = 0, i;
    for (i = 0; i < bag.length; i++) sum += bag[i].p;
    var u = (rnd ? rnd() : Math.random()) * (sum || 1), acc = 0;
    for (i = 0; i < bag.length; i++) {
      acc += bag[i].p;
      if (u <= acc) return bag[i].name;
    }
    return bag[bag.length - 1].name;
  }

  function sample(f, opp, pos, rnd, hp) {
    return pick(distribution(f, opp, pos, hp), rnd);
  }

  function nParams(f) {
    var m = modelOf(f), n = 0;
    Object.keys(HEADS).forEach(function (k) {
      n += m[k].b.length * (1 + N_FEAT);
    });
    return n;
  }

  function summary(f, opp, pos) {
    var rows = distribution(f, opp, pos || 'dist').slice().sort(function (a, b) { return b.p - a.p; });
    return { n: nParams(f), top: rows.slice(0, 4), pos: pos || 'dist' };
  }

  var api = {
    HEADS: HEADS, LABEL: LABEL, N_FEAT: N_FEAT,
    modelOf: modelOf, distribution: distribution, sample: sample, pick: pick, summary: summary, nParams: nParams
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FightPolicy = api;
})(this);
