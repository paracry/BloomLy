// THE KIT — every building block a flower file may use. Flower files receive it as `K`.
// Runs in the page and in the background builder. See flowers/FLOWER_GUIDE.md for what
// each function does. These signatures are the stable contract: keep them unchanged.
'use strict';

function createKit(opts) {
  // opts: { seed, density, pointScale, onPiece, mix }
  //   onPiece = optional streaming callback, mix = flower ids for "Make your own" (K.mix)
  const rng = createRng(opts.seed);
  const strayRng = createRng((opts.seed ^ 0x2545F491) >>> 0); // separate stream: strays never shift the layout
  const scaleB = (opts.density / 375000) * (opts.pointScale || 1);
  // Tiny "goosebump" strays: ~0.5% of surface points sprout a 1-2 mm hair that fades out
  const STRAY_P = 0.005;
  // Points on closed shapes (stems, branches, bulbs, ribbon wrap) are flagged with a
  // negative size so the shader can skip the ones facing away: no dark see-through speckles.
  let closedSurf = false;
  const setClosed = (v) => { closedSurf = !!v; };
  // Natural variation: each petal gets a slightly different size and shade (own random stream, so
  // the bouquet layout never shifts).
  const varyRng = createRng((opts.seed ^ 0x51ED270B) >>> 0);
  const VARY = 0.035;

  // Connected grid surface. vert(a, b) gets a = 0..1 across NU, b = 0..1 across NV and returns
  // { p, n, cat, t, mul, sway, stage, seed, tipW, phase, rgb }. One seed per part keeps it whole
  // while it blooms in.
  function addGrid(NU, NV, vert) {
    const nV = (NU + 1) * (NV + 1);
    const buf = new ArrayBuffer(nV * PT_BYTES);
    const V = ptViews(buf);
    let vi = 0;
    for (let j = 0; j <= NV; j++) {
      for (let i = 0; i <= NU; i++) {
        const r = vert(i / NU, j / NV);
        writeRecord(V.i16, V.i8, V.u8, V.u16, vi++, r.p, r.n, 2.0, r.sway || 0, r.stage || 0, r.seed !== undefined ? r.seed : 0.5,
          r.tipW || 0, r.phase || 0, r.rgb ? 0 : packColKey(r.cat, r.t), r.rgb ? 0 : packColMul(r.mul !== undefined ? r.mul : 1), r.rgb || null);
      }
    }
    const idx = new Uint32Array(NU * NV * 6);
    let k = 0;
    for (let j = 0; j < NV; j++) {
      for (let i = 0; i < NU; i++) {
        const a0 = j * (NU + 1) + i, a1 = a0 + 1, b0 = a0 + NU + 1, b1 = b0 + 1;
        idx[k++] = a0; idx[k++] = b0; idx[k++] = a1;
        idx[k++] = a1; idx[k++] = b0; idx[k++] = b1;
      }
    }
    pendingMeshParts.push({ verts: new Uint8Array(buf), idx, tag: curTag });
    meshVertCount += nV;
  }

  // ---- streaming: the builder hands the bouquet over in pieces as they are finished ----
  const emitPiece = opts.onPiece || null;
  const MIN_PIECE = (CONFIG.build && CONFIG.build.minPiece) || 15000;
  const MAX_PIECE = (CONFIG.build && CONFIG.build.maxPiece) || 130000;
  let lastFlush = 0;
  let curTag = '';            // tag for pieces emitted by the safety valve (e.g. inside the wrap)
  // Lowest flower-head point in 16 directions around the bouquet (the wrap paper stays below it)
  const headLow = new Float32Array(16).fill(9);
  // Boundary after a finished part (head + stem, a branch, leaves...). Small parts merge together.
  // `tag` marks special pieces the page can show/hide without rebuilding (e.g. 'wrap').
  function flush(force, tag) {
    if (!emitPiece) return;
    if (force ? ptsCount > lastFlush : ptsCount - lastFlush >= MIN_PIECE) { emitPiece(false, tag); lastFlush = ptsCount; }
  }
  // Safety valve for long stretches with no boundary: never hold back more than MAX_PIECE points.
  function autoFlush() {
    if (emitPiece) { emitPiece(false, curTag); lastFlush = ptsCount; }
  }

  ensureBuilderBuffers();
  pendingMeshParts = [];
  meshVertCount = 0;
  ptsCount = 0;
  nanCount = 0;
  hairVertCount = 0;
  connVertCount = 0;
  dustCount = 0;
  const connAnchors = [];
  let organIdx = 0;
  const nextOrganPhase = () => ((organIdx++) * 2.39996323) % (Math.PI * 2);

  function pushPt(p, n, colCat, tRamp, mul, sz, sway, stage, seed, tipW = 0.0, phase = 0.0) {
    if (ptsCount >= MAX_POINTS) return;
    writePoint(ptsCount, p, n, closedSurf ? -sz : sz, sway, stage, seed, tipW, phase,
      packColKey(colCat, tRamp), packColMul(mul), null);
    ptsCount++;
    if (colCat >= CORE_CATS) {              // a flower's own colour = part of a flower head
      const k = (((Math.atan2(p[2], p[0]) + Math.PI) * 2.546479) | 0) & 15;
      if (p[1] < headLow[k]) headLow[k] = p[1];
    }
    if (colCat !== CAT_RIBBON && colCat !== CAT_WRAP && colCat !== CAT_WRAP_LINE && strayRng() < STRAY_P) {
      const len = 0.004 + strayRng() * 0.006;
      const j = 0.55;
      const d = norm3([n[0] + (strayRng() - 0.5) * j, n[1] + (strayRng() - 0.5) * j, n[2] + (strayRng() - 0.5) * j]);
      pushHair(p, [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len],
        colCat, tRamp, mul, 0.55, colCat, Math.min(1, tRamp + 0.1), mul * 1.1, 0.0,
        sway, stage, seed, null, n, tipW, phase);
    }
    if (ptsCount - lastFlush >= MAX_PIECE) autoFlush();
  }

  function pushPtFixed(p, n, rgb, sz, sway, stage, seed, tipW = 0.0, phase = 0.0) {
    if (ptsCount >= MAX_POINTS) return;
    writePoint(ptsCount, p, n, closedSurf ? -sz : sz, sway, stage, seed, tipW, phase, 0, 0, rgb);
    ptsCount++;
    if (ptsCount - lastFlush >= MAX_PIECE) autoFlush();
  }

  function pushHair(p0, p1, cat0, t0, m0, a0, cat1, t1, m1, a1, sway, stage, seed, fixed1, n = null, tipW = 0.0, phase = 0.0) {
    if (hairVertCount + 2 > MAX_HAIR_VERTS) return;
    const nx = n ? n[0] : 0.0, ny = n ? n[1] : 1.0, nz = n ? n[2] : 0.0;
    let idx = hairVertCount;
    let o = idx * LINE_GEOM_STRIDE;
    hairGeom[o + 0] = p0[0]; hairGeom[o + 1] = p0[1]; hairGeom[o + 2] = p0[2];
    hairGeom[o + 3] = nx;    hairGeom[o + 4] = ny;    hairGeom[o + 5] = nz;
    hairGeom[o + 6] = sway;  hairGeom[o + 7] = stage; hairGeom[o + 8] = seed;
    hairGeom[o + 9] = tipW;  hairGeom[o + 10] = phase;
    hairColKey[idx] = packColKey(cat0, t0);
    hairColMul[idx] = packColMul(m0);
    hairCol[idx * 4 + 3] = clamp(a0) * 255;

    idx++;
    o += LINE_GEOM_STRIDE;
    hairGeom[o + 0] = p1[0]; hairGeom[o + 1] = p1[1]; hairGeom[o + 2] = p1[2];
    hairGeom[o + 3] = nx;    hairGeom[o + 4] = ny;    hairGeom[o + 5] = nz;
    hairGeom[o + 6] = sway;  hairGeom[o + 7] = stage; hairGeom[o + 8] = seed;
    hairGeom[o + 9] = tipW;  hairGeom[o + 10] = phase;
    if (fixed1) {
      hairColKey[idx] = 0;
      hairColMul[idx] = 0;
      const co = idx * 4;
      hairCol[co]     = clamp(fixed1[0]) * 255;
      hairCol[co + 1] = clamp(fixed1[1]) * 255;
      hairCol[co + 2] = clamp(fixed1[2]) * 255;
      hairCol[co + 3] = clamp(a1) * 255;
    } else {
      hairColKey[idx] = packColKey(cat1, t1);
      hairColMul[idx] = packColMul(m1);
      hairCol[idx * 4 + 3] = clamp(a1) * 255;
    }
    hairVertCount += 2;
  }

  function pushHairFixed(p0, p1, c0, a0, c1, a1, sway, stage, seed, n = null, tipW = 0.0, phase = 0.0) {
    if (hairVertCount + 2 > MAX_HAIR_VERTS) return;
    const nx = n ? n[0] : 0.0, ny = n ? n[1] : 1.0, nz = n ? n[2] : 0.0;
    let idx = hairVertCount;
    let o = idx * LINE_GEOM_STRIDE;
    hairGeom[o + 0] = p0[0]; hairGeom[o + 1] = p0[1]; hairGeom[o + 2] = p0[2];
    hairGeom[o + 3] = nx;    hairGeom[o + 4] = ny;    hairGeom[o + 5] = nz;
    hairGeom[o + 6] = sway;  hairGeom[o + 7] = stage; hairGeom[o + 8] = seed;
    hairGeom[o + 9] = tipW;  hairGeom[o + 10] = phase;
    hairColKey[idx] = 0;
    hairColMul[idx] = 0;
    let co = idx * 4;
    hairCol[co] = clamp(c0[0]) * 255; hairCol[co + 1] = clamp(c0[1]) * 255;
    hairCol[co + 2] = clamp(c0[2]) * 255; hairCol[co + 3] = clamp(a0) * 255;

    idx++;
    o += LINE_GEOM_STRIDE;
    hairGeom[o + 0] = p1[0]; hairGeom[o + 1] = p1[1]; hairGeom[o + 2] = p1[2];
    hairGeom[o + 3] = nx;    hairGeom[o + 4] = ny;    hairGeom[o + 5] = nz;
    hairGeom[o + 6] = sway;  hairGeom[o + 7] = stage; hairGeom[o + 8] = seed;
    hairGeom[o + 9] = tipW;  hairGeom[o + 10] = phase;
    hairColKey[idx] = 0;
    hairColMul[idx] = 0;
    co = idx * 4;
    hairCol[co] = clamp(c1[0]) * 255; hairCol[co + 1] = clamp(c1[1]) * 255;
    hairCol[co + 2] = clamp(c1[2]) * 255; hairCol[co + 3] = clamp(a1) * 255;
    hairVertCount += 2;
  }

  function pushConn(p0, p1, alpha, sway0, sway1, stage, seed) {
    if (connVertCount + 2 > MAX_CONN_VERTS) return;
    let idx = connVertCount;
    let o = idx * LINE_GEOM_STRIDE;
    const aByte = clamp(alpha) * 255;
    connGeom[o + 0] = p0[0]; connGeom[o + 1] = p0[1]; connGeom[o + 2] = p0[2];
    connGeom[o + 3] = 0.0;   connGeom[o + 4] = 1.0;   connGeom[o + 5] = 0.0;
    connGeom[o + 6] = sway0; connGeom[o + 7] = stage; connGeom[o + 8] = seed;
    connGeom[o + 9] = 0.0;   connGeom[o + 10] = 0.0;
    connCol[idx * 4 + 3] = aByte;
    idx++;
    o += LINE_GEOM_STRIDE;
    connGeom[o + 0] = p1[0]; connGeom[o + 1] = p1[1]; connGeom[o + 2] = p1[2];
    connGeom[o + 3] = 0.0;   connGeom[o + 4] = 1.0;   connGeom[o + 5] = 0.0;
    connGeom[o + 6] = sway1; connGeom[o + 7] = stage; connGeom[o + 8] = seed;
    connGeom[o + 9] = 0.0;   connGeom[o + 10] = 0.0;
    connCol[idx * 4 + 3] = aByte;
    connVertCount += 2;
  }

  function pushDust(p, col, sz, sway, stage, seed) {
    if (dustCount >= MAX_DUST) return;
    const o = dustCount * DUST_STRIDE;
    dustMaster[o + 0] = p[0]; dustMaster[o + 1] = p[1]; dustMaster[o + 2] = p[2];
    dustMaster[o + 3] = col[0]; dustMaster[o + 4] = col[1]; dustMaster[o + 5] = col[2];
    dustMaster[o + 6] = sz; dustMaster[o + 7] = sway; dustMaster[o + 8] = stage; dustMaster[o + 9] = seed;
    dustCount++;
  }

  function petalSurface(o) {
    const N = 22;
    const R = new Float32Array(N + 1);
    const Zt = new Float32Array(N + 1);
    let r = o.r0 || 0.02, z = o.z0 || 0.0;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const ph = o.phi0 + o.a1 * u + o.a2 * u * u + (o.a3 || 0) * u * u * u;
      R[i] = r; Zt[i] = z;
      r += Math.sin(ph) * (o.L / N);
      z += Math.cos(ph) * (o.L / N);
    }

    const ca = Math.cos(o.az), sa = Math.sin(o.az);
    const wp = o.wp || 0.72, wq = o.wq || 0.70;
    const cup = o.cup || 0.02, groove = o.groove || 0.0, ruffle = o.ruffle || 0.0;

    let evalAt = function (u, v) {
      const uc = clamp(u, 0, 1);
      const fi = uc * N;
      const i0 = Math.min(N - 1, Math.floor(fi));
      const t = fi - i0;
      const rr = lerp(R[i0], R[i0 + 1], t);
      const zz = lerp(Zt[i0], Zt[i0 + 1], t);
      const wEnv = Math.pow(Math.max(0.0001, uc), wp) * Math.pow(Math.max(0.0001, 1.0 - uc), wq) * 2.65;
      const lat = v * o.W * wEnv;
      const cupOff = (v * v) * cup * Math.sin(uc * Math.PI);
      const grvOff = -(1.0 - Math.abs(v)) * groove * Math.sin(uc * Math.PI);
      const rufOff = ruffle * Math.sin(v * 9.0 + o.az * 2.0) * uc * uc;
      const radOut = rr + cupOff + grvOff + rufOff;
      return [radOut * ca - lat * sa, radOut * sa + lat * ca, zz];
    }

    const vs = o.vary === false ? 1 : 1 + (varyRng() * 2 - 1) * VARY;   // natural variation per petal
    const vm = o.vary === false ? 1 : 1 + (varyRng() * 2 - 1) * 0.05;
    const evalRaw = evalAt;
    evalAt = (u, v) => { const q = evalRaw(u, v); return [q[0] * vs, q[1] * vs, q[2] * vs]; };
    const petalPhase = o.phase !== undefined ? o.phase : nextOrganPhase();
    // shared by the dots and the optional smooth surface (o.mesh): position + oriented local normal
    const surfN = (u, v) => {
      const eps = 0.02;
      const pC = evalAt(u, v);
      const uu = u + eps <= 1 ? u + eps : u - eps, su = uu > u ? 1 : -1;
      const vv = v + eps <= 1 ? v + eps : v - eps, sv = vv > v ? 1 : -1;
      const pU = evalAt(uu, v), pV = evalAt(u, vv);
      let nLoc = norm3(cross3([(pU[0] - pC[0]) * su, (pU[1] - pC[1]) * su, (pU[2] - pC[2]) * su],
        [(pV[0] - pC[0]) * sv, (pV[1] - pC[1]) * sv, (pV[2] - pC[2]) * sv]));
      if (o.outwardRadial) {
        if (dot3(nLoc, [pC[0], pC[1], 0]) < 0) nLoc = [-nLoc[0], -nLoc[1], -nLoc[2]];
      } else if (o.outwardZ) {
        if (nLoc[2] < 0) nLoc = [-nLoc[0], -nLoc[1], -nLoc[2]];
      }
      if (o.nrm) nLoc = norm3(o.nrm(nLoc, pC, u, v));
      return { pC, nLoc };
    };
    let ptsTotal = o.pts;
    let lift = 0;
    if (o.mesh) {          // hybrid petal: smooth surface underneath, fewer dots on top (same as sampleSurface)
      const seedP = rng();
      addGrid(o.mesh.nu || 12, o.mesh.nv || 8, (u, b) => {
        const q = surfN(u, b * 2 - 1);
        const ao = lerp(o.baseAO !== undefined ? o.baseAO : 0.35, 1.0, Math.pow(u, 0.55));
        return { p: o.fr.pt(q.pC), n: o.fr.dir(q.nLoc), cat: o.colCat, t: u < 0.48 ? (u / 0.48) * 0.5 : 0.5 + ((u - 0.48) / 0.52) * 0.5,
          mul: ao * vm * 0.97, sway: o.sway, stage: o.stage + u * 0.16, seed: seedP,
          tipW: u * (0.22 + 0.78 * u) * (o.flutterGain !== undefined ? o.flutterGain : 1.0), phase: petalPhase };
      });
      ptsTotal = Math.round(ptsTotal * (o.mesh.keep !== undefined ? o.mesh.keep : 0.5));
      lift = 0.0012;
    }
    const hairProb = o.hairProb !== undefined ? o.hairProb : 0.22;
    const hairLen = o.hairLen || 0.015;
    const cat = o.colCat;
    const flutterGain = o.flutterGain !== undefined ? o.flutterGain : 1.0;

    for (let k = 0; k < ptsTotal; k++) {
      const isRimSample = rng() < 0.24;
      let u, v;
      if (isRimSample) {
        if (rng() < 0.45) { u = 0.85 + rng() * 0.15; v = rng() * 2 - 1; }
        else { u = 0.08 + rng() * 0.92; v = (rng() < 0.5 ? -1 : 1) * (0.87 + rng() * 0.13); }
      } else {
        u = Math.pow(rng(), 0.86);
        v = rng() * 2 - 1;
      }

      const eps = 0.02;
      const pC = evalAt(u, v);
      const pU = evalAt(Math.min(1, u + eps), v);
      const pV = evalAt(u, clamp(v + eps, -1, 1));
      const du = [pU[0] - pC[0], pU[1] - pC[1], pU[2] - pC[2]];
      const dv = [pV[0] - pC[0], pV[1] - pC[1], pV[2] - pC[2]];
      let nLoc = norm3(cross3(du, dv));

      if (o.outwardRadial) {
        if (dot3(nLoc, [pC[0], pC[1], 0]) < 0) nLoc = [-nLoc[0], -nLoc[1], -nLoc[2]];
      } else if (o.outwardZ) {
        if (nLoc[2] < 0) nLoc = [-nLoc[0], -nLoc[1], -nLoc[2]];
      }
      if (o.nrm) nLoc = norm3(o.nrm(nLoc, pC, u, v));   // optional: soften / bend the normal (local space)

      const wPos = o.fr.pt(lift ? [pC[0] + nLoc[0] * lift, pC[1] + nLoc[1] * lift, pC[2] + nLoc[2] * lift] : pC);
      const wNorm = o.fr.dir(nLoc);

      const tRamp = u < 0.48 ? (u / 0.48) * 0.5 : 0.5 + ((u - 0.48) / 0.52) * 0.5;
      const ao = lerp(o.baseAO !== undefined ? o.baseAO : 0.35, 1.0, Math.pow(u, 0.55));
      const rib = 0.94 + 0.08 * Math.cos(v * Math.PI * 6.0);
      const speckled = (o.speckleCat && u > 0.18 && u < 0.65 && Math.abs(v) < 0.72 && rng() < 0.07);
      const ptCat = speckled ? o.speckleCat : cat;
      const ptMul = speckled ? 1.0 : (ao * rib * vm);

      const ptSz = isRimSample ? (1.80 + rng() * 0.72) : (1.52 + rng() * 0.66);
      const seed = rng();
      const tipW = u * (0.22 + 0.78 * u) * flutterGain;
      pushPt(wPos, wNorm, ptCat, tRamp, ptMul, ptSz, o.sway, o.stage + u * 0.16, seed, tipW, petalPhase);

      if (isRimSample && rng() < hairProb) {
        const outDir = o.fr.dir([
          ca * 0.42 + v * (-sa) * 0.58 + nLoc[0] * 0.50 + (rng() - 0.5) * 0.28,
          sa * 0.42 + v * ca * 0.58 + nLoc[1] * 0.50 + (rng() - 0.5) * 0.28,
          nLoc[2] * 0.60 + (rng() - 0.5) * 0.28
        ]);
        const hl = hairLen * (0.65 + rng() * 0.85);
        const tipP = [wPos[0] + outDir[0] * hl, wPos[1] + outDir[1] * hl, wPos[2] + outDir[2] * hl];
        pushHair(wPos, tipP, ptCat, tRamp, ptMul * 1.12, 0.56, cat, 1.0, 1.24, 0.10, o.sway, o.stage + u * 0.16, seed, null, wNorm, tipW, petalPhase);
      }
    }
  }

  // Stem: a connected tube (mesh) instead of thousands of dots. ptsTotal still sets how many fine
  // hairs and thread anchors it gets, so flower files don't change.
  function addStem(hx, hy, hz, ptsTotal, radius = 0.017, thorny = false) {
    const waistX = hx * 0.14, waistZ = hz * 0.14;
    const botX = -hx * 0.34, botY = -0.84, botZ = -hz * 0.34;
    const center = (u) => {
      if (u >= 0.44) {
        const t = (u - 0.44) / 0.56, inv = 1 - t;
        const c1x = waistX * 1.3, c1y = lerp(WAIST_Y, hy, 0.38), c1z = waistZ * 1.3;
        const c2x = lerp(waistX, hx, 0.78), c2y = lerp(WAIST_Y, hy, 0.74), c2z = lerp(waistZ, hz, 0.78);
        return [inv*inv*inv*waistX + 3*inv*inv*t*c1x + 3*inv*t*t*c2x + t*t*t*hx,
          inv*inv*inv*WAIST_Y + 3*inv*inv*t*c1y + 3*inv*t*t*c2y + t*t*t*hy,
          inv*inv*inv*waistZ + 3*inv*inv*t*c1z + 3*inv*t*t*c2z + t*t*t*hz];
      }
      const t = u / 0.44, inv = 1 - t;
      return [inv * botX + t * waistX, inv * botY + t * WAIST_Y, inv * botZ + t * waistZ];
    };
    const rad = radius * 0.94;
    const seedS = rng();
    const NA = radius < 0.01 ? 6 : 8;
    addGrid(NA, 30, (a, u) => {
      const c = center(u), ang = a * Math.PI * 2;
      const n = [Math.cos(ang), 0.10, Math.sin(ang)];
      return { p: [c[0] + n[0] * rad, c[1], c[2] + n[2] * rad], n, cat: CAT_STEM, t: clamp(0.16 + u * 0.84), mul: 1.0,
        sway: Math.max(0, c[1] - WAIST_Y) * 0.95, stage: 0.02 + u * 0.20, seed: seedS };
    });
    const onSurf = (u) => {
      const c = center(u), ang = rng() * Math.PI * 2;
      const n = [Math.cos(ang), 0.10, Math.sin(ang)];
      return { p: [c[0] + n[0] * rad, c[1], c[2] + n[2] * rad], n, sway: Math.max(0, c[1] - WAIST_Y) * 0.95 };
    };
    const nAnch = Math.round(ptsTotal * 0.028 * 0.54);
    for (let i = 0; i < nAnch; i++) { const q = onSurf(0.34 + rng() * 0.54); connAnchors.push({ p: q.p, sway: q.sway }); }
    const nHair = Math.round(ptsTotal * 0.045);
    for (let i = 0; i < nHair; i++) {
      const u = rng(), q = onSurf(u), hl = 0.011 + rng() * 0.010, p = q.p, n = q.n;
      pushHair(p, [p[0] + n[0] * hl, p[1] + hl * 0.35, p[2] + n[2] * hl],
        CAT_STEM, 1.0, 1.0, 0.38, CAT_LEAF, 1.0, 1.0, 0.10, q.sway, 0.04 + u * 0.20, rng());
    }
    if (thorny) {
      for (let th = 0; th < 7; th++) {
        const t = 0.20 + (th / 7) * 0.64;
        const bx = lerp(waistX, hx, t), by = lerp(WAIST_Y, hy, t), bz = lerp(waistZ, hz, t);
        const ang = th * 2.15;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        for (let k = 0; k < 28; k++) {
          const f = k / 28;
          pushPt([bx + ca * (radius + f * 0.024), by - f * f * 0.012, bz + sa * (radius + f * 0.024)],
            [ca, 0.4, sa], CAT_THORN, f, 1.0, 1.45, Math.max(0, by - WAIST_Y) * 0.95, 0.14, rng());
        }
      }
    }
    flush();
  }

  function addArchingLeaves(count, ptsEach, style = 'sword', yBias = 0.0) {
    for (let li = 0; li < count; li++) {
      let azim = (li / count) * Math.PI * 2 + 0.22;
      const frontDist = Math.abs(Math.atan2(Math.sin(azim - 1.32), Math.cos(azim - 1.32)));
      if (frontDist < 0.64) azim += (azim < 1.32 ? -0.52 : 0.52);
      const ca = Math.cos(azim), sa = Math.sin(azim);

      const isHeart = style === 'heart';
      const isSerrated = style === 'serrated';
      const isLance = style === 'lance';
      const leafLen = (isHeart ? 0.42 : (isLance ? 0.58 : 0.64)) + (li % 3) * 0.05;
      const leafMaxW = (isHeart ? 0.165 : (isSerrated ? 0.115 : (isLance ? 0.092 : 0.125))) + (li % 2) * 0.015;
      const archOut = (isHeart ? 0.38 : 0.35) + (li % 3) * 0.07;
      const startY = WAIST_Y - 0.03 + yBias + (li % 2) * 0.04;
        const leafPhase = nextOrganPhase();
        // leaf body = connected mesh; the rim and veins stay as points for texture
        const leafAt = (u, v) => {
          let wEnv = Math.sin(Math.pow(u, 0.64) * Math.PI);
          if (isHeart) wEnv = Math.sin(Math.pow(u, 0.42) * Math.PI) * (1.0 - 0.22 * u);
          else if (isSerrated) wEnv *= (0.90 + 0.10 * Math.sin(u * 26.0));
          const width = wEnv * leafMaxW;
          const outR = 0.065 + Math.pow(u, 1.18) * archOut;
          const archY = startY + Math.sin(u * Math.PI * 0.76) * leafLen;
          const lx = outR - (1.0 - v * v) * 0.016, lz = v * width;
          const sv = v > 0.02 ? 1 : v < -0.02 ? -1 : v * 50;
          return {
            p: [lx * ca - lz * sa, archY, lx * sa + lz * ca],
            n: norm3([ca * 0.52 - sa * sv * 0.28, 0.78, sa * 0.52 + ca * sv * 0.28]),
            sway: Math.max(0, archY - WAIST_Y) * 0.85
          };
        };
        const seedL = rng();
        addGrid(26, 8, (u, b) => {
          const q = leafAt(u, b * 2 - 1);
          return { p: q.p, n: q.n, cat: CAT_LEAF, t: (0.18 + 0.82 * u) * 0.5, mul: lerp(0.32, 1.0, Math.pow(u, 0.55)),
            sway: q.sway, stage: 0.08 + u * 0.22, seed: seedL, tipW: u * (0.20 + 0.80 * u), phase: leafPhase };
        });
        const nLine = Math.round(ptsEach * 0.22);
        for (let i = 0; i < nLine; i++) {
          const u = Math.pow(rng(), 0.85);
          const isRim = rng() < 0.5;
          const v = isRim ? (rng() < 0.5 ? -1 : 1) * (0.90 + rng() * 0.10)
            : (rng() < 0.65 ? (rng() - 0.5) * 0.06 : (rng() < 0.5 ? -0.46 : 0.46) + (rng() - 0.5) * 0.03);
          const q = leafAt(u, v);
          const wp = [q.p[0] + q.n[0] * 0.002, q.p[1] + q.n[1] * 0.002, q.p[2] + q.n[2] * 0.002], wn = q.n;
          const tipW = u * (0.20 + 0.80 * u);
          const seed = rng();
          pushPt(wp, wn, CAT_LEAF, 0.5 + (0.30 + 0.70 * u) * 0.5, lerp(0.32, 1.0, Math.pow(u, 0.55)), 1.68 + rng() * 0.56, q.sway, 0.08 + u * 0.22, seed, tipW, leafPhase);
          if (isRim && rng() < 0.20) {
            const hl = 0.013 + rng() * 0.012, sg = Math.sign(v);
            const p1 = [wp[0] + wn[0] * hl + (-sa * sg) * hl * 0.5, wp[1] + wn[1] * hl, wp[2] + wn[2] * hl + (ca * sg) * hl * 0.5];
            pushHair(wp, p1, CAT_LEAF, 0.5, 1.0, 0.42, CAT_LEAF, 1.0, 1.0, 0.10, q.sway, 0.08 + u * 0.22, seed, null, wn, tipW, leafPhase);
          }
        }
    }
    flush();
  }

  function addBabysBreath(totalPts) {
    // Delicate, airy starry gypsophila mist tucked gently around the roses
    const clusters = [
      [-0.36, 0.48, 0.10], [0.34, 0.44, 0.02], [-0.14, 0.64, -0.16],
      [0.16, 0.58, -0.22], [-0.46, 0.28, -0.08], [0.44, 0.28, -0.14]
    ];
    const perC = Math.floor(totalPts / clusters.length);
    for (let c = 0; c < clusters.length; c++) {
      const [cx, cy, cz] = clusters[c];
      for (let i = 0; i < perC; i++) {
        const sub = i % 11;
        const a1 = sub * 2.39996 + c * 1.3;
        const spreadR = 0.030 + (sub / 11) * 0.085;
        const sx = cx + Math.cos(a1) * spreadR + (rng() - 0.5) * 0.015;
        const sy = cy + Math.sin(a1 * 1.4) * 0.058 + (rng() - 0.5) * 0.015;
        const sz = cz + Math.sin(a1) * spreadR + (rng() - 0.5) * 0.015;
        pushPtFixed([sx, sy, sz], norm3([sx - cx, sy - cy + 0.6, sz - cz]), [0.98, 0.96, 0.93], 0.92 + rng() * 0.44,
          clamp((sy - WAIST_Y) * 1.05, 0.2, 1.2), 0.48 + rng() * 0.15, rng());
      }
    }
    flush();
  }

  function addCurveTube(ctrlPts, ptsTotal, rStart, rEnd, colCat, recordAnchors = true) {
    const p0 = ctrlPts[0], p1 = ctrlPts[1], p2 = ctrlPts[2], p3 = ctrlPts[3];
    function evalCubic(t) {
      const inv = 1 - t;
      return [
        inv*inv*inv*p0[0] + 3*inv*inv*t*p1[0] + 3*inv*t*t*p2[0] + t*t*t*p3[0],
        inv*inv*inv*p0[1] + 3*inv*inv*t*p1[1] + 3*inv*t*t*p2[1] + t*t*t*p3[1],
        inv*inv*inv*p0[2] + 3*inv*inv*t*p1[2] + 3*inv*t*t*p2[2] + t*t*t*p3[2]
      ];
    }
    function evalTan(t) {
      const inv = 1 - t;
      return norm3([
        3*inv*inv*(p1[0]-p0[0]) + 6*inv*t*(p2[0]-p1[0]) + 3*t*t*(p3[0]-p2[0]),
        3*inv*inv*(p1[1]-p0[1]) + 6*inv*t*(p2[1]-p1[1]) + 3*t*t*(p3[1]-p2[1]),
        3*inv*inv*(p1[2]-p0[2]) + 6*inv*t*(p2[2]-p1[2]) + 3*t*t*(p3[2]-p2[2])
      ]);
    }
      // connected tube; the ring frame is carried along the curve so it never twists
      const NU = 40, NA = rStart < 0.012 ? 7 : 10;
      const frames = [];
      let t0 = evalTan(0);
      let b1 = norm3(cross3(t0, Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      for (let j = 0; j <= NU; j++) {
        const t = evalTan(j / NU);
        const d = dot3(b1, t);
        b1 = norm3([b1[0] - t[0] * d, b1[1] - t[1] * d, b1[2] - t[2] * d]);
        frames.push([b1, cross3(b1, t)]);
      }
      const seedC = rng();
      addGrid(NA, NU, (a, u) => {
        const c = evalCubic(u), [f1, f2] = frames[Math.round(u * NU)];
        const ang = a * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        const n = [f1[0] * ca + f2[0] * sa, f1[1] * ca + f2[1] * sa, f1[2] * ca + f2[2] * sa];
        const ridges = colCat === CAT_BARK ? (0.86 + 0.22 * Math.sin(u * 24.0 + ang * 3.0)) : 0.96;
        const rad = lerp(rStart, rEnd, u) * ridges;
        const p = [c[0] + n[0] * rad, c[1] + n[1] * rad, c[2] + n[2] * rad];
        const tR = colCat === CAT_BARK ? clamp(0.18 + 0.65 * (0.5 + 0.5 * Math.sin(u * 18.0 + ang * 2.0))) : clamp(0.16 + u * 0.84);
        return { p, n, cat: colCat, t: tR, mul: 1.0, sway: Math.max(0, p[1] - WAIST_Y) * 0.90, stage: 0.03 + u * 0.22, seed: seedC };
      });
      if (recordAnchors) {
        const nA = Math.round(ptsTotal * 0.02 * 0.6);
        for (let i = 0; i < nA; i++) {
          const u = 0.25 + rng() * 0.6, p = evalCubic(u);
          connAnchors.push({ p, sway: Math.max(0, p[1] - WAIST_Y) * 0.90 });
        }
      }
      flush();
    return { evalCubic, evalTan };
  }

  // -------------------------------------------------------------------
  // Generic surface sampler used by the newer flowers.
  // f(u, v) -> local point; u = base..tip (0..1), v = edge..edge (-1..1)
  // -------------------------------------------------------------------
  // Hybrid petals: o.mesh = { nu, nv, keep } adds a connected surface under the petal and keeps only
  // `keep` of the dots on top (for texture). Smooth closed shapes (rose buds) look solid with far fewer points.
  function sampleSurface(o, pts) {
    const eps = 0.015;
    const rimFrac = o.rimFrac !== undefined ? o.rimFrac : 0.16;
    const aoBase = o.ao !== undefined ? o.ao : 0.4;
    const flutter = o.flutter !== undefined ? o.flutter : 1.0;
    const phase = o.phase !== undefined ? o.phase : nextOrganPhase();
    const szK = o.szK || 1.0;
    const vs = o.vary === false ? 1 : 1 + (varyRng() * 2 - 1) * VARY;       // this petal's size
    const vm = o.vary === false ? 1 : 1 + (varyRng() * 2 - 1) * 0.05;       // ...and shade
    const F = (u, v) => { const q = o.f(u, v); return [q[0] * vs, q[1] * vs, q[2] * vs]; };
    const surfAt = (u, v) => {
      const pC = F(u, v);
      const uu = u + eps <= 1 ? u + eps : u - eps;
      const vv = v + eps <= 1 ? v + eps : v - eps;
      const pU = F(uu, v), pV = F(u, vv);
      const su = uu > u ? 1 : -1, sv = vv > v ? 1 : -1;
      const du = [(pU[0] - pC[0]) * su, (pU[1] - pC[1]) * su, (pU[2] - pC[2]) * su];
      const dv = [(pV[0] - pC[0]) * sv, (pV[1] - pC[1]) * sv, (pV[2] - pC[2]) * sv];
      let n = norm3(cross3(du, dv));
      if (typeof o.orient === 'function') {
        n = o.orient(n, pC);
      } else if (o.orient === 'radial') {
        if (n[0] * pC[0] + n[1] * pC[1] < 0) n = [-n[0], -n[1], -n[2]];
      } else if (n[2] < 0) {
        n = [-n[0], -n[1], -n[2]];
      }
      if (o.nrm) n = norm3(o.nrm(n, pC, u, v));         // optional: soften / bend the normal (local space)
      return { pC, n, t: clamp(o.ramp ? o.ramp(u, v) : u), m: lerp(aoBase, 1.0, Math.pow(u, 0.6)) * (o.mul ? o.mul(u, v) : 1.0) * vm };
    };
    let lift = 0;
    // fine hairs along the rim: on by default for smooth (mesh) petals so their edges keep a velvety fuzz
    const hairProb = o.hairProb !== undefined ? o.hairProb : (o.mesh ? 0.16 : 0);
    const hairLen = o.hairLen || 0.009;
    if (o.mesh) {
      const seedP = rng();
      addGrid(o.mesh.nu || 12, o.mesh.nv || 8, (u, b) => {
        const q = surfAt(u, b * 2 - 1);
        return { p: o.fr.pt(q.pC), n: o.fr.dir(q.n), cat: o.cat, t: q.t, mul: q.m * 0.97, sway: o.sway, stage: o.stage + u * 0.12,
          seed: seedP, tipW: u * (0.2 + 0.8 * u) * flutter, phase };
      });
      pts = Math.round(pts * (o.mesh.keep !== undefined ? o.mesh.keep : 0.5));
      lift = 0.0012;
    }
    for (let k = 0; k < pts; k++) {
      const rim = rng() < rimFrac;
      let u, v;
      if (rim) {
        if (rng() < 0.45) { u = 0.9 + rng() * 0.1; v = rng() * 2 - 1; }
        else { u = 0.1 + rng() * 0.9; v = (rng() < 0.5 ? -1 : 1) * (0.88 + rng() * 0.12); }
      } else {
        u = Math.pow(rng(), o.uPow || 0.85);
        v = rng() * 2 - 1;
      }
      const q = surfAt(u, v);
      const pC = lift ? [q.pC[0] + q.n[0] * lift, q.pC[1] + q.n[1] * lift, q.pC[2] + q.n[2] * lift] : q.pC;
      const sz = (rim ? 1.62 + rng() * 0.48 : 1.50 + rng() * 0.55) * szK;
      const tipW = u * (0.2 + 0.8 * u) * flutter;
      const wp = o.fr.pt(pC), wn = o.fr.dir(q.n), seed = rng();
      pushPt(wp, wn, o.cat, q.t, q.m, sz, o.sway, o.stage + u * 0.12, seed, tipW, phase);
      if (rim && hairProb > 0 && u > 0.4 && rng() < hairProb) {
        const hl = hairLen * (0.6 + rng() * 0.8);
        pushHair(wp, [wp[0] + wn[0] * hl, wp[1] + wn[1] * hl, wp[2] + wn[2] * hl], o.cat, q.t, q.m * 1.08, 0.46,
          o.cat, 1.0, 1.18, 0.08, o.sway, o.stage + u * 0.12, seed, null, wn, tipW, phase);
      }
    }
  }

  function headSway(y) { return clamp((y - WAIST_Y) * 1.06, 0.22, 1.25); }

  // Small closed green bulb behind a head (hides the hollow back of cup-shaped flowers)
  function addHeadBulb(fr, sc, r, len, pts, sway) {
    closedSurf = true;
    for (let i = 0; i < pts; i++) {
      const u = rng(), ang = rng() * Math.PI * 2;
      const rr = (0.35 + 0.65 * Math.sin(u * Math.PI * 0.5 + 0.5)) * r * sc;
      const z = (-len + u * len) * sc;
      pushPt(fr.pt([Math.cos(ang) * rr, Math.sin(ang) * rr, z]), fr.dir(norm3([Math.cos(ang), Math.sin(ang), -0.35 + u * 0.5])),
        CAT_STEM, 0.55 + u * 0.4, 1.0, 1.5, sway * 0.92, 0.18, rng());
    }
    closedSurf = false;
  }


  // Wrapping paper: a pleated cone gathered at the tie, taller at the back, open at the front.
  // Always built (its own piece, tagged 'wrap') so the page can show/hide it instantly.
  // Colour comes from CAT.wrap / CAT.wrapLine, i.e. from the wrap the user picks, not the flower palette.
  function wrap() {
    flush(true);                            // close the last flower piece first
    curTag = 'wrap';
    wrapPointStart = ptsCount;
    const wr = createRng((opts.seed ^ 0x3C6EF372) >>> 0);
    // Rim height per direction: the usual shape, lowered wherever flower heads hang low,
    // so the paper never cuts through a flower. Smoothed so the edge stays a soft curve.
    const fit = new Float32Array(16);
    for (let k = 0; k < 16; k++) {
      let m = 9;
      for (let d = -2; d <= 2; d++) m = Math.min(m, headLow[(k + d + 16) & 15] + Math.abs(d) * 0.03);
      fit[k] = m - 0.07;
    }
    const sm = new Float32Array(16);
    for (let k = 0; k < 16; k++) sm[k] = (fit[(k + 15) & 15] + 2 * fit[k] + fit[(k + 1) & 15]) / 4;
    const fitAt = (th) => {
      const f = ((th + Math.PI) * 2.546479) - 0.5, k0 = Math.floor(f), t = f - k0;
      return sm[(k0 + 16) & 15] * (1 - t) + sm[(k0 + 17) & 15] * t;
    };
    const BOT = -0.90, PINCH = 0.112;
    const rimY = (th) => Math.max(WAIST_Y + 0.14, Math.min(0.06 - 0.15 * Math.sin(th), fitAt(th)));  // back high, front low
    const radius = (y, th, crumple) => {
      if (y <= WAIST_Y) {                                         // sleeve under the tie
        const t = (WAIST_Y - y) / (WAIST_Y - BOT);
        return PINCH + t * 0.05 + 0.006 * Math.sin(th * 5 + 1.3) * t + crumple * 0.004;
      }
      const t = (y - WAIST_Y);                                    // flare above the tie
      const pleat = 1 + (0.085 * Math.sin(th * 7 + 0.6) + 0.035 * Math.sin(th * 13 + 2.1)) * Math.min(1, t * 3.2);
      return (PINCH + t * 0.86 + t * t * 0.18) * pleat + crumple * 0.006;
    };
    // Paper surface: one connected triangle mesh (a grid around the cone) instead of ~120k dots.
    const eps = 0.004;
    const SLEEVE = 0.42;                                    // share of rows on the sleeve under the tie
    addGrid(224, 72, (a, s2) => {
      const th = a * Math.PI * 2;
      const top = rimY(th);
      const y = s2 < SLEEVE ? BOT + (s2 / SLEEVE) * (WAIST_Y - BOT) : WAIST_Y + ((s2 - SLEEVE) / (1 - SLEEVE)) * (top - WAIST_Y);
      const crumple = Math.sin(th * 23 + y * 41) * Math.sin(th * 11 - y * 29);
      const r = radius(y, th, crumple);
      const p = [Math.cos(th) * r, y, Math.sin(th) * r];
      const r1 = radius(y, th + eps, crumple), r2 = radius(Math.min(top, y + eps), th, crumple);
      const pa = [Math.cos(th + eps) * r1 - p[0], 0, Math.sin(th + eps) * r1 - p[2]];
      const pb = [Math.cos(th) * r2 - p[0], eps, Math.sin(th) * r2 - p[2]];
      let nn = norm3(cross3(pb, pa));
      if (nn[0] * p[0] + nn[2] * p[2] < 0) nn = [-nn[0], -nn[1], -nn[2]];
      const shade = 0.5 + 0.5 * crumple;
      // one shared seed + a stage that rises smoothly with height: the sheet unfurls as one piece
      return { p, n: nn, cat: CAT_WRAP, t: clamp(0.30 + shade * 0.55 + (y > WAIST_Y ? 0.1 : 0)), mul: 0.78 + 0.22 * shade,
        sway: Math.max(0, y - WAIST_Y) * 0.5, stage: 0.02 + s2 * 0.06, seed: 0.5, tipW: Math.max(0, y - WAIST_Y) * 0.25, phase: th };
    });

    // Trim stays as points (thin lines are what points are good at): the rim edge + three fold lines,
    // lifted a hair off the paper so they never flicker into it.
    const lift = 0.0035;
    const trimPt = (th, y, top, isRim) => {
      const crumple = Math.sin(th * 23 + y * 41) * Math.sin(th * 11 - y * 29);
      const r = radius(y, th, crumple) + lift;
      const p = [Math.cos(th) * r, y, Math.sin(th) * r];
      const nn = norm3([Math.cos(th), 0.25, Math.sin(th)]);
      const u = (y - BOT) / (top - BOT);
      pushPt(p, nn, CAT_WRAP_LINE, 0.85, 1.0, isRim ? 2.3 : 2.1, Math.max(0, y - WAIST_Y) * 0.5, 0.02 + u * 0.06, wr(), 0, th);
    };
    const nRim = Math.round(4200 * scaleB);
    for (let i = 0; i < nRim; i++) {
      const th = wr() * Math.PI * 2, top = rimY(th);
      trimPt(th, top - wr() * 0.006, top, true);
    }
    const folds = [0, 1, 2].map((m) => (Math.PI / 2 - 0.4 + m * Math.PI) / 1.5);
    const nFold = Math.round(1100 * scaleB);
    for (const f0 of folds) {
      for (let i = 0; i < nFold; i++) {
        const th = f0 + (wr() - 0.5) * 0.05, top = rimY(th);
        const y = WAIST_Y + 0.02 + Math.sqrt(wr()) * (top - WAIST_Y - 0.02);
        trimPt(th, y, top, false);
      }
    }
    flush(true, 'wrap');
    curTag = '';
    wrapPointCount = ptsCount - wrapPointStart;
  }

  // Ribbon wrap, bow and tails: built FIRST, so the bundle at the bottom appears before the flowers.
  // Uses its own random stream, so the flowers come out exactly as before.
  function ribbon() {
    const rb = createRng((opts.seed ^ 0x6A09E667) >>> 0);
      // Ribbon band, bow and tails: connected satin surfaces
      addGrid(48, 3, (a, b) => {
        const ang = a * Math.PI * 2;
        const r = 0.124 + Math.cos(ang * 2) * 0.006;
        return { p: [Math.cos(ang) * r, WAIST_Y + (b - 0.5) * 0.092, Math.sin(ang) * r], n: norm3([Math.cos(ang), 0.15, Math.sin(ang)]),
          cat: CAT_RIBBON, t: 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(ang - 1.0)), sway: 0.04, stage: 0.06, seed: 0.3 };
      });
      for (const side of [1, -1]) {
        addGrid(44, 3, (a, b) => {
          const t = a * Math.PI * 2, band = (b - 0.5) * 0.046;
          return { p: [side * (0.04 + Math.sin(t * 0.5) * 0.16), WAIST_Y + Math.sin(t) * 0.072 + band * 0.4, 0.138 + Math.sin(t * 0.5) * 0.055 + band * 0.6],
            n: norm3([side * 0.35, Math.cos(t) * 0.5, 0.8]), cat: CAT_RIBBON, t: 0.42 + 0.58 * Math.sin(t * 0.5), sway: 0.18, stage: 0.10, seed: 0.35 };
        });
        addGrid(3, 30, (b, u) => {
          const w = (b - 0.5) * 0.034;
          return { p: [side * (0.04 + u * 0.16 + Math.sin(u * 4.2) * 0.03) + w, WAIST_Y - 0.02 - u * 0.42, 0.160 + Math.cos(u * 3.5) * 0.035 + w * 0.4],
            n: norm3([side * 0.25, 0.15, 0.92]), cat: CAT_RIBBON, t: 1.0 - u * 0.35, sway: 0.10 + u * 0.35, stage: 0.12 + u * 0.08, seed: 0.4,
            tipW: u * u * 0.85, phase: side > 0 ? 4.1 : 1.7 };
        });
      }
      // a few satin glints along the bow edges
      const nGl = Math.round(80 * scaleB);
      for (let i = 0; i < nGl; i++) {
        const side = i % 2 === 0 ? 1 : -1, t = rb() * Math.PI * 2, band = (rb() < 0.5 ? -1 : 1) * 0.023;
        const p = [side * (0.04 + Math.sin(t * 0.5) * 0.16), WAIST_Y + Math.sin(t) * 0.072 + band * 0.4, 0.138 + Math.sin(t * 0.5) * 0.055 + band * 0.6];
        const n = norm3([side * 0.35, Math.cos(t) * 0.5, 0.8]), hl = 0.011;
        pushHair(p, [p[0] + n[0] * hl, p[1] + n[1] * hl, p[2] + n[2] * hl], CAT_RIBBON, 1.0, 1.0, 0.44, CAT_FIXED, 0, 0, 0.10, 0.18, 0.10, rb(), [1.0, 0.96, 0.78]);
      }
    flush(true);
  }

  // Botanical threads and sparkle dust. Called by the builder after build(); sends the last piece.
  function finish() {
    // Botanical Connecting Threads
    const connTarget = Math.min(3600, Math.round(2600 * scaleB));
    const aLen = connAnchors.length;
    if (aLen > 2) {
      for (let i = 0; i < connTarget; i++) {
        const a = connAnchors[Math.floor(rng() * aLen)];
        const b = connAnchors[Math.floor(rng() * aLen)];
        const dx = a.p[0] - b.p[0], dy = a.p[1] - b.p[1], dz = a.p[2] - b.p[2];
        const d = Math.hypot(dx, dy, dz);
        if (d > 0.06 && d < 0.40 && Math.abs(dy) < 0.16) {
          pushConn(a.p, b.p, 0.075 + rng() * 0.055, a.sway, b.sway, 0.22 + rng() * 0.20, rng());
        }
      }
    }

    // Ambient Dust & Opening Stardust Burst
    for (let i = 0; i < 420; i++) {
      const rad = 0.24 + Math.sqrt(rng()) * 1.24, ang = rng() * Math.PI * 2;
      pushDust([Math.cos(ang) * rad, (rng() * 2 - 1) * 1.05, Math.sin(ang) * rad * 0.85],
        [1.0, 0.90, 0.62], 1.5 + rng() * 1.6, 1.0, 1.0, rng());
    }
    for (let i = 0; i < 1100; i++) {
      const ang = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.22;
      pushDust([Math.cos(ang) * r, 0.16, Math.sin(ang) * r],
        [1.0, 0.88, 0.48], 1.9 + rng() * 2.2, 0.4 + rng() * 0.9, 2.0, rng());
    }
    if (emitPiece) emitPiece(true);
  }

  return {
    rng, scaleB, CAT, WAIST_Y,
    nextOrganPhase, setClosed, headSway,
    pushPt, pushPtFixed, pushHair, pushHairFixed,
    petalSurface, sampleSurface, addStem, addArchingLeaves, addBabysBreath, addCurveTube, addHeadBulb,
    makeFrame, clamp, lerp, mix3, norm3, cross3, dot3,
    mix: opts.mix || [],
    wrap, ribbon, finish, flush: () => flush()
  };
}
