import { useEffect, useRef } from 'react';

interface MechanicalOdometerProps {
  getDistanceMeters: () => number;
  unit: 'kmh' | 'mph';
  onReset: () => void;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
const DIGIT_HEIGHT_PX = 24;

/**
 * Classic 4-drum mechanical trip odometer:
 * 3 black drums (whole km / miles: 000..999) + 1 white drum (tenths: 0..9, i.e. 100m / 0.1 mi).
 * Uses true mechanical carryover rolling at 60fps directly on DOM refs (zero React re-renders).
 */
export function MechanicalOdometer({
  getDistanceMeters,
  unit,
  onReset,
}: MechanicalOdometerProps) {
  const drumRefs = useRef<(HTMLDivElement | null)[]>([null, null, null, null]);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const meters = Math.max(0, getDistanceMeters());
      const mainUnits = unit === 'mph' ? meters / 1609.344 : meters / 1000;
      const wrapped = mainUnits % 1000; // 0.0 .. 999.999...

      // Drum 3 (white tenths wheel): rolls continuously
      const tenthsTotal = wrapped * 10;
      const d3 = tenthsTotal % 10;

      // Drum 2 (black ones wheel): rolls smoothly during tenths 9.0 -> 10.0
      const onesInt = Math.floor(wrapped) % 10;
      const onesFrac = d3 >= 9 ? d3 - 9 : 0;
      const d2 = onesInt + onesFrac;

      // Drum 1 (black tens wheel): rolls smoothly when lower wheels are 9.9 -> 10.0
      const tensInt = Math.floor(wrapped / 10) % 10;
      const lower10 = wrapped % 10;
      const tensFrac = lower10 >= 9.9 ? (lower10 - 9.9) * 10 : 0;
      const d1 = tensInt + tensFrac;

      // Drum 0 (black hundreds wheel): rolls smoothly when lower wheels are 99.9 -> 100.0
      const hundredsInt = Math.floor(wrapped / 100) % 10;
      const lower100 = wrapped % 100;
      const hundredsFrac = lower100 >= 99.9 ? (lower100 - 99.9) * 10 : 0;
      const d0 = hundredsInt + hundredsFrac;

      const positions = [d0, d1, d2, d3];
      for (let i = 0; i < 4; i++) {
        const el = drumRefs.current[i];
        if (el) {
          el.style.transform = `translate3d(0, ${-positions[i] * DIGIT_HEIGHT_PX}px, 0)`;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getDistanceMeters, unit]);

  return (
    <div className="odometer-wrap" aria-label="Mechanical Trip Odometer">
      <div className="odometer-housing">
        {[0, 1, 2, 3].map((idx) => {
          const isTenth = idx === 3;
          return (
            <div
              key={idx}
              className={`odo-drum ${isTenth ? 'odo-drum--white' : 'odo-drum--black'}`}
            >
              <div
                className="odo-strip"
                ref={(el) => {
                  drumRefs.current[idx] = el;
                }}
              >
                {DIGITS.map((d, j) => (
                  <span key={j} className="odo-digit">
                    {d}
                  </span>
                ))}
              </div>
              <div className="odo-shade" aria-hidden="true" />
            </div>
          );
        })}
      </div>

      <span className="odo-unit">{unit === 'mph' ? 'MI' : 'KM'}</span>

      <button
        type="button"
        className="odo-reset-pin"
        onClick={onReset}
        title="Reset trip odometer to 000.0"
        aria-label="Reset trip odometer"
      >
        ↺
      </button>
    </div>
  );
}
