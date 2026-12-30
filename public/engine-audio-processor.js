/**
 * Real-time procedural multi-cylinder 4-stroke engine synthesizer.
 * Runs on the dedicated Web Audio rendering thread via AudioWorklet.
 */
class EngineAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.crankAngle = 0; // 0..720 deg
    this.rpm = 850;
    this.targetRpm = 850;
    this.load = 0.08;
    this.targetLoad = 0.08;
    this.throttle = 0;
    this.targetThrottle = 0;
    this.revLimiter = 0;
    this.overrun = 0;
    this.masterVolume = 0.55;
    this.ignitionOn = 1;

    // Engine configuration
    this.firingAngles = [0, 180, 540, 360];
    this.cylinders = 4;
    this.cycleSpanDeg = 720; // 720 for 4-stroke, 360 for 2-stroke / rotary
    this.isTwoStroke = false;
    this.isCrossplane = false;
    this.isBoxer = false;
    this.isDiesel = false;
    this.isRotary = false;
    this.isDragster = false;
    this.resonanceHz = 145;
    this.bodyHz = 370;
    this.rasp = 0.65;
    this.rumble = 0.45;
    this.intakeGain = 0.65;
    this.overrunPop = 0.5;

    // Rotary bridgeport brap-brap lope state
    this.brapPhase = 0;
    this.brapCounter = 0;

    // Diesel compression-ignition knock resonator state
    this.dieselKnockEnv = 0;
    this.knockLow = 0;
    this.knockBand = 0;

    // Per-cylinder pulse envelopes (up to 16 cylinders for W16)
    this.cylEnv = new Float32Array(16);
    this.cylPhase = new Float32Array(16);
    this.cylBankGain = new Float32Array(16);
    this.cylJitter = new Float32Array(16);
    for (let i = 0; i < 16; i++) {
      this.cylBankGain[i] = 1.0;
      this.cylJitter[i] = 1.0;
    }

    // Exhaust pipe comb delay buffer (~20ms max at 48kHz)
    this.delayBufSize = 2048;
    this.delayBuf = new Float32Array(this.delayBufSize);
    this.delayWriteIdx = 0;

    // State-variable filter states (2 exhaust resonators + 1 intake + 1 lowpass)
    this.svf1Low = 0;
    this.svf1Band = 0;
    this.svf2Low = 0;
    this.svf2Band = 0;
    this.intakeLow = 0;
    this.intakeBand = 0;
    this.outLp = 0;
    this.dcPrevIn = 0;
    this.dcPrevOut = 0;

    // Overrun pop / burble synthesizer state (bassy pitch-drop + warm lowpassed burst)
    this.popEnv = 0;
    this.popPhase = 0;
    this.popFreq = 110;
    this.popNoiseLp = 0;
    this.popCooldown = 0;
    this.popModeGain = 0.65; // 0 = off, 0.65 = mild, 1.35 = loud

    // Forced induction (turbo whistle + BOV flutter + supercharger whine)
    this.inductionMode = 'na'; // 'na' | 'turbo' | 'supercharger'
    this.turboSpool = 0;
    this.targetTurboSpool = 0;
    this.bovIntensity = 0;
    this.targetBovIntensity = 0;
    this.whistlePhase = 0;
    this.scPhase = 0;
    this.bovFlutterPhase = 0;
    this.bovLow = 0;
    this.bovBand = 0;

    // Fast PRNG state
    this.rng = 123456789;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'config') {
        this.firingAngles = msg.firingAngles || [0, 180, 540, 360];
        this.cylinders = this.firingAngles.length;
        this.isTwoStroke = msg.strokeCycle === 2;
        this.cycleSpanDeg = this.isTwoStroke ? 360.0 : 720.0;
        this.crankAngle = this.crankAngle % this.cycleSpanDeg;
        this.isCrossplane = Boolean(msg.isCrossplane);
        this.isBoxer = Boolean(msg.isBoxer);
        this.isDiesel = Boolean(msg.isDiesel);
        this.isRotary = Boolean(msg.isRotary);
        this.isDragster = Boolean(msg.isDragster);
        this.resonanceHz = msg.resonanceHz ?? 140;
        this.bodyHz = msg.bodyHz ?? 350;
        this.rasp = msg.rasp ?? 0.6;
        this.rumble = msg.rumble ?? 0.5;
        this.intakeGain = msg.intakeGain ?? 0.6;
        this.overrunPop = msg.overrunPop ?? 0.5;

        // Slight per-cylinder runner asymmetry gives natural acoustic character
        for (let i = 0; i < this.cylinders; i++) {
          if (this.isCrossplane || this.isBoxer) {
            // Emphasize uneven bank grouping for classic V8 crossplane / Boxer UEL rumble
            this.cylBankGain[i] = i % 2 === 0 ? 1.18 : 0.82;
          } else {
            this.cylBankGain[i] = 0.94 + ((i * 37) % 13) * 0.01;
          }
          this.cylEnv[i] = 0;
          this.cylPhase[i] = 0;
        }
      } else if (msg.type === 'state') {
        this.targetRpm = msg.rpm;
        this.targetLoad = msg.load;
        this.targetThrottle = msg.throttle;
        this.revLimiter = msg.revLimiter ? 1 : 0;
        this.overrun = msg.overrun ?? 0;
        this.ignitionOn = msg.ignitionOn ? 1 : 0;
        this.inductionMode = msg.inductionMode || 'na';
        this.targetTurboSpool = msg.turboSpool ?? 0;
        this.targetBovIntensity = msg.bovIntensity ?? 0;
        if (typeof msg.popModeGain === 'number') {
          this.popModeGain = msg.popModeGain;
        }
        if (typeof msg.volume === 'number') {
          this.masterVolume = msg.volume;
        }
      }
    };
  }

  nextNoise() {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    this.rng = x;
    return (x & 0xffff) / 32768.0 - 1.0;
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const left = output[0];
    const right = output[1] || null;
    const sr = sampleRate;
    const invSr = 1.0 / sr;
    const blockLen = left.length;

    const smoothRate = 0.0028;

    for (let s = 0; s < blockLen; s++) {
      // Smooth control parameters per sample to avoid zipper noise
      this.rpm += (this.targetRpm - this.rpm) * smoothRate;
      this.load += (this.targetLoad - this.load) * 0.002;
      this.throttle += (this.targetThrottle - this.throttle) * 0.0025;
      this.turboSpool += (this.targetTurboSpool - this.turboSpool) * 0.003;
      this.bovIntensity += (this.targetBovIntensity - this.bovIntensity) * 0.004;

      const rpm = Math.max(0, this.rpm);
      if (rpm < 40) {
        left[s] = 0;
        if (right) right[s] = 0;
        continue;
      }

      // Advance crank angle (0..720 deg for 4-stroke, 0..360 deg for 2-stroke / rotary)
      const degPerSample = (rpm / 60.0) * 360.0 * invSr;
      const prevAngle = this.crankAngle;
      let nextAngle = prevAngle + degPerSample;
      const wrapped = nextAngle >= this.cycleSpanDeg;
      if (wrapped) nextAngle -= this.cycleSpanDeg;
      this.crankAngle = nextAngle;

      // Firing frequency in Hz (2-stroke fires 1x per rev per cyl; 4-stroke fires 0.5x)
      const firesPerRev = this.isTwoStroke ? this.cylinders : this.cylinders * 0.5;
      const firingHz = (rpm / 60.0) * firesPerRev;
      const rpmNorm = Math.min(1.0, rpm / 10000.0);

      // Decay rate of combustion pulse scales with RPM (2-stroke pulses are extra crisp & snappy!)
      const pulseDecay = Math.exp(-invSr * ((this.isTwoStroke ? 62.0 : 38.0) + firingHz * 2.15));

      let exhaustExcitation = 0.0;

      // Check each cylinder for ignition event
      for (let i = 0; i < this.cylinders; i++) {
        const fireDeg = this.firingAngles[i];
        const crossed = wrapped
          ? fireDeg >= prevAngle || fireDeg < nextAngle
          : fireDeg >= prevAngle && fireDeg < nextAngle;

        if (crossed && this.ignitionOn > 0.5 && this.revLimiter < 0.5) {
          const jitter = 0.9 + (this.nextNoise() * 0.1);
          this.cylJitter[i] = jitter;

          // Rotary bridgeport idle: exhaust/intake port overlap causes classic
          // rhythmic misfire/double-fire lope ("BRAP - BRAP - BRAP") below ~2,400 RPM!
          let brapFactor = 1.0;
          if (this.isRotary && rpm < 2400 && this.throttle < 0.22) {
            this.brapCounter = (this.brapCounter + 1) % 6;
            const idleBlend = Math.max(0, 1 - (rpm - 1050) / 1350) * (1 - this.throttle * 4);
            // Pattern: strong BRAP, weak/misfire, strong BRAP, miss, miss -> iconic lope!
            const pattern = [1.55, 0.18, 1.35, 0.12, 0.25, 0.15];
            const targetPat = pattern[this.brapCounter];
            brapFactor = 1.0 * (1 - idleBlend) + targetPat * idleBlend;
          }

          // Top Fuel Nitromethane V8: violent choppy nitro cackle at idle & seismic wall of thunder at WOT!
          let nitroBoost = 1.0;
          if (this.isDragster) {
            const idleChop = rpm < 3200 ? (this.nextNoise() > -0.25 ? 1.55 : 0.35) : 1.35;
            nitroBoost = idleChop;
          }

          // Combustion energy scales with load/throttle
          const energy = (0.34 + 0.66 * this.load) * this.cylBankGain[i] * jitter * brapFactor * nitroBoost;
          this.cylEnv[i] = Math.min(1.85, this.cylEnv[i] * 0.35 + energy);
          this.cylPhase[i] = 0.0;

          // Diesel high-compression auto-ignition creates a sharp metallic clatter pulse
          if (this.isDiesel) {
            this.dieselKnockEnv = Math.min(1.3, this.dieselKnockEnv * 0.25 + (0.65 + 0.55 * this.load) * jitter);
          }
        }

        const env = this.cylEnv[i];
        if (env > 0.0005) {
          // Shaped asymmetric combustion pressure wave (rotary adds extra buzzy 4th & 5th harmonics)
          const p = this.cylPhase[i];
          let wave =
            Math.sin(p) * 0.62 +
            Math.sin(p * 2.0 + 0.4) * (0.28 + 0.25 * this.rasp) +
            Math.sin(p * 3.0 + 1.1) * (0.12 + 0.22 * this.rasp * this.load);

          if (this.isRotary) {
            wave +=
              Math.sin(p * 4.0 + 0.7) * (0.24 + 0.22 * this.load) +
              Math.sin(p * 5.0 + 1.5) * (0.14 + 0.18 * rpmNorm);
          } else if (this.isTwoStroke) {
            // Classic 2-stroke expansion-chamber metallic "ring-ding / braaap" overtones
            wave +=
              Math.sin(p * 4.0 + 0.3) * (0.3 + 0.24 * this.load) +
              Math.sin(p * 6.0 + 1.1) * (0.16 + 0.2 * rpmNorm);
          }

          exhaustExcitation += wave * env;

          // Advance pulse phase proportional to firing rate
          this.cylPhase[i] += (Math.PI * 2.0) * (firingHz * (0.95 + 0.4 * rpmNorm)) * invSr;
          this.cylEnv[i] = env * pulseDecay;
        }
      }

      // Normalize by sqrt(cylinders) so V12 isn't way louder than I3
      exhaustExcitation /= Math.sqrt(Math.max(1, this.cylinders)) * 0.85;

      // Add sub-harmonic crank thump (especially strong at idle & for V/Boxer/I3/I5)
      const crankRad = (this.crankAngle * Math.PI) / 180.0;
      const halfOrder = Math.sin(crankRad * 0.5) * (this.isCrossplane || this.isBoxer ? 0.3 : 0.08);
      const firstOrder = Math.sin(crankRad) * (0.18 * this.rumble);
      const firingFundamental =
        Math.sin(crankRad * firesPerRev) * (0.26 + 0.24 * this.load);

      let rawSignal =
        exhaustExcitation +
        (halfOrder + firstOrder + firingFundamental) *
          (this.ignitionOn > 0.5 && this.revLimiter < 0.5 ? 0.55 + 0.45 * this.load : 0.14);

      // Exhaust overrun burbles & bassy pops when lifting off throttle at high RPM
      if (this.overrun > 0.14 && this.overrunPop > 0.05 && this.popModeGain > 0.01 && this.ignitionOn > 0.5) {
        if (this.popCooldown > 0) {
          this.popCooldown -= invSr;
        } else {
          const triggerChance = 0.9978 - this.overrun * 0.0022 * Math.min(1.4, this.popModeGain);
          if (Math.abs(this.nextNoise()) > triggerChance) {
            const rnd = Math.abs(this.nextNoise());
            // Mix of soft burbles and occasional deeper punchy pops
            const isBigBang = rnd > 0.72;
            this.popEnv =
              (isBigBang ? 0.95 : 0.45 + rnd * 0.35) *
              this.overrun *
              this.overrunPop *
              this.popModeGain;
            this.popPhase = 0;
            this.popFreq = isBigBang ? 145 + rnd * 35 : 105 + rnd * 45;
            this.popCooldown = isBigBang ? 0.14 + rnd * 0.16 : 0.065 + rnd * 0.11;
          }
        }
      }
      if (this.popEnv > 0.001) {
        // Rapid pitch-dropping bass thump (145 Hz -> ~52 Hz) + warm lowpassed gas burst (no harsh click!)
        this.popPhase += (Math.PI * 2.0) * this.popFreq * invSr;
        this.popFreq = Math.max(48, this.popFreq * Math.exp(-invSr * 26.0));
        const thump = Math.sin(this.popPhase) * 0.85 + Math.sin(this.popPhase * 2.0) * 0.28;
        const burstCut = (2.0 * Math.PI * 420.0) * invSr;
        this.popNoiseLp += burstCut * (this.nextNoise() - this.popNoiseLp);
        rawSignal += (thump * 0.75 + this.popNoiseLp * 0.95) * this.popEnv * 1.45;
        this.popEnv *= Math.exp(-invSr * 26.0);
      }

      // Soft nonlinear exhaust saturation (adds rich growl under heavy load; brutal wall of sound for Dragster)
      const drive = (1.35 + this.load * 2.2 + this.rasp * 0.9) * (this.isDragster ? 1.75 : 1.0);
      const saturated = Math.tanh(rawSignal * drive);

      // Exhaust pipe standing-wave comb delay (~2.2ms - 6.5ms depending on resonance)
      const pipeDelaySamples = Math.max(
        24,
        Math.min(this.delayBufSize - 2, Math.floor(sr / (this.resonanceHz * 1.85)))
      );
      const readIdx = (this.delayWriteIdx - pipeDelaySamples + this.delayBufSize) % this.delayBufSize;
      const delayed = this.delayBuf[readIdx];
      const pipeOut = saturated + delayed * (0.34 + 0.16 * this.rasp);
      this.delayBuf[this.delayWriteIdx] = saturated * 0.65 + delayed * 0.25;
      this.delayWriteIdx = (this.delayWriteIdx + 1) % this.delayBufSize;

      // Resonator 1: Lower exhaust chamber / muffler body
      const f1 = Math.min(0.45, (2.0 * Math.PI * (this.resonanceHz * (0.85 + rpmNorm * 0.75))) * invSr);
      const q1 = 0.48;
      this.svf1Low += f1 * this.svf1Band;
      const hp1 = pipeOut - this.svf1Low - q1 * this.svf1Band;
      this.svf1Band += f1 * hp1;

      // Resonator 2: Mid/upper exhaust trumpet / rasp formant
      const f2 = Math.min(0.48, (2.0 * Math.PI * (this.bodyHz * (0.75 + rpmNorm * 1.35))) * invSr);
      const q2 = 0.55;
      this.svf2Low += f2 * this.svf2Band;
      const hp2 = pipeOut - this.svf2Low - q2 * this.svf2Band;
      this.svf2Band += f2 * hp2;

      // Intake induction roar (bandpassed noise modulated by throttle & firing pulse)
      const white = this.nextNoise();
      const fIn = Math.min(0.48, (2.0 * Math.PI * (260 + rpm * 0.19)) * invSr);
      this.intakeLow += fIn * this.intakeBand;
      const hpIn = white - this.intakeLow - 0.65 * this.intakeBand;
      this.intakeBand += fIn * hpIn;
      const intakeSignal =
        this.intakeBand *
        this.intakeGain *
        (0.06 + this.throttle * 0.48) *
        (0.4 + 0.6 * rpmNorm);

      // Forced induction audio (Turbo whistle + BOV flutter, or Supercharger whine)
      let inductionSignal = 0;
      if (this.inductionMode === 'turbo') {
        if (this.turboSpool > 0.04) {
          // Turbo snail high-pitched turbine spool whistle (1.8 kHz -> 6.4 kHz)
          const whistleHz = 1800 + this.turboSpool * 4600;
          this.whistlePhase += (Math.PI * 2.0) * whistleHz * invSr;
          if (this.whistlePhase > Math.PI * 2.0) this.whistlePhase -= Math.PI * 2.0;
          const spoolGain = Math.pow(this.turboSpool, 1.35) * (0.045 + 0.075 * this.throttle);
          inductionSignal +=
            (Math.sin(this.whistlePhase) * 0.72 + Math.sin(this.whistlePhase * 2.0) * 0.28) *
            spoolGain;
        }
        if (this.bovIntensity > 0.02) {
          // Blow-off valve / compressor surge flutter ("psshh-tu-tu-tu")
          this.bovFlutterPhase += (Math.PI * 2.0) * 18.5 * invSr;
          if (this.bovFlutterPhase > Math.PI * 2.0) this.bovFlutterPhase -= Math.PI * 2.0;
          const flutterMod = 0.48 + 0.52 * Math.max(0, Math.sin(this.bovFlutterPhase));
          const fBov = Math.min(0.6, (2.0 * Math.PI * (2400 + this.bovIntensity * 1600)) * invSr);
          this.bovLow += fBov * this.bovBand;
          const hpBov = white - this.bovLow - 0.35 * this.bovBand;
          this.bovBand += fBov * hpBov;
          inductionSignal += this.bovBand * this.bovIntensity * flutterMod * 0.42;
        }
      } else if (this.inductionMode === 'supercharger') {
        // Belt-driven helical/Roots supercharger whine locked directly to crank RPM
        const scHz = (this.isDragster ? 620 : 520) + rpm * (this.isDragster ? 0.56 : 0.44);
        this.scPhase += (Math.PI * 2.0) * scHz * invSr;
        if (this.scPhase > Math.PI * 2.0) this.scPhase -= Math.PI * 2.0;
        const scGain =
          (0.03 + 0.13 * this.throttle) *
          (0.25 + 0.75 * rpmNorm) *
          (this.isDragster ? 1.7 : 1.0);
        inductionSignal +=
          (Math.sin(this.scPhase) * 0.65 +
            Math.sin(this.scPhase * 2.0) * 0.25 +
            Math.sin(this.scPhase * 3.0) * 0.1) *
          scGain;
      }

      // Combine resonators + direct body + intake
      let mix =
        this.svf1Low * (0.65 + 0.55 * this.rumble) +
        this.svf1Band * 0.42 +
        this.svf2Band * (0.28 + 0.55 * this.rasp * (0.35 + 0.65 * this.load)) +
        pipeOut * (0.22 + 0.18 * this.rasp) +
        intakeSignal;

      // Diesel metallic compression-knock clatter (characteristic ~1.7-2.4 kHz rattle)
      let dieselKnockSignal = 0;
      if (this.isDiesel && this.dieselKnockEnv > 0.002) {
        const knockExcite = (white * 0.72 + Math.sin(crankRad * 9.0) * 0.28) * this.dieselKnockEnv;
        const fKnock = Math.min(0.55, (2.0 * Math.PI * (1650 + rpm * 0.14)) * invSr);
        this.knockLow += fKnock * this.knockBand;
        const hpKnock = knockExcite - this.knockLow - 0.28 * this.knockBand;
        this.knockBand += fKnock * hpKnock;
        // Loudest & most distinct at idle and mid-RPM, blending smoothly at higher RPM
        const knockPresence = 0.52 - 0.16 * Math.min(1, rpm / 5000);
        dieselKnockSignal = this.knockBand * knockPresence;
        this.dieselKnockEnv *= Math.exp(-invSr * (135.0 + firingHz * 2.2));
      }

      // Gentle master lowpass on engine body, then add crisp high-end turbo/SC whine & diesel knock on top
      const lpCut = Math.min(0.85, (2.0 * Math.PI * (1400 + rpm * 0.52 + this.load * 1600)) * invSr);
      this.outLp += lpCut * (mix - this.outLp);
      const totalOut = this.outLp + inductionSignal + dieselKnockSignal;

      // DC blocker
      const dcOut = totalOut - this.dcPrevIn + 0.996 * this.dcPrevOut;
      this.dcPrevIn = totalOut;
      this.dcPrevOut = dcOut;

      // Final soft limiter & volume
      const finalSample = Math.tanh(dcOut * 0.72) * this.masterVolume;

      left[s] = finalSample;
      if (right) {
        // Subtle stereo width via tiny blend of delayed pipe reflection
        right[s] = Math.tanh((dcOut * 0.94 + delayed * 0.08) * 0.72) * this.masterVolume;
      }
    }

    return true;
  }
}

registerProcessor('engine-audio-processor', EngineAudioProcessor);
