import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CYLINDER_COUNTS,
  DISPLACEMENT_STEPS_CC,
  LOAD_PRESETS,
  ROTOR_COUNTS,
  TOP_FUEL_DRAGSTER_PRESET,
  buildEngineSpec,
  formatDisplacement,
  getDefaultCcForCylinders,
  getValidLayoutsForCylinders,
  normalizeLayoutForCylinders,
  type BoreStrokeStyle,
  type EngineLayout,
  type EnginePreset,
  type FuelType,
  type StrokeCycle,
} from './sim/enginePresets';
import {
  DrivetrainSimulator,
  formatGearLabel,
  getGearRatio,
  type ForcedInductionMode,
  type GearCount,
  type ShiftMode,
  type SimControls,
  type SimState,
} from './sim/drivetrainPhysics';
import { EngineAudioEngine, type ExhaustPopMode } from './audio/engineAudio';
import { AnalogGauge } from './components/AnalogGauge';
import { CylinderVisualizer } from './components/CylinderVisualizer';

interface RunSplit {
  targetSpeed: number;
  unit: 'kmh' | 'mph';
  timeSec: number;
}

type RunRecordStatus = 'idle' | 'armed' | 'recording' | 'finished';

interface HudSnapshot {
  gear: number;
  activeGearRatio: number;
  horsepower: number;
  torqueNm: number;
  engineLoad: number;
  boostBar: number;
  fuelLiters: number;
  outOfFuel: boolean;
  rpm: number;
  speedKmh: number;
  shiftLight: boolean;
  revLimiterCut: boolean;
  throttle: number;
  brake: number;
  clutch: number;
}

const DEFAULT_PRESET = buildEngineSpec({
  cylinders: 8,
  layout: 'v',
  strokeCycle: 4,
  displacementCc: 5000,
  fuelType: 'gasoline',
  boreStroke: 'square',
});

export function App() {
  const [cylinders, setCylinders] = useState<number>(8);
  const [layout, setLayout] = useState<EngineLayout>('v');
  const [strokeCycle, setStrokeCycle] = useState<StrokeCycle>(4);
  const [boreStroke, setBoreStroke] = useState<BoreStrokeStyle>('square');
  const [displacementCc, setDisplacementCc] = useState<number>(5000);
  const [fuelType, setFuelType] = useState<FuelType>('gasoline');
  const [dragsterMode, setDragsterMode] = useState<boolean>(false);

  const preset = useMemo(() => {
    if (dragsterMode) return TOP_FUEL_DRAGSTER_PRESET;
    return buildEngineSpec({
      cylinders,
      layout,
      strokeCycle: fuelType === 'rotary' ? 2 : strokeCycle,
      displacementCc,
      fuelType,
      boreStroke,
    });
  }, [boreStroke, cylinders, displacementCc, dragsterMode, fuelType, layout, strokeCycle]);

  const validLayouts = useMemo(() => getValidLayoutsForCylinders(cylinders), [cylinders]);
  const displacementIdx = useMemo(() => {
    const idx = DISPLACEMENT_STEPS_CC.indexOf(
      displacementCc as (typeof DISPLACEMENT_STEPS_CC)[number]
    );
    return idx >= 0 ? idx : 8;
  }, [displacementCc]);

  const handleSelectCylinders = (nextCyl: number) => {
    void ensureAudioStarted();
    setCylinders(nextCyl);
    setLayout((prev) => normalizeLayoutForCylinders(nextCyl, prev));
    setDisplacementCc(getDefaultCcForCylinders(nextCyl, fuelType));
  };

  const handleSelectFuelType = (nextFuel: FuelType) => {
    void ensureAudioStarted();
    setFuelType(nextFuel);
    if (nextFuel === 'rotary') {
      const nextRotors = cylinders <= 4 ? Math.min(4, Math.max(1, cylinders)) : cylinders <= 6 ? 3 : 4;
      setCylinders(nextRotors);
      setStrokeCycle(2);
      setDisplacementCc(getDefaultCcForCylinders(nextRotors, 'rotary'));
    } else if (fuelType === 'rotary') {
      // Leaving rotary -> restore sensible piston default
      const nextCyl = cylinders === 1 ? 1 : cylinders === 2 ? 4 : cylinders === 3 ? 6 : 8;
      setCylinders(nextCyl);
      setLayout(normalizeLayoutForCylinders(nextCyl, nextCyl >= 6 ? 'v' : 'inline'));
      setStrokeCycle(4);
      setDisplacementCc(getDefaultCcForCylinders(nextCyl, nextFuel));
    }
  };
  const [carWeightKg, setCarWeightKg] = useState<number>(1350);
  const [roadGradePct, setRoadGradePct] = useState<number>(0);
  const [tankCapacityL, setTankCapacityL] = useState<number>(50); // 0 = Unlimited
  const [gearCount, setGearCount] = useState<GearCount>(6);
  const [inductionMode, setInductionMode] = useState<ForcedInductionMode>('na');
  const [popMode, setPopMode] = useState<ExhaustPopMode>('mild');
  const [rpmLimiterOn, setRpmLimiterOn] = useState<boolean>(true);
  const [shiftMode, setShiftMode] = useState<ShiftMode>('manual-assist');
  const [ignitionOn, setIgnitionOn] = useState<boolean>(true);
  const [audioReady, setAudioReady] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.65);
  const [showPistons, setShowPistons] = useState<boolean>(true);
  const [pistonSlowMo, setPistonSlowMo] = useState<boolean>(false);
  const [keyboardMaxGas, setKeyboardMaxGas] = useState<number>(100);
  const [speedUnit, setSpeedUnit] = useState<'kmh' | 'mph'>('kmh');
  const [runStatus, setRunStatus] = useState<RunRecordStatus>('idle');
  const [runSplits, setRunSplits] = useState<RunSplit[]>([]);
  const [runElapsedSec, setRunElapsedSec] = useState<number>(0);
  const [runPeakSpeed, setRunPeakSpeed] = useState<number>(0);
  const [runUnit, setRunUnit] = useState<'kmh' | 'mph'>('kmh');

  const [hud, setHud] = useState<HudSnapshot>({
    gear: 0,
    activeGearRatio: 0,
    horsepower: 0,
    torqueNm: 0,
    engineLoad: 0.08,
    boostBar: -0.55,
    fuelLiters: 50,
    outOfFuel: false,
    rpm: DEFAULT_PRESET.idleRpm,
    speedKmh: 0,
    shiftLight: false,
    revLimiterCut: false,
    throttle: 0,
    brake: 0,
    clutch: 0,
  });

  // Core simulation and audio instances held in refs for 60-240Hz loop
  const simRef = useRef<DrivetrainSimulator | null>(null);
  if (!simRef.current) {
    simRef.current = new DrivetrainSimulator(DEFAULT_PRESET);
  }
  const audioRef = useRef<EngineAudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new EngineAudioEngine();
  }

  // Live input state (keyboard + mouse/touch pedals)
  const keysRef = useRef({
    throttle: false,
    brake: false,
    clutch: false,
  });
  const pointerPedalsRef = useRef({
    throttle: 0,
    brake: 0,
    clutch: 0,
    throttleId: -1,
    brakeId: -1,
    clutchId: -1,
  });
  const controlsRef = useRef<SimControls>({
    throttle: 0,
    brake: 0,
    clutch: 0,
    shiftMode: 'manual-assist',
    ignitionOn: true,
    carWeightKg: 1350,
    roadGradePct: 0,
    inductionMode: 'na',
    rpmLimiterOn: true,
    isDragster: false,
    fuelType: 'gasoline',
    tankCapacityL: 50,
  });
  const presetRef = useRef<EnginePreset>(DEFAULT_PRESET);
  const fuelTypeRef = useRef<FuelType>('gasoline');
  const keyboardMaxGasRef = useRef<number>(100);
  const popModeRef = useRef<ExhaustPopMode>('mild');
  const speedUnitRef = useRef<'kmh' | 'mph'>('kmh');

  // High-precision run recorder state in ref (checked inside 240Hz physics loop!)
  const runRef = useRef<{
    status: RunRecordStatus;
    elapsedSec: number;
    nextMilestoneIdx: number; // 1 = 100 km/h (or 60 mph), 2 = 200 (or 120), ...
    unit: 'kmh' | 'mph';
    peakSpeed: number;
    splits: RunSplit[];
  }>({
    status: 'idle',
    elapsedSec: 0,
    nextMilestoneIdx: 1,
    unit: 'kmh',
    peakSpeed: 0,
    splits: [],
  });

  // Sync React state -> simulation controls ref
  useEffect(() => {
    controlsRef.current.carWeightKg = dragsterMode ? 1050 : carWeightKg;
  }, [carWeightKg, dragsterMode]);

  useEffect(() => {
    controlsRef.current.roadGradePct = dragsterMode ? 0 : roadGradePct;
  }, [dragsterMode, roadGradePct]);

  useEffect(() => {
    controlsRef.current.shiftMode = dragsterMode ? 'dct' : shiftMode;
  }, [dragsterMode, shiftMode]);

  useEffect(() => {
    controlsRef.current.ignitionOn = ignitionOn;
  }, [ignitionOn]);

  useEffect(() => {
    presetRef.current = preset;
    fuelTypeRef.current = dragsterMode ? 'gasoline' : fuelType;
    simRef.current?.setPreset(preset);
    audioRef.current?.applyPreset(preset, dragsterMode ? 'gasoline' : fuelType);
  }, [dragsterMode, fuelType, preset]);

  useEffect(() => {
    simRef.current?.setGearCount(gearCount);
  }, [gearCount]);

  useEffect(() => {
    controlsRef.current.inductionMode = dragsterMode ? 'supercharger' : inductionMode;
    controlsRef.current.isDragster = dragsterMode;
  }, [dragsterMode, inductionMode]);

  useEffect(() => {
    controlsRef.current.rpmLimiterOn = rpmLimiterOn;
  }, [rpmLimiterOn]);

  useEffect(() => {
    controlsRef.current.fuelType = dragsterMode ? 'nitro' : fuelType;
  }, [dragsterMode, fuelType]);

  useEffect(() => {
    controlsRef.current.tankCapacityL = tankCapacityL;
    simRef.current?.setTankCapacity(tankCapacityL);
  }, [tankCapacityL]);

  useEffect(() => {
    keyboardMaxGasRef.current = keyboardMaxGas;
  }, [keyboardMaxGas]);

  useEffect(() => {
    popModeRef.current = popMode;
  }, [popMode]);

  useEffect(() => {
    speedUnitRef.current = speedUnit;
  }, [speedUnit]);

  useEffect(() => {
    audioRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  const ensureAudioStarted = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.active) {
      const ok = await audio.init(presetRef.current, fuelTypeRef.current);
      if (ok) setAudioReady(true);
    }
  }, []);

  const handleShiftUp = useCallback(() => {
    void ensureAudioStarted();
    simRef.current?.shiftUp(controlsRef.current.shiftMode);
  }, [ensureAudioStarted]);

  const handleShiftDown = useCallback(() => {
    void ensureAudioStarted();
    simRef.current?.shiftDown(controlsRef.current.shiftMode);
  }, [ensureAudioStarted]);

  const handleSetNeutral = useCallback(() => {
    simRef.current?.setGear(0);
  }, []);

  const handleReset = useCallback(() => {
    simRef.current?.resetVehicle();
  }, []);

  const handleRefuel = useCallback(() => {
    void ensureAudioStarted();
    simRef.current?.refuel(controlsRef.current.tankCapacityL);
  }, [ensureAudioStarted]);

  const handleToggleRecord = useCallback(() => {
    void ensureAudioStarted();
    const rec = runRef.current;

    // If currently armed or recording, stop/cancel cleanly
    if (rec.status === 'armed' || rec.status === 'recording') {
      rec.status = rec.splits.length > 0 ? 'finished' : 'idle';
      setRunStatus(rec.status);
      return;
    }

    // Arm a fresh run: stop vehicle speed to 0 while keeping gear (so user can launch immediately!)
    if (simRef.current) {
      simRef.current.state.speedMs = 0;
      simRef.current.state.speedKmh = 0;
    }
    const unit = speedUnitRef.current;
    rec.status = 'armed';
    rec.elapsedSec = 0;
    rec.nextMilestoneIdx = 1;
    rec.unit = unit;
    rec.peakSpeed = 0;
    rec.splits = [];

    setRunUnit(unit);
    setRunSplits([]);
    setRunElapsedSec(0);
    setRunPeakSpeed(0);
    setRunStatus('armed');
  }, [ensureAudioStarted]);

  const handleClearRecord = useCallback(() => {
    const rec = runRef.current;
    rec.status = 'idle';
    rec.elapsedSec = 0;
    rec.nextMilestoneIdx = 1;
    rec.peakSpeed = 0;
    rec.splits = [];
    setRunStatus('idle');
    setRunSplits([]);
    setRunElapsedSec(0);
    setRunPeakSpeed(0);
  }, []);

  // Keyboard controls
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      const code = e.code;
      if (
        code === 'KeyW' ||
        code === 'ArrowUp' ||
        code === 'Space' ||
        code === 'KeyS' ||
        code === 'ArrowDown'
      ) {
        e.preventDefault();
      }

      void ensureAudioStarted();

      if (code === 'KeyW' || code === 'ArrowUp' || code === 'Space') {
        keysRef.current.throttle = true;
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        keysRef.current.brake = true;
      } else if (code === 'KeyC') {
        keysRef.current.clutch = true;
      } else if (!e.repeat) {
        if (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') {
          simRef.current?.shiftUp(controlsRef.current.shiftMode);
        } else if (code === 'KeyQ' || code === 'ControlLeft' || code === 'ControlRight') {
          simRef.current?.shiftDown(controlsRef.current.shiftMode);
        } else if (code === 'KeyN') {
          simRef.current?.setGear(0);
        } else if (code === 'KeyI') {
          setIgnitionOn((prev) => !prev);
        } else if (code === 'KeyM') {
          setMuted((prev) => !prev);
        } else if (code === 'KeyR') {
          simRef.current?.resetVehicle();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp' || code === 'Space') {
        keysRef.current.throttle = false;
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        keysRef.current.brake = false;
      } else if (code === 'KeyC') {
        keysRef.current.clutch = false;
      }
    };

    const onBlur = () => {
      keysRef.current.throttle = false;
      keysRef.current.brake = false;
      keysRef.current.clutch = false;
      pointerPedalsRef.current.throttle = 0;
      pointerPedalsRef.current.brake = 0;
      pointerPedalsRef.current.clutch = 0;
      pointerPedalsRef.current.throttleId = -1;
      pointerPedalsRef.current.brakeId = -1;
      pointerPedalsRef.current.clutchId = -1;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [ensureAudioStarted]);

  // Fixed-timestep physics + audio update loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;
    const SUBSTEP_DT = 1 / 240;

    const tick = (now: number) => {
      const frameDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const sim = simRef.current;
      const ctrl = controlsRef.current;

      if (sim) {
        // Smooth pedal ramp for organic throttle/brake feel (supports analog touch slide + PC max gas limiter!)
        const targetThrottle = keysRef.current.throttle
          ? keyboardMaxGasRef.current / 100
          : pointerPedalsRef.current.throttle;
        const targetBrake = keysRef.current.brake
          ? 1
          : pointerPedalsRef.current.brake;
        const targetClutch = keysRef.current.clutch
          ? 1
          : pointerPedalsRef.current.clutch;

        ctrl.throttle += (targetThrottle - ctrl.throttle) * Math.min(1, frameDt * 18);
        ctrl.brake += (targetBrake - ctrl.brake) * Math.min(1, frameDt * 16);
        ctrl.clutch += (targetClutch - ctrl.clutch) * Math.min(1, frameDt * 24);

        // Sub-step physics for stability at high RPM
        const userHoldingGas =
          keysRef.current.throttle || pointerPedalsRef.current.throttle > 0.02;
        const rec = runRef.current;
        let splitsChanged = false;
        let statusChanged = false;

        let remaining = frameDt;
        while (remaining > 0) {
          const dt = Math.min(SUBSTEP_DT, remaining);
          sim.step(dt, ctrl);
          remaining -= dt;

          // Run Recorder logic (uses REAL user gas input, NOT auto-lifted manual-assist throttle!)
          if (rec.status === 'armed') {
            if (userHoldingGas && sim.state.gear >= 1 && sim.state.speedMs > 0.02) {
              rec.status = 'recording';
              rec.elapsedSec = 0;
              statusChanged = true;
            }
          } else if (rec.status === 'recording') {
            if (!userHoldingGas) {
              // User actually released the gas pedal -> finish recording!
              rec.status = 'finished';
              statusChanged = true;
            } else {
              rec.elapsedSec += dt;
              const stepSize = rec.unit === 'mph' ? 60 : 100;
              const currentSpeed =
                rec.unit === 'mph' ? sim.state.speedKmh * 0.621371 : sim.state.speedKmh;
              if (currentSpeed > rec.peakSpeed) {
                rec.peakSpeed = currentSpeed;
              }
              while (currentSpeed >= rec.nextMilestoneIdx * stepSize) {
                const targetSpeed = rec.nextMilestoneIdx * stepSize;
                rec.splits = [
                  ...rec.splits,
                  {
                    targetSpeed,
                    unit: rec.unit,
                    timeSec: rec.elapsedSec,
                  },
                ];
                rec.nextMilestoneIdx += 1;
                splitsChanged = true;
              }
            }
          }
        }

        if (splitsChanged) {
          setRunSplits(rec.splits);
        }
        if (statusChanged) {
          setRunStatus(rec.status);
          setRunElapsedSec(rec.elapsedSec);
          setRunPeakSpeed(Math.round(rec.peakSpeed));
        }

        // Push telemetry to AudioWorklet (engine cuts audio when ignition OFF or OUT OF FUEL!)
        audioRef.current?.update(
          sim.state,
          sim.state.effectiveThrottle,
          ctrl.ignitionOn && !sim.state.outOfFuel,
          ctrl.inductionMode,
          popModeRef.current
        );

        // Update React HUD at ~24 Hz (gauges & pistons render at 60-120 Hz directly on canvas)
        hudAccum += frameDt;
        if (hudAccum >= 0.042) {
          hudAccum = 0;
          const st = sim.state;
          setHud({
            gear: st.gear,
            activeGearRatio: st.activeGearRatio,
            horsepower: Math.round(st.horsepower),
            torqueNm: Math.round(st.torqueNm),
            engineLoad: st.engineLoad,
            boostBar: st.boostBar,
            fuelLiters: st.fuelLiters,
            outOfFuel: st.outOfFuel,
            rpm: Math.round(st.rpm),
            speedKmh: Math.round(st.speedKmh),
            shiftLight: st.shiftLight,
            revLimiterCut: st.revLimiterCut,
            throttle: st.isShifting ? st.effectiveThrottle : ctrl.throttle,
            brake: ctrl.brake,
            clutch: st.isShifting ? st.effectiveClutch : ctrl.clutch,
          });
          if (rec.status === 'recording') {
            setRunElapsedSec(rec.elapsedSec);
            setRunPeakSpeed(Math.round(rec.peakSpeed));
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Cleanup audio on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.dispose();
    };
  }, []);

  // Stable getter callbacks for 60fps canvas components
  const getRpm = useCallback(() => simRef.current?.state.rpm ?? 0, []);
  const getSpeed = useCallback(() => {
    const kmh = simRef.current?.state.speedKmh ?? 0;
    return speedUnitRef.current === 'mph' ? kmh * 0.621371 : kmh;
  }, []);
  const getState = useCallback(
    (): SimState => simRef.current!.state,
    []
  );
  const getIgnition = useCallback(
    () => controlsRef.current.ignitionOn && !simRef.current?.state.outOfFuel,
    []
  );
  const getRpmAlert = useCallback(
    () => Boolean(simRef.current?.state.shiftLight || simRef.current?.state.revLimiterCut),
    []
  );
  const getRpmSubText = useCallback(() => {
    const st = simRef.current?.state;
    if (!controlsRef.current.ignitionOn) return 'IGN OFF';
    if (st?.outOfFuel) return 'NO FUEL';
    if (st?.revLimiterCut) return 'LIMITER';
    if (st && !controlsRef.current.rpmLimiterOn && st.rpm > presetRef.current.redlineRpm) {
      return 'OVER-REV';
    }
    return 'RPM';
  }, []);
  const getSpeedSubText = useCallback(() => {
    const st = simRef.current?.state;
    const unitLabel = speedUnitRef.current === 'mph' ? 'MPH' : 'KM/H';
    if (!st) return unitLabel;
    if (st.speedMs < -0.15) return `${unitLabel} ◀ BACK`;
    return st.gear === -1 ? `${unitLabel} (REV)` : unitLabel;
  }, []);

  // Compute analog 0.06..1.0 pedal travel from vertical touch/pointer position
  const getPedalAmount = (el: HTMLElement, clientY: number): number => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return 1;
    const ratioFromBottom = 1 - (clientY - rect.top) / rect.height;
    return Math.max(0.06, Math.min(1, ratioFromBottom * 1.08));
  };

  // Shift-light LED progress (8 LEDs from 65% to 98% of redline)
  const rpmRatio = hud.rpm / preset.redlineRpm;
  const activeRatio = dragsterMode
    ? hud.activeGearRatio
    : shiftMode === 'cvt'
      ? hud.activeGearRatio
      : getGearRatio(preset, hud.gear, gearCount);

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="top-bar">
        <div className="brand">
          <div className="brand-dot" data-running={ignitionOn && audioReady} />
          <div>
            <h1>TACHSYNTH</h1>
            <p className="subtitle">Real-Time Engine &amp; Drivetrain Simulator</p>
          </div>
        </div>

        <div className="top-actions">
          {!audioReady ? (
            <button
              type="button"
              className="btn btn-primary pulse-glow"
              onClick={() => void ensureAudioStarted()}
            >
              Enable Engine Sound
            </button>
          ) : (
            <div className="audio-controls">
              <button
                type="button"
                className={`btn btn-ghost ${muted ? 'is-muted' : ''}`}
                onClick={() => setMuted((m) => !m)}
                aria-pressed={muted}
              >
                {muted ? 'Muted (M)' : 'Sound On (M)'}
              </button>
              <label className="volume-wrap" htmlFor="master-volume">
                <span className="sr-only">Master Volume</span>
                <input
                  id="master-volume"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(volume * 100)}
                  aria-valuetext={`${Math.round(volume * 100)}% volume`}
                  style={
                    {
                      '--control-value': Math.round(volume * 100),
                      '--attr-min': 0,
                      '--attr-max': 100,
                    } as React.CSSProperties
                  }
                  onChange={(e) => setVolume(Number(e.target.value) / 100)}
                />
              </label>
            </div>
          )}

          <button
            type="button"
            className={`btn ${ignitionOn ? 'btn-ignition-on' : 'btn-ignition-off'}`}
            onClick={() => {
              void ensureAudioStarted();
              setIgnitionOn((v) => !v);
            }}
            aria-pressed={ignitionOn}
          >
            {ignitionOn ? 'Ignition: ON' : 'Ignition: OFF'}
          </button>

          <button
            type="button"
            className={`btn ${
              runStatus === 'recording'
                ? 'btn-rec-live'
                : runStatus === 'armed'
                  ? 'btn-rec-armed'
                  : 'btn-ghost'
            }`}
            onClick={handleToggleRecord}
            title="Record 0-100 / 0-200 km/h (or 0-60 / 0-120 mph) acceleration run; stops when you release gas"
          >
            {runStatus === 'recording'
              ? `● REC ${runElapsedSec.toFixed(2)}s`
              : runStatus === 'armed'
                ? '● Armed (Hit Gas!)'
                : 'Start Record'}
          </button>

          <button
            type="button"
            className={`btn ${dragsterMode ? 'btn-dragster-on' : 'btn-ghost'}`}
            onClick={() => {
              void ensureAudioStarted();
              setDragsterMode((prev) => {
                const next = !prev;
                if (next) simRef.current?.resetVehicle();
                return next;
              });
            }}
            aria-pressed={dragsterMode}
            title="Top Fuel Dragster: 11,000 HP Supercharged Nitromethane V8, Direct Drive"
          >
            {dragsterMode ? 'Dragster: ON (11k HP)' : 'Top Fuel Dragster'}
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSpeedUnit((u) => (u === 'kmh' ? 'mph' : 'kmh'))}
            title="Switch speedometer between KM/H and MPH"
          >
            Unit: {speedUnit === 'kmh' ? 'KM/H' : 'MPH'}
          </button>

          <button type="button" className="btn btn-ghost" onClick={handleReset}>
            Stop / Reset
          </button>
        </div>
      </header>

      {/* Acceleration Run Splits Bar (visible when armed, recording, or finished) */}
      {runStatus !== 'idle' && (
        <section className="run-bar" aria-label="Acceleration Run Timer" aria-live="polite">
          <div className="run-bar-head">
            <div className="run-status-group">
              <span className={`run-dot run-dot--${runStatus}`} />
              <strong>
                {runStatus === 'armed'
                  ? `Ready (${runUnit === 'mph' ? '60 mph' : '100 km/h'} steps) — Shift into gear & hold GAS to launch`
                  : runStatus === 'recording'
                    ? `Recording Run · ${runElapsedSec.toFixed(2)}s`
                    : `Run Complete · ${runElapsedSec.toFixed(2)}s · Peak ${runPeakSpeed} ${
                        runUnit === 'mph' ? 'MPH' : 'KM/H'
                      }`}
              </strong>
            </div>
            <div className="run-bar-actions">
              {runStatus === 'finished' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleToggleRecord}
                >
                  New Run
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleClearRecord}
              >
                Clear
              </button>
            </div>
          </div>

          {runSplits.length > 0 && (
            <div className="splits-row">
              {runSplits.map((sp) => (
                <div key={`${sp.unit}-${sp.targetSpeed}`} className="split-chip">
                  <span className="split-label">
                    0–{sp.targetSpeed} {sp.unit === 'mph' ? 'mph' : 'km/h'}
                  </span>
                  <strong className="split-time">{sp.timeSec.toFixed(2)}s</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Main Instrument Cluster */}
      <main className="main-grid">
        <section className="cluster-card" aria-label="Instrument Cluster">
          {/* Shift Light Bar */}
          <div className="shift-bar" aria-hidden="true">
            {Array.from({ length: 10 }).map((_, idx) => {
              const threshold = 0.62 + idx * 0.036;
              const lit = ignitionOn && rpmRatio >= threshold;
              const zone = idx < 4 ? 'green' : idx < 7 ? 'amber' : 'red';
              return (
                <span
                  key={idx}
                  className={`shift-led shift-led--${zone} ${lit ? 'is-lit' : ''} ${
                    hud.revLimiterCut && zone === 'red' ? 'is-flash' : ''
                  }`}
                />
              );
            })}
          </div>

          <div className="cluster-body">
            {/* Tachometer */}
            <div className="gauge-slot">
              <AnalogGauge
                label="Tachometer"
                unit="RPM"
                maxValue={preset.maxGaugeRpm}
                majorStep={1000}
                minorPerMajor={4}
                redlineStart={preset.redlineRpm}
                labelDivisor={1000}
                accentColor="#f97316"
                getValue={getRpm}
                getSubText={getRpmSubText}
                getAlert={getRpmAlert}
              />
              <span className="gauge-caption">×1000 RPM · Redline {preset.redlineRpm}</span>
            </div>

            {/* Center Gear & Pedals Tower */}
            <div className="center-tower">
              <div className="gear-module">
                <span className="micro-label">
                  {dragsterMode
                    ? 'TOP FUEL (DIRECT DRIVE)'
                    : shiftMode === 'cvt'
                      ? 'GEAR (CVT)'
                      : shiftMode === 'auto'
                        ? `AUTO (${gearCount}-SPD)`
                        : `GEAR (${gearCount}-SPEED)`}
                </span>
                <div className="gear-row">
                  <button
                    type="button"
                    className="paddle-btn"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleShiftDown();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleShiftDown();
                      }
                    }}
                    title="Gear Down (Q or Ctrl)"
                    aria-label="Shift gear down"
                  >
                    −
                  </button>
                  <div
                    className={`gear-display ${hud.gear === 0 ? 'is-neutral' : ''} ${
                      hud.gear === -1 ? 'is-reverse' : ''
                    } ${hud.shiftLight ? 'is-shift' : ''}`}
                    aria-live="polite"
                  >
                    {formatGearLabel(hud.gear, shiftMode, dragsterMode)}
                  </div>
                  <button
                    type="button"
                    className="paddle-btn"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleShiftUp();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleShiftUp();
                      }
                    }}
                    title="Gear Up (E or Shift)"
                    aria-label="Shift gear up"
                  >
                    +
                  </button>
                </div>
                <div className="gear-meta">
                  <button
                    type="button"
                    className="mini-pill"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleSetNeutral();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSetNeutral();
                      }
                    }}
                  >
                    Neutral (N)
                  </button>
                  <span className="ratio-tag">
                    {activeRatio !== 0 ? `${Math.abs(activeRatio).toFixed(2)}:1` : 'Disengaged'}
                  </span>
                </div>
              </div>

              {/* Digital Telemetry */}
              <div className="telemetry-strip">
                <div className="stat-box">
                  <span className="micro-label">POWER</span>
                  <strong>
                    {hud.horsepower} <small>HP</small>
                  </strong>
                </div>
                <div className="stat-box">
                  <span className="micro-label">TORQUE</span>
                  <strong>
                    {hud.torqueNm} <small>Nm</small>
                  </strong>
                </div>
                <div className={`stat-box ${hud.boostBar > 0.05 ? 'is-boosting' : ''}`}>
                  <span className="micro-label">
                    {!dragsterMode && inductionMode === 'na' ? 'VACUUM' : 'BOOST'}
                  </span>
                  <strong>
                    {hud.boostBar >= 0 ? '+' : ''}
                    {hud.boostBar.toFixed(2)} <small>BAR</small>
                  </strong>
                </div>
              </div>

              {/* Interactive Pedals (multi-touch + analog vertical slide!) */}
              <div className="pedals-row">
                {!dragsterMode && (shiftMode === 'manual-assist' || shiftMode === 'manual') && (
                  <button
                    type="button"
                    className={`pedal pedal-clutch ${hud.clutch > 0.1 ? 'is-pressed' : ''}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      void ensureAudioStarted();
                      pointerPedalsRef.current.clutchId = e.pointerId;
                      pointerPedalsRef.current.clutch = 1;
                    }}
                    onPointerUp={(e) => {
                      if (pointerPedalsRef.current.clutchId === e.pointerId) {
                        pointerPedalsRef.current.clutchId = -1;
                        pointerPedalsRef.current.clutch = 0;
                      }
                    }}
                    onPointerCancel={(e) => {
                      if (pointerPedalsRef.current.clutchId === e.pointerId) {
                        pointerPedalsRef.current.clutchId = -1;
                        pointerPedalsRef.current.clutch = 0;
                      }
                    }}
                  >
                    <span
                      className="pedal-fill"
                      style={{ height: `${Math.round(hud.clutch * 100)}%` }}
                    />
                    <span className="pedal-label">CLUTCH</span>
                    <kbd>C</kbd>
                  </button>
                )}

                <button
                  type="button"
                  className={`pedal pedal-brake ${hud.brake > 0.1 ? 'is-pressed' : ''}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    void ensureAudioStarted();
                    pointerPedalsRef.current.brakeId = e.pointerId;
                    pointerPedalsRef.current.brake = getPedalAmount(e.currentTarget, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (pointerPedalsRef.current.brakeId === e.pointerId) {
                      pointerPedalsRef.current.brake = getPedalAmount(e.currentTarget, e.clientY);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (pointerPedalsRef.current.brakeId === e.pointerId) {
                      pointerPedalsRef.current.brakeId = -1;
                      pointerPedalsRef.current.brake = 0;
                    }
                  }}
                  onPointerCancel={(e) => {
                    if (pointerPedalsRef.current.brakeId === e.pointerId) {
                      pointerPedalsRef.current.brakeId = -1;
                      pointerPedalsRef.current.brake = 0;
                    }
                  }}
                >
                  <span
                    className="pedal-fill"
                    style={{ height: `${Math.round(hud.brake * 100)}%` }}
                  />
                  <span className="pedal-label">BRAKE</span>
                  <kbd>S / ↓</kbd>
                </button>

                <button
                  type="button"
                  className={`pedal pedal-gas ${hud.throttle > 0.1 ? 'is-pressed' : ''}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    void ensureAudioStarted();
                    pointerPedalsRef.current.throttleId = e.pointerId;
                    pointerPedalsRef.current.throttle = getPedalAmount(e.currentTarget, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (pointerPedalsRef.current.throttleId === e.pointerId) {
                      pointerPedalsRef.current.throttle = getPedalAmount(e.currentTarget, e.clientY);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (pointerPedalsRef.current.throttleId === e.pointerId) {
                      pointerPedalsRef.current.throttleId = -1;
                      pointerPedalsRef.current.throttle = 0;
                    }
                  }}
                  onPointerCancel={(e) => {
                    if (pointerPedalsRef.current.throttleId === e.pointerId) {
                      pointerPedalsRef.current.throttleId = -1;
                      pointerPedalsRef.current.throttle = 0;
                    }
                  }}
                >
                  <span
                    className="pedal-fill"
                    style={{ height: `${Math.round(hud.throttle * 100)}%` }}
                  />
                  <span className="pedal-label">
                    GAS {hud.throttle > 0.05 ? `${Math.round(hud.throttle * 100)}%` : ''}
                  </span>
                  <kbd>W / ↑</kbd>
                </button>
              </div>
            </div>

            {/* Speedometer */}
            <div className="gauge-slot">
              <AnalogGauge
                label="Speedometer"
                unit={speedUnit === 'mph' ? 'MPH' : 'KM/H'}
                maxValue={speedUnit === 'mph' ? 200 : 320}
                majorStep={speedUnit === 'mph' ? 20 : 40}
                minorPerMajor={4}
                accentColor="#38bdf8"
                getValue={getSpeed}
                getSubText={getSpeedSubText}
              />
              <span className="gauge-caption">
                Weight {(dragsterMode ? 1050 : carWeightKg).toLocaleString()} kg · Final{' '}
                {preset.finalDrive}:1
              </span>
            </div>
          </div>

          {/* Integrated Fuel Gauge Strip + Refuel Button */}
          <div
            className={`fuel-strip ${
              hud.outOfFuel
                ? 'is-empty'
                : tankCapacityL > 0 && hud.fuelLiters / tankCapacityL < 0.2
                  ? 'is-low'
                  : ''
            }`}
            aria-label="Fuel Gauge"
          >
            <div className="fuel-meta">
              <span className="fuel-title">
                FUEL{' '}
                {hud.outOfFuel
                  ? '— EMPTY (ENGINE STOPPED)'
                  : tankCapacityL === 0
                    ? '— UNLIMITED'
                    : ''}
              </span>
              <span className="fuel-readout">
                {tankCapacityL === 0
                  ? '∞ L'
                  : `${hud.fuelLiters.toFixed(1)} / ${tankCapacityL} L (${Math.round(
                      (hud.fuelLiters / tankCapacityL) * 100
                    )}%)`}
              </span>
            </div>

            <div className="fuel-bar-row">
              <span className="fuel-end">E</span>
              <div className="fuel-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={tankCapacityL === 0 ? 100 : Math.round((hud.fuelLiters / tankCapacityL) * 100)}>
                <div
                  className="fuel-fill"
                  style={{
                    width:
                      tankCapacityL === 0
                        ? '100%'
                        : `${Math.max(0, Math.min(100, (hud.fuelLiters / tankCapacityL) * 100))}%`,
                  }}
                />
              </div>
              <span className="fuel-end">F</span>
              {tankCapacityL > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${hud.outOfFuel ? 'btn-primary pulse-glow' : 'btn-ghost'}`}
                  onClick={handleRefuel}
                  title="Fill fuel tank back to 100%"
                >
                  Refuel
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Live Cylinder & Piston Animation */}
        <section className="panel-card" aria-label="Cylinder Animation">
          <div className="panel-header">
            <div>
              <h2>
                {!dragsterMode && fuelType === 'rotary'
                  ? 'Live Wankel Rotors'
                  : 'Live Cylinder Cutaway'}{' '}
                ({pistonSlowMo ? 'Slow-Mo' : 'Real-Time'}) — {preset.name}
              </h2>
              <p className="panel-sub">{preset.tagline}</p>
            </div>
            <div className="panel-header-right">
              <div className="stroke-legend" aria-hidden="true">
                <span className="leg-int">INT</span>
                <span className="leg-cmp">CMP</span>
                <span className="leg-pwr">PWR</span>
                <span className="leg-exh">EXH</span>
              </div>
              <button
                type="button"
                className={`btn btn-ghost btn-sm ${pistonSlowMo ? 'is-active-mode' : ''}`}
                onClick={() => setPistonSlowMo((v) => !v)}
                aria-pressed={pistonSlowMo}
              >
                {pistonSlowMo ? 'Slow-Mo' : 'Real-Time'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowPistons((v) => !v)}
              >
                {showPistons ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          {showPistons && (
            <div className="cylinder-wrap">
              <CylinderVisualizer
                preset={preset}
                getState={getState}
                getIgnition={getIgnition}
                slowMo={pistonSlowMo}
                isRotary={!dragsterMode && fuelType === 'rotary'}
              />
            </div>
          )}
        </section>

        {/* Engine & Load Configurator + Keyboard Legend */}
        <div className="bottom-grid">
          {/* Engine Builder */}
          <section
            className={`panel-card ${dragsterMode ? 'is-locked-card' : ''}`}
            aria-label="Engine Configuration"
          >
            <div className="panel-header">
              <h2>{dragsterMode ? 'Top Fuel Dragster (Locked)' : 'Engine Builder'}</h2>
              <span className="badge">
                {preset.shortName} · {formatDisplacement(preset.displacementCc)} ·{' '}
                {preset.peakTorqueNm.toLocaleString()} Nm
              </span>
            </div>

            {/* Cylinder / Rotor Count */}
            <div className="slider-group">
              <div className="slider-row">
                <span>{fuelType === 'rotary' ? 'Rotors' : 'Cylinders'}</span>
                <span className="slider-value">
                  {preset.cylinders} {fuelType === 'rotary' ? 'Rotor' : 'Cyl'} ·{' '}
                  {(preset.redlineRpm / 1000).toFixed(1)}k Redline
                </span>
              </div>
              <div
                className="cyl-grid"
                role="radiogroup"
                aria-label={fuelType === 'rotary' ? 'Select rotor count' : 'Select cylinder count'}
              >
                {(fuelType === 'rotary' ? ROTOR_COUNTS : CYLINDER_COUNTS).map((count) => {
                  const selected = cylinders === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`mini-pill cyl-pill ${selected ? 'is-active' : ''}`}
                      onClick={() => handleSelectCylinders(count)}
                    >
                      {count}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Layout + Stroke Cycle */}
            <div className="builder-two-col">
              <div className="slider-group">
                <div className="slider-row">
                  <span>Layout</span>
                  <span className="slider-value">
                    {fuelType === 'rotary' ? 'Wankel (Locked)' : layout.toUpperCase()}
                  </span>
                </div>
                <div className="preset-chips" role="radiogroup" aria-label="Engine layout">
                  {(
                    [
                      { id: 'inline', label: 'Inline' },
                      { id: 'v', label: 'V' },
                      { id: 'w', label: 'W' },
                      { id: 'boxer', label: 'Boxer' },
                    ] as const
                  ).map((opt) => {
                    const disabled = fuelType === 'rotary' || !validLayouts.includes(opt.id);
                    const selected = fuelType !== 'rotary' && preset.layout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={disabled}
                        className={`mini-pill ${selected ? 'is-active' : ''}`}
                        onClick={() => {
                          void ensureAudioStarted();
                          setLayout(opt.id);
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="slider-group">
                <div className="slider-row">
                  <span>Cycle</span>
                  <span className="slider-value">
                    {fuelType === 'rotary'
                      ? '2-Stroke (Locked)'
                      : `${strokeCycle}-Stroke`}
                  </span>
                </div>
                <div className="preset-chips" role="radiogroup" aria-label="Engine stroke cycle">
                  {([4, 2] as const).map((st) => {
                    const lockedRotary = fuelType === 'rotary';
                    const selected = (lockedRotary ? 2 : strokeCycle) === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={lockedRotary && st === 4}
                        className={`mini-pill ${selected ? 'is-active' : ''}`}
                        onClick={() => {
                          void ensureAudioStarted();
                          setStrokeCycle(st);
                        }}
                      >
                        {st}-Stroke
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="slider-group">
                <div className="slider-row">
                  <span>Bore × Stroke</span>
                  <span className="slider-value">
                    {fuelType === 'rotary'
                      ? 'Wankel Chamber'
                      : `${preset.boreMm} × ${preset.strokeMm} mm`}
                  </span>
                </div>
                <div className="preset-chips" role="radiogroup" aria-label="Bore and stroke geometry">
                  {(
                    [
                      { id: 'oversquare', label: 'Oversquare (Big Bore)' },
                      { id: 'square', label: 'Square' },
                      { id: 'undersquare', label: 'Long Stroke' },
                    ] as const
                  ).map((opt) => {
                    const lockedRotary = fuelType === 'rotary';
                    const selected = !lockedRotary && boreStroke === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={lockedRotary}
                        className={`mini-pill ${selected ? 'is-active' : ''}`}
                        onClick={() => {
                          void ensureAudioStarted();
                          setBoreStroke(opt.id);
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Displacement (CC / L) */}
            <div className="slider-group" style={{ marginTop: 10 }}>
              <div className="slider-row">
                <label htmlFor="displacement-slider">Displacement (CC / Liters)</label>
                <span className="slider-value">
                  {formatDisplacement(displacementCc)} (
                  {Math.round(displacementCc / Math.max(1, preset.cylinders))}cc/
                  {fuelType === 'rotary' ? 'rotor' : 'cyl'})
                </span>
              </div>
              <input
                id="displacement-slider"
                type="range"
                min={0}
                max={DISPLACEMENT_STEPS_CC.length - 1}
                step={1}
                value={displacementIdx}
                aria-valuetext={formatDisplacement(displacementCc)}
                style={
                  {
                    '--control-value': displacementIdx,
                    '--attr-min': 0,
                    '--attr-max': DISPLACEMENT_STEPS_CC.length - 1,
                  } as React.CSSProperties
                }
                onChange={(e) => {
                  void ensureAudioStarted();
                  const nextCc = DISPLACEMENT_STEPS_CC[Number(e.target.value)] ?? 2000;
                  setDisplacementCc(nextCc);
                }}
              />
            </div>

            <div className="slider-group" style={{ marginTop: 10 }}>
              <div className="slider-row">
                <span>Engine / Fuel Type</span>
                <span className="slider-value">
                  {fuelType === 'gasoline'
                    ? 'Gasoline'
                    : fuelType === 'diesel'
                      ? 'Diesel (Clatter)'
                      : fuelType === 'nitro'
                        ? 'Nitromethane (2.4× Power · Cackle)'
                        : 'Rotary (Brap-Brap!)'}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Select engine or fuel type">
                {(
                  [
                    { id: 'gasoline', label: 'Gasoline' },
                    { id: 'diesel', label: 'Diesel' },
                    { id: 'nitro', label: 'Nitromethane' },
                    { id: 'rotary', label: 'Rotary (Brap)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={fuelType === opt.id}
                    className={`mini-pill ${fuelType === opt.id ? 'is-active' : ''}`}
                    onClick={() => handleSelectFuelType(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="slider-group" style={{ marginTop: 14 }}>
              <div className="slider-row">
                <span>Forced Induction</span>
                <span className="slider-value">
                  {inductionMode === 'na'
                    ? 'Off (N/A)'
                    : inductionMode === 'turbo'
                      ? 'Turbo (Snail · BOV)'
                      : 'Supercharger (Whine)'}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Forced induction type">
                {(
                  [
                    { id: 'na', label: 'Off (N/A)' },
                    { id: 'turbo', label: 'Turbo (Snail)' },
                    { id: 'supercharger', label: 'Supercharger' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={inductionMode === opt.id}
                    className={`mini-pill ${inductionMode === opt.id ? 'is-active' : ''}`}
                    onClick={() => {
                      void ensureAudioStarted();
                      setInductionMode(opt.id);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="slider-group" style={{ marginTop: 14 }}>
              <div className="slider-row">
                <span>Exhaust Pops (Overrun)</span>
                <span className="slider-value">
                  {popMode === 'off'
                    ? 'Off (Clean Stock)'
                    : popMode === 'mild'
                      ? 'Mild Burble'
                      : 'Loud Pops & Bangs'}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Exhaust overrun pops intensity">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'mild', label: 'Mild' },
                    { id: 'loud', label: 'Loud (Bangs)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={popMode === opt.id}
                    className={`mini-pill ${popMode === opt.id ? 'is-active' : ''}`}
                    onClick={() => {
                      void ensureAudioStarted();
                      setPopMode(opt.id);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="slider-group" style={{ marginTop: 14 }}>
              <div className="slider-row">
                <span>RPM Rev Limiter</span>
                <span className="slider-value">
                  {rpmLimiterOn
                    ? `ON (${preset.redlineRpm.toLocaleString()} RPM)`
                    : `OFF (Max ${preset.maxGaugeRpm.toLocaleString()} RPM)`}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="RPM rev limiter switch">
                <button
                  type="button"
                  role="radio"
                  aria-checked={rpmLimiterOn}
                  className={`mini-pill ${rpmLimiterOn ? 'is-active' : ''}`}
                  onClick={() => setRpmLimiterOn(true)}
                >
                  ON (Redline Cut)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!rpmLimiterOn}
                  className={`mini-pill ${!rpmLimiterOn ? 'is-active' : ''}`}
                  onClick={() => setRpmLimiterOn(false)}
                >
                  OFF (Over-Rev)
                </button>
              </div>
            </div>
          </section>

          {/* Load / Weight & Drivetrain Settings */}
          <section
            className={`panel-card ${dragsterMode ? 'is-locked-card' : ''}`}
            aria-label="Vehicle Load and Drivetrain"
          >
            <div className="panel-header">
              <h2>
                {dragsterMode ? 'Direct Drive · 1,050 kg Chassis' : 'Vehicle Load & Gearbox'}
              </h2>
            </div>

            <div className="slider-group">
              <div className="slider-row">
                <span>Transmission / Shift Style</span>
                <span className="slider-value">
                  {shiftMode === 'manual-assist'
                    ? 'Manual Assist (Lift & Clutch)'
                    : shiftMode === 'dct'
                      ? 'DCT (Instant Paddle)'
                      : shiftMode === 'manual'
                        ? 'Full Manual (Key C)'
                        : shiftMode === 'auto'
                          ? 'Full Auto (AT)'
                          : 'CVT (Stepless Pulley)'}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Transmission and shift style">
                {(
                  [
                    { id: 'manual-assist', label: 'Manual Assist' },
                    { id: 'dct', label: 'DCT' },
                    { id: 'manual', label: 'Full Manual' },
                    { id: 'auto', label: 'Auto (AT)' },
                    { id: 'cvt', label: 'CVT' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={shiftMode === opt.id}
                    className={`mini-pill ${shiftMode === opt.id ? 'is-active' : ''}`}
                    onClick={() => {
                      setShiftMode(opt.id);
                      // If switching to CVT/Auto while in Neutral at rest, stay in N so user can rev or tap + into D
                      if (opt.id === 'cvt' && simRef.current && simRef.current.state.gear > 1) {
                        simRef.current.setGear(1);
                      }
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="slider-group">
              <div className="slider-row">
                <label htmlFor="weight-slider">Car Weight (Load)</label>
                <span className="slider-value">{carWeightKg.toLocaleString()} kg</span>
              </div>
              <input
                id="weight-slider"
                type="range"
                min={150}
                max={5000}
                step={50}
                value={carWeightKg}
                aria-valuetext={`${carWeightKg} kilograms`}
                style={
                  {
                    '--control-value': carWeightKg,
                    '--attr-min': 150,
                    '--attr-max': 5000,
                  } as React.CSSProperties
                }
                onChange={(e) => setCarWeightKg(Number(e.target.value))}
              />
              <div className="preset-chips">
                {LOAD_PRESETS.map((lp) => (
                  <button
                    key={lp.id}
                    type="button"
                    className={`mini-pill ${carWeightKg === lp.weightKg ? 'is-active' : ''}`}
                    onClick={() => setCarWeightKg(lp.weightKg)}
                  >
                    {lp.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="slider-group">
              <div className="slider-row">
                <span>Transmission Gears</span>
                <span className="slider-value">{gearCount}-Speed + R</span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Number of forward gears">
                {([5, 6, 7] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    role="radio"
                    aria-checked={gearCount === count}
                    className={`mini-pill ${gearCount === count ? 'is-active' : ''}`}
                    onClick={() => setGearCount(count)}
                  >
                    {count}-Speed
                  </button>
                ))}
              </div>
            </div>

            <div className="slider-group">
              <div className="slider-row">
                <label htmlFor="tank-slider">Fuel Tank Capacity</label>
                <span className="slider-value">
                  {tankCapacityL === 0 ? 'Unlimited (∞)' : `${tankCapacityL} Liters`}
                </span>
              </div>
              <input
                id="tank-slider"
                type="range"
                min={0}
                max={120}
                step={5}
                value={tankCapacityL}
                aria-valuetext={
                  tankCapacityL === 0 ? 'Unlimited fuel' : `${tankCapacityL} liters tank`
                }
                style={
                  {
                    '--control-value': tankCapacityL,
                    '--attr-min': 0,
                    '--attr-max': 120,
                  } as React.CSSProperties
                }
                onChange={(e) => setTankCapacityL(Number(e.target.value))}
              />
              <div className="preset-chips">
                {[
                  { val: 5, label: '5L (Tiny)' },
                  { val: 15, label: '15L (Bike)' },
                  { val: 50, label: '50L (Car)' },
                  { val: 100, label: '100L (Truck)' },
                  { val: 0, label: '∞ Unlimited' },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    className={`mini-pill ${tankCapacityL === opt.val ? 'is-active' : ''}`}
                    onClick={() => setTankCapacityL(opt.val)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="slider-group">
              <div className="slider-row">
                <label htmlFor="grade-slider">Road Slope (Hill Load)</label>
                <span className="slider-value">
                  {roadGradePct > 0 ? `+${roadGradePct}% Uphill` : roadGradePct < 0 ? `${roadGradePct}% Downhill` : '0% Flat'}
                </span>
              </div>
              <input
                id="grade-slider"
                type="range"
                min={-10}
                max={20}
                step={1}
                value={roadGradePct}
                aria-valuetext={`${roadGradePct} percent slope`}
                style={
                  {
                    '--control-value': roadGradePct,
                    '--attr-min': -10,
                    '--attr-max': 20,
                  } as React.CSSProperties
                }
                onChange={(e) => setRoadGradePct(Number(e.target.value))}
              />
            </div>
          </section>

          {/* Keyboard Controls Legend (PC only) */}
          <section className="panel-card keyboard-card" aria-label="Keyboard Controls">
            <div className="panel-header">
              <h2>Keyboard Controls</h2>
              <span className="panel-sub">Click anywhere or press any key to start audio</span>
            </div>

            <div className="slider-group" style={{ marginBottom: 14 }}>
              <div className="slider-row">
                <label htmlFor="max-gas-slider">Keyboard Max Gas (W / ↑ / Space)</label>
                <span className="slider-value">{keyboardMaxGas}%</span>
              </div>
              <input
                id="max-gas-slider"
                type="range"
                min={10}
                max={100}
                step={5}
                value={keyboardMaxGas}
                aria-valuetext={`${keyboardMaxGas} percent maximum keyboard throttle`}
                style={
                  {
                    '--control-value': keyboardMaxGas,
                    '--attr-min': 10,
                    '--attr-max': 100,
                  } as React.CSSProperties
                }
                onChange={(e) => setKeyboardMaxGas(Number(e.target.value))}
              />
              <div className="preset-chips">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={`mini-pill ${keyboardMaxGas === pct ? 'is-active' : ''}`}
                    onClick={() => setKeyboardMaxGas(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <ul className="key-list">
              <li>
                <span className="key-group">
                  <kbd>W</kbd> <kbd>↑</kbd> <kbd>Space</kbd>
                </span>
                <span>Accelerate (Throttle)</span>
              </li>
              <li>
                <span className="key-group">
                  <kbd>S</kbd> <kbd>↓</kbd>
                </span>
                <span>Brake</span>
              </li>
              <li>
                <span className="key-group">
                  <kbd>E</kbd> <kbd>Shift</kbd>
                </span>
                <span>Gear Up</span>
              </li>
              <li>
                <span className="key-group">
                  <kbd>Q</kbd> <kbd>Ctrl</kbd>
                </span>
                <span>Gear Down</span>
              </li>
              <li>
                <span className="key-group">
                  <kbd>N</kbd>
                </span>
                <span>Shift to Neutral (free rev!)</span>
              </li>
              <li>
                <span className="key-group">
                  <kbd>C</kbd>
                </span>
                <span>Clutch (when Auto-Clutch is off)</span>
              </li>
              <li>
                <span className="key-group">
                  <kbd>I</kbd> / <kbd>M</kbd> / <kbd>R</kbd>
                </span>
                <span>Ignition / Mute / Reset Stop</span>
              </li>
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}

export default App;
