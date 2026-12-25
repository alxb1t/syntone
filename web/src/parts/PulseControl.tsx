import type { ComponentProps } from 'react';

import { classes } from './classes';
import { Control } from './Control';
import styles from './PulseControl.module.css';

/** The strengths, by the names they have in the library. */
export const PULSE_STRENGTHS = ['Off', 'Low', 'Medium', 'High'] as const;
export type PulseStrength = (typeof PULSE_STRENGTHS)[number];

interface PulseControlProps {
  strength: PulseStrength;
  onChange: (strength: PulseStrength) => void;
  disabled?: boolean;
  className?: string;
}

/** It is as wide as its place. The word `Pulse` beside it is the page's. */
export function PulseControl({ strength, onChange, disabled, className }: PulseControlProps) {
  return (
    <PulseSteps className={className}>
      {PULSE_STRENGTHS.map((step) => (
        <PulseStep
          key={step}
          on={step === strength}
          disabled={disabled}
          onClick={() => {
            if (step !== strength) onChange(step);
          }}
        >
          {step}
        </PulseStep>
      ))}
    </PulseSteps>
  );
}

/** What the steps stand in. Pages use `PulseControl`; the sample page shows single steps. */
export function PulseSteps({ className, ...rest }: ComponentProps<'div'>) {
  return (
    <div role="group" aria-label="Pulse" {...rest} className={classes(styles.steps, className)} />
  );
}

export function PulseStep({ on, ...rest }: ComponentProps<'button'> & { on: boolean }) {
  return <Control {...rest} aria-pressed={on} className={styles.step} />;
}
