import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

/** The same curve as the CSS motion system, so numbers land with the panels. */
export const EASE_OUT: [number, number, number, number] = [0.22, 0.61, 0.36, 1];

/**
 * A count that travels to its new value instead of replacing it.
 *
 * The first render shows the final number — the count is feedback for a change
 * the worker just caused, not an entrance effect on page load.
 */
export function AnimatedNumber({ value, className }: {
  value: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const previous = useRef(value);

  useEffect(() => {
    if (reduce) {
      previous.current = value;
      setShown(value);
      return;
    }
    const controls = animate(previous.current, value, {
      duration: 0.55,
      ease: EASE_OUT,
      onUpdate: (latest) => setShown(Math.round(latest)),
    });
    previous.current = value;
    return () => controls.stop();
  }, [reduce, value]);

  return <span className={className}>{shown.toLocaleString()}</span>;
}
