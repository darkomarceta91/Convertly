import type { Transition } from 'framer-motion';

/**
 * Shared motion tokens for CONVERTLY.
 * Every transition uses crisp, restrained deceleration or tightly damped
 * springs so motion clarifies state changes without ever delaying work.
 */
export const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const EASE_IN_OUT_SMOOTH: [number, number, number, number] = [0.4, 0, 0.2, 1];

export const SPRING_CONTROL: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 38,
  mass: 0.7,
};

export const SPRING_SOFT: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 32,
  mass: 0.85,
};

export const PAGE_TRANSITION: Transition = {
  duration: 0.26,
  ease: EASE_OUT_EXPO,
};

export const FAST_TRANSITION: Transition = {
  duration: 0.18,
  ease: EASE_OUT_EXPO,
};
