/**
 * Screens / states.
 * HOME: title screen with the start button.
 * RUNNING: the round is being played.
 * PAUSED: the round is frozen (pause button or app went to background).
 * RESULT: the core reached 0 HP; shows the round summary.
 */
/** SKINS: skin shop / selection screen opened from home (stage 3). */
/** CHOICE: roguelike item choice; the battle is frozen while choosing. */
export type GameState = 'HOME' | 'RUNNING' | 'PAUSED' | 'RESULT' | 'SKINS' | 'CHOICE';

/** Stage 1 name kept as an alias. */
export type RoundState = GameState;
