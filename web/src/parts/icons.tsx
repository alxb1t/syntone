/** The design's icons: strokes in the colour of the text, on a grid of 24. A name is given by the control. */

import type { ReactNode, SVGProps } from 'react';

interface IconProps {
  size: number;
}

function Icon({ size, ...rest }: IconProps & SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    />
  );
}

/** Small icons have a heavier stroke, so that they look as strong as the large ones. */
const outline = (size: number) => (size > 16 ? 1.8 : 2);

export function HeartIcon({ size, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Icon size={size} strokeWidth={outline(size)} fill={filled ? 'currentColor' : 'none'}>
      <path d="M12 20s-7-4.4-7-9.6A4 4 0 0 1 12 7.6a4 4 0 0 1 7 2.8C19 15.6 12 20 12 20z" />
    </Icon>
  );
}

export function NotForMeIcon({ size }: IconProps) {
  return (
    <Icon size={size} strokeWidth={outline(size)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </Icon>
  );
}

export function PlayIcon({ size }: IconProps) {
  return (
    <Icon size={size} strokeWidth="1.5" fill="currentColor">
      <path d="M9 6v12l10-6z" />
    </Icon>
  );
}

export function PauseIcon({ size }: IconProps) {
  return (
    <Icon size={size} stroke="none" fill="currentColor">
      <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
      <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
    </Icon>
  );
}

function SkipIcon({ size, children }: IconProps & { children: ReactNode }) {
  return (
    <Icon size={size} strokeWidth="2" fill="currentColor">
      {children}
    </Icon>
  );
}

export function PreviousIcon({ size }: IconProps) {
  return (
    <SkipIcon size={size}>
      <path d="M6 6v12" />
      <path d="M19 6.5v11L10 12z" />
    </SkipIcon>
  );
}

export function NextIcon({ size }: IconProps) {
  return (
    <SkipIcon size={size}>
      <path d="M18 6v12" />
      <path d="M5 6.5v11l9-5.5z" />
    </SkipIcon>
  );
}

export function SpeakerIcon({ size }: IconProps) {
  return (
    <Icon size={size} strokeWidth="1.8">
      <path d="M4 10v4h3l4 3.5v-11L7 10z" />
      <path d="M15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10" />
    </Icon>
  );
}

export function ChevronIcon({ size }: IconProps) {
  return (
    <Icon size={size} strokeWidth="2">
      <path d="M6 9l6 6 6-6" />
    </Icon>
  );
}

export function TickIcon({ size }: IconProps) {
  return (
    <Icon size={size} strokeWidth={size > 16 ? 2 : 2.4}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

export function CrossIcon({ size }: IconProps) {
  return (
    <Icon size={size} strokeWidth="2.4">
      <path d="M7 7l10 10M17 7L7 17" />
    </Icon>
  );
}
