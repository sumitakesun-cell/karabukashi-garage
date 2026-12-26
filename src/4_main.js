{
const $ = id => document.getElementById(id), byId = Object.fromEntries(VEHICLES.map(v => [v.id, v]));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
// ---- 保存と診断ログ（この端末の中だけ。秘密の情報は入れない）
const KEY = 'karabukashi1', LOGKEY = 'karabukashi1.log';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const S = Object.assign({ car: 'cruiser', vol: 2, best: {}, quiz: 0 }, load(KEY, {})); if (!byId[S.car]) S.car = 'cruiser';
if (!S.best || typeof S.best !== 'object') S.best = {};
const logs = load(LOGKEY, []); let logT = 0; const flush = () => { clearTimeout(logT); logT = 0; save(LOGKEY, logs); };
const log = (k, d = '') => { logs.push([new Date().toISOString().slice(0, 19) + 'Z', k, typeof d === 'object' ? JSON.stringify(d) : String(d)]); while (logs.length > 250) logs.shift(); if (!logT) logT = setTimeout(flush, 800); };
addEventListener('error', e => log('error', `${e.message} @${e.lineno}`)); addEventListener('unhandledrejection', e => log('reject', e.reason));
log('start', { v: '1.0', size: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio });

// ---- 音の出口。AudioWorklet がだめなら ScriptProcessor、音が出せない間は画面だけ動かす
const VOL = [0, .35, .7, 1]; let A, out, node, sim = new EngineCore(8000), lastMsg = -1e9, st = { rpm: 0, x: 0, st: 0, load: 0, pops: 0, boost: 0 }, thr = 0, V = byId[S.car], ver = 0;
const snap = (c, ver) => ({ rpm: c.rpm, x: c.x, st: c.st, load: c.load, pops: c.pops, boost: c.boost, ver });
const apply = (c, m) => { if ('v' in m) c.set(m.v); if ('thr' in m) c.thr = m.thr; if ('siren' in m) c.siren = m.siren; if ('key' in m) c.key(m.key); if (m.sync && m.sync.st === 1) c.key(true); /* 始動の途中で音が用意できた時は、頭からかけ直す */ else if (m.sync && c.st !== m.sync.st) { c.st = m.sync.st; c.x = m.sync.x; c.rpm = m.sync.rpm; } };
const send = m => { if (m.v || 'key' in m) m.ver = ++ver; apply(sim, m); if (node) node.send(m); };
const got = m => { if (m.ver !== ver) return; const now = performance.now(); if (!alive()) log('sound', 'on ' + node.kind + ' ' + A.sampleRate); lastMsg = now; st = m; sim.x = m.x; sim.rpm = m.rpm; sim.st = m.st; sim.boost = m.boost; sim.pops = m.pops; };
const alive = () => performance.now() - lastMsg < 250;
let booting = false, siren = 0, sirenT = 0;
async function wake() { // 指でさわった時に呼ぶ（iPhone はここでしか音を始められない）
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  if (A) { if (A.state !== 'running' && A.state !== 'closed') A.resume().catch(() => {}); return; }
  if (booting) return; booting = true;
  const C = window.AudioContext || window.webkitAudioContext; if (!C) { log('sound', 'none'); return; }
  A = new C({ latencyHint: 'interactive' }); A.resume().catch(() => {}); A.onstatechange = () => log('audio', A.state);
  out = A.createGain(); out.gain.value = VOL[S.vol];
  const wet = A.createGain(), rev = A.createConvolver(), len = A.sampleRate * .55 | 0, ir = A.createBuffer(2, len, A.sampleRate); // ガレージの響き
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let l = 0; for (let i = 0; i < len; i++) { l += (Math.random() * 2 - 1 - l) * (.55 - .4 * i / len); d[i] = i < 300 ? 0 : l * Math.exp(-6 * i / len); } }
  rev.buffer = ir; wet.gain.value = .3; const lim = A.createDynamicsCompressor(); lim.threshold.value = -5; lim.ratio.value = 8; lim.attack.value = .002; lim.release.value = .12;
  const bus = A.createGain(); bus.gain.value = .85; bus.connect(lim); bus.connect(rev).connect(wet).connect(lim); lim.connect(out).connect(A.destination);
  const src = `${EngineCore.toString()}\nconst apply=${apply.toString()},snap=${snap.toString()};
registerProcessor('engine',class extends AudioWorkletProcessor{constructor(){super();this.c=new EngineCore(sampleRate);this.n=0;this.ver=0;this.port.onmessage=e=>{apply(this.c,e.data);if(e.data.ver)this.ver=e.data.ver}}
process(i,o){const b=o[0][0];this.c.render(b,b.length);if(++this.n%6==0)this.port.postMessage(snap(this.c,this.ver));return true}})`;
  if (A.audioWorklet && window.AudioWorkletNode) for (const mk of [() => URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), () => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(src)]) {
    if (node) break;
    try { await A.audioWorklet.addModule(mk()); const w = new AudioWorkletNode(A, 'engine', { numberOfInputs: 0, outputChannelCount: [1] }); w.port.onmessage = e => got(e.data); w.onprocessorerror = () => { log('error', 'worklet'); w.disconnect(); script(bus); }; w.connect(bus); node = { kind: 'worklet', send: m => w.port.postMessage(m) }; }
    catch (e) { log('worklet-ng', e.message); }
  }
  if (!node) script(bus); else hello();
}
const hello = () => { node.send({ v: V, thr, siren, ver, sync: { st: sim.st, x: sim.x, rpm: sim.rpm } }); };
function script(bus) {
  const c = new EngineCore(A.sampleRate), p = A.createScriptProcessor(1024, 0, 1); let mv = 0;
  p.onaudioprocess = e => { const b = e.outputBuffer.getChannelData(0); c.render(b, b.length); got(snap(c, mv)); };
  p.connect(bus); node = { kind: 'script', p, send: m => { apply(c, m); if (m.ver) mv = m.ver; } }; hello();
}
for (const ev of ['pointerup', 'touchend', 'keydown']) addEventListener(ev, () => { if (A) wake(); }, { passive: true });
document.addEventListener('visibilitychange', () => { log(document.hidden ? 'hide' : 'show'); letGo(); if (document.hidden) { setSiren(0); flush(); A?.suspend().catch(() => {}); } else A?.resume().catch(() => {}); });
addEventListener('pagehide', flush);

// ---- 乗り物の切りかえ
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= .04 ? x / 12.9 : ((x + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const pic = v => `<svg viewBox="0 0 400 200" style="--p:${v.paint};--t:${v.trim}" aria-hidden="true">${ART[v.id].svg}</svg>`;
const who = () => mode === 'quiz' && Q && !Q.done ? 'quiz' + (Q.i + 1) : V.id;
let mode = 'free', map = null, maxR = 0;
const P = (r, a) => { const t = (a - 90) * Math.PI / 180; return [(200 + r * Math.cos(t)).toFixed(1), (176 + r * Math.sin(t)).toFixed(1)]; };
const ang = rpm => -118 + 236 * clamp(rpm / V.max, 0, 1), blank = () => mode === 'quiz' && !Q.done;
const arc = (r, a, b) => `M${P(r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${P(r, b)}`;
function dial() { // 0〜最大回転の目もり。乗り物ごとに作りなおす
  const big = V.max > 12000 ? 2000 : V.max > 4000 ? 1000 : 500, sub = big / (big === 500 ? 5 : 4); let t = ''; if (blank()) for (let a = -118; a <= 119; a += 23.6) t += `<path d="M${P(158, a)}L${P(142, a)}" stroke="#17191b" stroke-width="4"/>`; else
  for (let r = 0; r <= V.max + 1; r += sub) { const a = ang(r), m = Math.abs(r / big - Math.round(r / big)) < .01, hot = r >= V.red - 1; t += `<path d="M${P(158, a)}L${P(m ? 138 : 148, a)}" stroke="${hot ? 'var(--red)' : '#17191b'}" stroke-width="${m ? 5 : 2}"/>`;
    if (m) { const [x, y] = P(118, a); t += `<text x="${x}" y="${+y + 9}" text-anchor="middle" font-size="27" fill="${hot ? 'var(--red)' : '#17191b'}">${big === 500 ? r / 1000 : Math.round(r / 1000)}</text>`; } }
  $('dial').innerHTML = `<svg viewBox="6 -4 388 262" aria-hidden="true"><path d="M${P(172, -124)}A172 172 0 1 1 ${P(172, 124)}Z" fill="#17191b" stroke="#17191b" stroke-width="12" stroke-linejoin="round"/><path d="M${P(168, -123)}A168 168 0 1 1 ${P(168, 123)}Z" fill="var(--face)"/>
${blank() ? '' : `<path d="${arc(158, ang(V.red), 118)}" fill="none" stroke="var(--red)" stroke-width="9"/>`}<path id="band" fill="none" stroke="var(--go)" stroke-width="24" opacity=".85"/><path id="hold" fill="none" stroke="#17191b" stroke-width="7"/>${t}
${blank() ? '' : `<text x="200" y="118" text-anchor="middle" font-size="15" fill="#555">×1000 回転</text><text id="rpm" x="200" y="246" text-anchor="middle" font-size="42" fill="#17191b">0</text>`}
<g id="needle"><path d="M196 192 198.6 30h2.8L204 192z" fill="var(--red)"/><circle cx="200" cy="176" r="15" fill="#17191b"/></g></svg>`;
  need = $('needle'); rpmT = $('rpm'); band = $('band'); hold = $('hold'); shown = -1;
}
let need, rpmT, band, hold, shown = -1;
function show(v, why) {
  setSiren(0); V = v; map = null; send({ v }); setThr(0); st = { rpm: 0, x: 0, st: 0, load: 0, pops: 0, boost: 0 }; seenPops = 0; popsN = 0; puffs.length = 0; maxR = 0;
  const hidden = mode === 'quiz' && !Q?.done, bg = hidden ? '#a9b4bb' : v.bg;
  document.body.style.setProperty('--bg', bg); document.body.classList.toggle('lite', lum(bg) < .16);
  $('stage').querySelector('h1').textContent = hidden ? 'この音はどれ？' : v.name; $('stage').querySelector('.eng').textContent = hidden ? 'スロットルを動かして、よく聞く' : v.eng; $('stage').querySelector('.note').textContent = hidden ? '' : v.note;
  $('art').innerHTML = hidden ? '' : pic(v); $('cover').hidden = !hidden; const bike = v.kind === 'bike' && !hidden; $('pedal').hidden = bike; $('grip').hidden = !bike;
  dial(); $('siren').hidden = !v.siren || mode === 'quiz'; $('title').classList.toggle('tall', ['truck', 'fire', 'ambulance'].includes(v.id));
  if (mode !== 'quiz') { S.car = v.id; save(KEY, S); for (const b of $('strip').children) { const on = b.dataset.id === v.id; b.setAttribute('aria-pressed', on); if (on) { const s = $('strip'); s.scrollTo({ left: b.offsetLeft - s.clientWidth / 2 + b.offsetWidth / 2, behavior: why === 'boot' || calm ? 'auto' : 'smooth' }); } } }
  log('car', who()); ignUI();
}
$('strip').innerHTML = VEHICLES.map(v => `<button data-id="${v.id}" style="--b:${v.bg}" aria-label="${v.name}">${pic(v)}</button>`).join('');
const go = id => { if (id !== V.id) { const was = st.st > 0; endAim(); show(byId[id]); if (was) key(true); if (pid !== null) at(); if (mode === 'aim') startAim(); } };
$('strip').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.id); });
const turn = d => { if (mode !== 'quiz') go(VEHICLES[(VEHICLES.indexOf(V) + d + VEHICLES.length) % VEHICLES.length].id); };
$('prev').addEventListener('click', () => turn(-1)); $('next').addEventListener('click', () => turn(1));
let sw = null; $('stage').addEventListener('pointerdown', e => sw = [e.clientX, e.clientY]); $('stage').addEventListener('pointerup', e => { if (sw && Math.abs(e.clientX - sw[0]) > 50 && Math.abs(e.clientY - sw[1]) < 60 && !e.target.closest('.nav,#siren')) turn(e.clientX < sw[0] ? 1 : -1); sw = null; });
$('stage').style.touchAction = 'pan-y';

// ---- サイレンと赤色灯
function setSiren(on) { if (on === siren) return; siren = on; sirenT = 0; if (on) wake(); send({ siren: on }); $('siren').setAttribute('aria-pressed', !!on); $('art').classList.toggle('sir', !!on); log('siren', (on ? 'on ' : 'off ') + V.id); }
$('siren').addEventListener('click', () => setSiren(siren ? 0 : 1));
// ---- 始動ボタンとスロットル
const letGo = () => { pid = null; held = 0; latch = false; setThr(0); };
const key = on => { wake(); if (!on) letGo(); send({ key: on }); st = { ...st, st: on ? Math.max(1, st.st) : 0 }; log('key', (on ? 'on ' : 'off ') + who() + (maxR ? ' max' + Math.round(maxR) : '')); ignUI(); };
const ignUI = () => { const on = st.st > 0; if ($('ign').getAttribute('aria-pressed') !== String(on)) { $('ign').setAttribute('aria-pressed', on); $('ign').lastChild.innerHTML = 'エンジン<br>' + (on ? '停止' : '始動'); } };
$('ign').addEventListener('click', () => key(!st.st));
function setThr(t) { t = clamp(t, 0, 1); if (t === thr) return; thr = t; send({ thr: t }); const p = Math.round(t * 100); $('fill').style.transform = `scaleY(${t})`; $('pct').textContent = p + '%'; $('thr').setAttribute('aria-valuenow', p); $('pedal').style.transform = `rotateX(${8 + t * 38}deg)`; $('grip').style.backgroundPosition = `0 0,0 ${-t * 56}px`; }
let pid = null, rect, pressT = 0, py = 0, held = 0, latch = false; // held: 押しているキーの向き / latch: キーで決めた開きを保つ（ねらって用）
 const at = () => setThr(Math.max(.04, .04 + (rect.bottom - rect.height * .1 - py) / (rect.height * .78)));
$('thr').addEventListener('pointerdown', e => { if (pid !== null || e.button) return; e.preventDefault(); $('thr').focus({ preventScroll: true }); pid = e.pointerId; rect = $('thr').getBoundingClientRect(); try { $('thr').setPointerCapture(pid); } catch {} held = 0; latch = false; pressT = performance.now(); py = e.clientY; if (!st.st) key(true); wake(); at(); });
$('thr').addEventListener('pointermove', e => { if (e.pointerId === pid) { py = e.clientY; at(); } });
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) $('thr').addEventListener(n, e => { if (e.pointerId === pid) { pid = null; setThr(0); } });
document.addEventListener('contextmenu', e => { if (!e.target.closest('textarea')) e.preventDefault(); });
const keyUp = () => { held = 0; };
addEventListener('keydown', e => { if (!$('box').hidden) { if (e.key === 'Escape') shut(); return; } if (e.metaKey || e.ctrlKey || e.altKey) return keyUp();
  const onBtn = e.target.closest?.('button'); if (e.key === 'ArrowUp' || (e.key === ' ' && !onBtn)) { e.preventDefault(); if (!e.repeat) { if (!st.st) key(true); held = 1; latch = mode === 'aim'; } } else if (e.key === 'ArrowDown') { e.preventDefault(); held = -1; } else if (e.key.toLowerCase() === 's' && !e.repeat && !$('siren').hidden) setSiren(siren ? 0 : 1); else if (e.key === 'ArrowLeft') turn(-1); else if (e.key === 'ArrowRight') turn(1); else if (e.key === 'Enter' && !onBtn && !e.repeat) key(!st.st); });
addEventListener('keyup', e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Meta') keyUp(); }); addEventListener('blur', letGo);
// 押したボタンに選択が残ると、スペースやEnterがそのボタンに効いてしまうので外す
$('app').addEventListener('click', e => { if (e.detail > 0) e.target.closest('button')?.blur(); });

// ---- 遊び方1：ねらって（みどりの所で針を止める）
let aim = null, Q = null; const say = t => { $('say').innerHTML = ''; if (t) { const s = document.createElement('span'); s.textContent = t; $('say').append(s); } };
const N = 8, W = .05; const endAim = () => { aim = null; band?.removeAttribute('d'); hold?.removeAttribute('d'); if (mode === 'aim') say(''); };
function startAim() { aim = { n: 0, t: 0, h: 0, go: false }; nextAim(); }
function nextAim() { const lo = Math.max(.22, V.idle / V.red + .14); let c; do c = lo + Math.random() * (.9 - lo); while (aim.c && Math.abs(c - aim.c) < .16); aim.c = c; aim.h = 0; band.setAttribute('d', arc(158, ang((c - W) * V.red), ang((c + W) * V.red))); hold.removeAttribute('d'); aimSay(); }
const aimSay = () => say(aim.go ? `みどりで1秒とめる　のこり${N - aim.n}` : 'みどりの所で針を1秒とめる。吹かすとスタート');
function tickAim(dt) {
  if (!aim || !$('box').hidden) return; if (!aim.go) { if (thr > 0 && st.st === 2) { aim.go = true; aimSay(); } else return; }
  aim.t += dt; const x = st.rpm / V.red, inn = Math.abs(x - aim.c) <= W; aim.h = clamp(aim.h + (inn ? dt : -dt * 1.5), 0, 1);
  if (aim.h > 0) hold.setAttribute('d', arc(158, ang((aim.c - W) * V.red), ang((aim.c - W + 2 * W * aim.h) * V.red))); else hold.removeAttribute('d');
  if (aim.h >= 1) { beep(1); if (++aim.n < N) nextAim(); else { const t = +aim.t.toFixed(1), s = t < 20 ? 3 : t < 32 ? 2 : 1, b = S.best[V.id], best = !b || t < b; if (best) { S.best[V.id] = t; save(KEY, S); } log('aim', { car: V.id, t }); endAim(); letGo();
    open(`<h2>${['', '完走しました', 'いい足さばき', '職人のスロットル'][s]}</h2>${stars(s)}<div class="n">${t}秒</div><p>${V.name}　${best ? '自己ベストです' : `自己ベスト ${b}秒`}</p><div class="row"><button data-a="free">自由にもどる</button><button class="main" data-a="aim">もう1回</button></div>`); } }
}
const stars = n => `<svg width="132" height="42" viewBox="0 0 132 42" role="img" aria-label="星${n}つ">${[0, 1, 2].map(i => `<path transform="translate(${i * 44} 0)" d="m21 3 5.4 11.6 12.6 1.6-9.3 8.7 2.4 12.6L21 31.3 9.900 37.500l2.400-12.600L3 16.200l12.600-1.600z" fill="${i < n ? '#e0a21a' : '#dcd9cf'}"/>`).join('')}</svg>`;
function beep(ok) { if (!A || A.state !== 'running') return; const t = A.currentTime; (ok ? [880, 1320] : [220, 175]).forEach((f, i) => { const o = A.createOscillator(), g = A.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .09); g.gain.linearRampToValueAtTime(.22, t + i * .09 + .01); g.gain.exponentialRampToValueAtTime(.001, t + i * .09 + .25); o.connect(g).connect(out); o.start(t + i * .09); o.stop(t + i * .09 + .3); }); }

// ---- 遊び方2：音あて
const QN = 8, shuf = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
function startQuiz() { Q = { i: 0, ok: 0, list: shuf(VEHICLES).slice(0, QN) }; ask(); }
function ask() { const v = Q.list[Q.i]; Q.done = false; show(v); key(true); const o = shuf([v, ...shuf(VEHICLES.filter(x => x !== v)).slice(0, 3)]); $('quiz').innerHTML = o.map(x => `<button data-id="${x.id}">${x.name}</button>`).join(''); say(`${Q.i + 1}問目（全${QN}問）　正解 ${Q.ok}`); }
$('quiz').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !Q) return;
  if (b.dataset.a === 'next') { if (++Q.i < QN) ask(); else { const n = Q.ok, best = n > S.quiz; if (best) { S.quiz = n; save(KEY, S); } log('quiz', n); key(false); open(`<h2>${n === QN ? '全問正解。耳がいい' : n >= 5 ? 'なかなかの聞き分け' : 'おつかれさまでした'}</h2>${stars(n === QN ? 3 : n >= 5 ? 2 : 1)}<div class="n">${n} / ${QN}</div><p>${best ? '自己ベストです' : `自己ベスト ${S.quiz}問`}</p><div class="row"><button data-a="free">自由にもどる</button><button class="main" data-a="quiz">もう1回</button></div>`); } return; }
  if (Q.done) return; Q.done = true; const ok = b.dataset.id === V.id; if (ok) Q.ok++; beep(ok); log('ans', { q: V.id, a: b.dataset.id }); reveal(ok, !e.detail); });
function reveal(ok, keyed) { const v = V; $('title').classList.toggle('tall', ['truck', 'fire', 'ambulance'].includes(v.id)); // 音は止めずに、正体だけ見せる
  document.body.style.setProperty('--bg', v.bg); document.body.classList.toggle('lite', lum(v.bg) < .16); $('stage').querySelector('h1').textContent = v.name; $('stage').querySelector('.eng').textContent = v.eng; $('stage').querySelector('.note').textContent = v.note; $('art').innerHTML = pic(v); $('cover').hidden = true; map = null; dial();
  const bike = v.kind === 'bike'; $('pedal').hidden = bike; $('grip').hidden = !bike;
  $('quiz').innerHTML = `<button disabled class="${ok ? 'ok' : 'ng'}">${ok ? '正解' : 'ざんねん'}</button><button data-a="next">${Q.i + 1 < QN ? '次の音へ' : '結果を見る'}</button>`; say(`${ok ? '正解' : 'ざんねん'}　${v.name}でした`); if (keyed) $('quiz').lastChild.focus(); }

function setMode(m) { endAim(); Q = null; const from = mode; mode = m; say(''); document.body.classList.toggle('quiz', m === 'quiz'); $('quiz').hidden = m !== 'quiz'; $('strip').hidden = m === 'quiz'; $('prev').hidden = $('next').hidden = m === 'quiz';
  for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.m === m); log('mode', m); if (m === 'quiz') startQuiz(); else { if (from === 'quiz') show(byId[S.car], 'boot'); if (m === 'aim') startAim(); } fit(); }
$('modes').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { wake(); if (b.dataset.m !== mode) setMode(b.dataset.m); } });

// ---- 小窓（結果・設定）
let back = null; const open = h => { back = document.activeElement; letGo(); setSiren(0); $('box').firstChild.innerHTML = h; $('box').hidden = false; $('app').inert = true; $('box').querySelector('button.main')?.focus(); };
const shut = () => { $('box').hidden = true; $('app').inert = false; back?.focus?.({ preventScroll: true }); if (mode === 'aim' && !aim) startAim(); else if (mode === 'quiz' && Q && Q.i >= QN) setMode('free'); };
const settings = () => { open(`<h2>設定</h2><p>音の大きさ</p><div class="row" style="margin-top:0">${['なし', '小', '中', '大'].map((n, i) => `<button data-vol="${i}" aria-pressed="${S.vol === i}">${n}</button>`).join('')}</div><p style="margin-top:14px">音が出ないときは、本体の音量とマナーモードを確かめてください。低い音はイヤホンだとよく聞こえます。</p><p>パソコン：↑かスペースで吹かす、←→で乗りかえ、Sでサイレン、Enterで始動と停止</p><p style="margin-bottom:4px">診断ログ（不具合のときに見せてください）</p><textarea id="log" readonly aria-label="診断ログ"></textarea><div class="row"><button data-a="copy">ログをコピー</button><button class="main" data-a="shut">とじる</button></div>`); $('log').value = logs.map(l => l.join(' ')).join('\n'); $('log').scrollTop = 1e6; };
$('set').addEventListener('click', settings);
$('box').addEventListener('click', e => { if (e.target === $('box')) return shut(); const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.vol) { S.vol = +b.dataset.vol; save(KEY, S); log('vol', S.vol); if (out) out.gain.setTargetAtTime(VOL[S.vol], A.currentTime, .03); for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b); return; }
  const a = b.dataset.a; if (a === 'shut') shut(); else if (a === 'copy') { const ok = t => { b.textContent = t; }; const old = () => { $('log').focus(); $('log').select(); ok(document.execCommand('copy') ? 'コピーしました' : '長押しでコピーしてください'); }; if (navigator.clipboard) navigator.clipboard.writeText($('log').value).then(() => ok('コピーしました'), old); else old(); }
  else { $('box').hidden = true; $('app').inert = false; setMode(a); } });

// ---- けむりと火、ゆれ
const cv = $('fx'), g = cv.getContext('2d'), puffs = []; let seenPops = 0, popsN = 0, flame = 0, emit = 0;
const fit = () => { const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(cv.clientWidth * d); cv.height = Math.round(cv.clientHeight * d); map = null; };
addEventListener('resize', fit);
const where = () => { if (map) return map; const s = $('art').firstChild; if (!s) return null; const keep = $('art').style.transform; $('art').style.transform = ''; const a = s.getBoundingClientRect(), b = cv.getBoundingClientRect(); $('art').style.transform = keep; return map = { x: a.left - b.left, y: a.top - b.top, k: a.width / 400 }; };
function draw(dt, now) {
  const m = where(), d = cv.width / (cv.clientWidth || 1), x = st.rpm / V.red; if (!m) { g.clearRect(0, 0, cv.width, cv.height); return; }
  if (!calm && V.shake) { const on = st.st ? 1 : clamp(x * 4, 0, 1), f = Math.min(13, 5 + st.rpm / 700), a = V.shake * on * (st.st === 1 ? 1.1 : .55 + st.load * 1.1); $('art').style.transform = `translate(calc(-50% + ${(Math.sin(now * f * 6.28) * a * .7).toFixed(2)}px),${(Math.sin(now * f * 7.9 + 1) * a).toFixed(2)}px) rotate(${(-st.load * V.shake * .35).toFixed(2)}deg)`; }
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, cv.clientWidth, cv.clientHeight); const ex = ART[V.id].ex;
  const smoky = V.clat ? 1 : V.cyc === 360 && V.kind === 'bike' ? .8 : .3; emit += st.st && ex.length ? dt * (3 + 22 * st.load + 10 * x) : 0;
  while (emit > 1) { emit--; if (puffs.length < 70) { const e = ex[Math.random() * ex.length | 0], up = e[2] === 'u'; puffs.push({ x: e[0], y: e[1], vx: (up ? -14 : -70 - 120 * x) * (.7 + Math.random() * .6), vy: up ? -90 - 90 * x : -8 - Math.random() * 16, t: 0, l: .7 + Math.random() * .5, a: smoky * (.25 + .5 * st.load), dk: V.clat && st.load > .5 }); } }
  for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.t += dt; if (p.t > p.l) { puffs.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .97; const u = p.t / p.l; g.fillStyle = p.dk ? `rgba(50,50,50,${p.a * (1 - u)})` : `rgba(255,255,255,${p.a * (1 - u)})`; g.beginPath(); g.arc(m.x + p.x * m.k, m.y + p.y * m.k, (3 + u * 15) * m.k, 0, 7); g.fill(); }
  if (siren) { sirenT += dt; // 左右（前後）の灯りを交互に、それぞれ1秒に1回。まぶしすぎない速さにする
    (ART[V.id].lamp || []).forEach(([x, y, r], i) => { const b = calm ? .7 : Math.max(0, Math.sin(sirenT * 6.28 + i * Math.PI)); if (b <= 0) return; const X = m.x + x * m.k, Y = m.y + y * m.k, R = r * m.k * (2 + 2.2 * b), q = g.createRadialGradient(X, Y, 0, X, Y, R);
      q.addColorStop(0, `rgba(255,240,225,${b})`); q.addColorStop(.28, `rgba(255,70,50,${.85 * b})`); q.addColorStop(1, 'rgba(255,40,30,0)'); g.fillStyle = q; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill(); }); }
  if (st.pops > seenPops) { popsN += st.pops - seenPops; flame = .09; } seenPops = st.pops; flame -= dt;
  if (flame > 0) for (const e of ex) { const L = (26 + Math.random() * 30) * m.k, h = 7 * m.k, X = m.x + e[0] * m.k, Y = m.y + e[1] * m.k; for (const [s, c] of [[1, '#f2701d'], [.6, '#ffd84a']]) { g.fillStyle = c; g.beginPath(); if (e[2] === 'u') { g.moveTo(X - h * s, Y); g.quadraticCurveTo(X - h * s, Y - L * s * .6, X, Y - L * s); g.quadraticCurveTo(X + h * s, Y - L * s * .6, X + h * s, Y); } else { g.moveTo(X, Y - h * s); g.quadraticCurveTo(X - L * s * .6, Y - h * s, X - L * s, Y); g.quadraticCurveTo(X - L * s * .6, Y + h * s, X, Y + h * s); } g.fill(); } }
}
let last = performance.now(), lag = 0, fc = 0, ft = 0;
function frame(t) { const raw = Math.min(1, (t - last) / 1000), dt = Math.min(.05, raw); last = t;
  if (held) setThr(thr + held * dt * (latch ? .4 : held > 0 ? 2.6 : 6)); else if (pid === null && thr > 0 && !(latch && mode === 'aim')) setThr(thr < .02 ? 0 : thr - dt * 6);
  if (!alive()) { for (let k = 0; k < 4; k++) sim.step(dt / 4); st = snap(sim, ver); }
  maxR = Math.max(maxR, st.rpm); need.setAttribute('transform', `rotate(${ang(st.rpm).toFixed(1)} 200 176)`);
  if (rpmT && (lag -= dt) <= 0) { lag = .06; const r = Math.round(st.rpm / 10) * 10; if (r !== shown) { shown = r; rpmT.textContent = r; } } ignUI(); $('wait').hidden = !(A && A.state !== 'running' && pid !== null && t - pressT > 300); tickAim(dt); draw(dt, t / 1000);
  if (++fc && (ft += raw) > 30) { log('fps', { avg: Math.round(fc / ft), car: who(), max: Math.round(maxR), pops: popsN, sound: alive() ? node.kind : 'off' }); fc = ft = 0; }
  requestAnimationFrame(frame); }
for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.m === 'free');
$('pedal').style.transform = 'rotateX(8deg)'; fit(); show(V, 'boot'); requestAnimationFrame(frame);
}
