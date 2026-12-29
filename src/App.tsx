import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ENGINE_PRESETS,
  LOAD_PRESETS,
  getEffectivePreset,
  type EnginePreset,
  type FuelType,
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

interface HudSnapshot {
  gear: number;
  horsepower: number;
  torqueNm: number;
  engineLoad: number;
  boostBar: number;
  rpm: number;
  speedKmh: number;
  shiftLight: boolean;
  revLimiterCut: boolean;
  throttle: number;
  brake: number;
  clutch: number;
}

const DEFAULT_PRESET = ENGINE_PRESETS[4]; // 5.0L V8 Crossplane for instant grin

export function App() {
  const [basePreset, setBasePreset] = useState<EnginePreset>(DEFAULT_PRESET);
  const [fuelType, setFuelType] = useState<FuelType>('gasoline');
  const preset = useMemo(
    () => getEffectivePreset(basePreset, fuelType),
    [basePreset, fuelType]
  );
  const [carWeightKg, setCarWeightKg] = useState<number>(1350);
  const [roadGradePct, setRoadGradePct] = useState<number>(0);
  const [gearCount, setGearCount] = useState<GearCount>(6);
  const [inductionMode, setInductionMode] = useState<ForcedInductionMode>('na');
  const [popMode, setPopMode] = useState<ExhaustPopMode>('mild');
  const [shiftMode, setShiftMode] = useState<ShiftMode>('manual-assist');
  const [ignitionOn, setIgnitionOn] = useState<boolean>(true);
  const [audioReady, setAudioReady] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.65);
  const [showPistons, setShowPistons] = useState<boolean>(true);
  const [pistonSlowMo, setPistonSlowMo] = useState<boolean>(false);
  const [keyboardMaxGas, setKeyboardMaxGas] = useState<number>(100);

  const [hud, setHud] = useState<HudSnapshot>({
    gear: 0,
    horsepower: 0,
    torqueNm: 0,
    engineLoad: 0.08,
    boostBar: -0.55,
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
  });
  const presetRef = useRef<EnginePreset>(DEFAULT_PRESET);
  const fuelTypeRef = useRef<FuelType>('gasoline');
  const keyboardMaxGasRef = useRef<number>(100);
  const popModeRef = useRef<ExhaustPopMode>('mild');

  // Sync React state -> simulation controls ref
  useEffect(() => {
    controlsRef.current.carWeightKg = carWeightKg;
  }, [carWeightKg]);

  useEffect(() => {
    controlsRef.current.roadGradePct = roadGradePct;
  }, [roadGradePct]);

  useEffect(() => {
    controlsRef.current.shiftMode = shiftMode;
  }, [shiftMode]);

  useEffect(() => {
    controlsRef.current.ignitionOn = ignitionOn;
  }, [ignitionOn]);

  useEffect(() => {
    presetRef.current = preset;
    fuelTypeRef.current = fuelType;
    simRef.current?.setPreset(preset);
    audioRef.current?.applyPreset(preset, fuelType);
  }, [preset, fuelType]);

  useEffect(() => {
    simRef.current?.setGearCount(gearCount);
  }, [gearCount]);

  useEffect(() => {
    controlsRef.current.inductionMode = inductionMode;
  }, [inductionMode]);

  useEffect(() => {
    keyboardMaxGasRef.current = keyboardMaxGas;
  }, [keyboardMaxGas]);

  useEffect(() => {
    popModeRef.current = popMode;
  }, [popMode]);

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
        let remaining = frameDt;
        while (remaining > 0) {
          const dt = Math.min(SUBSTEP_DT, remaining);
          sim.step(dt, ctrl);
          remaining -= dt;
        }

        // Push telemetry to AudioWorklet (using effectiveThrottle so lift-off during shifts is audible!)
        audioRef.current?.update(
          sim.state,
          sim.state.effectiveThrottle,
          ctrl.ignitionOn,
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
            horsepower: Math.round(st.horsepower),
            torqueNm: Math.round(st.torqueNm),
            engineLoad: st.engineLoad,
            boostBar: st.boostBar,
            rpm: Math.round(st.rpm),
            speedKmh: Math.round(st.speedKmh),
            shiftLight: st.shiftLight,
            revLimiterCut: st.revLimiterCut,
            throttle: st.isShifting ? st.effectiveThrottle : ctrl.throttle,
            brake: ctrl.brake,
            clutch: st.isShifting ? st.effectiveClutch : ctrl.clutch,
          });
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
  const getSpeed = useCallback(() => simRef.current?.state.speedKmh ?? 0, []);
  const getState = useCallback(
    (): SimState => simRef.current!.state,
    []
  );
  const getIgnition = useCallback(() => controlsRef.current.ignitionOn, []);
  const getRpmAlert = useCallback(
    () => Boolean(simRef.current?.state.shiftLight || simRef.current?.state.revLimiterCut),
    []
  );
  const getRpmSubText = useCallback(() => {
    const st = simRef.current?.state;
    if (!controlsRef.current.ignitionOn) return 'IGN OFF';
    if (st?.revLimiterCut) return 'LIMITER';
    return 'RPM';
  }, []);
  const getSpeedSubText = useCallback(() => {
    const st = simRef.current?.state;
    if (!st) return 'KM/H';
    if (st.speedMs < -0.15) return 'KM/H ◀ BACK';
    return st.gear === -1 ? 'KM/H (REV)' : 'KM/H';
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
  const activeRatio = getGearRatio(preset, hud.gear, gearCount);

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

          <button type="button" className="btn btn-ghost" onClick={handleReset}>
            Stop / Reset
          </button>
        </div>
      </header>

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
                <span className="micro-label">GEAR ({gearCount}-SPEED)</span>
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
                    {formatGearLabel(hud.gear)}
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
                    {inductionMode === 'na' ? 'VACUUM' : 'BOOST'}
                  </span>
                  <strong>
                    {hud.boostBar >= 0 ? '+' : ''}
                    {hud.boostBar.toFixed(2)} <small>BAR</small>
                  </strong>
                </div>
              </div>

              {/* Interactive Pedals (multi-touch + analog vertical slide!) */}
              <div className="pedals-row">
                {shiftMode !== 'dct' && (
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
                unit="KM/H"
                maxValue={320}
                majorStep={40}
                minorPerMajor={4}
                accentColor="#38bdf8"
                getValue={getSpeed}
                getSubText={getSpeedSubText}
              />
              <span className="gauge-caption">
                Weight {carWeightKg.toLocaleString()} kg · Final {preset.finalDrive}:1
              </span>
            </div>
          </div>
        </section>

        {/* Live Cylinder & Piston Animation */}
        <section className="panel-card" aria-label="Cylinder Animation">
          <div className="panel-header">
            <div>
              <h2>
                {fuelType === 'rotary' ? 'Live Wankel Rotors' : 'Live Cylinder Cutaway'} (
                {pistonSlowMo ? 'Slow-Mo' : 'Real-Time'}) — {preset.name}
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
                isRotary={fuelType === 'rotary'}
              />
            </div>
          )}
        </section>

        {/* Engine & Load Configurator + Keyboard Legend */}
        <div className="bottom-grid">
          {/* Engine Cylinder Selector */}
          <section className="panel-card" aria-label="Engine Configuration">
            <div className="panel-header">
              <h2>Engine &amp; Cylinders</h2>
              <span className="badge">
                {preset.cylinders} {fuelType === 'rotary' ? 'Rotors' : 'Cyl'} ·{' '}
                {preset.displacementL.toFixed(1)}L · {preset.peakTorqueNm} Nm
              </span>
            </div>

            <div className="engine-grid" role="radiogroup" aria-label="Select engine configuration">
              {ENGINE_PRESETS.map((item) => {
                const selected = item.id === basePreset.id;
                const displayItem = getEffectivePreset(item, fuelType);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`engine-chip ${selected ? 'is-selected' : ''}`}
                    onClick={() => {
                      void ensureAudioStarted();
                      setBasePreset(item);
                    }}
                  >
                    <span className="engine-chip-title">{item.shortName}</span>
                    <span className="engine-chip-sub">
                      {item.displacementL.toFixed(1)}L · {(displayItem.redlineRpm / 1000).toFixed(1)}k
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="slider-group" style={{ marginTop: 14 }}>
              <div className="slider-row">
                <span>Engine / Fuel Type</span>
                <span className="slider-value">
                  {fuelType === 'gasoline'
                    ? 'Gasoline (Piston)'
                    : fuelType === 'diesel'
                      ? 'Diesel (High Torque · Clatter)'
                      : 'Rotary Wankel (Brap-Brap!)'}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Select engine or fuel type">
                {(
                  [
                    { id: 'gasoline', label: 'Gasoline' },
                    { id: 'diesel', label: 'Diesel' },
                    { id: 'rotary', label: 'Rotary (Brap)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={fuelType === opt.id}
                    className={`mini-pill ${fuelType === opt.id ? 'is-active' : ''}`}
                    onClick={() => {
                      void ensureAudioStarted();
                      setFuelType(opt.id);
                    }}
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
          </section>

          {/* Load / Weight & Drivetrain Settings */}
          <section className="panel-card" aria-label="Vehicle Load and Drivetrain">
            <div className="panel-header">
              <h2>Vehicle Load &amp; Gearbox</h2>
            </div>

            <div className="slider-group">
              <div className="slider-row">
                <span>Clutch / Shift Style</span>
                <span className="slider-value">
                  {shiftMode === 'manual-assist'
                    ? 'Manual Assist (Lift & Clutch)'
                    : shiftMode === 'dct'
                      ? 'DCT (Instant)'
                      : 'Full Manual (Key C)'}
                </span>
              </div>
              <div className="preset-chips" role="radiogroup" aria-label="Clutch and shift style">
                {(
                  [
                    { id: 'manual-assist', label: 'Manual Assist' },
                    { id: 'dct', label: 'DCT (Instant)' },
                    { id: 'manual', label: 'Full Manual' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={shiftMode === opt.id}
                    className={`mini-pill ${shiftMode === opt.id ? 'is-active' : ''}`}
                    onClick={() => setShiftMode(opt.id)}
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
                min={500}
                max={5000}
                step={50}
                value={carWeightKg}
                aria-valuetext={`${carWeightKg} kilograms`}
                style={
                  {
                    '--control-value': carWeightKg,
                    '--attr-min': 500,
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
