// محرك صوت إجرائي: صفير التوربينات، هدير العادم، الرياح، العجلات، التحذيرات والنداءات الصوتية
export class SoundEngine {
  constructor() { this.ctx = null; this.enabled = true; this.lastCall = {}; this.lastRA = 99999; }

  init() {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(ctx.destination);
    // مرشح عام: أقل حدة داخل الكابينة
    this.cabin = ctx.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 20000;
    this.cabin.connect(this.master);
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.98 * b + 0.02 * w; d[i] = w * 0.5 + b * 4; }
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; };
    this.eng = [0, 1].map((i) => {
      const whine = ctx.createOscillator(); whine.type = 'sawtooth';
      const whine2 = ctx.createOscillator(); whine2.type = 'sine';
      const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 6;
      const wg = ctx.createGain(); wg.gain.value = 0;
      whine.connect(wf); whine2.connect(wf); wf.connect(wg);
      const pan = ctx.createStereoPanner(); pan.pan.value = i === 0 ? -0.4 : 0.4;
      wg.connect(pan);
      const roar = noise(); const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 300;
      const rg = ctx.createGain(); rg.gain.value = 0;
      roar.connect(rf); rf.connect(rg); rg.connect(pan);
      pan.connect(this.cabin);
      whine.start(); whine2.start();
      return { whine, whine2, wf, wg, rf, rg };
    });
    // APU
    const apu = ctx.createOscillator(); apu.type = 'triangle'; apu.frequency.value = 400;
    this.apuG = ctx.createGain(); this.apuG.gain.value = 0; apu.connect(this.apuG); this.apuG.connect(this.cabin); apu.start();
    // الرياح
    const wn = noise(); this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.Q.value = 0.6;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    wn.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.cabin);
    // دوران العجلات
    const rn = noise(); this.rollF = ctx.createBiquadFilter(); this.rollF.type = 'lowpass'; this.rollF.frequency.value = 120;
    this.rollG = ctx.createGain(); this.rollG.gain.value = 0; rn.connect(this.rollF); this.rollF.connect(this.rollG); this.rollG.connect(this.cabin);
    // محرك العجلات/اللواحق الهيدروليكي
    const hy = ctx.createOscillator(); hy.type = 'sawtooth'; hy.frequency.value = 95;
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 400;
    this.hydG = ctx.createGain(); this.hydG.gain.value = 0; hy.connect(hf); hf.connect(this.hydG); this.hydG.connect(this.cabin); hy.start();
    // cockpit ambience: avionics fans + air-conditioning hiss (only audible inside)
    const fan = noise(); const ff = ctx.createBiquadFilter(); ff.type = 'lowpass'; ff.frequency.value = 220;
    const fan2 = noise(); const ff2 = ctx.createBiquadFilter(); ff2.type = 'bandpass'; ff2.frequency.value = 2600; ff2.Q.value = 0.4;
    this.ambG = ctx.createGain(); this.ambG.gain.value = 0;
    fan.connect(ff); ff.connect(this.ambG); fan2.connect(ff2); ff2.connect(this.ambG); this.ambG.connect(this.master);
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 400; const hg = ctx.createGain(); hg.gain.value = 0.004; hum.connect(hg); hg.connect(this.ambG); hum.start();
    // deep exterior engine rumble
    const rum = noise(); this.rumF = ctx.createBiquadFilter(); this.rumF.type = 'lowpass'; this.rumF.frequency.value = 90;
    this.rumG = ctx.createGain(); this.rumG.gain.value = 0; rum.connect(this.rumF); this.rumF.connect(this.rumG); this.rumG.connect(this.master);
    this.noiseBuf = noiseBuf;
  }

  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }

  setMuted(m) { if (this.master) this.master.gain.value = m ? 0 : 0.7; }

  update(fm, inside, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = (p, v, k = 0.1) => p.setTargetAtTime(v, t, k);
    s(this.cabin.frequency, inside ? 2200 : 18000, 0.2);
    fm.engines.forEach((e, i) => {
      const n = e.n1 / 100, n2 = e.n2 / 100;
      const E = this.eng[i];
      s(E.whine.frequency, 180 + n2 * 1900);
      s(E.whine2.frequency, 300 + n * 2600);
      s(E.wf.frequency, 600 + n2 * 2500);
      s(E.wg.gain, (e.running || e.starting ? 0.05 + n2 * 0.06 : n2 * 0.05) * (inside ? 0.5 : 1));
      s(E.rf.frequency, 150 + n * 900);
      s(E.rg.gain, Math.pow(n, 1.8) * (inside ? 0.25 : 0.6) * (fm.reverser > 0.5 ? 1.6 : 1));
    });
    s(this.apuG.gain, fm.apu.n / 100 * 0.012);
    s(this.ambG.gain, inside ? 0.05 : 0, 0.4);
    const n1 = Math.max(fm.engines[0].n1, fm.engines[1].n1) / 100;
    s(this.rumG.gain, inside ? n1 * n1 * 0.15 : n1 * n1 * 0.55);
    s(this.rumF.frequency, 60 + n1 * 120);
    const v = fm.tas;
    s(this.windF.frequency, 300 + v * 8);
    s(this.windG.gain, Math.min(0.35, (v / 150) ** 2 * 0.3) * (inside ? 0.6 : 1));
    s(this.rollG.gain, fm.onGround ? Math.min(0.5, fm.groundSpeed / 40) * 0.6 : 0);
    s(this.rollF.frequency, 60 + fm.groundSpeed * 5);
    const moving = (fm.gear > 0.01 && fm.gear < 0.99) || Math.abs(fm.flapPos - [0, 0.25, 0.45, 0.65, 1][fm.flapIdx]) > 0.01;
    s(this.hydG.gain, moving ? 0.02 : 0, 0.3);
  }

  // صوت لحظي
  thump(vol = 0.6) {
    if (!this.ctx) return;
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 200;
    const g = c.createGain(); g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.6);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(); src.stop(c.currentTime + 0.7);
    // صرير الإطارات
    const sq = c.createBufferSource(); sq.buffer = this.noiseBuf;
    const sf = c.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1800; sf.Q.value = 3;
    const sg = c.createGain(); sg.gain.setValueAtTime(vol * 0.5, c.currentTime); sg.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.5);
    sq.connect(sf); sf.connect(sg); sg.connect(this.master); sq.start(); sq.stop(c.currentTime + 0.6);
  }

  chime(freq = 880, n = 1) {
    if (!this.ctx) return;
    const c = this.ctx;
    for (let k = 0; k < n; k++) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
      const g = c.createGain(); const t0 = c.currentTime + k * 0.35;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.15, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
      o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.7);
    }
  }

  cricket() { // صوت تحذير الانهيار
    if (!this.ctx) return;
    const c = this.ctx;
    for (let k = 0; k < 6; k++) {
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 2800;
      const g = c.createGain(); const t0 = c.currentTime + k * 0.07;
      g.gain.setValueAtTime(0.05, t0); g.gain.setValueAtTime(0, t0 + 0.04);
      o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.05);
    }
  }

  say(text, rate = 1.05) {
    if (!this.enabled || !window.speechSynthesis) return;
    const now = performance.now();
    if (this.lastCall[text] && now - this.lastCall[text] < 2500) return;
    this.lastCall[text] = now;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate; u.pitch = 0.8; u.volume = 0.9;
    const v = speechSynthesis.getVoices().find((x) => /en[-_]US/i.test(x.lang) && /male|david|guy|mark/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /en/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }

  // نداءات الارتفاع الآلية عند الهبوط
  callouts(fm) {
    if (fm.onGround) { this.lastRA = 0; return; }
    const ra = fm.radioAltFt;
    const descending = fm.vsFpm < -100;
    const marks = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10];
    const names = { 2500: 'twenty five hundred', 1000: 'one thousand', 500: 'five hundred', 400: 'four hundred', 300: 'three hundred', 200: 'two hundred', 100: 'one hundred', 50: 'fifty', 40: 'forty', 30: 'thirty', 20: 'twenty', 10: 'ten' };
    if (descending && fm.gear > 0.9) {
      for (const m of marks) if (this.lastRA > m && ra <= m) { this.say(names[m], m <= 50 ? 1.4 : 1.1); if (m === 20 && fm.ctl.throttle > 0.05 && !fm.ap.athr) setTimeout(() => this.say('retard', 1.3), 350); }
    }
    this.lastRA = ra;
  }
}
