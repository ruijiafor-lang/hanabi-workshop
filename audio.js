/**
 * 用途：《花火职人》纯物理过程式音效合成器（Web Audio API）。
 * 关键业务规则：
 * 1. 不播放任何廉价电子 BGM，仅合成真实手作器物原声（木勺落珠、谷壳沙沙、湿牛皮纸糊合、铸铁炮筒滑入气密声、导火索嘶嘶火星、出膛闷响、远空声速延迟爆炸回响）。
 * 2. 夜空礼花绽放遵循真实声速差：先见强光，按爆炸高度（约 185~205m，冬夜声速 ~333m/s）延迟 0.56~0.62 秒再触发空气冲击波与河谷混响。
 * 数据约束：首次用户手势时惰性唤醒 AudioContext；静音开关可随时切断主总线增益。
 */

class HanabiAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.fuseStopFn = null;
  }

  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.85;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(2.4);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    }
    if (this.muted && this.fuseStopFn) {
      this.fuseStopFn();
    }
  }

  _createNoiseBuffer(seconds) {
    const sampleRate = this.ctx.sampleRate;
    const len = Math.floor(sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // 轻微粉红噪声滤波，消除刺耳数字白噪
      last = 0.62 * last + 0.38 * white;
      data[i] = last * 1.35;
    }
    return buf;
  }

  /** 星珠落入牛皮纸壳凹槽的清脆陶瓷/木质颗粒声 */
  playPelletDrop(pitchScale = 1) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const base = (520 + Math.random() * 140) * pitchScale;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.56, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** 撒入谷壳（籾殻）填充间隙的细密沙沙声 */
  playRiceHullPour() {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, now);
    bp.frequency.linearRampToValueAtTime(1900, now + 0.45);
    bp.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + 0.55);
  }

  /** 牛皮纸胶带缠绕贴合（紙貼り）的纤维摩擦声 */
  playKraftWrapTick(progress = 0.5) {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950 + progress * 650, now);
    filter.Q.value = 2.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + 0.12);
  }

  /** 礼花弹滑入五寸铸铁炮筒的气密滑落与触底沉响 */
  playMortarLoad() {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // 筒壁空气摩擦滑落声
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(720, now);
    bp.frequency.exponentialRampToValueAtTime(210, now + 0.36);
    bp.Q.value = 3.5;

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.01, now);
    airGain.gain.linearRampToValueAtTime(0.16, now + 0.12);
    airGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    src.connect(bp);
    bp.connect(airGain);
    airGain.connect(this.master);
    src.start(now);
    src.stop(now + 0.4);

    // 触底铸铁闷响
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(128, now + 0.32);
    thud.frequency.exponentialRampToValueAtTime(46, now + 0.48);

    thudGain.gain.setValueAtTime(0.001, now + 0.32);
    thudGain.gain.linearRampToValueAtTime(0.32, now + 0.335);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    thud.connect(thudGain);
    thudGain.connect(this.master);
    thud.start(now + 0.32);
    thud.stop(now + 0.54);
  }

  /** 导火索（速火線）燃烧的嘶嘶火星声 */
  startFuseHiss(durationSec = 1.2) {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuffer) return;
    if (this.fuseStopFn) this.fuseStopFn();

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.06);
    gain.gain.setValueAtTime(0.14, now + Math.max(0.1, durationSec - 0.08));
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + durationSec + 0.05);

    this.fuseStopFn = () => {
      try {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
        src.stop(ctx.currentTime + 0.05);
      } catch (_) {
        // 已停止则忽略
      }
      this.fuseStopFn = null;
    };
  }

  /** 迫击炮筒出膛声（低沉厚实的「ドンッ」膛音 + 升空尾笛微啸） */
  playMortarLaunch() {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuffer) return;
    if (this.fuseStopFn) this.fuseStopFn();
    const now = ctx.currentTime;

    // 胸腔共鸣低频膛音
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.34);

    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.55, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    sub.connect(subGain);
    subGain.connect(this.master);
    sub.start(now);
    sub.stop(now + 0.45);

    // 出膛火药气流冲出筒口
    const blast = ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(680, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.32);

    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(0.32, now);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    blast.connect(lp);
    lp.connect(blastGain);
    blastGain.connect(this.master);
    blast.start(now);
    blast.stop(now + 0.38);

    // 升空旋转尾星微弱气流声（昇り曲導）
    const tail = ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now + 0.06);
    bp.frequency.exponentialRampToValueAtTime(720, now + 1.45);
    bp.Q.value = 3.2;

    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, now + 0.05);
    tailGain.gain.linearRampToValueAtTime(0.075, now + 0.22);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);

    tail.connect(bp);
    bp.connect(tailGain);
    tailGain.connect(this.master);
    tail.start(now + 0.05);
    tail.stop(now + 1.55);
  }

  /**
   * 远空开花空气冲击波与江面山谷回响（带真实声速延迟 delaySec）
   * @param {number} delaySec 声光时间差（通常 0.54 ~ 0.64 秒）
   * @param {object} opts { hasCrackle: boolean, isSenrin: boolean }
   */
  scheduleSkyBoom(delaySec = 0.58, opts = {}) {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuffer) return;
    const t0 = ctx.currentTime + Math.max(0.02, delaySec);

    // 主冲击波低频震动
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(78, t0);
    sub.frequency.exponentialRampToValueAtTime(26, t0 + 0.75);

    subGain.gain.setValueAtTime(0.001, t0);
    subGain.gain.linearRampToValueAtTime(0.68, t0 + 0.018);
    subGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.92);

    sub.connect(subGain);
    subGain.connect(this.master);
    sub.start(t0);
    sub.stop(t0 + 0.96);

    // 割药炸裂宽频空气声 + 远空余响尾音
    const boom = ctx.createBufferSource();
    boom.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1150, t0);
    lp.frequency.exponentialRampToValueAtTime(155, t0 + 1.65);

    const boomGain = ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, t0);
    boomGain.gain.linearRampToValueAtTime(0.48, t0 + 0.022);
    boomGain.gain.exponentialRampToValueAtTime(0.09, t0 + 0.36);
    boomGain.gain.exponentialRampToValueAtTime(0.0008, t0 + 1.85);

    boom.connect(lp);
    lp.connect(boomGain);
    boomGain.connect(this.master);
    boom.start(t0);
    boom.stop(t0 + 1.9);

    // 千轮小花的连串次级小割玉绽放声
    if (opts.isSenrin) {
      for (let i = 0; i < 7; i++) {
        const ti = t0 + 0.32 + i * 0.065 + Math.random() * 0.04;
        this._schedulePop(ti, 0.22);
      }
    }

    // 海绵钛粉尾段细密银闪噼啪声（チカチカ）
    if (opts.hasCrackle) {
      for (let i = 0; i < 14; i++) {
        const tc = t0 + 0.28 + Math.random() * 1.15;
        this._schedulePop(tc, 0.08 + Math.random() * 0.06, 2600);
      }
    }
  }

  _schedulePop(when, peakGain = 0.14, centerFreq = 920) {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(centerFreq + Math.random() * 480, when);
    bp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(peakGain, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, when + 0.12);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(when);
    src.stop(when + 0.14);
  }
}

export const audio = new HanabiAudioEngine();
