import type { EnginePreset, FuelType } from './enginePresets';

export type ForcedInductionMode = 'na' | 'turbo' | 'supercharger';
export type ShiftMode = 'manual-assist' | 'dct' | 'manual' | 'auto' | 'cvt' | 'direct';

export interface SimControls {
  throttle: number; // 0..1
  brake: number; // 0..1
  clutch: number; // 0..1 (1 = fully pressed / disengaged)
  shiftMode: ShiftMode;
  ignitionOn: boolean;
  carWeightKg: number; // 150..6000
  roadGradePct: number; // -15..25 (%)
  inductionMode: ForcedInductionMode;
  rpmLimiterOn: boolean;
  isDragster?: boolean;
  fuelType?: FuelType;
  tankCapacityL: number; // 0 = unlimited, >0 = liters (e.g. 5, 15, 50, 100)
}

export interface SimState {
  rpm: number;
  speedKmh: number;
  speedMs: number;
  gear: number; // -1 = R, 0 = N, 1..7
  crankAngleDeg: number; // 0..720 continuous 4-stroke cycle
  torqueNm: number;
  horsepower: number;
  engineLoad: number; // 0..1 effective load for audio
  effectiveThrottle: number; // 0..1 actual throttle after shift lift-off
  effectiveClutch: number; // 0..1 (0 = engaged, 1 = disengaged)
  activeGearRatio: number; // Current effective transmission ratio (live pulley ratio in CVT)
  isShifting: boolean;
  revLimiterCut: boolean;
  overrun: number; // 0..1 off-throttle deceleration intensity
  boostBar: number; // -0.65 (vacuum) .. +1.40 bar
  turboSpool: number; // 0..1 turbine speed
  bovIntensity: number; // 0..1 blow-off valve / flutter release
  fuelLiters: number; // Remaining fuel in liters
  outOfFuel: boolean;
  distanceMeters: number; // Trip odometer distance in meters
  shiftLight: boolean;
  isStalled: boolean;
  rpmVelocity: number; // RPM/s for needle damping / shift feel
}

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
const DRAG_AREA_CDA = 0.68; // typical car Cd * A
const ROLLING_RESISTANCE = 0.015;
const DRIVETRAIN_EFFICIENCY = 0.88;
const MAX_BRAKE_DECEL_FORCE_FACTOR = 10.5; // m/s^2 peak braking

export function createInitialSimState(preset: EnginePreset): SimState {
  return {
    rpm: preset.idleRpm,
    speedKmh: 0,
    speedMs: 0,
    gear: 0,
    crankAngleDeg: 0,
    torqueNm: 0,
    horsepower: 0,
    engineLoad: 0.08,
    effectiveThrottle: 0,
    effectiveClutch: 1,
    activeGearRatio: 0,
    isShifting: false,
    revLimiterCut: false,
    overrun: 0,
    boostBar: -0.55,
    turboSpool: 0,
    bovIntensity: 0,
    fuelLiters: 50,
    outOfFuel: false,
    distanceMeters: 0,
    shiftLight: false,
    isStalled: false,
    rpmVelocity: 0,
  };
}

/**
 * Evaluates full-throttle engine torque curve at a given RPM.
 */
export function evaluateTorqueCurve(preset: EnginePreset, rpm: number): number {
  if (rpm < 250) return 0;
  const normalized = rpm / preset.peakTorqueRpm;

  // Smooth bell-like volumetric efficiency curve peaking at peakTorqueRpm
  let efficiency: number;
  if (rpm <= preset.peakTorqueRpm) {
    const lowEnd = 0.58 + 0.42 * Math.sin(Math.min(1, normalized) * (Math.PI / 2));
    efficiency = lowEnd;
  } else {
    const overRatio =
      (rpm - preset.peakTorqueRpm) /
      Math.max(500, preset.redlineRpm - preset.peakTorqueRpm);
    // Gentle drop-off after peak torque so HP stays strong toward redline
    efficiency = Math.max(0.55, 1 - 0.26 * overRatio * overRatio);
  }

  return preset.peakTorqueNm * efficiency;
}

export type GearCount = 5 | 6 | 7;

export function getGearRatiosForCount(preset: EnginePreset, gearCount: GearCount): number[] {
  const rev = preset.gearRatios[0];
  if (gearCount === 6) return preset.gearRatios;

  const first = preset.gearRatios[1];
  // 5-speed has slightly shorter top overdrive; 7-speed has closer ratios + taller highway 7th
  const top =
    gearCount === 5
      ? preset.gearRatios[preset.gearRatios.length - 1] * 1.08
      : preset.gearRatios[preset.gearRatios.length - 1] * 0.84;

  // Geometric progression with slight progressive tightening in upper gears (realistic automotive spacing)
  const ratios: number[] = [rev];
  for (let i = 0; i < gearCount; i++) {
    const t = i / (gearCount - 1);
    // Curve slightly so 1->2 is a bigger drop than 5->6->7
    const shaped = Math.pow(t, 0.92);
    const ratio = first * Math.pow(top / first, shaped);
    ratios.push(Math.round(ratio * 100) / 100);
  }
  return ratios;
}

export function getGearRatio(
  preset: EnginePreset,
  gear: number,
  gearCount: GearCount = 6
): number {
  if (gear === 0) return 0;
  const ratios = getGearRatiosForCount(preset, gearCount);
  if (gear === -1) return ratios[0]; // Reverse is index 0
  return ratios[gear] ?? 0;
}

export function getMaxGear(gearCount: GearCount = 6): number {
  return gearCount;
}

export function formatGearLabel(
  gear: number,
  shiftMode: ShiftMode = 'manual-assist',
  isDragster = false
): string {
  if (gear === -1) return 'R';
  if (gear === 0) return 'N';
  if (isDragster || shiftMode === 'direct') return 'DD'; // Direct Drive!
  if (shiftMode === 'cvt') return 'D';
  if (shiftMode === 'auto') return `D${gear}`;
  return String(gear);
}

type ShiftPhase = 'idle' | 'clutch-in' | 'engaging' | 'clutch-out';

const SHIFT_CLUTCH_IN_SEC = 0.075;
const SHIFT_ENGAGE_SEC = 0.115;
const SHIFT_CLUTCH_OUT_SEC = 0.125;

/**
 * Advances the engine + drivetrain physics by dt seconds.
 * Call in small sub-steps (e.g. 240 Hz) for rock-solid stability.
 */
export class DrivetrainSimulator {
  public state: SimState;
  private preset: EnginePreset;
  private gearCount: GearCount = 6;
  private limiterTimer = 0;
  private prevThrottle = 0;

  // Automated manual shift sequence state (for 'manual-assist' mode)
  private shiftPhase: ShiftPhase = 'idle';
  private shiftTimer = 0;
  private pendingGear: number | null = null;
  private shiftDirection: 1 | -1 = 1;

  // Automatic (AT) cooldown & CVT stepless pulley ratio
  private autoShiftCooldown = 0;
  private cvtRatio = 3.4;

  constructor(preset: EnginePreset, gearCount: GearCount = 6) {
    this.preset = preset;
    this.gearCount = gearCount;
    this.state = createInitialSimState(preset);
  }

  public setPreset(preset: EnginePreset): void {
    this.preset = preset;
    const maxGear = this.getEffectiveMaxGear();
    if (this.state.gear > maxGear) {
      this.state.gear = maxGear;
    }
    this.cancelShift();
    this.state.rpm = Math.max(preset.idleRpm, Math.min(this.state.rpm, preset.redlineRpm));
    this.state.isStalled = false;
  }

  private getEffectiveMaxGear(): number {
    // Top Fuel Dragster has only 1 forward direct-drive gear (gearRatios.length === 2: [R, 1.0])
    if (this.preset.gearRatios.length <= 2) return 1;
    return getMaxGear(this.gearCount);
  }

  public setGearCount(count: GearCount): void {
    this.gearCount = count;
    if (this.state.gear > count) {
      this.state.gear = count;
    }
    if (this.pendingGear !== null && this.pendingGear > count) {
      this.pendingGear = count;
    }
  }

  private cancelShift(): void {
    this.shiftPhase = 'idle';
    this.shiftTimer = 0;
    this.pendingGear = null;
    this.state.isShifting = false;
  }

  private requestGearChange(targetGear: number, shiftMode: ShiftMode): boolean {
    const maxGear = this.getEffectiveMaxGear();
    const clamped = Math.max(-1, Math.min(maxGear, targetGear));
    if (clamped === -1 && this.state.speedMs > 1.5) return false;

    const baseGear = this.pendingGear ?? this.state.gear;
    if (clamped === baseGear) return false;

    // Instant shift for DCT, full manual, or shifting out of Neutral at standstill
    if (
      shiftMode !== 'manual-assist' ||
      (this.state.gear === 0 && Math.abs(this.state.speedMs) < 0.5) ||
      clamped === 0
    ) {
      this.cancelShift();
      this.state.gear = clamped;
      return true;
    }

    // Manual Assist choreography: lift gas -> clutch in -> change gear -> release clutch -> reapply gas
    this.pendingGear = clamped;
    this.shiftDirection = clamped > baseGear ? 1 : -1;
    if (this.shiftPhase === 'idle' || this.shiftPhase === 'clutch-out') {
      this.shiftPhase = 'clutch-in';
      this.shiftTimer = 0;
    }
    this.state.isShifting = true;
    return true;
  }

  public shiftUp(shiftMode: ShiftMode = 'dct'): boolean {
    if (shiftMode === 'cvt' || shiftMode === 'auto' || shiftMode === 'direct') {
      // In Auto/CVT/Direct Drive, + shifts R -> N -> D/DD (1)
      if (this.state.gear < 1) {
        this.cancelShift();
        this.state.gear += 1;
        return true;
      }
      if (shiftMode === 'cvt' || shiftMode === 'direct') return false;
    }
    const baseGear = this.pendingGear ?? this.state.gear;
    return this.requestGearChange(baseGear + 1, shiftMode);
  }

  public shiftDown(shiftMode: ShiftMode = 'dct'): boolean {
    if (shiftMode === 'cvt' || shiftMode === 'direct') {
      // In CVT / Direct Drive, - shifts D/DD (1) -> N -> R
      if (this.state.gear >= 1) {
        this.cancelShift();
        this.state.gear = 0;
        return true;
      }
      if (this.state.gear === 0 && this.state.speedMs <= 1.5) {
        this.cancelShift();
        this.state.gear = -1;
        return true;
      }
      return false;
    }
    const baseGear = this.pendingGear ?? this.state.gear;
    return this.requestGearChange(baseGear - 1, shiftMode);
  }

  public setGear(gear: number): void {
    const maxGear = this.getEffectiveMaxGear();
    const clamped = Math.max(-1, Math.min(maxGear, gear));
    if (clamped === -1 && this.state.speedMs > 2) return;
    this.cancelShift();
    this.state.gear = clamped;
  }

  public refuel(tankCapacityL: number): void {
    this.state.fuelLiters = Math.max(0, tankCapacityL);
    this.state.outOfFuel = false;
    if (this.state.rpm < this.preset.idleRpm * 0.5) {
      this.state.rpm = this.preset.idleRpm;
    }
  }

  public setTankCapacity(tankCapacityL: number): void {
    if (tankCapacityL <= 0) {
      this.state.outOfFuel = false;
      return;
    }
    this.state.fuelLiters = tankCapacityL;
    this.state.outOfFuel = false;
    if (this.state.rpm < this.preset.idleRpm * 0.5) {
      this.state.rpm = this.preset.idleRpm;
    }
  }

  public resetOdometer(): void {
    this.state.distanceMeters = 0;
  }

  public resetVehicle(): void {
    const keepFuel = this.state.fuelLiters;
    const keepEmpty = this.state.outOfFuel;
    const keepDistance = this.state.distanceMeters;
    this.cancelShift();
    this.autoShiftCooldown = 0;
    this.cvtRatio = 3.4;
    this.state = createInitialSimState(this.preset);
    this.state.fuelLiters = keepFuel;
    this.state.outOfFuel = keepEmpty;
    this.state.distanceMeters = keepDistance;
    this.limiterTimer = 0;
  }

  public step(dt: number, controls: SimControls): SimState {
    const s = this.state;
    const p = this.preset;
    const prevRpm = s.rpm;

    // 1. Ignition off OR out of fuel -> coast engine down to 0 RPM
    const isEmpty = controls.tankCapacityL > 0 && s.fuelLiters <= 0;
    s.outOfFuel = isEmpty;

    if (!controls.ignitionOn || isEmpty) {
      s.revLimiterCut = false;
      s.torqueNm = 0;
      s.horsepower = 0;
      s.engineLoad = 0;
      s.overrun = 0;
      s.boostBar = 0;
      s.turboSpool = Math.max(0, s.turboSpool - dt * 1.4);
      s.bovIntensity = 0;
      s.shiftLight = false;
      s.rpm = Math.max(0, s.rpm - (1800 + s.rpm * 0.65) * dt);
      this.stepVehicleFreeRoll(dt, controls);
      s.crankAngleDeg = (s.crankAngleDeg + (s.rpm / 60) * 360 * dt) % 720;
      s.rpmVelocity = (s.rpm - prevRpm) / Math.max(dt, 1e-4);
      return s;
    }

    // Auto-crank back to idle when refueled or ignition switched back ON
    if (s.rpm < p.idleRpm * 0.5) {
      s.rpm = Math.min(p.idleRpm, s.rpm + 2400 * dt);
    }

    // Auto-restart if ignition is on and stalled
    if (s.isStalled && controls.throttle > 0.05) {
      s.isStalled = false;
      s.rpm = p.idleRpm;
    }

    // 2. Rev limiter logic (classic crisp fuel-cut bounce when enabled;
    //    when OFF, allow revving past redline all the way up to maxGaugeRpm!)
    if (!controls.rpmLimiterOn) {
      s.revLimiterCut = false;
      this.limiterTimer = 0;
    } else if (s.rpm >= p.redlineRpm) {
      s.revLimiterCut = true;
      this.limiterTimer = 0.055; // ~18 Hz bounce
    } else if (this.limiterTimer > 0) {
      this.limiterTimer -= dt;
      if (this.limiterTimer <= 0 && s.rpm < p.redlineRpm - 140) {
        s.revLimiterCut = false;
      }
    } else {
      s.revLimiterCut = false;
    }

    // 2.5 Manual-Assist shift choreography (lift gas -> clutch in -> change gear -> release clutch)
    let driverThrottle = controls.throttle;
    let assistClutchOverride = 0;

    if (controls.shiftMode !== 'manual-assist' && this.shiftPhase !== 'idle') {
      if (this.pendingGear !== null) {
        this.state.gear = this.pendingGear;
      }
      this.cancelShift();
    }

    if (this.shiftPhase !== 'idle') {
      this.shiftTimer += dt;
      if (this.shiftPhase === 'clutch-in') {
        const progress = Math.min(1, this.shiftTimer / SHIFT_CLUTCH_IN_SEC);
        driverThrottle = controls.throttle * (1 - progress);
        assistClutchOverride = progress;
        if (this.shiftTimer >= SHIFT_CLUTCH_IN_SEC) {
          if (this.pendingGear !== null) {
            this.state.gear = this.pendingGear;
            this.pendingGear = null;
          }
          this.shiftPhase = 'engaging';
          this.shiftTimer = 0;
        }
      } else if (this.shiftPhase === 'engaging') {
        assistClutchOverride = 1;
        // On downshift, give a subtle realistic rev-match blip; on upshift, stay off gas so RPM drops
        if (this.shiftDirection === -1 && Math.abs(s.speedMs) > 2.5) {
          const blipPhase = this.shiftTimer / SHIFT_ENGAGE_SEC;
          driverThrottle = blipPhase < 0.7 ? 0.55 : 0.15;
        } else {
          driverThrottle = 0;
        }
        if (this.shiftTimer >= SHIFT_ENGAGE_SEC) {
          this.shiftPhase = 'clutch-out';
          this.shiftTimer = 0;
        }
      } else if (this.shiftPhase === 'clutch-out') {
        const progress = Math.min(1, this.shiftTimer / SHIFT_CLUTCH_OUT_SEC);
        assistClutchOverride = 1 - progress;
        driverThrottle = controls.throttle * progress;
        if (this.shiftTimer >= SHIFT_CLUTCH_OUT_SEC) {
          this.cancelShift();
        }
      }
    }
    s.isShifting = this.shiftPhase !== 'idle';
    s.effectiveThrottle = driverThrottle;

    // 3. Idle air control (keeps engine alive at idle RPM)
    const idleError = p.idleRpm - s.rpm;
    const idleAssist =
      idleError > 0 ? Math.min(0.45, (idleError / 500) * 0.35 + 0.08) : 0;
    const effectiveThrottle = s.revLimiterCut
      ? 0
      : Math.max(driverThrottle, idleAssist);

    // 4. Forced induction (NA / Turbocharger / Supercharger) & engine torque
    const rpmNorm = Math.max(0, Math.min(1, s.rpm / p.redlineRpm));
    let boostMultiplier = 1.0;

    // Real-world progressive pedal curve + throttle butterfly airflow choking at high RPM:
    // At partial throttle (e.g. 20%), the narrow butterfly opening chokes air intake as RPM rises,
    // so the engine naturally cruises/plateaus at a realistic mid RPM instead of screaming to redline.
    const progressiveThrottle = Math.pow(effectiveThrottle, 1.65);
    const chokeLimitRpmNorm = 0.16 + 0.92 * Math.pow(effectiveThrottle, 0.72);
    const butterflyFlow =
      rpmNorm <= chokeLimitRpmNorm
        ? 1.0
        : Math.max(0.05, 1 - (rpmNorm - chokeLimitRpmNorm) * 2.4);

    if (controls.inductionMode === 'turbo') {
      // Exhaust gas flow drives the snail with realistic spool-up lag
      const exhaustFlow =
        !s.revLimiterCut && driverThrottle > 0.08
          ? Math.pow(Math.max(0, (rpmNorm - 0.16) / 0.84), 0.72) *
            (0.18 + 0.82 * Math.pow(driverThrottle, 1.35))
          : 0;
      const spoolRate = exhaustFlow > s.turboSpool ? 1.85 : 2.9;
      s.turboSpool += (exhaustFlow - s.turboSpool) * Math.min(1, dt * spoolRate);

      // Trigger BOV / flutter when lifting off throttle while spool is high (including between manual shifts!)
      const throttleDropNow = Math.max(0, this.prevThrottle - driverThrottle);
      if (throttleDropNow > 0.03 && s.turboSpool > 0.22 && driverThrottle < 0.28) {
        s.bovIntensity = Math.min(1, Math.max(s.bovIntensity, s.turboSpool * 1.15));
      } else {
        s.bovIntensity = Math.max(0, s.bovIntensity - dt * 2.1);
      }

      const targetBoost =
        driverThrottle > 0.1
          ? -0.45 * (1 - driverThrottle) + s.turboSpool * 1.38
          : -0.62;
      s.boostBar += (targetBoost - s.boostBar) * Math.min(1, dt * 14);
      boostMultiplier = 1 + Math.max(0, s.boostBar) * 0.36;
    } else if (controls.inductionMode === 'supercharger') {
      // Belt-driven directly off the crankshaft: zero lag, instant boost
      // Top Fuel 14-71 Roots/Screw blower pushes ~3.5 bar (~50 PSI) of boost!
      s.turboSpool = 0;
      s.bovIntensity = 0;
      const maxScBoost = controls.isDragster ? 3.5 : 0.88;
      const targetBoost =
        driverThrottle > 0.06
          ? -0.3 * (1 - driverThrottle) + (maxScBoost * 0.28 + maxScBoost * 0.72 * rpmNorm) * Math.pow(driverThrottle, 1.2)
          : -0.48;
      s.boostBar += (targetBoost - s.boostBar) * Math.min(1, dt * 28);
      boostMultiplier = 1 + Math.max(0, s.boostBar) * (controls.isDragster ? 0.16 : 0.42);
    } else {
      // Naturally aspirated: manifold vacuum only (0 bar at WOT)
      s.turboSpool = Math.max(0, s.turboSpool - dt * 3);
      s.bovIntensity = 0;
      const targetVac = -0.62 * (1 - progressiveThrottle);
      s.boostBar += (targetVac - s.boostBar) * Math.min(1, dt * 18);
    }

    const maxTorque = evaluateTorqueCurve(p, s.rpm) * boostMultiplier;
    const combustionTorque = maxTorque * progressiveThrottle * butterflyFlow;
    const scParasitic = controls.inductionMode === 'supercharger' ? 8 : 0;
    const pumpingLoss = (1 - progressiveThrottle) * (18 + 42 * rpmNorm);
    const frictionTorque =
      ((p.engineBraking + scParasitic) * (0.28 + 0.72 * rpmNorm) + pumpingLoss) *
      (1 - progressiveThrottle * 0.65);
    const netEngineTorque = combustionTorque - frictionTorque;

    // 5. Effective gear ratio (standard stepped gear OR continuous CVT pulley) & Auto (AT) shifting
    if (this.autoShiftCooldown > 0) {
      this.autoShiftCooldown = Math.max(0, this.autoShiftCooldown - dt);
    }

    if (controls.shiftMode === 'auto' && s.gear >= 1 && this.autoShiftCooldown <= 0) {
      const maxGear = getMaxGear(this.gearCount);
      // Shift points adapt dynamically to throttle: light throttle shifts early, full throttle holds near redline
      const upshiftRpm =
        p.idleRpm + (p.redlineRpm - p.idleRpm) * (0.34 + 0.61 * Math.pow(driverThrottle, 0.75));
      const downshiftRpm =
        p.idleRpm + (p.redlineRpm - p.idleRpm) * (0.14 + 0.3 * Math.pow(driverThrottle, 1.1));

      if (s.gear < maxGear && s.rpm >= upshiftRpm && driverThrottle > 0.05) {
        s.gear += 1;
        this.autoShiftCooldown = 0.42;
      } else if (s.gear > 1 && s.rpm <= downshiftRpm) {
        s.gear -= 1;
        this.autoShiftCooldown = 0.38;
      }
    }

    const isDirectDrive = controls.isDragster || controls.shiftMode === 'direct';
    let gearRatio =
      isDirectDrive || this.preset.gearRatios.length <= 2
        ? s.gear === -1
          ? this.preset.gearRatios[0]
          : s.gear >= 1
            ? 1.0
            : 0
        : getGearRatio(p, s.gear, this.gearCount);

    if (controls.shiftMode === 'cvt' && s.gear >= 1) {
      // Continuously Variable Transmission (CVT):
      // Smoothly varies pulley ratio (3.85:1 low -> 0.48:1 tall overdrive) to pin engine at optimal RPM!
      const minCvtRatio = 0.48;
      const maxCvtRatio = 3.85;
      const targetCvtRpm =
        p.idleRpm +
        (p.redlineRpm * 0.9 - p.idleRpm) * Math.pow(Math.max(0, driverThrottle), 0.72);
      const wheelRpmNow = (Math.max(0.4, Math.abs(s.speedMs)) / (2 * Math.PI * p.wheelRadiusM)) * 60;
      const idealRatio = targetCvtRpm / Math.max(1, wheelRpmNow * p.finalDrive);
      const clampedTargetRatio = Math.max(minCvtRatio, Math.min(maxCvtRatio, idealRatio));
      // Smooth hydraulic pulley sweep
      this.cvtRatio += (clampedTargetRatio - this.cvtRatio) * Math.min(1, dt * 4.5);
      gearRatio = this.cvtRatio;
    } else if (controls.shiftMode !== 'cvt') {
      this.cvtRatio = 3.4;
    }

    s.activeGearRatio = gearRatio;

    // Effective clutch / torque converter / Direct-Drive centrifugal launch clutch
    let effectiveClutch = Math.max(controls.clutch, assistClutchOverride);
    if (s.gear === 0) {
      effectiveClutch = 1;
    } else if (isDirectDrive && s.gear >= 1) {
      // Centrifugal multi-disc drag clutch slips off the line in the powerband
      // and progressively locks 1:1 as vehicle speed builds!
      if (driverThrottle < 0.05 && Math.abs(s.speedMs) < 3) {
        effectiveClutch = 0.99;
      } else {
        const lockSpeedMs = controls.isDragster ? 115 : 85;
        const speedLock = Math.min(1, Math.abs(s.speedMs) / lockSpeedMs);
        const rpmEngage = Math.max(
          0,
          Math.min(1, (s.rpm - p.idleRpm * 1.1) / Math.max(1500, p.redlineRpm * 0.45))
        );
        const engagement = Math.min(1, 0.14 + 0.86 * Math.max(speedLock, rpmEngage * 0.78));
        effectiveClutch = Math.max(controls.clutch, 1 - engagement);
      }
    } else if (controls.shiftMode !== 'manual') {
      const wheelRpmFromSpeed = (s.speedMs / (2 * Math.PI * p.wheelRadiusM)) * 60;
      // Signed: negative when rolling opposite to selected gear (e.g. rolling backwards in 1st)
      const coupledEngineRpm = wheelRpmFromSpeed * gearRatio * p.finalDrive;
      // Smoothly slip clutch during launch from standstill, low speed, or opposite rollback
      if (coupledEngineRpm < p.idleRpm * 1.15) {
        if (driverThrottle < 0.04) {
          effectiveClutch = Math.max(effectiveClutch, 0.99);
        } else {
          // Progressive launch engagement as throttle & RPM rise
          const launchEngage = Math.min(
            1,
            driverThrottle * 1.6 * Math.max(0.25, (s.rpm - p.idleRpm * 0.8) / 1400)
          );
          effectiveClutch = Math.max(effectiveClutch, 1 - launchEngage);
        }
      }
    }
    s.effectiveClutch = effectiveClutch;

    // 6. Couple engine to wheels & integrate vehicle motion
    const totalRatio = gearRatio * p.finalDrive;
    const mass = Math.max(120, controls.carWeightKg);

    // Resistive forces on the car
    const speedSign = s.speedMs >= 0 ? 1 : -1;
    const aeroDrag = 0.5 * AIR_DENSITY * DRAG_AREA_CDA * s.speedMs * s.speedMs * speedSign;
    const rollingDrag =
      Math.abs(s.speedMs) > 0.02 ? ROLLING_RESISTANCE * mass * GRAVITY * speedSign : 0;
    const gradeForce = mass * GRAVITY * (controls.roadGradePct / 100);
    const brakeForceMag = controls.brake * mass * MAX_BRAKE_DECEL_FORCE_FACTOR;

    // Ceiling RPM: redline + slight overshoot when limiter is ON, or full maxGaugeRpm when OFF!
    const rpmCeiling = controls.rpmLimiterOn ? p.redlineRpm + 260 : p.maxGaugeRpm;

    if (s.gear === 0 || effectiveClutch >= 0.99) {
      // Free-revving engine
      const angularAccel = netEngineTorque / p.flywheelInertia; // rad/s^2
      const rpmDelta = (angularAccel * 60) / (2 * Math.PI) * dt;
      s.rpm = Math.max(p.idleRpm * 0.65, Math.min(rpmCeiling, s.rpm + rpmDelta));
      this.stepVehicleFreeRoll(dt, controls);
    } else {
      const engagement = 1 - effectiveClutch; // 0..1
      const wheelOmega = s.speedMs / p.wheelRadiusM; // rad/s
      const targetEngineOmega = wheelOmega * totalRatio; // rad/s (signed for reverse)
      const currentEngineOmega = (s.rpm * 2 * Math.PI) / 60;

      // Clutch coupling torque transfers power & pulls engine RPM toward wheel-matched RPM (signed)
      const clutchCapacity = p.peakTorqueNm * 2.2 * engagement;
      const omegaDiff = currentEngineOmega - targetEngineOmega;
      const clutchTorque = Math.max(
        -clutchCapacity,
        Math.min(clutchCapacity, omegaDiff * 42 * engagement + netEngineTorque * engagement)
      );

      // Update engine speed
      const engineOmegaAccel = (netEngineTorque - clutchTorque) / p.flywheelInertia;
      const nextEngineOmega = currentEngineOmega + engineOmegaAccel * dt;
      s.rpm = Math.max(
        p.idleRpm * 0.55,
        Math.min(rpmCeiling, (nextEngineOmega * 60) / (2 * Math.PI))
      );

      // Drive force at tire contact patch
      const driveForce =
        ((clutchTorque * totalRatio * DRIVETRAIN_EFFICIENCY) / p.wheelRadiusM);

      let totalForce = driveForce - aeroDrag - rollingDrag - gradeForce;
      if (Math.abs(s.speedMs) > 0.05) {
        totalForce -= brakeForceMag * speedSign;
      } else if (controls.brake > 0.05 && Math.abs(driveForce - gradeForce) < brakeForceMag) {
        totalForce = 0;
        s.speedMs = 0;
      }

      const accel = totalForce / mass;
      const nextSpeed = s.speedMs + accel * dt;

      // Prevent braking from reversing direction
      if (controls.brake > 0.05 && Math.sign(nextSpeed) !== Math.sign(s.speedMs) && Math.abs(s.speedMs) < 1.5) {
        s.speedMs = 0;
      } else {
        s.speedMs = nextSpeed;
      }
    }

    // Clamp tiny creeping speed when stopped with no throttle
    if (Math.abs(s.speedMs) < 0.03 && controls.throttle < 0.02 && Math.abs(controls.roadGradePct) < 0.5) {
      s.speedMs = 0;
    }

    // 7. Derived telemetry & realistic fuel consumption
    s.speedKmh = Math.abs(s.speedMs) * 3.6;
    s.distanceMeters += Math.abs(s.speedMs) * dt;
    s.torqueNm = Math.max(0, combustionTorque);
    s.horsepower = (s.torqueNm * s.rpm) / 7127; // metric HP

    if (controls.tankCapacityL > 0 && !s.revLimiterCut) {
      // Fuel burn rate (liters/sec) scaled by displacement, RPM, throttle, and fuel type:
      // Diesel is most efficient; Rotary is thirstier; Nitromethane / Top Fuel chugs fuel!
      const fuelTypeFactor = controls.isDragster
        ? 4.8
        : controls.fuelType === 'nitro'
          ? 2.85
          : controls.fuelType === 'rotary'
            ? 1.45
            : controls.fuelType === 'diesel'
              ? 0.72
              : 1.0;
      const idleBurnLps = (0.0012 + p.displacementL * 0.00055) * fuelTypeFactor;
      const loadBurnLps = (s.horsepower * 0.00024) * fuelTypeFactor;
      const totalBurn = (idleBurnLps + loadBurnLps) * dt;
      s.fuelLiters = Math.max(0, s.fuelLiters - totalBurn);
      if (s.fuelLiters <= 0) {
        s.outOfFuel = true;
      }
    }

    // Smooth engine load for audio synthesis (higher under heavy throttle & lower gears/heavy car)
    const rawLoad = s.revLimiterCut
      ? 0.05
      : Math.min(1, driverThrottle * 0.85 + (s.gear !== 0 ? (1 - effectiveClutch) * 0.15 : 0));
    s.engineLoad += (rawLoad - s.engineLoad) * Math.min(1, dt * 18);

    // Detect throttle lift-off at high RPM for exhaust overrun/burble (also fires during manual-assist shifts!)
    const throttleDrop = Math.max(0, this.prevThrottle - driverThrottle);
    if (throttleDrop > 0.02 && s.rpm > p.idleRpm + 1600) {
      s.overrun = Math.min(1, s.overrun + throttleDrop * 2.2);
    } else if (driverThrottle < 0.05 && s.rpm > p.idleRpm + 1200) {
      s.overrun = Math.max(0, s.overrun - dt * 0.55);
    } else {
      s.overrun = Math.max(0, s.overrun - dt * 3.5);
    }
    this.prevThrottle = driverThrottle;

    s.shiftLight = s.rpm >= p.redlineRpm * 0.89;

    // Advance crank angle (0..720 degrees = 2 full revolutions = 1 four-stroke cycle)
    s.crankAngleDeg = (s.crankAngleDeg + (s.rpm / 60) * 360 * dt) % 720;
    s.rpmVelocity = (s.rpm - prevRpm) / Math.max(dt, 1e-4);

    return s;
  }

  private stepVehicleFreeRoll(dt: number, controls: SimControls): void {
    const s = this.state;
    const mass = Math.max(120, controls.carWeightKg);
    const speedSign = s.speedMs >= 0 ? 1 : -1;
    const aeroDrag = 0.5 * AIR_DENSITY * DRAG_AREA_CDA * s.speedMs * s.speedMs * speedSign;
    const rollingDrag =
      Math.abs(s.speedMs) > 0.02 ? ROLLING_RESISTANCE * mass * GRAVITY * speedSign : 0;
    const gradeForce = mass * GRAVITY * (controls.roadGradePct / 100);
    const brakeForceMag = controls.brake * mass * MAX_BRAKE_DECEL_FORCE_FACTOR;

    let totalForce = -aeroDrag - rollingDrag - gradeForce;
    if (Math.abs(s.speedMs) > 0.03) {
      totalForce -= brakeForceMag * speedSign;
    } else if (controls.brake > 0.05 && Math.abs(gradeForce) < brakeForceMag) {
      s.speedMs = 0;
      s.speedKmh = 0;
      return;
    }

    const nextSpeed = s.speedMs + (totalForce / mass) * dt;
    if (Math.sign(nextSpeed) !== Math.sign(s.speedMs) && Math.abs(s.speedMs) < 1.0 && Math.abs(controls.roadGradePct) < 0.5) {
      s.speedMs = 0;
    } else {
      s.speedMs = nextSpeed;
    }
    s.speedKmh = Math.abs(s.speedMs) * 3.6;
    s.distanceMeters += Math.abs(s.speedMs) * dt;
  }
}
