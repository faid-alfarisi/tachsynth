export type EngineLayout = 'inline' | 'v' | 'w' | 'boxer';
export type FuelType = 'gasoline' | 'diesel' | 'nitro' | 'rotary';
export type StrokeCycle = 2 | 4;
export type BoreStrokeStyle = 'oversquare' | 'square' | 'undersquare';

export const CYLINDER_COUNTS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16] as const;
export type CylinderCount = (typeof CYLINDER_COUNTS)[number];

export const ROTOR_COUNTS = [1, 2, 3, 4] as const;

export const DISPLACEMENT_STEPS_CC = [
  100, 150, 250, 500, 650, 1000, 1200, 1500, 2000, 2500, 3000, 3500, 4000, 5000, 6500, 8000, 10000,
] as const;

export interface EngineBuilderConfig {
  cylinders: number; // 1..16 (or 1..4 rotors when rotary)
  layout: EngineLayout;
  strokeCycle: StrokeCycle;
  displacementCc: number;
  fuelType: FuelType;
  boreStroke: BoreStrokeStyle;
}

export interface ExhaustProfile {
  /** Base resonant frequency of exhaust manifold/muffler (Hz) */
  resonanceHz: number;
  /** Secondary formant frequency for exhaust body (Hz) */
  bodyHz: number;
  /** Harmonic brightness / rasp (0..1) */
  rasp: number;
  /** Low-end rumble weight (0..1) */
  rumble: number;
  /** Intake induction growl gain (0..1) */
  intakeGain: number;
  /** Exhaust overrun/pop intensity on lift-off (0..1) */
  overrunPop: number;
}

export interface EnginePreset {
  id: string;
  name: string;
  shortName: string;
  tagline: string;
  layout: EngineLayout;
  strokeCycle: StrokeCycle;
  boreStroke: BoreStrokeStyle;
  boreMm: number;
  strokeMm: number;
  cylinders: number;
  displacementCc: number;
  displacementL: number;
  idleRpm: number;
  redlineRpm: number;
  maxGaugeRpm: number;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  flywheelInertia: number;
  engineBraking: number;
  /** Crank angle (0..720 for 4T, 0..360 for 2T) when each cylinder ignites */
  firingAnglesDeg: number[];
  /** Physical crank pin phase angle (0..360 deg) for piston motion */
  crankPinAnglesDeg: number[];
  bankAngleDeg: number;
  /** Gear ratios: index 0 = Reverse, 1..6 = Forward */
  gearRatios: number[];
  finalDrive: number;
  wheelRadiusM: number;
  exhaust: ExhaustProfile;
}

export function formatDisplacement(cc: number): string {
  if (cc < 1000) return `${cc}cc`;
  const liters = cc / 1000;
  return `${Number.isInteger(liters) ? liters.toFixed(1) : liters.toFixed(1)}L`;
}

export function getValidLayoutsForCylinders(cylinders: number): EngineLayout[] {
  if (cylinders === 1) return ['inline'];
  if (cylinders === 2) return ['inline', 'v', 'boxer'];
  if (cylinders === 3 || cylinders === 5) return ['inline'];
  if (cylinders === 4 || cylinders === 6) return ['inline', 'v', 'boxer'];
  if (cylinders === 8) return ['v', 'w', 'boxer', 'inline'];
  if (cylinders === 10) return ['v'];
  if (cylinders === 12) return ['v', 'w', 'boxer'];
  if (cylinders === 16) return ['w', 'v'];
  return ['inline'];
}

export function normalizeLayoutForCylinders(
  cylinders: number,
  preferred: EngineLayout
): EngineLayout {
  const valid = getValidLayoutsForCylinders(cylinders);
  if (valid.includes(preferred)) return preferred;
  return valid[0];
}

export function getDefaultCcForCylinders(cylinders: number, fuelType: FuelType): number {
  if (fuelType === 'rotary') {
    if (cylinders <= 1) return 650;
    if (cylinders === 2) return 1200; // ~13B 1.3L class
    if (cylinders === 3) return 2000; // 20B 2.0L
    return 2500; // 26B 2.6L class
  }
  const map: Record<number, number> = {
    1: 250,
    2: 650,
    3: 1200,
    4: 2000,
    5: 2500,
    6: 3500,
    8: 5000,
    10: 5000,
    12: 6500,
    16: 8000,
  };
  return map[cylinders] ?? 2000;
}

function layoutShortLabel(cylinders: number, layout: EngineLayout): string {
  if (cylinders === 1) return '1-Cyl';
  if (layout === 'inline') return `I${cylinders}`;
  if (layout === 'v') return `V${cylinders}`;
  if (layout === 'w') return `W${cylinders}`;
  return `F${cylinders}`; // Boxer / Flat
}

function layoutFullName(cylinders: number, layout: EngineLayout): string {
  if (cylinders === 1) return 'Single-Cylinder';
  if (layout === 'inline') return `Inline-${cylinders}`;
  if (layout === 'v') return `V${cylinders}`;
  if (layout === 'w') return `W${cylinders}`;
  return `Boxer-${cylinders}`;
}

function generateFiringAngles(
  cylinders: number,
  layout: EngineLayout,
  strokeCycle: StrokeCycle
): { firing: number[]; pins: number[]; unevenBank: boolean } {
  const cycleSpan = strokeCycle === 2 ? 360 : 720;
  const step = cycleSpan / cylinders;

  // Classic uneven V-Twin (e.g. 45-deg Harley / 90-deg Ducati lope)
  if (cylinders === 2 && layout === 'v') {
    const firing = strokeCycle === 2 ? [0, 150] : [0, 270];
    return { firing, pins: [0, 90], unevenBank: true };
  }

  // Classic V8 Crossplane uneven firing rhythm
  if (cylinders === 8 && layout === 'v' && strokeCycle === 4) {
    return {
      firing: [0, 90, 270, 180, 360, 450, 630, 540],
      pins: [0, 90, 270, 180, 0, 90, 270, 180],
      unevenBank: true,
    };
  }

  // Boxer-4 Subaru-style unequal-length header pulse asymmetry
  if (cylinders === 4 && layout === 'boxer' && strokeCycle === 4) {
    return {
      firing: [0, 170, 360, 550],
      pins: [0, 180, 180, 0],
      unevenBank: true,
    };
  }

  // Standard firing distribution
  const firing: number[] = [];
  const pins: number[] = [];
  for (let i = 0; i < cylinders; i++) {
    firing.push(Math.round(i * step * 10) / 10);
    pins.push(Math.round(((i * 360) / cylinders) % 360));
  }
  return {
    firing,
    pins,
    unevenBank: layout === 'v' || layout === 'boxer',
  };
}

/**
 * Builds a complete, physically grounded EnginePreset from modular user selections:
 * Cylinder count, Layout (Inline/V/W/Boxer), Stroke Cycle (2T/4T), Displacement (cc), and Fuel Type.
 */
export function buildEngineSpec(config: EngineBuilderConfig): EnginePreset {
  const { fuelType } = config;
  const displacementCc = Math.max(100, config.displacementCc);
  const displacementL = displacementCc / 1000;

  // Rotary (Wankel) path — always 2-stroke firing frequency (1 fire per 360 deg per rotor)
  if (fuelType === 'rotary') {
    const rotors = Math.max(1, Math.min(4, Math.round(config.cylinders)));
    const ccPerRotor = displacementCc / rotors;
    const redlineRaw = Math.round((10800 - Math.max(0, ccPerRotor - 500) * 2.2) / 100) * 100;
    const redlineRpm = Math.max(7800, Math.min(11500, redlineRaw));
    const maxGaugeRpm = Math.ceil((redlineRpm + 800) / 1000) * 1000;

    // Peak torque scales with displacement (rotaries are lower torque per L, huge RPM)
    const peakTorqueNm = Math.round(displacementL * 185);
    const firingAnglesDeg: number[] = [];
    const crankPinAnglesDeg: number[] = [];
    for (let r = 0; r < rotors; r++) {
      const phase = (r * 360) / rotors;
      firingAnglesDeg.push(phase);
      crankPinAnglesDeg.push(phase);
    }

    const code =
      rotors === 1
        ? '1-Rotor'
        : rotors === 2
          ? '13B 2-Rotor'
          : rotors === 3
            ? '20B 3-Rotor'
            : '26B 4-Rotor';

    return {
      id: `rotary-${rotors}-${displacementCc}`,
      name: `${formatDisplacement(displacementCc)} ${code} Rotary`,
      shortName: `${rotors}R`,
      tagline: 'Bridgeport brap-brap idle & screaming Wankel top-end',
      layout: 'inline',
      strokeCycle: 2,
      boreStroke: 'square',
      boreMm: 0,
      strokeMm: 0,
      cylinders: rotors,
      displacementCc,
      displacementL,
      idleRpm: 1100,
      redlineRpm,
      maxGaugeRpm,
      peakTorqueNm: Math.max(75, peakTorqueNm),
      peakTorqueRpm: Math.round(redlineRpm * 0.75),
      flywheelInertia: 0.08 + displacementL * 0.032,
      engineBraking: 22 + displacementL * 10,
      firingAnglesDeg,
      crankPinAnglesDeg,
      bankAngleDeg: 0,
      gearRatios: [-3.3, 3.45, 2.22, 1.56, 1.18, 0.94, 0.76],
      finalDrive: 4.3,
      wheelRadiusM: 0.32,
      exhaust: {
        resonanceHz: Math.max(125, Math.min(260, Math.round(230 - ccPerRotor * 0.08 + rotors * 14))),
        bodyHz: Math.max(380, Math.min(820, Math.round(520 + rotors * 65 - ccPerRotor * 0.12))),
        rasp: 0.96,
        rumble: 0.5,
        intakeGain: 0.78,
        overrunPop: 0.95,
      },
    };
  }

  // Piston Engine path (Gasoline, Diesel, or Nitromethane; 2-Stroke or 4-Stroke)
  const cylinders = Math.max(1, Math.min(16, Math.round(config.cylinders)));
  const layout = normalizeLayoutForCylinders(cylinders, config.layout);
  const strokeCycle: StrokeCycle = config.strokeCycle;
  const boreStroke: BoreStrokeStyle = config.boreStroke;
  const isTwoStroke = strokeCycle === 2;
  const isDiesel = fuelType === 'diesel';
  const isNitro = fuelType === 'nitro';

  // Displacement per cylinder governs piston mass, stroke length, redline & acoustic pitch!
  const ccPerCyl = displacementCc / cylinders;

  // Real bore x stroke dimensions from cylinder volume V = pi * (B/2)^2 * S
  // Oversquare (B/S = 1.28) = wide bore, short stroke (high rev)
  // Square (B/S = 1.00) = balanced
  // Undersquare (B/S = 0.78) = narrow bore, long stroke (low-end torque & deep rumble)
  const bsRatio = boreStroke === 'oversquare' ? 1.28 : boreStroke === 'undersquare' ? 0.78 : 1.0;
  const volMm3 = ccPerCyl * 1000;
  const strokeMm = Math.round(Math.cbrt((4 * volMm3) / (Math.PI * bsRatio * bsRatio)) * 10) / 10;
  const boreMm = Math.round(strokeMm * bsRatio * 10) / 10;

  // Redline formula: shorter stroke = lower piston speed = much higher redline!
  let baseRedline =
    5400 + 6200 * Math.exp(-ccPerCyl / 420) + (cylinders >= 10 ? 700 : 0);
  if (boreStroke === 'oversquare') baseRedline *= 1.16;
  else if (boreStroke === 'undersquare') baseRedline *= 0.85;
  if (isTwoStroke) baseRedline += 1100;
  if (isNitro) baseRedline *= 1.05;
  if (isDiesel) baseRedline = Math.min(5400, Math.max(3600, baseRedline * 0.54));

  const redlineRpm = Math.max(3600, Math.min(15000, Math.round(baseRedline / 100) * 100));
  const maxGaugeRpm = Math.ceil((redlineRpm + 700) / 1000) * 1000;

  let idleRpm = 720 + Math.round(520 * Math.exp(-ccPerCyl / 300));
  if (boreStroke === 'oversquare') idleRpm += 120;
  else if (boreStroke === 'undersquare') idleRpm = Math.max(550, idleRpm - 90);
  if (isTwoStroke) idleRpm += 260;
  if (isNitro) idleRpm = Math.round(idleRpm * 1.45);
  if (isDiesel) idleRpm = Math.max(550, Math.round(idleRpm * 0.78));

  // Specific torque (Nm per liter): Gasoline ~118, 2T ~142, Diesel ~175, Nitromethane ~280 Nm/L!
  const nmPerLiter = isDiesel ? 175 : isNitro ? (isTwoStroke ? 310 : 280) : isTwoStroke ? 142 : 118;
  const strokeTorqueFactor =
    boreStroke === 'undersquare' ? 1.14 : boreStroke === 'oversquare' ? 0.93 : 1.0;
  const peakTorqueNm = Math.max(12, Math.round(displacementL * nmPerLiter * strokeTorqueFactor));

  const baseTorqueRpmFrac = isDiesel ? 0.43 : isTwoStroke ? 0.78 : 0.66;
  const torqueRpmShift =
    boreStroke === 'oversquare' ? 0.08 : boreStroke === 'undersquare' ? -0.1 : 0;
  const peakTorqueRpm = Math.round(
    redlineRpm * Math.max(0.32, Math.min(0.86, baseTorqueRpmFrac + torqueRpmShift))
  );

  // Rotating inertia scales with displacement & stroke leverage
  let flywheelInertia = 0.045 + Math.pow(displacementL, 0.85) * 0.055;
  if (boreStroke === 'oversquare') flywheelInertia *= 0.84;
  else if (boreStroke === 'undersquare') flywheelInertia *= 1.22;
  if (isTwoStroke) flywheelInertia *= 0.68;
  if (isDiesel) flywheelInertia *= 1.5;

  let engineBraking = 8 + displacementL * 11;
  if (boreStroke === 'undersquare') engineBraking *= 1.15;
  if (isTwoStroke) engineBraking *= 0.45; // 2-strokes have very light engine braking!
  if (isDiesel) engineBraking *= 1.4;

  // Final drive adapts so small high-rev bikes/cars and big low-rev diesels both pull cleanly
  let finalDrive = displacementL < 0.6 ? 4.85 : displacementL < 1.8 ? 4.25 : displacementL < 4.5 ? 3.85 : 3.45;
  if (isDiesel) finalDrive = Math.round(finalDrive * 0.74 * 100) / 100;

  // Exhaust acoustics derived from cylinder size, cylinder count, layout, bore/stroke, and 2T/4T cycle
  let resonanceHz = Math.round(90 + 165 * Math.exp(-ccPerCyl / 380) + Math.min(45, cylinders * 3.5));
  let bodyHz = Math.round(210 + 420 * Math.exp(-ccPerCyl / 340) + Math.min(120, cylinders * 10));
  let rasp = Math.min(0.95, 0.36 + 0.45 * Math.exp(-ccPerCyl / 420) + (cylinders >= 8 ? 0.14 : 0));
  let rumble = Math.min(0.98, 0.34 + 0.52 * (1 - Math.exp(-ccPerCyl / 450)));

  if (boreStroke === 'oversquare') {
    resonanceHz = Math.round(resonanceHz * 1.14);
    bodyHz = Math.round(bodyHz * 1.18);
    rasp = Math.min(1, rasp + 0.12);
    rumble *= 0.88;
  } else if (boreStroke === 'undersquare') {
    resonanceHz = Math.round(resonanceHz * 0.84);
    bodyHz = Math.round(bodyHz * 0.82);
    rumble = Math.min(1, rumble + 0.18);
    rasp *= 0.86;
  }

  if (layout === 'v') {
    resonanceHz = Math.round(resonanceHz * 0.88);
    rumble = Math.min(1, rumble + 0.2);
  } else if (layout === 'boxer') {
    resonanceHz = Math.round(resonanceHz * 0.82);
    rumble = Math.min(1, rumble + 0.24);
    rasp = Math.min(1, rasp + 0.1);
  } else if (layout === 'w') {
    resonanceHz = Math.round(resonanceHz * 0.85);
    rumble = Math.min(1, rumble + 0.26);
  }

  if (isTwoStroke) {
    resonanceHz = Math.round(resonanceHz * 1.28);
    bodyHz = Math.round(bodyHz * 1.42);
    rasp = Math.min(1, rasp + 0.25);
    rumble *= 0.65;
  }

  if (isDiesel) {
    resonanceHz = Math.round(resonanceHz * 0.68);
    bodyHz = Math.round(bodyHz * 0.64);
    rasp *= 0.45;
    rumble = Math.min(1, rumble + 0.25);
  } else if (isNitro) {
    resonanceHz = Math.round(resonanceHz * 0.78);
    bodyHz = Math.round(bodyHz * 0.88);
    rasp = Math.min(1, rasp + 0.18);
    rumble = Math.min(1, rumble + 0.32);
  }

  const { firing, pins } = generateFiringAngles(cylinders, layout, strokeCycle);
  const shortName = layoutShortLabel(cylinders, layout);
  const strokeTag = isTwoStroke ? '2-Stroke' : '4-Stroke';
  const fuelTag = isDiesel ? 'Diesel' : isNitro ? 'Nitromethane' : 'Gasoline';

  const tagline = isNitro
    ? `Nitromethane ${strokeTag} · choppy nitro cackle & ${peakTorqueNm.toLocaleString()} Nm`
    : isTwoStroke
      ? `${strokeTag} expansion-chamber zing · ${Math.round(ccPerCyl)}cc/cyl · ${redlineRpm.toLocaleString()} RPM`
      : isDiesel
        ? `High-torque ${strokeTag} Diesel · ${Math.round(ccPerCyl)}cc/cyl · ${peakTorqueNm} Nm`
        : `${layoutFullName(cylinders, layout)} ${strokeTag} · ${Math.round(ccPerCyl)}cc/cyl · ${redlineRpm.toLocaleString()} RPM`;

  return {
    id: `${layout}-${cylinders}-${strokeCycle}t-${boreStroke}-${displacementCc}-${fuelType}`,
    name: `${formatDisplacement(displacementCc)} ${layoutFullName(cylinders, layout)} ${strokeTag} ${fuelTag}`,
    shortName,
    tagline,
    layout,
    strokeCycle,
    boreStroke,
    boreMm,
    strokeMm,
    cylinders,
    displacementCc,
    displacementL,
    idleRpm,
    redlineRpm,
    maxGaugeRpm,
    peakTorqueNm,
    peakTorqueRpm,
    flywheelInertia,
    engineBraking,
    firingAnglesDeg: firing,
    crankPinAnglesDeg: pins,
    bankAngleDeg: layout === 'v' ? 90 : layout === 'boxer' ? 180 : layout === 'w' ? 90 : 0,
    gearRatios: [-3.3, 3.4, 2.15, 1.5, 1.14, 0.89, 0.71],
    finalDrive,
    wheelRadiusM: displacementL < 0.8 ? 0.295 : 0.325,
    exhaust: {
      resonanceHz,
      bodyHz,
      rasp,
      rumble,
      intakeGain: isNitro ? 0.92 : isTwoStroke ? 0.82 : isDiesel ? 0.55 : 0.68,
      overrunPop: isDiesel ? 0 : isNitro ? 0.92 : isTwoStroke ? 0.45 : 0.68,
    },
  };
}

export interface LoadPreset {
  id: string;
  label: string;
  weightKg: number;
}

export const LOAD_PRESETS: LoadPreset[] = [
  { id: 'bike', label: 'Motorbike (190 kg)', weightKg: 190 },
  { id: 'lightweight', label: 'Track Toy (750 kg)', weightKg: 750 },
  { id: 'sports', label: 'Sports Car (1,350 kg)', weightKg: 1350 },
  { id: 'suv', label: 'Heavy SUV (2,500 kg)', weightKg: 2500 },
  { id: 'truck', label: 'Loaded Truck (4,200 kg)', weightKg: 4200 },
];

/**
 * Authentic NHRA Top Fuel Dragster spec:
 * 8.2L (500 cu in) Supercharged Nitromethane V8, ~11,000 HP,
 * Direct-Drive 1-speed (no multi-gear transmission), 36" rear slicks.
 */
export const TOP_FUEL_DRAGSTER_PRESET: EnginePreset = {
  id: 'top-fuel-dragster',
  name: '8.2L Top Fuel Nitromethane V8',
  shortName: 'TF V8',
  tagline: '11,000 HP blown nitromethane V8 · Direct-drive centrifugal clutch · 0–530 km/h in <4s',
  layout: 'v',
  strokeCycle: 4,
  boreStroke: 'oversquare',
  boreMm: 106.4,
  strokeMm: 114.3,
  cylinders: 8,
  displacementCc: 8200,
  displacementL: 8.2,
  idleRpm: 2300,
  redlineRpm: 8600,
  maxGaugeRpm: 10000,
  peakTorqueNm: 7600, // With supercharger boost multiplier -> ~11,000+ HP at 8,000 RPM!
  peakTorqueRpm: 6800,
  flywheelInertia: 0.45,
  engineBraking: 110,
  firingAnglesDeg: [0, 90, 270, 180, 360, 450, 630, 540],
  crankPinAnglesDeg: [0, 90, 270, 180, 0, 90, 270, 180],
  bankAngleDeg: 90,
  gearRatios: [-2.8, 1.0], // Reverse + Direct Drive 1:1 (no transmission!)
  finalDrive: 3.2,
  wheelRadiusM: 0.457, // Massive 36-inch Top Fuel rear slicks!
  exhaust: {
    resonanceHz: 74,
    bodyHz: 195,
    rasp: 0.78,
    rumble: 1.0,
    intakeGain: 0.95,
    overrunPop: 0.85,
  },
};
