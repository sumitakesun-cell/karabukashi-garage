// エンジンの音と回転の計算。録音は使わず、シリンダー1本ずつの排気の「パルス」から音を組み立てる。
// このクラスは toString() で AudioWorklet にも渡すので、外の変数を使わないこと。
class EngineCore {
  constructor(fs) {
    this.fs = fs; this.thr = 0; this.th = 0; this.x = 0; this.rpm = 0; this.st = 0; // st: 0停止 1始動中 2運転
    this.t = 0; this.load = 0; this.cut = 0; this.boost = 0; this.pops = 0; this.lastThr = 0;
    this.pipe = [new Float32Array(8192), new Float32Array(8192)]; this.w = 0; this.plp = [0, 0];
    this.tab = new Float32Array(1025);
    for (let i = 0; i <= 1024; i++) { // 排気1発の形：急に立ち上がり、引き戻しながら消える
      const u = i / 1024;
      this.tab[i] = u < .16 ? Math.sin(u / .16 * Math.PI / 2) ** 2 : (1 - (u - .16) / .84) ** 1.6 * Math.cos((u - .16) / .84 * Math.PI * .85);
    }
    this.siren = 0; this.sg = 0; this.son = 0; this.last = 0; this.dk = 0; this.seed = 12345; this.fade = 0; this.set(null);
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) | 0; return this.seed / 2147483648; } // -1〜1
  set(v) { // 乗り物を切りかえる。エンジンは止まった状態から
    this.dk += this.last; this.last = 0; this.v = v; this.pops = 0; this.siren = 0; this.sg = 0; this.sp = 0; this.sph = 0; this.sf = 0; this.x = 0; this.rpm = 0; this.st = 0; this.th = 0; this.load = 0; this.boost = 0; this.cut = 0; this.a = 0; this.fade = 0;
    this.pipe[0].fill(0); this.pipe[1].fill(0); this.plp = [0, 0];
    this.bq = [0, 0, 0, 0, 0, 0]; this.l1 = this.l2 = this.hp = this.hpx = 0; this.tick = this.knock = this.bov = this.burst = 0;
    this.k1 = this.k2 = this.n1 = this.n2 = 0; this.p1 = this.p2 = this.p3 = this.p4 = this.p5 = 0; this.wob = this.fl = this.bg = 0;
    this.sm = this.sr = this.comp = this.clk = this.clp = this.kt = this.kn = this.cat = this.flare = this.chime = this.p6 = this.p7 = this.rat = 0;
    if (!v) return;
    const n = v.fire.length; this.amp = new Float32Array(n).fill(1); this.prev = new Float32Array(n).fill(1e9);
    this.vary = new Float32Array(n); for (let i = 0; i < n; i++) this.vary[i] = 1 + this.rnd() * .1; // 気筒ごとの個体差
    this.nm = 1 / Math.pow(Math.max(1, n * v.wid / v.cyc), .6);
    this.D = v.pipe.map(f => Math.max(4, this.fs / (2 * f)));
    this.bc = v.body.map(([f, q, g]) => { const k = Math.tan(Math.PI * f / this.fs); return [k, 1 / q, g, 1 / (1 + k / q + k * k)]; });
  }
  finish(out, n) { // 仕上げ：サイレンを足し、切りかえた時の「プツッ」をなめらかに消す
    this.addSiren(out, n);
    if (this.dk) { const d = Math.exp(-1 / (this.fs * .005)); for (let i = 0; i < n; i++) { out[i] += this.dk; this.dk *= d; } if (Math.abs(this.dk) < 1e-5) this.dk = 0; }
    this.last = out[n - 1];
  }
  addSiren(out, n) { // サイレン。エンジンが止まっていても鳴る。回転灯と合わせるため sp（秒）で時刻を数える
    const v = this.v, fs = this.fs, kind = v.siren; if (!kind || (!this.siren && this.sg < 1e-4)) { this.sg = this.son = 0; return; }
    if (this.siren && !this.son) this.sp = 0; this.son = this.siren; // 鳴らすたびに頭から
    const TW = 2 * Math.PI, vol = kind === 'fire' ? .2 : kind === 'wail' ? .17 : .15;
    for (let i = 0; i < n; i++) {
      this.sg += ((this.siren ? 1 : 0) - this.sg) * (this.siren ? .002 : .0004); this.sp += 1 / fs; let y;
      if (kind === 'pipo') { // ピーポー：高い音と低い音を0.65秒ずつ
        const f = this.sp % 1.3 < .65 ? 960 : 770; this.sf += (f - (this.sf || f)) * .01 + (this.sf ? 0 : f);
        this.sph = (this.sph + this.sf / fs) % 1; const a = TW * this.sph; y = Math.sin(a) + .22 * Math.sin(2 * a) + .16 * Math.sin(3 * a);
      } else { // ウー：ゆっくり上がって、しばらくのばし、ゆっくり下がる
        const lo = kind === 'fire' ? 300 : 420, hi = kind === 'fire' ? 720 : 870, t = this.sp % 6.4, u = t < 1.8 ? t / 1.8 : t < 3.6 ? 1 : t < 6 ? 1 - (t - 3.6) / 2.4 : 0;
        this.sf = lo + (hi - lo) * u * u * (3 - 2 * u); this.sph = (this.sph + this.sf / fs) % 1; const a = TW * this.sph;
        y = (Math.sin(a) + .5 * Math.sin(2 * a) + .33 * Math.sin(3 * a) + .2 * Math.sin(4 * a) + .12 * Math.sin(5 * a)) * .8;
        if (kind === 'fire') { const b = this.sp % .6, e = Math.exp(-b * 5), w = TW * b; y = y * .75 + (Math.sin(w * 1180) + .7 * Math.sin(w * 1770 + 1) * Math.exp(-b * 6) + .5 * Math.sin(w * 2950 + 2) * Math.exp(-b * 12)) * e * Math.min(1, b * 900) * .75; }
      }
      const o = out[i] + y * vol * this.sg, ab = o < 0 ? -o : o; out[i] = ab <= .6 ? o : (o < 0 ? -1 : 1) * (.6 + .38 * Math.tanh((ab - .6) / .38));
    }
  }
  key(on) { if (!this.v) return; if (on && this.st === 0) { this.begin(); } else if (!on) this.st = 0; }
  begin() { // 始動の段取り。毎回すこしずつ長さを変える
    const v = this.v, r = () => (this.rnd() + 1) / 2; this.t = 0; this.cat = 0; this.flare = 0; this.clp = 0;
    if (!v.ev && this.x > v.idle / v.red * .9) { this.st = 2; return; } // まだ回っているうちなら、そのままかかる
    this.clk = this.rpm < 30 ? 1 : .3; if (this.rpm < 30) { this.a = r() * v.cyc * .999; this.prev.fill(1e9); } else this.amp.fill(.16);
    if (v.ev) { this.st = 2; this.chime = 1e-6; return; }
    this.st = 1; this.how = v.start || 'cell';
    this.tc = this.how === 'kick' ? .85 * (r() < .35 ? 1 : r() < .8 ? 2 : 3) - .73 : this.how === 'ext' ? 1.15 : (v.clat ? 1 : v.kind === 'bike' ? .5 : .65) * (.85 + r() * .5); // 火がつき始める時刻
    this.kt = -1; this.sm = 0; this.sr = 0;
  }
  crank(dt) { // セルやキックでクランクを回している間。圧縮のたびに重くなって回転が落ちる
    const v = this.v, nc = v.fire.length, c = this.a * nc / v.cyc % 1; this.comp = nc ? (.5 - .5 * Math.cos(2 * Math.PI * c)) ** 1.6 : 0;
    const dep = .55 / Math.pow(nc, .55), k = this.how; let to = 0, rate = 45;
    if (k === 'kick') {
      const n = Math.floor(this.t / .85), u = this.t - n * .85; if (n !== this.kt) { this.kt = n; this.clk = n ? .3 : this.fade > .5 ? .12 : .45; this.clp = 0; }
      to = u < .16 ? 620 * Math.sin(u / .16 * Math.PI / 2) : 0; rate = u < .16 ? 30 : 7; this.rat = u < .16 ? .5 : u > .26 && u < .56 ? .8 : 0; // rat: ふみこむ音と、ペダルがもどる時のカチカチ
    } else if (k === 'ext') { to = 3000 * Math.min(1, this.t / 1.1) ** .7; this.sm += (1 - this.sm) * Math.min(1, dt * 14); rate = 14; }
    else { to = (v.clat ? 175 : v.kind === 'bike' ? 330 : 235) * Math.min(1, this.t / .12); this.sm += ((this.t > .05 ? 1 : 0) - this.sm) * Math.min(1, dt * 40); }
    const top = to * 1.08; to *= 1 - dep * this.comp; this.x += (to / v.red - this.x) * Math.min(1, dt * rate);
    this.sr = k === 'kick' ? this.x * v.red : Math.min(this.x * v.red, top); // エンジンが先に回りだしても、セルの音はつられて上がらない
    if (this.t > this.tc) this.cat = Math.min(1, this.cat + dt * (v.clat ? 2.2 : 4)); // 1発、2発とかかり始める
    if (this.cat >= 1 || this.x > v.idle / v.red * .9) { this.st = 2; this.flare = 1; this.clk = Math.max(this.clk, .3); this.clp = 0; this.rat = 0; this.t = 0; }
    return .15 + this.cat * .5;
  }
  step(dt) { // 回転の動き
    const v = this.v; if (!v) return;
    this.th += (this.thr - this.th) * Math.min(1, dt / .03);
    const idle = v.idle / v.red, up = .66 / v.inert, down = .62 / Math.pow(v.inert, .7);
    this.t += dt; let load = 0;
    if (this.st === 2) {
      this.wob += (this.rnd() * .5 - this.wob) * Math.min(1, dt * 5);
      const soft = v.ev || v.clat, th = this.th < .02 ? 0 : this.th;
      let to = idle * (1 + this.wob * (.05 + (v.lope || 0) * .22) * (1 - th)) + Math.pow(th, 1.15) * ((soft ? 1 : 1.12) - idle);
      if (this.flare > .01) { // かかった直後は、ひと吹きしてからアイドリングに落ちつく
        to = Math.max(to, idle + Math.min(idle * .75, .3) * Math.min(1, this.flare * 1.4)); this.flare -= dt * (v.clat ? 1.6 : 1.25);
      }
      if (this.cut > 0) { this.cut -= dt; this.x -= dt * Math.min(3, .55 / v.inert); }
      else {
        const e = to - this.x; this.x += Math.max(-down * (.45 + this.x * .75), Math.min(up * (.55 + .75 * Math.sin(Math.min(1, this.x) * 2.4)), e * 14)) * dt;
        load = Math.max(0, Math.min(1, e * 5 + .12 + th * .45));
        if (!soft && this.x >= 1) { this.x = 1; this.cut = .055; }
      }
      if (this.x < idle * .8 && !v.ev) this.x += (idle - this.x) * Math.min(1, dt * 8);
      const bt = v.turbo ? this.x * load : 0; this.boost += (bt - this.boost) * Math.min(1, dt * (bt > this.boost ? 2.2 : 1.6));
      if (v.turbo && this.lastThr > .45 && this.th < .3 && this.boost > .3) { this.bov = this.boost; this.boost *= .35; }
    } else if (this.st === 1) { // セルモーター → 初爆 → アイドリング
      load = this.crank(dt);
    } else { this.x -= dt * (.25 + this.x * 1.6) / Math.max(.3, v.inert); this.boost *= .97; }
    if (this.st !== 1) { this.sm *= Math.exp(-dt / .07); this.sr *= Math.exp(-dt / .16); this.rat = 0; this.comp = 0; } // セルが離れて「ヒュン」と止まる
    this.lastThr += (this.th - this.lastThr) * Math.min(1, dt * 9);
    this.x = Math.max(0, this.x); this.rpm = this.x * v.red; this.load += (load - this.load) * Math.min(1, dt / .035);
  }
  render(out, n) {
    const v = this.v, fs = this.fs; if (!v) { out.fill(0); return; }
    if (!this.st && this.rpm < 1 && this.fade < 1e-4) { // 止まっている間は計算しない（ごく小さい数の計算は電池を食う）
      if (this.fade) { const k = ['siren', 'sg', 'sp', 'sph', 'sf', 'dk', 'last'].map(q => [q, this[q]]); this.set(v); for (const [q, x] of k) this[q] = x; } out.fill(0); this.finish(out, n); return;
    }
    const TW = 2 * Math.PI, bl = 64;
    for (let s = 0; s < n; s += bl) {
      const m = Math.min(bl, n - s), r0 = this.rpm; this.step(m / fs);
      const r1 = this.rpm, live = this.st === 2, x = this.x, L = this.load, idle = v.idle / v.red;
      const big = (.52 + .48 * L) * (.72 + .28 * Math.min(1, x)) * (live ? 1 : this.st === 1 ? .8 : 0), wid = Math.min(v.wid, Math.max(20, .27 * this.rpm)); // 排気の1発は、回転が低くても0.045秒まで
      const lpf = Math.min(fs * .42, v.lp * (.8 + 1.5 * L + .8 * x)), lc = 1 - Math.exp(-TW * lpf / fs);
      const dcut = 1 - Math.exp(-TW * Math.min(9000, v.lp * 2.4) / fs), nf = v.fire.length, cold = 1 - Math.min(1, Math.max(0, (x - idle) / .25));
      const ext = this.how === 'ext' ? 22 : v.kind === 'bike' ? 95 : 118, sg = (this.how === 'kick' ? .3 : this.how === 'ext' ? .17 : .115) / (v.vol || 1), clD = Math.exp(-1 / (fs * .02)); // ext: 1回転あたりの歯の数  sg: 車種ごとの音量倍率を打ち消す
      const bk = 1 / (fs * .004); // 音の強さは少しなまして変える（始動・停止の時のプツッを防ぐ）
      const tickD = Math.exp(-1 / (fs * .0022)), knD = Math.exp(-1 / (fs * .004)), bvD = Math.exp(-1 / (fs * .13)), brD = Math.exp(-1 / (fs * .011));
      const vol = (v.vol || 1) * (1 + (v.ev ? 0 : v.idle > 3000 ? 0 : .9) * cold * (1 - L));
      const target = this.st || r1 > 40 ? 1 : 0, kk = 2 * Math.sin(Math.PI * Math.min(.16, 1900 / fs));
      for (let i = 0; i < m; i++) {
        const rpm = r0 + (r1 - r0) * i / m; this.fl += (this.rnd() * .16 - this.fl) * .004; this.a += rpm * 6 / fs * (1 + this.fl); if (this.a >= v.cyc) this.a -= v.cyc;
        const nz = this.rnd(); let b0 = 0, b1 = 0; this.bg += (big - this.bg) * bk;
        for (let c = 0; c < nf; c++) {
          let p = this.a - v.fire[c]; if (p < 0) p += v.cyc;
          if (p < this.prev[c]) { // ここで点火
            const lop = (v.lope || 0) * cold; let q = this.vary[c] * (1 + this.rnd() * (.11 + lop * .45));
            if (lop && this.rnd() > 1 - lop * .35) q *= .3;
            if (this.cut > 0) q *= .06;
            if (this.st === 1) { const f = (this.rnd() + 1) / 2 < this.cat * .9; q *= f ? 1.25 : this.how === 'kick' ? .3 : .16; if (f) this.x += idle * .3 / Math.sqrt(nf); } // 火がつくまでは「シュッ」と息だけ
            const hot = v.pop && live && ((this.cut > 0 && this.rnd() > .72) || (this.th < .06 && x > .42 && this.rnd() > 1 - v.pop * .35 * x * 4 / Math.max(4, nf)));
            if (hot) { this.burst = 1.1 + this.rnd() * .5; this.pops++; }
            this.amp[c] = q; this.tick = v.mech; if (v.clat && live) this.knock = v.clat * (.75 + .25 * this.rnd());
          }
          this.prev[c] = p;
          if (p < wid) {
            const e = this.tab[(p / wid * 1024) | 0] * this.amp[c], y = e * this.bg * (1 + nz * v.noise * (1.1 + 1.9 * L));
            if (v.bank && v.bank[c]) b1 += y * (1 - (v.uneq || 0) * .5); else b0 += y;
          }
        }
        if (this.burst > .001) { b0 += (nz * .8 + .5) * this.burst; this.burst *= brD; }
        // 排気管：先で反射した波が戻ってきて重なる
        const w = this.w; let sum = 0;
        for (let k = 0; k < 2; k++) {
          const P = this.pipe[k], d = this.D[k], di = d | 0, fr = d - di;
          const back = P[(w - di) & 8191] * (1 - fr) + P[(w - di - 1) & 8191] * fr;
          this.plp[k] += (back - this.plp[k]) * dcut;
          const inp = v.bank ? (k ? b1 : b0) : (k ? b0 * .45 : b0);
          const y = inp - this.plp[k] * v.ref; P[w & 8191] = y; sum += y;
        }
        this.w = (w + 1) & 8191;
        let y = sum * this.nm, res = 0;
        for (let k = 0; k < 2; k++) { // 胴鳴り（共鳴2つ）
          const c = this.bc[k], j = k * 2, hp = (y - (c[1] + c[0]) * this.bq[j] - this.bq[j + 1]) * c[3];
          const bp = c[0] * hp + this.bq[j]; this.bq[j] = c[0] * hp + bp; const lo = c[0] * bp + this.bq[j + 1]; this.bq[j + 1] = c[0] * bp + lo;
          res += bp * c[1] * c[2];
        }
        y = y * .62 + res * 1.5; y = Math.tanh(y * (1.1 + L * 1.5));
        this.l1 += (y - this.l1) * lc; this.l2 += (this.l1 - this.l2) * lc; y = this.l2 * .75 + this.l1 * .25;
        // 機械の音（カチカチ・ガラガラ・セル・ターボ・モーター）
        this.n1 += (nz - this.n1) * .35; const hi = nz - this.n1;
        if (this.tick > .001) { y += hi * this.tick * .1 * (.6 + x * .5); this.tick *= tickD; }
        if (v.clat) { this.k1 += kk * this.k2; const h = nz * this.knock - this.k1 - .5 * this.k2; this.k2 += kk * h; y += this.k2 * .17 * (1.1 - L * .4); this.knock *= knD; }
        if (this.sm > .001) { // セルモーター：歯車のかみ合う音。圧縮で重くなると、低く、うなりが強くなる
          const f = this.sr / 60 * ext * (1 + this.fl * 2.5); this.p1 = (this.p1 + f / fs) % 1; this.p6 = (this.p6 + f * 2.37 / fs) % 1; const a = TW * this.p1;
          const w = Math.sin(a) * .5 + Math.sin(2 * a) * .55 + Math.sin(3 * a) * .4 + Math.sin(5 * a) * .22 + Math.sin(TW * this.p6) * .35;
          y += Math.tanh(w * (1 + nz * .45) * (.75 + this.comp * 1.1)) * this.sm * (.5 + .5 * this.comp) * sg + hi * this.sm * (.25 + this.comp * .5) * sg;
        }
        if (this.rat) { this.p1 = (this.p1 + (30 + this.sr * .22) / fs) % 1; y += hi * Math.exp(-this.p1 * 9) * sg * 1.3 * this.rat; } // キックのラチェット
        if (this.clk > .001) { this.clp += 1 / fs; y += (Math.sin(TW * 95 * this.clp) * .9 + hi * .9 * Math.exp(-this.clp * 160) + Math.sin(TW * 1350 * this.clp) * .3 * Math.exp(-this.clp * 90)) * this.clk * sg * 1.5; this.clk *= clD; } // ガチッ
        if (this.chime) { const q = this.chime; this.chime += 1 / fs; for (let k = 0; k < 3; k++) { const u = q - .12 - k * .13; if (u > 0) y += Math.sin(TW * [660, 880, 1320][k] * u) * Math.exp(-u * 5) * Math.min(1, u * 300) * sg * .55; } if (q > 1.8) this.chime = 0; }
        if (v.turbo) {
          this.p2 = (this.p2 + (1700 + 6800 * this.boost) / fs) % 1; y += Math.sin(TW * this.p2) * this.boost * this.boost * .035 * v.turbo;
          if (this.bov > .002) { this.n2 += (hi - this.n2) * .5; y += (hi - this.n2 * .3) * this.bov * .3 * v.turbo; this.bov *= bvD; }
        }
        if (v.ev) {
          const f = rpm / 60; this.p2 = (this.p2 + f * 4 / fs) % 1; this.p3 = (this.p3 + f * 8.02 / fs) % 1; this.p4 = (this.p4 + f * 1.5 / fs) % 1; this.p5 = (this.p5 + (110 + 60 * x) / fs) % 1;
          const g = Math.min(1, x * 5) * (.25 + .75 * L); y += (Math.sin(TW * this.p2) * .3 + Math.sin(TW * this.p3) * .13 + Math.sin(TW * this.p4 + Math.sin(TW * this.p2) * .8) * .3) * g + (this.st ? Math.sin(TW * this.p5) * .05 + Math.sin(TW * this.p5 * 2) * .03 : 0);
        }
        this.hp = .9975 * (this.hp + y - this.hpx); this.hpx = y;
        this.fade += (target - this.fade) * .0012;
        const o = this.hp * this.fade * vol; const ab = o < 0 ? -o : o; out[s + i] = ab <= .6 ? o : (o < 0 ? -1 : 1) * (.6 + .38 * Math.tanh((ab - .6) / .38));
      }
    }
    this.finish(out, n);
  }
}
