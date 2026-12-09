// نموذج فيزياء طيران بست درجات حرية + عجلات + محركات + نظام تحكم إلكتروني (Fly-By-Wire) + طيار آلي
import * as THREE from 'three';
import { clamp, lerp, DEG, RAD, KT, FT, approach, perlin } from './util.js';
import { getHeight, AIRPORT_ELEV_FT, RWY_HDG } from './world.js';
import { NOSE_GEAR_Z, MAIN_GEAR_Z, MAIN_GEAR_X } from './aircraft.js';

const G = 9.81;
const S = 122.6, CBAR = 4.29, SPAN = 35.8;
const I = new THREE.Vector3(4.2e6, 5.6e6, 2.6e6); // (pitch, yaw, roll) حول محاور x, y, z الجسم
const EMPTY = 42600, PAYLOAD = 13500;
const TMAX = 120000; // نيوتن لكل محرك
const FLAPS = [ // [ΔCL, ΔCD, زاوية الانهيار°, ΔCm, اسم]
  [0.0, 0.0, 15.0, 0.0, '0'],
  [0.32, 0.012, 16.0, -0.012, '1'],
  [0.58, 0.026, 16.5, -0.022, '2'],
  [0.82, 0.046, 17.0, -0.032, '3'],
  [1.12, 0.080, 17.5, -0.045, 'FULL'],
];
const GEAR_PTS = [
  { p: new THREE.Vector3(0, -3.85, NOSE_GEAR_Z), k: 6.5e5, d: 6.5e4, nose: true },
  { p: new THREE.Vector3(-MAIN_GEAR_X, -3.85, MAIN_GEAR_Z), k: 1.7e6, d: 2.2e5 },
  { p: new THREE.Vector3(MAIN_GEAR_X, -3.85, MAIN_GEAR_Z), k: 1.7e6, d: 2.2e5 },
];
const BODY_PTS = [ // نقاط اصطدام غير العجلات
  { p: new THREE.Vector3(0, -0.4, 15.2), name: 'tail' },
  { p: new THREE.Vector3(0, -0.06, 16.6), name: 'tail' },
  { p: new THREE.Vector3(0, -2.25, -2), name: 'belly' },
  { p: new THREE.Vector3(0, -2.2, 8), name: 'belly' },
  { p: new THREE.Vector3(0, -1.6, -17.5), name: 'nose' },
  { p: new THREE.Vector3(5.75, -3.0, -4.5), name: 'engine' },
  { p: new THREE.Vector3(-5.75, -3.0, -4.5), name: 'engine' },
  { p: new THREE.Vector3(17.6, 0.15, 5), name: 'wing' },
  { p: new THREE.Vector3(-17.6, 0.15, 5), name: 'wing' },
];

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const qInv = new THREE.Quaternion(), qTmp = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export function airDensity(hMsl) { return 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * hMsl), 4.2559); }

export class FlightModel {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.omega = new THREE.Vector3(); // جسمي
    this.fuel = 9000;
    this.engines = [0, 1].map(() => ({ n1: 0, n2: 0, running: false, starting: false, startT: 0, egt: 20, ff: 0 }));
    this.apu = { on: false, n: 0 };
    this.ctl = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, tiller: 0 };
    this.surf = { elevator: 0, aileron: 0, rudder: 0 };
    this.flapIdx = 0; this.flapPos = 0;
    this.gearHandle = true; this.gear = 1;
    this.spoilerHandle = 0; this.spoilerArmed = false; this.spoiler = 0;
    this.parkBrake = true; this.reverse = false; this.reverser = 0;
    this.pushback = false; this.pushSteer = 0;
    this.wind = new THREE.Vector3();
    this.turbulence = 0;
    this.lights = { nav: true, beacon: false, strobe: false, landing: false, taxi: false };
    this.ap = { on: false, athr: false, mode: 'HDG', hdg: 0, alt: 0, spd: 140, vs: 0 };
    this.fbw = { qInt: 0, pInt: 0, bankHold: 0, rollHeld: false, flareTheta: null, flareT: 0, airT: 0 };
    this.comp = [0, 0, 0];
    this.onGround = true; this.wasOnGround = true;
    this.crashed = false; this.crashReason = '';
    this.lastTouchdown = null;
    this.warnings = new Set();
    this.events = [];
    this.ils = null; // {thr:{x,z}, hdg, elev}
    this.t = 0;
    this.steerAngle = 0;
    this.groundSpeed = 0;
    this.accelKt = 0; this.athrDemand = 0.5; this.thrustDemand = 0;
  }

  get mass() { return EMPTY + PAYLOAD + this.fuel; }

  // ---------- مواضع البدء ----------
  placeOnGround(x, z, hdgDeg) {
    const h = getHeight(x, z);
    this.pos.set(x, h + 3.85 - 0.17, z);
    this.quat.setFromAxisAngle(UP, -hdgDeg * DEG);
    this.vel.set(0, 0, 0); this.omega.set(0, 0, 0);
    this.gearHandle = true; this.gear = 1; this.onGround = this.wasOnGround = true;
    this.crashed = false; this.fbw.airT = 0;
  }
  placeInAir(x, y, z, hdgDeg, speed, gammaDeg = 0, pitchDeg = 2) {
    this.pos.set(x, y, z);
    const qy = new THREE.Quaternion().setFromAxisAngle(UP, -hdgDeg * DEG);
    const qp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchDeg * DEG);
    this.quat.copy(qy).multiply(qp);
    const dir = new THREE.Vector3(Math.sin(hdgDeg * DEG) * Math.cos(gammaDeg * DEG), Math.sin(gammaDeg * DEG), -Math.cos(hdgDeg * DEG) * Math.cos(gammaDeg * DEG));
    this.vel.copy(dir).multiplyScalar(speed);
    this.omega.set(0, 0, 0);
    this.onGround = this.wasOnGround = false; this.fbw.airT = 10;
    this.parkBrake = false; this.crashed = false;
    for (const e of this.engines) { e.running = true; e.n2 = 70; e.n1 = 50; }
  }
  startEnginesInstant() { for (const e of this.engines) { e.running = true; e.starting = false; e.n2 = 60; e.n1 = 19.5; } this.apu.on = false; }

  // ---------- قيم مشتقة للعرض ----------
  get altMSLft() { return (this.pos.y) * FT + AIRPORT_ELEV_FT; }
  get radioAltFt() { return Math.max(0, (this.pos.y - 3.85 - getHeight(this.pos.x, this.pos.z)) * FT); }
  get euler() {
    const e = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    return { pitch: e.x * RAD, roll: -e.z * RAD, hdg: ((-e.y * RAD) % 360 + 360) % 360 };
  }
  get tas() { return v1.copy(this.vel).sub(this.wind).length(); }
  get ias() { return this.tas * Math.sqrt(airDensity(this.pos.y + 116) / 1.225); }
  get vsFpm() { return this.vel.y * FT * 60; }
  get mach() { return this.tas / (340.3 - 0.0039 * (this.pos.y + 116)); }
  get track() { return ((Math.atan2(this.vel.x, -this.vel.z) * RAD) + 360) % 360; }

  // ---------- المحركات ----------
  toggleEngineStart() {
    // تشغيل المحرك 2 ثم 1 (كما في A320) — يحتاج APU
    const off = this.engines.filter((e) => !e.running && !e.starting);
    if (!off.length) { for (const e of this.engines) { e.running = false; e.starting = false; } this.events.push('engines_off'); return 'off'; }
    if (!this.apu.on || this.apu.n < 95) { this.apu.on = true; this.events.push('apu_start'); }
    this.startQueue = [1, 0].filter((i) => !this.engines[i].running);
    this.events.push('eng_start');
    return 'start';
  }

  updateEngines(dt) {
    // APU
    this.apu.n = approach(this.apu.n, this.apu.on ? 100 : 0, this.apu.on ? 9 : 6, dt);
    if (this.startQueue && this.startQueue.length && this.apu.n > 95) {
      const i = this.startQueue[0], e = this.engines[i];
      if (!e.starting && !e.running) { e.starting = true; e.startT = 0; }
      if (e.running) this.startQueue.shift();
    }
    const ρ = airDensity(this.pos.y + 116);
    let demand = this.reverse ? 0 : this.ctl.throttle;
    if (this.reverse) demand = this.ctl.throttle; // عند العكس، الذراع يتحكم بشدة العكس
    // الدفع الآلي
    if (this.ap.athr && !this.onGround && !this.reverse && (this.ap.retard || (this.ap.on && this.ap.mode === 'NAV' && this.vnavPhase === 'CLB'))) {
      const over = Math.max(0, this.ias * KT - this.ap.spd - 4);
      this.athrDemand = approach(this.athrDemand ?? 0.5, this.ap.retard ? 0 : clamp(0.9 - over * 0.05, 0.35, 0.9), this.ap.retard ? 0.35 : 0.15, dt);
      demand = this.athrDemand;
    } else if (this.ap.athr && !this.onGround && !this.reverse) {
      const err = this.ap.spd - this.ias * KT;
      this.athrDemand = clamp((this.athrDemand ?? 0.5) + (err * 0.012 - this.accelKt * 0.04) * dt, 0, 0.92);
      demand = this.athrDemand;
    } else this.athrDemand = this.ctl.throttle;
    this.thrustDemand = demand;
    this.engines.forEach((e, i) => {
      if (e.starting) {
        e.startT += dt;
        e.n2 = Math.min(60, e.startT < 6 ? e.startT * 3.6 : 21.6 + (e.startT - 6) * 5.2);
        e.n1 = Math.max(0, (e.n2 - 18) * 0.47);
        e.egt = e.startT > 6 ? Math.min(620, 20 + (e.startT - 6) * 85) : 20;
        if (e.n2 >= 60) { e.starting = false; e.running = true; this.events.push('eng_running_' + i); }
      } else if (e.running) {
        const tgt = 19.5 + 80.5 * clamp(demand, 0, 1) * (this.fuel > 0 ? 1 : 0);
        const k = 0.28 + 0.55 * (e.n1 / 100);
        e.n1 += (tgt - e.n1) * Math.min(1, k * dt);
        e.n2 = 58 + e.n1 * 0.42;
        e.egt = lerp(e.egt, 390 + e.n1 * 4.6, dt * 0.5);
        if (this.fuel <= 0) e.running = false;
      } else {
        e.n1 = approach(e.n1, 0, 3, dt); e.n2 = approach(e.n2, 0, 4, dt); e.egt = lerp(e.egt, 25, dt * 0.05);
      }
      e.ff = e.running ? (0.12 + 1.15 * Math.pow(e.n1 / 100, 2.6)) : 0; // kg/s
      this.fuel = Math.max(0, this.fuel - e.ff * dt);
      // الدفع
      const f = clamp((e.n1 - 19.5) / 80.5, 0, 1);
      let T = e.running ? TMAX * (0.045 + 0.955 * Math.pow(f, 1.6)) : e.n1 > 5 ? TMAX * 0.01 * e.n1 / 20 : 0;
      T *= Math.pow(ρ / 1.225, 0.8) * (1 - 0.32 * this.mach);
      e.thrust = T;
    });
    this.reverser = approach(this.reverser, this.reverse ? 1 : 0, 0.8, dt);
  }

  // ---------- خطوة المحاكاة ----------
  step(dt) {
    if (this.crashed) return;
    this.t += dt;
    this.updateEngines(dt);
    // أسطح الحركة
    const flapTarget = [0, 0.25, 0.45, 0.65, 1.0][this.flapIdx];
    this.flapPos = approach(this.flapPos, flapTarget, 0.06, dt);
    this.gear = approach(this.gear, this.gearHandle ? 1 : 0, 0.11, dt);
    let spTarget = this.spoilerHandle;
    if (this.onGround && (this.spoilerArmed || this.reverse) && this.groundSpeed > 20 && this.ctl.throttle < 0.1) spTarget = 1;
    this.spoiler = approach(this.spoiler, spTarget, 2.5, dt);

    const m = this.mass;
    qInv.copy(this.quat).invert();
    const vAir = v1.copy(this.vel).sub(this.wind);
    // atmospheric turbulence: smooth multi-scale noise, stronger near the ground (thermals) and in gusty weather
    {
      const t = this.t, agl = Math.max(0, this.radioAltFt / FT);
      const lowLevel = 1 - clamp((agl - 300) / 2500, 0, 1);
      const amp = this.turbulence * (0.45 + 0.75 * lowLevel) + 0.12 * lowLevel * (this.onGround ? 0 : 1);
      if (amp > 0) {
        const n = (k) => perlin(t * 0.33 + k * 17.31, k * 3.7) + 0.55 * perlin(t * 1.17 + k * 5.13, k * 1.9) + 0.25 * perlin(t * 3.1 + k, k * 7.7);
        const g = this.onGround ? 0.35 : 1;
        vAir.x += n(1) * amp * 1.6 * g; vAir.z += n(2) * amp * 1.6 * g; vAir.y += n(3) * amp * 1.2 * g;
        // occasional sharp gusts
        if (this.turbulence > 1) { const gust = Math.max(0, perlin(t * 0.08, 9.1) - 0.25) * 6; vAir.x -= this.wind.x / Math.max(this.wind.length(), 0.1) * gust; vAir.z -= this.wind.z / Math.max(this.wind.length(), 0.1) * gust; }
      }
    }
    const vb = v2.copy(vAir).applyQuaternion(qInv);
    const V = Math.max(vb.length(), 0.01);
    const u = -vb.z;
    const alpha = V > 2 ? Math.atan2(-vb.y, Math.max(u, 0.1)) : 0;
    const beta = V > 2 ? Math.atan2(vb.x, Math.max(Math.abs(u), 1)) : 0;
    this.alpha = alpha; this.beta = beta;
    const ρ = airDensity(this.pos.y + 116);
    const qd = 0.5 * ρ * V * V;
    const P = -this.omega.z, Q = this.omega.x, R = -this.omega.y;

    // ---- تحكم Fly-By-Wire ----
    if (this.ap.on && this.ap.managed && this.fms) { this.ap.spd = this.managedSpeed(); this.autoConfig(); }
    this.flightControls(dt, alpha, beta, V, P, Q, R, qd);
    const de = this.surf.elevator, da = this.surf.aileron, dr = this.surf.rudder;

    // ---- معاملات الرفع والسحب ----
    const fl = FLAPS[0].map((_, k) => typeof FLAPS[0][k] === 'number' ? lerpFlap(this.flapPos, k) : 0);
    const aStall = fl[2] * DEG;
    const CLa = 5.4;
    let CL = 0.26 + CLa * alpha + fl[0];
    const clAtStall = 0.26 + CLa * aStall + fl[0];
    this.stalled = false;
    if (alpha > aStall) {
      const ex = alpha - aStall;
      CL = clAtStall * (1 - 0.45 * clamp(ex / (8 * DEG), 0, 1)) + 0.2 * Math.sin(2 * alpha) * clamp(ex / (20 * DEG), 0, 1);
      this.stalled = !this.onGround;
    } else if (alpha < -12 * DEG) {
      CL = (0.26 + CLa * -12 * DEG + fl[0]) * 0.7;
    }
    CL -= 0.45 * this.spoiler;
    // تأثير الأرض
    const hAgl = Math.max(0, this.pos.y - 3.85 - getHeight(this.pos.x, this.pos.z));
    const ge = hAgl < SPAN ? 1 + 0.12 * Math.pow(1 - hAgl / SPAN, 2) : 1;
    CL *= ge;
    const kInd = 0.043 / (ge * ge);
    let CD = 0.0215 + kInd * CL * CL + fl[1] + 0.018 * this.gear + 0.07 * this.spoiler;
    if (alpha > aStall) CD += 0.9 * Math.pow(Math.sin(alpha - aStall), 1.2);
    const M = this.mach; if (M > 0.77) CD += 2.5 * Math.pow(M - 0.77, 2) * 10;
    CD += 0.15 * Math.abs(Math.sin(beta));
    const CY = -0.95 * beta + 0.18 * dr;

    // ---- القوى في محاور الجسم ----
    const F = v3.set(0, 0, 0);
    const T = v4.set(0, 0, 0); // عزم جسمي
    if (V > 0.5) {
      const vhat = vb.clone().multiplyScalar(1 / V);
      const right = new THREE.Vector3(1, 0, 0);
      const Ldir = new THREE.Vector3().crossVectors(right, vhat).normalize();
      F.addScaledVector(Ldir, qd * S * CL);
      F.addScaledVector(vhat, -qd * S * CD);
      F.addScaledVector(right, qd * S * CY);
      // العزوم الهوائية
      const hatP = P * SPAN / (2 * V), hatQ = Q * CBAR / (2 * V), hatR = R * SPAN / (2 * V);
      const Cm = 0.045 - 1.15 * alpha + 0.75 * de - 18 * hatQ + fl[3] - 0.02 * this.spoiler + (alpha > aStall ? -0.35 * (alpha - aStall) : 0);
      const Cl = -0.09 * beta + 0.13 * da - 0.55 * hatP + 0.12 * hatR + 0.012 * dr;
      const Cn = 0.12 * beta + 0.075 * dr - 0.28 * hatR - 0.012 * da - 0.02 * hatP;
      T.x += qd * S * CBAR * Cm;
      T.y += -qd * S * SPAN * Cn;
      T.z += -qd * S * SPAN * Cl;
    }
    // الدفع (المحركات تحت الجناح على بعد 5.75م)
    this.engines.forEach((e, i) => {
      let th = e.thrust || 0;
      const rv = this.reverser > 0.9 ? -0.45 : 1;
      th *= rv;
      const r = new THREE.Vector3(i === 0 ? -5.75 : 5.75, -1.95, -3);
      const f = new THREE.Vector3(0, 0, -th);
      F.add(f);
      T.add(new THREE.Vector3().crossVectors(r, f));
    });
    // قوى في العالم
    const Fw = F.clone().applyQuaternion(this.quat);
    Fw.y -= m * G;

    // ---- العجلات والتلامس ----
    this.onGround = false;
    const gearDown = this.gear > 0.98;
    const qd2 = this.quat;
    const omegaW = this.omega.clone().applyQuaternion(qd2);
    let anyMain = false;
    this.comp = [0, 0, 0];
    if (this.autoBrake && this.wasOnGround && (this.groundSpeed < 1.5 || (this.ctl.throttle > 0.3 && !this.reverse))) this.autoBrake = 0;
    const brake = Math.max(this.ctl.brake, this.parkBrake ? 1 : 0, this.wasOnGround ? (this.autoBrake || 0) : 0) * (this.pushback ? 0 : 1);
    // زاوية توجيه العجلة الأمامية
    const gsKt = this.groundSpeed * KT;
    const maxSteer = lerp(70, 7, clamp((gsKt - 8) / 40, 0, 1)) * DEG;
    let steerCmd = this.pushback ? this.pushSteer * 60 * DEG : clamp(this.ctl.tiller + this.ctl.yaw, -1, 1) * maxSteer;
    this.steerAngle = approach(this.steerAngle, steerCmd, 40 * DEG, dt);
    GEAR_PTS.forEach((gp, i) => {
      if (!gearDown) return;
      const r = gp.p.clone().applyQuaternion(qd2);
      const pw = r.clone().add(this.pos);
      const hg = getHeight(pw.x, pw.z);
      const c = hg - pw.y;
      if (c <= 0) return;
      this.onGround = true; if (!gp.nose) anyMain = true;
      this.comp[i] = c;
      const vp = new THREE.Vector3().crossVectors(omegaW, r).add(this.vel);
      let N = gp.k * Math.min(c, 0.55) + (c > 0.55 ? (c - 0.55) * 2e7 : 0) - gp.d * vp.y;
      N = Math.max(0, N);
      // اتجاه دوران العجلة
      const sa = gp.nose ? this.steerAngle : 0;
      const fw = new THREE.Vector3(Math.sin(sa), 0, -Math.cos(sa)).applyQuaternion(qd2); fw.y = 0; fw.normalize();
      const lw = new THREE.Vector3().crossVectors(fw, UP).normalize();
      const vRoll = vp.dot(fw), vLat = vp.dot(lw);
      const latF = -clamp(vLat * 6, -1, 1) * 0.75 * N;
      const mu = gp.nose ? 0.012 : 0.012 + 0.58 * brake;
      let lonF = -clamp(vRoll * 18, -1, 1) * mu * N;
      if (gp.nose && this.pushback) lonF += clamp((-(this.pushSpeed || 1.6) - vRoll) * 70000, -80000, 80000);
      const f = new THREE.Vector3(0, N, 0).addScaledVector(fw, lonF).addScaledVector(lw, latF);
      Fw.add(f);
      const tb = new THREE.Vector3().crossVectors(r, f).applyQuaternion(qInv);
      T.add(tb);
    });
    // نقاط البدن (اصطدام)
    for (const bp of BODY_PTS) {
      const r = bp.p.clone().applyQuaternion(qd2);
      const pw = r.clone().add(this.pos);
      const c = getHeight(pw.x, pw.z) - pw.y;
      if (c <= 0) continue;
      const vp = new THREE.Vector3().crossVectors(omegaW, r).add(this.vel);
      const sp = this.vel.length();
      if (bp.name === 'tail' && vp.y > -3.5 && c < 0.8) { this.tailStrike = true; this.events.push('tailstrike'); }
      else if (vp.y < -4 || (sp > 25 && bp.name !== 'tail') || bp.name === 'wing' || (bp.name === 'engine' && sp > 5)) { this.crash(bp.name); return; }
      const N = Math.max(0, 3e6 * c - 3e5 * vp.y);
      const hv = new THREE.Vector3(vp.x, 0, vp.z);
      const f = new THREE.Vector3(0, N, 0).addScaledVector(hv.normalize(), -0.5 * N);
      Fw.add(f);
      T.add(new THREE.Vector3().crossVectors(r, f).applyQuaternion(qInv));
      this.onGround = true;
    }
    // ---- التكامل ----
    const acc = Fw.multiplyScalar(1 / m);
    this.loadFactor = (F.y / (m * G));
    this.vel.addScaledVector(acc, dt);
    this.pos.addScaledVector(this.vel, dt);
    // دوران: ω̇ = I⁻¹(τ - ω×Iω)
    const w = this.omega;
    const Iw = new THREE.Vector3(w.x * I.x, w.y * I.y, w.z * I.z);
    const gyro = new THREE.Vector3().crossVectors(w, Iw);
    T.sub(gyro);
    w.x += (T.x / I.x) * dt; w.y += (T.y / I.y) * dt; w.z += (T.z / I.z) * dt;
    // تثبيت إضافي على الأرض بسرعة منخفضة
    if (this.onGround && this.vel.length() < 0.3 && !this.pushback) { w.multiplyScalar(0.98); }
    qTmp.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 1);
    this.quat.multiply(qTmp).normalize();

    this.groundSpeed = Math.hypot(this.vel.x, this.vel.z) * (this.onGround ? 1 : 1);
    // سرعة/تسارع للدفع الآلي
    const iasKt = this.ias * KT;
    this.accelKt = lerp(this.accelKt ?? 0, ((iasKt - (this.prevIas ?? iasKt)) / dt), 0.02);
    this.prevIas = iasKt;

    // الهبوط
    if (anyMain && !this.wasOnGround) {
      const vs = this.lastAirVs ?? this.vel.y;
      this.lastTouchdown = { fpm: vs * FT * 60, t: this.t, ias: iasKt };
      this.events.push('touchdown');
      if (this.ap.athr) { this.ap.athr = false; this.ctl.throttle = 0; }
      if (this.ap.on && this.ap.autoland) { this.autoBrake = 0.42; this.events.push('autoland_td'); }
      this.ap.on = false; this.ap.retard = false;
      if (vs < -5.5) this.crash('hard');
    }
    if (!this.onGround) this.lastAirVs = this.vel.y;
    if (this.onGround && !this.wasOnGround) this.fbw.airT = 0;
    this.wasOnGround = this.onGround;
    if (!this.onGround) this.fbw.airT += dt; else this.fbw.airT = Math.max(0, this.fbw.airT - dt * 3);
    if (this.gear < 0.98 && !this.gearHandle && this.onGround && this.groundSpeed > 1) {}
  }

  crash(reason) {
    if (this.crashed) return;
    this.crashed = true; this.crashReason = reason;
    this.vel.set(0, 0, 0); this.omega.set(0, 0, 0);
    this.events.push('crash');
  }
  warn(w) { this.warnings.add(w); }

  // ---------- نظام التحكم الإلكتروني (قانون عادي) ----------
  flightControls(dt, alpha, beta, V, P, Q, R, qd) {
    const c = this.ctl, f = this.fbw;
    const eul = this.euler;
    const theta = eul.pitch * DEG, phi = eul.roll * DEG;
    const inAir = f.airT > 2.5 && V > 40;
    const qScale = clamp(9000 / Math.max(qd, 2500), 0.35, 3.2); // تكبير الكسب عند الضغط المنخفض
    let pitchIn = c.pitch, rollIn = c.roll;
    // الطيار الآلي
    const ap = this.ap;
    if (ap.on && (Math.abs(c.pitch) > 0.5 || Math.abs(c.roll) > 0.5)) { ap.on = false; this.events.push('ap_off'); }
    if (ap.on && this.radioAltFt < 50 && ap.mode === 'APPR' && !ap.autoland) { ap.on = false; this.events.push('ap_off_flare'); }
    let Pcmd, Qcmd;
    if (!inAir) {
      // direct law on the ground
      this.surf.elevator = approach(this.surf.elevator, pitchIn, 3, dt);
      this.surf.aileron = approach(this.surf.aileron, rollIn, 3, dt);
      this.surf.rudder = approach(this.surf.rudder, c.yaw, 3, dt);
      f.qInt = 0; f.pInt = 0; f.bankHold = phi; f.flareTheta = null;
      return;
    }
    const gV = G / Math.max(V, 30);
    const turnComp = gV * (1 / Math.max(Math.cos(phi), 0.3) - Math.cos(phi));
    const ra = this.radioAltFt;
    if (ap.on) {
      let hdgT = ap.hdg;
      let vsCmd = 0;
      const gs = Math.hypot(this.vel.x, this.vel.z);
      // ---- lateral / vertical managed navigation ----
      if (ap.mode === 'NAV' && this.fms) {
        hdgT = this.navTrack();
        ap.hdg = Math.round((hdgT + 360) % 360);
        if (this.ils && this.fms.wp >= this.fms.wps.length - 1) {
          const d = this.ilsDeviation();
          if (d.dist > 0 && d.dist < 34000 && Math.abs(d.lat) < 3000) { ap.mode = 'APPR'; ap.holdY = this.pos.y; this.events.push('appr_capture'); }
        }
        const tgtFt = this.vnavTargetFt();
        ap.alt = Math.round(tgtFt / 100) * 100;
        const err = (tgtFt - AIRPORT_ELEV_FT) / FT - this.pos.y;
        this.vnavPhase = err > 120 ? 'CLB' : err < -120 ? 'DES' : (this.vnavPhase === 'DES' && this.fms.descending ? 'DES' : 'CRZ');
        if (err > 120) vsCmd = clamp(9 + (this.ias * KT - ap.spd) * 0.3, 2.5, 22);
        else if (err < -120) vsCmd = clamp(err * 0.04 - gs * Math.tan(3 * DEG) * 0.9, -19, -2);
        else vsCmd = clamp(err * 0.1, -8, 8);
      }
      if (ap.mode === 'APPR' && this.ils) {
        const dev = this.ilsDeviation();
        hdgT = this.ils.hdg + clamp(-dev.lat * 0.055, -32, 32);
        if (ap.holdY == null) ap.holdY = this.pos.y;
        if (!ap.gsCap && this.pos.y >= dev.gsAlt - 20) ap.gsCap = true;
        const tgtY = ap.gsCap ? dev.gsAlt : Math.min(dev.gsAlt, ap.holdY);
        vsCmd = clamp((tgtY - this.pos.y) * 0.12 - (ap.gsCap ? gs * Math.tan(3 * DEG) : 0), -12, 4);
        ap.alt = Math.round(this.altMSLft);
        this.vnavPhase = 'APP';
        // autoland flare + retard
        if (ap.autoland && ra < 55) {
          const raM = ra / FT;
          vsCmd = -Math.max(0.45, raM * 0.2);
          hdgT = this.ils.hdg + clamp(-dev.lat * 0.03, -5, 5);
          if (ra < 30) ap.retard = true;
          this.vnavPhase = 'FLARE';
        }
      } else if (ap.mode !== 'NAV') {
        const altT = (ap.alt - AIRPORT_ELEV_FT) / FT;
        vsCmd = clamp((altT - this.pos.y) * 0.1, -12.7, 12.7);
      }
      let dh = ((hdgT - this.track + 540) % 360) - 180;
      const phiCmd = clamp(dh * 2.2, -25, 25) * DEG;
      Pcmd = clamp((phiCmd - phi) * 0.7, -5 * DEG, 5 * DEG);
      const gamma = Math.asin(clamp(this.vel.y / Math.max(V, 1), -1, 1));
      const gCmd = Math.asin(clamp(vsCmd / Math.max(V, 1), -0.25, 0.25));
      Qcmd = clamp((gCmd - gamma) * 0.9, -2.5 * DEG, 2.5 * DEG) + turnComp;
    } else {
      // دوران: أمر معدل الدوران، مع تثبيت الميل عند تحرير العصا
      if (Math.abs(rollIn) > 0.05) {
        Pcmd = rollIn * 15 * DEG; f.rollHeld = false;
        if (Math.abs(phi) > 67 * DEG && Math.sign(rollIn) === Math.sign(phi)) Pcmd = 0;
      } else {
        if (!f.rollHeld) { f.bankHold = Math.abs(phi) < 33 * DEG ? phi : Math.sign(phi) * 33 * DEG; f.rollHeld = true; }
        if (Math.abs(phi) < 5 * DEG && Math.abs(f.bankHold) < 5 * DEG) f.bankHold = approach(f.bankHold, 0, 0.5 * DEG, dt);
        Pcmd = clamp((f.bankHold - phi) * 1.0, -10 * DEG, 10 * DEG);
      }
      // ميلان: أمر معدل الانحدار مع تعويض الدوران
      Qcmd = pitchIn * 4.5 * DEG + turnComp;
      // وضع التسطيح عند الاقتراب من الأرض
      if (ra < 50 && this.gearHandle && this.vel.y < 1) {
        if (f.flareTheta === null) { f.flareTheta = theta; f.flareT = 0; }
        f.flareT += dt;
        const tgt = f.flareTheta - Math.min(2 * DEG, f.flareT * 0.25 * DEG) + pitchIn * 9 * DEG;
        Qcmd = clamp((tgt - theta) * 1.2, -4 * DEG, 5 * DEG);
      } else if (ra > 100) f.flareTheta = null;
    }
    // حماية زاوية الهجوم والميلان
    const aProt = (lerpFlap(this.flapPos, 2) - 3.5) * DEG;
    if (alpha > aProt) Qcmd = Math.min(Qcmd, (aProt - alpha) * 2.0);
    if (theta > 30 * DEG) Qcmd = Math.min(Qcmd, (30 * DEG - theta) * 0.8);
    if (theta < -15 * DEG) Qcmd = Math.max(Qcmd, (-15 * DEG - theta) * 0.8);
    // حلقات التحكم
    const eQ = Qcmd - Q;
    f.qInt = clamp(f.qInt + eQ * dt * 2.2 * qScale, -0.8, 0.8);
    const de = clamp((eQ * 7.5 * qScale) + f.qInt, -1, 1);
    this.surf.elevator = approach(this.surf.elevator, de, 2.5, dt);
    const eP = Pcmd - P;
    f.pInt = clamp(f.pInt + eP * dt * 1.5 * qScale, -0.4, 0.4);
    this.surf.aileron = approach(this.surf.aileron, clamp(eP * 4 * qScale + f.pInt, -1, 1), 3, dt);
    // مخمد الانعراج وتنسيق الدوران
    const Rturn = G * Math.tan(phi) / Math.max(V, 30) * Math.cos(theta);
    const yd = clamp(c.yaw * 0.6 + beta * 6 - (R - Rturn) * 2.5, -1, 1);
    this.surf.rudder = approach(this.surf.rudder, yd, 2, dt);
  }

  ilsDeviation() {
    const il = this.ils;
    const dx = this.pos.x - il.thr.x, dz = this.pos.z - il.thr.z;
    const hr = il.hdg * DEG;
    const along = dx * Math.sin(hr) - dz * Math.cos(hr); // سالب قبل العتبة
    const lat = dx * Math.cos(hr) + dz * Math.sin(hr);   // موجب = يمين الخط
    const dist = -along + 300; // هوائي الانحدار على بعد 300م من العتبة
    const base = (il.y || 0) + 3.85 + 1;
    const gsAlt = Math.tan(3 * DEG) * Math.max(dist, 0) + base;
    return { lat, dist, gsAlt, locDeg: Math.atan2(lat, Math.max(-along + 4000, 100)) * RAD, gsDeg: Math.atan2(this.pos.y - base, Math.max(dist, 50)) * RAD - 3 };
  }

  // ---------- flight management (route + vertical profile + managed speed) ----------
  setRoute(fms) { this.fms = fms; fms.wp = 0; fms.prev = { x: this.pos.x, z: this.pos.z }; }
  navTrack() {
    const F = this.fms;
    let wp = F.wps[F.wp];
    const p = this.pos;
    // sequencing with turn anticipation
    const antic = Math.max(1500, this.tas * 18);
    while (F.wp < F.wps.length - 1 && Math.hypot(wp.x - p.x, wp.z - p.z) < antic) { F.prev = wp; F.wp++; wp = F.wps[F.wp]; this.events.push('wp'); }
    const a = F.prev, legTrk = Math.atan2(wp.x - a.x, -(wp.z - a.z));
    const dx = p.x - a.x, dz = p.z - a.z;
    const xtk = dx * Math.cos(legTrk) + dz * Math.sin(legTrk); // + right of leg
    const corr = clamp(-Math.atan(xtk / 2500), -35 * DEG, 35 * DEG);
    return (legTrk + corr) * RAD;
  }
  distToDest() { const t = this.fms?.dest || this.ils?.thr; return t ? Math.hypot(this.pos.x - t.x, this.pos.z - t.z) : 1e9; }
  vnavTargetFt() {
    const F = this.fms;
    const nm = this.distToDest() / 1852;
    const path = F.destElevFt + Math.max(2500, 318 * (nm - 4));
    F.descending = path < F.cruiseFt - 50;
    // after take-off don't descend toward the departure path
    return Math.min(F.cruiseFt, path);
  }
  managedSpeed() {
    const altFt = this.altMSLft, d = this.distToDest();
    if (this.ap.mode === 'APPR' || d < 40000) return [210, 190, 175, 158, 140][this.flapIdx];
    const a = 340.3 - 0.0039 * (this.pos.y + 116);
    const machIas = 0.78 * a * Math.sqrt(airDensity(this.pos.y + 116) / 1.225) * KT;
    if (altFt < 10000) return this.flapIdx > 1 ? 180 : this.flapIdx === 1 ? 210 : 250;
    return Math.min(this.fms?.descending ? 280 : 290, machIas);
  }
  autoConfig() {
    if (this.onGround) return;
    const ias = this.ias * KT, ra = this.radioAltFt, d = this.distToDest();
    const nearDest = d < 45000;
    if (!nearDest) {
      if (this.gearHandle && ra > 150 && this.vel.y > 1) { this.gearHandle = false; this.events.push('auto_gear_up'); }
      if (this.flapIdx > 1 && ias > 175) this.flapIdx = 1;
      if (this.flapIdx === 1 && ias > 205) { this.flapIdx = 0; this.events.push('auto_flaps_up'); }
      this.spoilerHandle = this.vnavPhase === 'DES' && ias > this.ap.spd + 14 ? 0.5 : 0;
    } else {
      this.spoilerHandle = 0;
      const want = d < 15000 ? 4 : d < 21000 ? 3 : d < 29000 ? 2 : d < 38000 ? 1 : 0;
      if (this.flapIdx < want && ias < [230, 215, 200, 186, 177][this.flapIdx + 1]) { this.flapIdx++; this.events.push('auto_flaps'); }
      if (d < 21000 && !this.gearHandle) { this.gearHandle = true; this.spoilerArmed = true; this.events.push('auto_gear_down'); }
    }
  }

  updateWarnings() {
    this.warnings.clear();
    const ra = this.radioAltFt;
    if (this.stalled && !this.onGround) this.warn('STALL');
    if (this.ias * KT > 350 || this.mach > 0.82) this.warn('OVERSPEED');
    if (!this.onGround && ra < 750 && this.vsFpm < -2000) this.warn('SINK RATE');
    if (!this.onGround && ra < 2000 && this.vsFpm < -4500) this.warn('PULL UP');
    if (!this.onGround && ra < 700 && this.gear < 0.98 && this.flapIdx >= 3) this.warn('TOO LOW GEAR');
    if (Math.abs(this.euler.roll) > 45 && !this.onGround) this.warn('BANK ANGLE');
    if (this.parkBrake && this.engines.some((e) => e.n1 > 60) && this.onGround) this.warn('PARK BRK ON');
    if (this.fuel < 800) this.warn('FUEL LO');
  }
}

function lerpFlap(pos, k) {
  const steps = [0, 0.25, 0.45, 0.65, 1.0];
  for (let i = 0; i < 4; i++) {
    if (pos <= steps[i + 1]) {
      const t = (pos - steps[i]) / (steps[i + 1] - steps[i]);
      return lerp(FLAPS[i][k], FLAPS[i + 1][k], t);
    }
  }
  return FLAPS[4][k];
}
export const FLAP_NAMES = FLAPS.map((f) => f[4]);
