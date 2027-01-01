import { Field } from '../parts';
import { useMost } from '../session/useSession';
import styles from './Make.module.css';
import { amount, LEAST_AMOUNT } from './numbers';

interface AmountFieldProps {
  id: string;
  /** As it is typed; `amount` reads it. */
  value: string;
  onChange: (typed: string) => void;
  /** `an hour` */
  after?: string;
}

/** Dollars, in steps of 5 cents, up to the most that the server takes. */
export function AmountField({ id, value, onChange, after }: AmountFieldProps) {
  const most = useMost().amount;
  return (
    <span className={styles.amount}>
      $
      <Field
        id={id}
        type="number"
        min={LEAST_AMOUNT}
        max={most}
        step={LEAST_AMOUNT}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onBlur={() => {
          const dollars = amount(value, most);
          if (dollars !== null) onChange(dollars.toFixed(2));
        }}
      />
      {after}
    </span>
  );
}
