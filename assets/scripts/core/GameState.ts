/**
 * Round states used by stage 1. Home, pause and result screens are stage 2.
 * READY: waiting for the first tap, which starts the round.
 * RUNNING: the round is being played.
 * GAME_OVER: the core reached 0 HP. The next tap starts a new round.
 */
export type RoundState = 'READY' | 'RUNNING' | 'GAME_OVER';
