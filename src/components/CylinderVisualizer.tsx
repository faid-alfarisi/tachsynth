import { useEffect, useRef } from 'react';
import type { EnginePreset } from '../sim/enginePresets';
import type { SimState } from '../sim/drivetrainPhysics';

interface CylinderVisualizerProps {
  preset: EnginePreset;
  getState: () => SimState;
  getIgnition: () => boolean;
  slowMo?: boolean;
  isRotary?: boolean;
}

/**
 * 2D live cutaway animation of every cylinder's piston, connecting rod,
 * crank throw, and 4-stroke combustion cycle (or spinning Wankel rotors in Rotary mode).
 */
export function CylinderVisualizer({
  preset,
  getState,
  getIgnition,
  slowMo = false,
  isRotary = false,
}: CylinderVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let visualCrankAngle = getState().crankAngleDeg;
    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = Math.max(150, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const state = getState();
      const ignitionOn = getIgnition();
      const n = preset.cylinders;

      let crankAngle = state.crankAngleDeg; // 0..720 real-time
      if (slowMo) {
        const rpmNorm = Math.min(1, state.rpm / Math.max(1000, preset.redlineRpm));
        const visualRevPerSec = state.rpm > 20 ? 0.55 + Math.pow(rpmNorm, 0.75) * 2.65 : 0;
        visualCrankAngle = (visualCrankAngle + visualRevPerSec * 360 * dt) % 720;
        crankAngle = visualCrankAngle;
      }

      const padX = 16;
      const usableW = width - padX * 2;
      const slotW = usableW / n;

      // Wankel Rotary visualization: epitrochoid housings + spinning Reuleaux triangular rotors!
      if (isRotary) {
        const housingR = Math.min(height * 0.37, slotW * 0.39, 62);
        const ecc = housingR * 0.16;
        const rotorR = housingR * 0.78;
        const cy = height * 0.54;

        for (let i = 0; i < n; i++) {
          const cx = padX + slotW * (i + 0.5);
          const phaseDeg = preset.crankPinAnglesDeg[i] ?? 0;
          const shaftDeg = ((crankAngle - phaseDeg) % 360 + 360) % 360;
          const shaftRad = (shaftDeg * Math.PI) / 180;
          // In a Wankel engine, the rotor rotates at 1/3 the speed of the eccentric shaft
          const rotorRad = ((crankAngle - phaseDeg) * Math.PI) / 180 / 3;

          // Epitrochoid housing outline (peanut-shaped trochoid)
          ctx.beginPath();
          for (let step = 0; step <= 72; step++) {
            const t = (step / 72) * Math.PI * 2;
            const hx = cx + (housingR * 0.96) * Math.cos(t) + ecc * Math.cos(3 * t) * 0.45;
            const hy = cy + (housingR * 0.8) * Math.sin(t) + ecc * Math.sin(3 * t) * 0.45;
            if (step === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
          ctx.fillStyle = '#070b14';
          ctx.fill();

          // Combustion flash on the right side (spark plug side) once per 360 deg shaft rev
          if (shaftDeg < 110 && ignitionOn && !state.revLimiterCut) {
            const flash = (1 - shaftDeg / 110) * (0.4 + state.engineLoad * 0.6);
            const grad = ctx.createRadialGradient(
              cx + housingR * 0.62,
              cy,
              2,
              cx + housingR * 0.55,
              cy,
              housingR * 0.65
            );
            grad.addColorStop(0, `rgba(255, 247, 205, ${Math.min(0.95, flash * 1.1)})`);
            grad.addColorStop(0.45, `rgba(249, 115, 22, ${Math.min(0.85, flash * 0.85)})`);
            grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
            ctx.fillStyle = grad;
            ctx.fill();
          }

          ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Eccentric rotor center orbits around housing center
          const rx = cx + Math.cos(shaftRad) * ecc;
          const ry = cy + Math.sin(shaftRad) * ecc;

          // Curved triangular Reuleaux rotor
          ctx.beginPath();
          const verts: [number, number][] = [];
          for (let v = 0; v < 3; v++) {
            const a = rotorRad + (v * Math.PI * 2) / 3;
            verts.push([rx + Math.cos(a) * rotorR, ry + Math.sin(a) * rotorR]);
          }
          ctx.moveTo(verts[0][0], verts[0][1]);
          for (let v = 0; v < 3; v++) {
            const p1 = verts[v];
            const p2 = verts[(v + 1) % 3];
            const midX = (p1[0] + p2[0]) / 2;
            const midY = (p1[1] + p2[1]) / 2;
            // Push curve outward slightly for authentic convex rotor flank
            const ctrlX = rx + (midX - rx) * 1.48;
            const ctrlY = ry + (midY - ry) * 1.48;
            ctx.quadraticCurveTo(ctrlX, ctrlY, p2[0], p2[1]);
          }
          ctx.closePath();
          const rGrad = ctx.createRadialGradient(rx - 4, ry - 4, 2, rx, ry, rotorR);
          rGrad.addColorStop(0, '#94a3b8');
          rGrad.addColorStop(0.65, '#475569');
          rGrad.addColorStop(1, '#1e293b');
          ctx.fillStyle = rGrad;
          ctx.fill();
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // Rotor center gear & eccentric shaft pin
          ctx.beginPath();
          ctx.arc(rx, ry, rotorR * 0.28, 0, Math.PI * 2);
          ctx.fillStyle = '#0f172a';
          ctx.fill();
          ctx.strokeStyle = '#f97316';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Spark plugs indicator on right housing wall
          ctx.beginPath();
          ctx.arc(cx + housingR * 0.92, cy - 8, 2.6, 0, Math.PI * 2);
          ctx.arc(cx + housingR * 0.92, cy + 8, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = shaftDeg < 35 && ignitionOn && !state.revLimiterCut ? '#fef08a' : '#64748b';
          ctx.fill();

          // Rotor label
          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`ROTOR ${i + 1}`, cx, 15);
        }

        ctx.restore();
        rafId = requestAnimationFrame(render);
        return;
      }

      const boreScale =
        preset.boreStroke === 'oversquare' ? 1.22 : preset.boreStroke === 'undersquare' ? 0.8 : 1.0;
      const strokeScale =
        preset.boreStroke === 'oversquare' ? 0.76 : preset.boreStroke === 'undersquare' ? 1.24 : 1.0;

      const boreW = Math.min(54, slotW * 0.66 * boreScale, slotW - 4);
      const chamberTop = 26;
      const crankY = height - 34;
      const crankR = Math.min(24, (crankY - chamberTop) * 0.155 * strokeScale);
      const rodLen = Math.max(28, (crankY - chamberTop) * (preset.boreStroke === 'undersquare' ? 0.46 : 0.42));
      const pistonH = Math.min(18, Math.max(10, boreW * 0.45));

      // Crankshaft centerline bar
      ctx.beginPath();
      ctx.moveTo(padX, crankY);
      ctx.lineTo(width - padX, crankY);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 4;
      ctx.stroke();

      for (let i = 0; i < n; i++) {
        const cx = padX + slotW * (i + 0.5);
        const fireDeg = preset.firingAnglesDeg[i] ?? 0;
        const isTwoStroke = preset.strokeCycle === 2;
        const cycleSpan = isTwoStroke ? 360 : 720;

        // 4-stroke: 0..180 PWR, 180..360 EXH, 360..540 INT, 540..720 CMP
        // 2-stroke: 0..180 PWR/EXH, 180..360 INT/CMP (fires every revolution!)
        const cycleDeg = ((crankAngle - fireDeg) % cycleSpan + cycleSpan) % cycleSpan;
        const thetaRad = (cycleDeg * Math.PI) / 180;

        // Crank pin position (TDC at cycleDeg = 0 and 360)
        const pinX = cx + Math.sin(thetaRad) * crankR;
        const pinY = crankY - Math.cos(thetaRad) * crankR;

        // Piston wrist pin Y via exact slider-crank geometry
        const dx = pinX - cx;
        const dy = Math.sqrt(Math.max(1, rodLen * rodLen - dx * dx));
        const wristY = pinY - dy;
        const pistonTopY = wristY - pistonH * 0.65;

        // Cylinder bore walls
        const boreLeft = cx - boreW / 2;
        const boreBottom = crankY - crankR - 4;
        ctx.fillStyle = '#070b14';
        ctx.fillRect(boreLeft, chamberTop, boreW, boreBottom - chamberTop);

        // Combustion chamber fluid / flame fill
        const chamberH = Math.max(4, pistonTopY - chamberTop);
        let fillStyle = 'rgba(56, 189, 248, 0.12)';
        let strokeLabel = 'INT';

        if (cycleDeg < 180) {
          // Power stroke
          strokeLabel = 'PWR';
          const flash = Math.max(0, 1 - cycleDeg / 145);
          const powerIntensity = ignitionOn && !state.revLimiterCut ? 0.35 + state.engineLoad * 0.65 : 0.08;
          const alpha = flash * powerIntensity;
          const grad = ctx.createLinearGradient(cx, chamberTop, cx, pistonTopY);
          grad.addColorStop(0, `rgba(255, 247, 205, ${Math.min(0.95, alpha * 1.15)})`);
          grad.addColorStop(0.35, `rgba(249, 115, 22, ${Math.min(0.9, alpha * 0.95)})`);
          grad.addColorStop(1, `rgba(220, 38, 38, ${alpha * 0.45})`);
          fillStyle = grad as unknown as string;
        } else if (isTwoStroke) {
          // 2-stroke compression & scavenging stroke (180..360)
          strokeLabel = 'CMP';
          const comp = (cycleDeg - 180) / 180;
          fillStyle = `rgba(251, 191, 36, ${0.12 + comp * 0.34})`;
        } else if (cycleDeg < 360) {
          // 4-stroke Exhaust stroke
          strokeLabel = 'EXH';
          const fade = 1 - (cycleDeg - 180) / 180;
          fillStyle = `rgba(148, 163, 184, ${0.12 + fade * 0.22})`;
        } else if (cycleDeg < 540) {
          // 4-stroke Intake stroke
          strokeLabel = 'INT';
          fillStyle = `rgba(56, 189, 248, ${0.14 + state.engineLoad * 0.2})`;
        } else {
          // 4-stroke Compression stroke
          strokeLabel = 'CMP';
          const comp = (cycleDeg - 540) / 180;
          fillStyle = `rgba(251, 191, 36, ${0.12 + comp * 0.34})`;
        }

        ctx.fillStyle = fillStyle;
        ctx.fillRect(boreLeft + 1, chamberTop + 1, boreW - 2, chamberH);

        // Spark plug flash at ignition (0..22 deg)
        if (cycleDeg < 26 && ignitionOn && !state.revLimiterCut) {
          ctx.beginPath();
          ctx.arc(cx, chamberTop + 4, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#fef08a';
          ctx.shadowColor = '#f97316';
          ctx.shadowBlur = 10;
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        // Cylinder bore outline
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(boreLeft, chamberTop, boreW, boreBottom - chamberTop);

        // Connecting rod
        ctx.beginPath();
        ctx.moveTo(cx, wristY);
        ctx.lineTo(pinX, pinY);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(2.5, boreW * 0.11);
        ctx.lineCap = 'round';
        ctx.stroke();

        // Crank journal circle & throw arm
        ctx.beginPath();
        ctx.arc(cx, crankY, crankR * 0.92, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx, crankY);
        ctx.lineTo(pinX, pinY);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pinX, pinY, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#e2e8f0';
        ctx.fill();

        // Piston body
        const pGrad = ctx.createLinearGradient(boreLeft, pistonTopY, boreLeft + boreW, pistonTopY);
        pGrad.addColorStop(0, '#64748b');
        pGrad.addColorStop(0.5, '#cbd5e1');
        pGrad.addColorStop(1, '#475569');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.roundRect(boreLeft + 2, pistonTopY, boreW - 4, pistonH, 3);
        ctx.fill();

        // Piston compression rings
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(boreLeft + 2, pistonTopY + 3.5);
        ctx.lineTo(boreLeft + boreW - 2, pistonTopY + 3.5);
        ctx.moveTo(boreLeft + 2, pistonTopY + 6.5);
        ctx.lineTo(boreLeft + boreW - 2, pistonTopY + 6.5);
        ctx.stroke();

        // Wrist pin dot
        ctx.beginPath();
        ctx.arc(cx, wristY, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();

        // Cylinder index & bank label at top
        const bankTag = preset.layout === 'v' ? (i % 2 === 0 ? 'L' : 'R') : '';
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${i + 1}${bankTag}`, cx, 14);

        // Stroke badge below crankshaft (only if enough room)
        if (slotW >= 34) {
          ctx.fillStyle =
            strokeLabel === 'PWR'
              ? '#fb923c'
              : strokeLabel === 'CMP'
                ? '#fbbf24'
                : strokeLabel === 'INT'
                  ? '#38bdf8'
                  : '#64748b';
          ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText(strokeLabel, cx, height - 6);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [getIgnition, getState, isRotary, preset, slowMo]);

  return (
    <canvas
      ref={canvasRef}
      className="cylinder-canvas"
      aria-label={`Live ${preset.cylinders}-cylinder piston and crankshaft animation`}
      role="img"
    />
  );
}
