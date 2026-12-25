import { classes } from './classes';
import { SpeakerIcon } from './icons';
import styles from './Volume.module.css';

interface VolumeProps {
  /** 0 to 100. */
  volume: number;
  onChange: (volume: number) => void;
  className?: string;
}

export function Volume({ volume, onChange, className }: VolumeProps) {
  return (
    <div className={classes(styles.volume, className)}>
      <SpeakerIcon size={18} />
      <input
        type="range"
        aria-label="Volume"
        min={0}
        max={100}
        value={volume}
        onChange={(event) => {
          onChange(event.target.valueAsNumber);
        }}
      />
    </div>
  );
}
