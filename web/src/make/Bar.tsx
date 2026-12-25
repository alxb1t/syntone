import styles from './Make.module.css';

interface BarProps {
  /** From 0 to 1. */
  share: number;
  label: string;
  className?: string;
}

export function Bar({ share, label, className }: BarProps) {
  const width = `${String(Math.min(share, 1) * 100)}%`;
  return (
    <div role="img" aria-label={label} className={className ?? styles.bar}>
      <div style={{ width }} />
    </div>
  );
}
