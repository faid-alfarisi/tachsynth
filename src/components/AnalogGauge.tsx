import { useEffect, useRef } from 'react';

export interface AnalogGaugeProps {
  label: string;
  unit: string;
  maxValue: number;
  majorStep: number;
  minorPerMajor?: number;
  redlineStart?: number;
  labelDivisor?: number;
  accentColor?: string;
  getValue: () => number;
  getSubText?: () => string;
  getAlert?: () => boolean;
}

const START_ANGLE = Math.PI * 0.75; // 135 deg (bottom-left)
const END_ANGLE = Math.PI * 2.25; // 405 deg (bottom-right)
const SWEEP = END_ANGLE - START_ANGLE;

export function AnalogGauge({
  label,
  unit,
  maxValue,
  majorStep,
  minorPerMajor = 4,
  redlineStart,
  labelDivisor = 1,
  accentColor = '#38bdf8',
  getValue,
  getSubText,
  getAlert,
}: AnalogGaugeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let displayValue = getValue();

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(120, Math.floor(Math.min(rect.width, rect.height || rect.width)));

      if (canvas.width !== Math.floor(size * dpr) || canvas.height !== Math.floor(size * dpr)) {
        canvas.width = Math.floor(size * dpr);
        canvas.height = Math.floor(size * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const r = size * 0.46;

      // Smooth value for fluid digital & needle motion; let digital readout climb past maxValue
      // while pegging the analog needle cleanly just past the end of the dial
      const target = Math.max(0, getValue());
      displayValue += (target - displayValue) * 0.35;
      const clampedRatio = Math.max(0, Math.min(1.03, displayValue / maxValue));
      const alertActive = getAlert ? getAlert() : false;

      // Outer metallic bezel
      const bezelGrad = ctx.createLinearGradient(0, 0, size, size);
      bezelGrad.addColorStop(0, '#334155');
      bezelGrad.addColorStop(0.5, '#0f172a');
      bezelGrad.addColorStop(1, '#1e293b');
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
      ctx.fillStyle = bezelGrad;
      ctx.fill();

      // Dial face
      const faceGrad = ctx.createRadialGradient(cx, cy - r * 0.15, r * 0.08, cx, cy, r);
      faceGrad.addColorStop(0, '#182234');
      faceGrad.addColorStop(0.75, '#0b111e');
      faceGrad.addColorStop(1, '#060911');
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = faceGrad;
      ctx.fill();

      // Subtle inner ring
      ctx.beginPath();
      ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
      ctx.strokeStyle = alertActive ? 'rgba(239, 68, 68, 0.7)' : 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = alertActive ? 2.5 : 1.5;
      ctx.stroke();

      // Background track arc
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.84, START_ANGLE, END_ANGLE);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = r * 0.055;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Redline arc if provided
      if (redlineStart !== undefined && redlineStart < maxValue) {
        const redStartRatio = redlineStart / maxValue;
        const redStartAngle = START_ANGLE + SWEEP * redStartRatio;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.84, redStartAngle, END_ANGLE);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
        ctx.lineWidth = r * 0.06;
        ctx.lineCap = 'butt';
        ctx.stroke();
      }

      // Active value arc
      if (clampedRatio > 0.002) {
        const valAngle = START_ANGLE + SWEEP * Math.min(1, clampedRatio);
        const isRed = redlineStart !== undefined && displayValue >= redlineStart;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.84, START_ANGLE, valAngle);
        ctx.strokeStyle = isRed ? '#ef4444' : accentColor;
        ctx.lineWidth = r * 0.055;
        ctx.lineCap = 'round';
        ctx.shadowColor = isRed ? 'rgba(239, 68, 68, 0.65)' : accentColor;
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Ticks and numbers
      const majorCount = Math.round(maxValue / majorStep);
      const totalSubTicks = majorCount * minorPerMajor;

      for (let i = 0; i <= totalSubTicks; i++) {
        const ratio = i / totalSubTicks;
        const val = ratio * maxValue;
        const angle = START_ANGLE + SWEEP * ratio;
        const isMajor = i % minorPerMajor === 0;
        const isRed = redlineStart !== undefined && val >= redlineStart;

        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const outerR = r * 0.91;
        const innerR = isMajor ? r * 0.77 : r * 0.83;

        ctx.beginPath();
        ctx.moveTo(cx + cos * innerR, cy + sin * innerR);
        ctx.lineTo(cx + cos * outerR, cy + sin * outerR);
        ctx.strokeStyle = isRed
          ? '#ef4444'
          : isMajor
            ? '#e2e8f0'
            : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = isMajor ? 2.2 : 1.1;
        ctx.stroke();

        if (isMajor) {
          const textR = r * 0.63;
          const tx = cx + cos * textR;
          const ty = cy + sin * textR;
          ctx.fillStyle = isRed ? '#f87171' : '#cbd5e1';
          ctx.font = `600 ${Math.max(10, Math.round(size * 0.052))}px "Inter", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const numText = String(Math.round(val / labelDivisor));
          ctx.fillText(numText, tx, ty);
        }
      }

      // Gauge label (top-center)
      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 ${Math.max(9, Math.round(size * 0.042))}px "Inter", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label.toUpperCase(), cx, cy - r * 0.28);

      // Digital readout box (bottom-center, sized to stay clear of start/end tick labels)
      const boxW = r * 0.62;
      const boxH = r * 0.3;
      const boxX = cx - boxW / 2;
      const boxY = cy + r * 0.44;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = alertActive ? '#f87171' : '#f8fafc';
      ctx.font = `700 ${Math.max(14, Math.round(size * 0.082))}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(displayValue)), cx, boxY + boxH * 0.42);

      ctx.fillStyle = '#64748b';
      ctx.font = `600 ${Math.max(8, Math.round(size * 0.032))}px "Inter", system-ui, sans-serif`;
      const sub = getSubText ? getSubText() : unit;
      ctx.fillText(sub, cx, boxY + boxH * 0.8);

      // Needle
      const needleAngle = START_ANGLE + SWEEP * clampedRatio;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(needleAngle);

      ctx.shadowColor = 'rgba(239, 68, 68, 0.55)';
      ctx.shadowBlur = 8;

      ctx.beginPath();
      ctx.moveTo(-r * 0.16, -2.5);
      ctx.lineTo(r * 0.82, -1);
      ctx.lineTo(r * 0.82, 1);
      ctx.lineTo(-r * 0.16, 2.5);
      ctx.closePath();
      ctx.fillStyle = '#f43f5e';
      ctx.fill();

      ctx.restore();

      // Center hub cap
      const hubGrad = ctx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, r * 0.11);
      hubGrad.addColorStop(0, '#475569');
      hubGrad.addColorStop(1, '#0f172a');
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [accentColor, getAlert, getSubText, getValue, label, labelDivisor, majorStep, maxValue, minorPerMajor, redlineStart, unit]);

  return (
    <canvas
      ref={canvasRef}
      className="gauge-canvas"
      aria-label={`${label} gauge in ${unit}`}
      role="img"
    />
  );
}
