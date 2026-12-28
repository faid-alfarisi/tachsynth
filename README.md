# TachSynth

An interactive, real-time **engine & drivetrain simulator** built with React, TypeScript, HTML5 Canvas, and the Web Audio API (`AudioWorklet`).

No racing world — just responsive analog gauges, realistic drivetrain physics, live animated pistons & Wankel rotors, and procedural multi-cylinder engine audio synthesized in real time.

## Features

- **Analog Instrument Cluster:** 60–120fps Canvas Tachometer (auto-scaling redline), Speedometer (with rollback indicator), LED shift-light strip, Gear display, and live **HP / Torque (Nm) / Boost (BAR)** telemetry.
- **Real-Time Procedural Engine Sound (`AudioWorklet`):** Per-cylinder 4-stroke combustion pulses fired at authentic crank angles, exhaust manifold resonance, intake roar, rev-limiter fuel-cut bounce, and lift-off exhaust pops.
- **8 Engine Layouts:** `I3`, `I4`, `I5`, `V6`, `V8 Crossplane`, `V8 Flatplane`, `V10`, and `V12`.
- **Engine / Fuel Types:**
  - **Gasoline:** High-revving piston powerbands.
  - **Diesel:** Lower redline (4.5k–5k RPM), +45% low-end torque, deeper exhaust, and high-compression metallic diesel knock.
  - **Rotary (Wankel):** 2-Rotor (`13B`), 3-Rotor (`20B`), and 4-Rotor (`26B`) bridgeport *brap-brap-brap* idle, 9.5k–10k RPM scream, and live spinning triangular rotor visualization.
- **Forced Induction:** Naturally Aspirated (`N/A`), **Turbocharger** (spool lag, turbine whistle, blow-off valve flutter), or **Supercharger** (zero-lag linear boost + gear whine).
- **Transmission & Load Physics:**
  - **5-Speed / 6-Speed / 7-Speed** selectable gearboxes.
  - **3 Clutch / Shift Modes:** `Manual Assist` (automated gas lift + clutch + shift + rev-match blip), `DCT (Instant)`, and `Full Manual`.
  - Adjustable **Car Weight (500–5,000 kg)** and **Road Slope (-10% to +20%)**.

## Keyboard Controls

| Key | Action |
| :--- | :--- |
| `W` / `↑` / `Space` | Accelerate (Throttle) |
| `S` / `↓` | Brake |
| `E` / `Shift` | Gear Up |
| `Q` / `Ctrl` | Gear Down |
| `N` | Shift to Neutral |
| `C` | Clutch (Manual mode) |
| `I` | Ignition On / Off |
| `M` | Mute / Unmute |
| `R` | Stop / Reset Vehicle |

## Getting Started

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```
