export type EngineLayout = 'inline' | 'v' | 'w';
export type FuelType = 'gasoline' | 'diesel' | 'rotary';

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
  cylinders: number;
  displacementL: number;
  idleRpm: number;
  redlineRpm: number;
  maxGaugeRpm: number;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  flywheelInertia: number; // kg*m^2 equivalent scaling
  engineBraking: number;
  /** Crank angle (0..720 deg) when each cylinder ignites (4-stroke cycle) */
  firingAnglesDeg: number[];
  /** Physical crank pin phase angle (0..360 deg) for piston motion */
  crankPinAnglesDeg: number[];
  /** V-bank angle in degrees (0 for inline) */
  bankAngleDeg: number;
  /** Gear ratios: index 0 = Reverse, 1 = 1st, ... */
  gearRatios: number[];
  finalDrive: number;
  wheelRadiusM: number;
  exhaust: ExhaustProfile;
}

export const ENGINE_PRESETS: EnginePreset[] = [
  {
    id: 'i3-turbo',
    name: '1.5L Inline-3 Turbo',
    shortName: 'I3',
    tagline: 'Quirky off-beat thrum, punchy low-end boost',
    layout: 'inline',
    cylinders: 3,
    displacementL: 1.5,
    idleRpm: 850,
    redlineRpm: 6800,
    maxGaugeRpm: 8000,
    peakTorqueNm: 280,
    peakTorqueRpm: 3600,
    flywheelInertia: 0.16,
    engineBraking: 34,
    firingAnglesDeg: [0, 240, 480],
    crankPinAnglesDeg: [0, 120, 240],
    bankAngleDeg: 0,
    gearRatios: [-3.45, 3.65, 2.15, 1.48, 1.12, 0.88, 0.72],
    finalDrive: 3.9,
    wheelRadiusM: 0.315,
    exhaust: {
      resonanceHz: 118,
      bodyHz: 285,
      rasp: 0.42,
      rumble: 0.65,
      intakeGain: 0.55,
      overrunPop: 0.5,
    },
  },
  {
    id: 'i4-sport',
    name: '2.0L Inline-4 Sport',
    shortName: 'I4',
    tagline: 'Crisp high-revving screamer, eager throttle',
    layout: 'inline',
    cylinders: 4,
    displacementL: 2.0,
    idleRpm: 900,
    redlineRpm: 8400,
    maxGaugeRpm: 9000,
    peakTorqueNm: 245,
    peakTorqueRpm: 6200,
    flywheelInertia: 0.14,
    engineBraking: 38,
    firingAnglesDeg: [0, 180, 540, 360],
    crankPinAnglesDeg: [0, 180, 180, 0],
    bankAngleDeg: 0,
    gearRatios: [-3.28, 3.55, 2.28, 1.62, 1.24, 0.98, 0.79],
    finalDrive: 4.3,
    wheelRadiusM: 0.31,
    exhaust: {
      resonanceHz: 145,
      bodyHz: 370,
      rasp: 0.65,
      rumble: 0.42,
      intakeGain: 0.72,
      overrunPop: 0.55,
    },
  },
  {
    id: 'i5-turbo',
    name: '2.5L Inline-5 Turbo',
    shortName: 'I5',
    tagline: 'Iconic rally warble, half-V10 harmony',
    layout: 'inline',
    cylinders: 5,
    displacementL: 2.5,
    idleRpm: 820,
    redlineRpm: 7400,
    maxGaugeRpm: 8000,
    peakTorqueNm: 480,
    peakTorqueRpm: 4200,
    flywheelInertia: 0.19,
    engineBraking: 44,
    firingAnglesDeg: [0, 144, 576, 288, 432],
    crankPinAnglesDeg: [0, 72, 216, 288, 144],
    bankAngleDeg: 0,
    gearRatios: [-3.4, 3.5, 2.2, 1.52, 1.15, 0.9, 0.72],
    finalDrive: 3.85,
    wheelRadiusM: 0.32,
    exhaust: {
      resonanceHz: 132,
      bodyHz: 335,
      rasp: 0.58,
      rumble: 0.68,
      intakeGain: 0.65,
      overrunPop: 0.72,
    },
  },
  {
    id: 'v6-dohc',
    name: '3.5L V6 DOHC',
    shortName: 'V6',
    tagline: 'Balanced midrange punch, smooth trumpet note',
    layout: 'v',
    cylinders: 6,
    displacementL: 3.5,
    idleRpm: 780,
    redlineRpm: 7600,
    maxGaugeRpm: 9000,
    peakTorqueNm: 410,
    peakTorqueRpm: 4900,
    flywheelInertia: 0.21,
    engineBraking: 48,
    firingAnglesDeg: [0, 120, 240, 360, 480, 600],
    crankPinAnglesDeg: [0, 60, 120, 180, 240, 300],
    bankAngleDeg: 60,
    gearRatios: [-3.35, 3.45, 2.15, 1.48, 1.12, 0.89, 0.71],
    finalDrive: 3.7,
    wheelRadiusM: 0.325,
    exhaust: {
      resonanceHz: 140,
      bodyHz: 360,
      rasp: 0.52,
      rumble: 0.58,
      intakeGain: 0.6,
      overrunPop: 0.45,
    },
  },
  {
    id: 'v8-crossplane',
    name: '5.0L V8 Crossplane',
    shortName: 'V8 CP',
    tagline: 'Classic uneven muscle-car rumble & thunder',
    layout: 'v',
    cylinders: 8,
    displacementL: 5.0,
    idleRpm: 680,
    redlineRpm: 6800,
    maxGaugeRpm: 8000,
    peakTorqueNm: 610,
    peakTorqueRpm: 4200,
    flywheelInertia: 0.28,
    engineBraking: 62,
    // Uneven bank firing rhythm gives the classic crossplane lope/burble
    firingAnglesDeg: [0, 90, 270, 180, 360, 450, 630, 540],
    crankPinAnglesDeg: [0, 90, 270, 180, 0, 90, 270, 180],
    bankAngleDeg: 90,
    gearRatios: [-3.2, 3.25, 2.05, 1.42, 1.08, 0.84, 0.65],
    finalDrive: 3.55,
    wheelRadiusM: 0.335,
    exhaust: {
      resonanceHz: 92,
      bodyHz: 220,
      rasp: 0.48,
      rumble: 0.92,
      intakeGain: 0.55,
      overrunPop: 0.8,
    },
  },
  {
    id: 'v8-flatplane',
    name: '4.5L V8 Flatplane',
    shortName: 'V8 FP',
    tagline: 'Razor-sharp exotic shriek up to 9,000 RPM',
    layout: 'v',
    cylinders: 8,
    displacementL: 4.5,
    idleRpm: 950,
    redlineRpm: 9000,
    maxGaugeRpm: 10000,
    peakTorqueNm: 540,
    peakTorqueRpm: 6500,
    flywheelInertia: 0.16,
    engineBraking: 54,
    firingAnglesDeg: [0, 90, 180, 270, 360, 450, 540, 630],
    crankPinAnglesDeg: [0, 180, 180, 0, 0, 180, 180, 0],
    bankAngleDeg: 90,
    gearRatios: [-3.15, 3.18, 2.18, 1.6, 1.24, 0.98, 0.78],
    finalDrive: 4.1,
    wheelRadiusM: 0.33,
    exhaust: {
      resonanceHz: 170,
      bodyHz: 460,
      rasp: 0.82,
      rumble: 0.48,
      intakeGain: 0.75,
      overrunPop: 0.75,
    },
  },
  {
    id: 'v10-exotic',
    name: '5.2L V10 Naturally Aspirated',
    shortName: 'V10',
    tagline: 'F1-inspired wail with blistering rev speed',
    layout: 'v',
    cylinders: 10,
    displacementL: 5.2,
    idleRpm: 920,
    redlineRpm: 9000,
    maxGaugeRpm: 10000,
    peakTorqueNm: 580,
    peakTorqueRpm: 6600,
    flywheelInertia: 0.17,
    engineBraking: 58,
    firingAnglesDeg: [0, 72, 144, 216, 288, 360, 432, 504, 576, 648],
    crankPinAnglesDeg: [0, 72, 144, 216, 288, 0, 72, 144, 216, 288],
    bankAngleDeg: 90,
    gearRatios: [-3.1, 3.12, 2.12, 1.56, 1.2, 0.95, 0.76],
    finalDrive: 4.05,
    wheelRadiusM: 0.335,
    exhaust: {
      resonanceHz: 188,
      bodyHz: 510,
      rasp: 0.88,
      rumble: 0.46,
      intakeGain: 0.8,
      overrunPop: 0.7,
    },
  },
  {
    id: 'v12-hyper',
    name: '6.5L V12 Hypercar',
    shortName: 'V12',
    tagline: 'Silky 12-cylinder symphony, effortless thrust',
    layout: 'v',
    cylinders: 12,
    displacementL: 6.5,
    idleRpm: 880,
    redlineRpm: 9200,
    maxGaugeRpm: 10000,
    peakTorqueNm: 720,
    peakTorqueRpm: 6800,
    flywheelInertia: 0.2,
    engineBraking: 64,
    firingAnglesDeg: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660],
    crankPinAnglesDeg: [0, 120, 240, 240, 120, 0, 0, 120, 240, 240, 120, 0],
    bankAngleDeg: 65,
    gearRatios: [-3.05, 3.0, 2.08, 1.52, 1.18, 0.94, 0.75],
    finalDrive: 3.95,
    wheelRadiusM: 0.34,
    exhaust: {
      resonanceHz: 205,
      bodyHz: 560,
      rasp: 0.85,
      rumble: 0.5,
      intakeGain: 0.82,
      overrunPop: 0.68,
    },
  },
  {
    id: 'w16-hyper',
    name: '8.0L W16 Hypercar',
    shortName: 'W16',
    tagline: 'Sixteen-cylinder seismic roar, relentless hypercar thrust',
    layout: 'w',
    cylinders: 16,
    displacementL: 8.0,
    idleRpm: 750,
    redlineRpm: 7200,
    maxGaugeRpm: 8000,
    peakTorqueNm: 1250,
    peakTorqueRpm: 4600,
    flywheelInertia: 0.27,
    engineBraking: 76,
    firingAnglesDeg: [0, 45, 90, 135, 180, 225, 270, 315, 360, 405, 450, 495, 540, 585, 630, 675],
    crankPinAnglesDeg: [0, 90, 180, 270, 0, 90, 180, 270, 0, 90, 180, 270, 0, 90, 180, 270],
    bankAngleDeg: 90,
    gearRatios: [-3.0, 2.92, 1.98, 1.44, 1.1, 0.86, 0.68],
    finalDrive: 3.42,
    wheelRadiusM: 0.355,
    exhaust: {
      resonanceHz: 112,
      bodyHz: 310,
      rasp: 0.62,
      rumble: 0.96,
      intakeGain: 0.9,
      overrunPop: 0.72,
    },
  },
];

export interface LoadPreset {
  id: string;
  label: string;
  weightKg: number;
}

export const LOAD_PRESETS: LoadPreset[] = [
  { id: 'lightweight', label: 'Track Toy (750 kg)', weightKg: 750 },
  { id: 'sports', label: 'Sports Car (1,350 kg)', weightKg: 1350 },
  { id: 'sedan', label: 'Sedan (1,750 kg)', weightKg: 1750 },
  { id: 'suv', label: 'Heavy SUV (2,500 kg)', weightKg: 2500 },
  { id: 'truck', label: 'Loaded Truck (4,200 kg)', weightKg: 4200 },
];

/**
 * Adapts any base engine preset to Diesel or Rotary (Wankel) characteristics.
 */
export function getEffectivePreset(base: EnginePreset, fuelType: FuelType): EnginePreset {
  if (fuelType === 'gasoline') return base;

  if (fuelType === 'rotary') {
    // Map cylinder presets cleanly to iconic 2-Rotor (13B), 3-Rotor (20B), and 4-Rotor (26B) Wankels
    const rotors = base.cylinders <= 4 ? 2 : base.cylinders <= 6 ? 3 : 4;
    const code = rotors === 2 ? '13B 1.3L 2-Rotor' : rotors === 3 ? '20B 2.0L 3-Rotor' : '26B 2.6L 4-Rotor';
    const displacementL = rotors === 2 ? 1.3 : rotors === 3 ? 2.0 : 2.6;
    const redlineRpm = rotors === 4 ? 10000 : 9500;
    const peakTorqueNm = rotors === 2 ? 255 : rotors === 3 ? 410 : 610;
    // In a 4-stroke-equivalent 720-deg cycle, each rotor fires twice (once per 360 deg eccentric shaft rev)
    const firingAnglesDeg: number[] = [];
    const crankPinAnglesDeg: number[] = [];
    for (let r = 0; r < rotors; r++) {
      const phase = (r * 360) / rotors;
      firingAnglesDeg.push(phase, (phase + 360) % 720);
      crankPinAnglesDeg.push(phase);
    }

    return {
      ...base,
      name: `${code} Bridgeport Rotary`,
      tagline: 'Bridgeport brap-brap idle & screaming Wankel top-end',
      layout: 'inline',
      cylinders: rotors,
      displacementL,
      idleRpm: 1100,
      redlineRpm,
      maxGaugeRpm: 11000,
      peakTorqueNm,
      peakTorqueRpm: Math.round(redlineRpm * 0.74),
      flywheelInertia: 0.11 + rotors * 0.015,
      engineBraking: 28 + rotors * 4,
      firingAnglesDeg,
      crankPinAnglesDeg,
      bankAngleDeg: 0,
      finalDrive: 4.3,
      exhaust: {
        resonanceHz: rotors === 2 ? 165 : rotors === 3 ? 195 : 225,
        bodyHz: rotors === 2 ? 540 : rotors === 3 ? 640 : 760,
        rasp: 0.96,
        rumble: 0.52,
        intakeGain: 0.78,
        overrunPop: 0.95, // Rotaries love loud afterfire pops on lift-off!
      },
    };
  }

  const dieselRedline = Math.min(5000, Math.max(4500, Math.round(base.redlineRpm * 0.56 / 100) * 100));
  return {
    ...base,
    name: `${base.name.replace(/ Naturally Aspirated| Sport| DOHC| Hypercar/g, '')} Diesel`,
    idleRpm: Math.max(600, Math.round(base.idleRpm * 0.8)),
    redlineRpm: dieselRedline,
    maxGaugeRpm: 6000,
    peakTorqueNm: Math.round(base.peakTorqueNm * 1.45),
    peakTorqueRpm: Math.round(dieselRedline * 0.44),
    flywheelInertia: base.flywheelInertia * 1.55,
    engineBraking: base.engineBraking * 1.35,
    finalDrive: Math.round(base.finalDrive * 0.72 * 100) / 100,
    exhaust: {
      resonanceHz: Math.round(base.exhaust.resonanceHz * 0.68),
      bodyHz: Math.round(base.exhaust.bodyHz * 0.64),
      rasp: base.exhaust.rasp * 0.45,
      rumble: Math.min(1, base.exhaust.rumble + 0.25),
      intakeGain: base.exhaust.intakeGain * 0.75,
      overrunPop: 0, // Diesels cut fuel cleanly with no exhaust pops
    },
  };
}
