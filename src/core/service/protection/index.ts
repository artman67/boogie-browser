// The extra checks for a library shared with someone who uses Eagle: what their Eagle has seen of
// our changes and re-sending them while it runs (protection.ts), the decisions as pure functions
// (judge.ts), their clock (clock.ts), and logging outside writes that may have put an old copy
// over ours (outside.ts). See protection.ts for the whole story.
export { EagleProtection, PROTECTION_TIMING, type ProtectionIO } from './protection';
export { CLOCK_RULES } from './clock';
