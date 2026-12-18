export * from './board';
export { applyAction, createGame, legalActions, replay } from './game';
export { createRandom, type Random, type RandomState, type Seed } from './random';
export {
  CLASSIC_BACKS,
  DIVE_CREATURE,
  type DiveKind,
  IMMEDIATE_KINDS,
  TILE_KINDS,
  type HandKind,
  type ImmediateKind,
  type TileBacksMode,
  type TileKind,
} from './tiles';
export { moveRoutes, type Route } from './routes';
export { DIVE_FACES, DIVE_REACHES } from './dive';
export type * from './types';
export { colorsOf } from './setup';
export { viewFor, type PlayerView } from './view';
export {
  BASE_RULES,
  RULES_PROBLEM_TEXT,
  RULE_VERSIONS,
  ruleOptions,
  rulesProblem,
  type RuleOptions,
  type RuleVersion,
  type RulesSetting,
  type SquidMode,
  type SquidStrength,
} from './rules';
