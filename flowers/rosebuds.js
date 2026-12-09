// ROSE BUDS — the closed, high-centred roses florists put in bouquets: a tight spiral heart wrapped by
// layers of cupped petals, the outer guard petals just starting to roll back, sepals curling down.
// Petals are HYBRID: a smooth connected surface with a lighter layer of dots on top (see `mesh` in
// FLOWER_GUIDE.md), lit softly like tulips and lotus so the closed cup never looks dark or glassy.
(() => {
  'use strict';

  const F = {
    id: 'rosebuds',
    mix: { scale: 1.0, pts: 34000, thorny: true },   // lets this flower join "Make your own"
    colors: {
      petal: (P) => P.rose
    },
    air: (P) => P.rose
  };

  // inner -> outer. r = widest radius, h = height, span = how far a petal wraps (radians),
  // twist = spiral turn from base to tip, reflex = how much the lip rolls back, close = inner tips curling in
  const LAYERS = [
    { n: 2, r: 0.017, h: 0.150, span: 3.6, twist: 1.10, reflex: 0.000, close: 0.30 },
    { n: 3, r: 0.030, h: 0.158, span: 2.7, twist: 0.60, reflex: 0.002, close: 0.22 },
    { n: 3, r: 0.042, h: 0.162, span: 2.5, twist: 0.36, reflex: 0.006, close: 0.08 },
    { n: 4, r: 0.053, h: 0.160, span: 2.0, twist: 0.20, reflex: 0.014, close: 0.0 },
    { n: 5, r: 0.062, h: 0.150, span: 1.62, twist: 0.10, reflex: 0.026, close: 0.0 },
    { n: 5, r: 0.069, h: 0.134, span: 1.46, twist: 0.05, reflex: 0.042, close: 0.0 }
  ];

  function head(K, S, ptsBudget, idx) {
    const COL = F.cat;
    const { CAT, sampleSurface, petalSurface, addHeadBulb, headSway, makeFrame, clamp } = K;
    const fr = makeFrame([S.hx, S.hy, S.hz], S.axis);
    const sc = S.scale;
    const sway = headSway(S.hy);

    let wSum = 0;
    for (const L of LAYERS) wSum += L.n * L.r * L.h;
    const petalBudget = ptsBudget * 0.84;

    LAYERS.forEach((L, li) => {
      const per = Math.floor((petalBudget * (L.n * L.r * L.h) / wSum) / L.n);
      for (let p = 0; p < L.n; p++) {
        const az = (p / L.n) * Math.PI * 2 + li * 1.13 + idx * 0.9;
        sampleSurface({
          fr, cat: COL.petal, sway, stage: 0.26 + idx * 0.02 + li * 0.03, orient: 'radial',
          ao: 0.55, flutter: 0.15, rimFrac: 0.18,
          mesh: { nu: 14, nv: 10, keep: 0.6 },
          f: (u, v) => {
            const uc = clamp(u, 0, 1);
            const belly = Math.sin(Math.PI * (0.10 + 0.90 * uc) * 0.62);           // narrow base, full upper cup
            const closeT = Math.max(0, (uc - 0.78) / 0.22);
            const refT = Math.max(0, (uc - 0.72) / 0.28);
            const spiral = 1 + 0.07 * v;                                          // one edge tucked under the next petal
            let r = L.r * sc * (0.30 + 0.70 * belly) * (1 - L.close * closeT * closeT) * spiral;
            r += refT * refT * L.reflex * sc * (1.0 + 0.3 * Math.exp(-v * v * 3));
            const we = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(0.98, 0.08 + 0.92 * uc));
            const th = az + v * (L.span * 0.5) * we + L.twist * uc;
            const z = uc * L.h * sc - refT * refT * L.reflex * 0.6 * sc;
            return [r * Math.cos(th), r * Math.sin(th), z];
          },
          // soft "lit from the side" shading, like tulips and lotus: the closed cup stays bright
          nrm: (n, q, u) => {
            const rr = Math.hypot(q[0], q[1]) || 1;
            return [n[0] * 0.55 + (q[0] / rr) * 0.30, n[1] * 0.55 + (q[1] / rr) * 0.30, n[2] * 0.55 + 0.55 - u * 0.2];
          },
          ramp: (u) => 0.10 + li * 0.035 + u * 0.72 + Math.pow(Math.max(0, (u - 0.72) / 0.28), 2) * 0.08,
          mul: () => 0.86 + li * 0.03
        }, per);
      }
    });

    // five slim sepals curling down from under the bud
    for (let s = 0; s < 5; s++) {
      petalSurface({
        fr, az: (s / 5) * Math.PI * 2 + idx * 0.6, r0: 0.014 * sc, z0: 0.004 * sc, L: 0.085 * sc, W: 0.012 * sc,
        phi0: 1.95, a1: 0.6, a2: 0.2, wp: 0.5, wq: 0.9, outwardRadial: true, colCat: CAT.leaf, baseAO: 0.5,
        pts: Math.round(ptsBudget * 0.022), hairProb: 0.2, hairLen: 0.008 * sc, sway, stage: 0.2, flutterGain: 0.3
      });
    }
    addHeadBulb(fr, sc, 0.020, 0.03, Math.round(ptsBudget * 0.04), sway);
  }

  function build(K) {
    const { scaleB, addStem, addArchingLeaves, addBabysBreath } = K;
    const specs = [
      { hx: -0.02, hy: 0.60, hz:  0.00, axis: [ 0.02, 0.86,  0.50], scale: 1.20 },
      { hx:  0.28, hy: 0.50, hz:  0.06, axis: [ 0.40, 0.80,  0.44], scale: 1.12 },
      { hx: -0.30, hy: 0.52, hz:  0.10, axis: [-0.40, 0.78,  0.46], scale: 1.12 },
      { hx: -0.24, hy: 0.48, hz: -0.24, axis: [-0.34, 0.80, -0.48], scale: 1.08 },
      { hx:  0.26, hy: 0.46, hz: -0.22, axis: [ 0.34, 0.80, -0.48], scale: 1.08 },
      { hx:  0.02, hy: 0.66, hz: -0.26, axis: [ 0.02, 0.86, -0.50], scale: 1.10 },
      { hx:  0.48, hy: 0.30, hz: -0.04, axis: [ 0.66, 0.66,  0.34], scale: 1.04 },
      { hx: -0.47, hy: 0.32, hz:  0.04, axis: [-0.66, 0.66,  0.36], scale: 1.04 },
      { hx: -0.20, hy: 0.30, hz:  0.26, axis: [-0.30, 0.66,  0.68], scale: 1.04 },
      { hx:  0.20, hy: 0.28, hz:  0.28, axis: [ 0.30, 0.64,  0.70], scale: 1.02 },
      { hx:  0.06, hy: 0.42, hz:  0.18, axis: [ 0.06, 0.76,  0.64], scale: 1.06 }
    ];
    const headPts = Math.round(34000 * scaleB);
    const stemPts = Math.round(4200 * scaleB);
    specs.forEach((s, i) => { head(K, s, headPts, i); addStem(s.hx, s.hy, s.hz, stemPts, 0.015, true); });
    addBabysBreath(Math.round(9000 * scaleB));
    addArchingLeaves(9, Math.round(4800 * scaleB), 'serrated', -0.05);
  }

  F.parts = { head };
  F.build = build;
  Bloom.flower(F);
})();
