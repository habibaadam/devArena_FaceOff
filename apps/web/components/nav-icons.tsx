import type { ComponentType, ReactNode } from 'react';

/// The props a navigation icon takes. Matches the subset of the lucide call
/// signature the shell already used, so an icon here is a drop-in for one there.
export interface NavIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  'aria-hidden'?: boolean;
}
export type NavIcon = ComponentType<NavIconProps>;

/// One grammar for the whole set: a 20-unit grid, round caps and joins, no
/// fills, and shapes built from the same rounded rectangles and short strokes.
/// They take their colour from `currentColor`, so the rail's active and idle
/// states colour them with no extra work.
function icon(paths: ReactNode): NavIcon {
  return function Icon({ size = 18, strokeWidth = 1.5, className, ...rest }: NavIconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        focusable="false"
        aria-hidden={rest['aria-hidden'] ?? true}
      >
        {paths}
      </svg>
    );
  };
}

/// Four panels of different sizes: the dashboard is an overview of unequal parts.
export const DashboardIcon = icon(
  <>
    <rect x="3" y="3" width="6" height="6" rx="1.5" />
    <rect x="11" y="3" width="6" height="4" rx="1.5" />
    <rect x="3" y="11" width="6" height="4" rx="1.5" />
    <rect x="11" y="9" width="6" height="8" rx="1.5" />
  </>,
);

export const TrophyIcon = icon(
  <>
    <path d="M6 3h8v4a4 4 0 0 1-8 0V3Z" />
    <path d="M6 5H3.5v1A2.5 2.5 0 0 0 6 8.5M14 5h2.5v1A2.5 2.5 0 0 1 14 8.5M10 11v3M7 17h6" />
  </>,
);

export const TeamIcon = icon(
  <>
    <circle cx="7.5" cy="7" r="2.8" />
    <circle cx="14" cy="8" r="2.2" />
    <path d="M2.5 16c.4-2.6 2.4-4 5-4s4.6 1.4 5 4M13 12.2c2.2-.2 3.9.9 4.5 3.4" />
  </>,
);

export const WrenchIcon = icon(
  <path d="M12.8 3.6a3.6 3.6 0 0 0-3.4 4.7l-5.3 5.3a1.7 1.7 0 0 0 2.4 2.4l5.3-5.3a3.6 3.6 0 0 0 4.7-3.4l-2.3 2.3-2-.5-.5-2 2.3-2.3-.2-.2Z" />,
);
