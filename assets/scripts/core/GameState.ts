/**
 * Screens / states.
 * HOME: title screen with the start button.
 * RUNNING: the round is being played.
 * PAUSED: the round is frozen (pause button or app went to background).
 * RESULT: the core reached 0 HP; shows the round summary.
 */
export type GameState = 'HOME' | 'RUNNING' | 'PAUSED' | 'RESULT';

/** Stage 1 name kept as an alias. */
export type RoundState = GameState;
