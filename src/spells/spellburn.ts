/**
 * Spellburn Module
 *
 * Pure functions for wizard/elf spellburn mechanics.
 * Spellburn allows casters to temporarily sacrifice ability scores for
 * bonuses to spell checks. Strength, Agility and Stamina by default; a
 * homebrew or module class can pass its own list of burnable abilities.
 */

import type { SpellburnCommitment } from "../types/spells.js";
import type { AbilityScores, AbilityScore } from "../types/character.js";
import type { DCCAbilityId } from "../types/system.js";
import { DCC_ABILITIES, DCC_ABILITY_IDS } from "../types/system.js";
import { DEFAULT_SPELLBURN_ABILITIES, totalSpellburn } from "../types/spells.js";

// =============================================================================
// Spellburn Validation
// =============================================================================

/**
 * Result of validating a spellburn commitment
 */
export interface SpellburnValidationResult {
  /** Whether the spellburn is valid */
  valid: boolean;

  /** Error messages if invalid */
  errors: string[];

  /** Warning messages (valid but potentially problematic) */
  warnings: string[];
}

/**
 * Validate that a spellburn commitment is possible given current ability scores.
 *
 * Rules:
 * - Cannot burn more than the current score (an ability may be burned all
 *   the way to 0). Per DCC RAW this is permitted and is potentially lethal:
 *   burning Stamina to 0 kills the caster.
 * - Can only burn from the caster's burnable abilities (Strength, Agility
 *   and Stamina unless `burnable` says otherwise)
 *
 * @param abilities - The caster's current ability scores
 * @param commitment - Points to burn per ability
 * @param burnable - Abilities this caster may burn. Defaults to
 *   `DEFAULT_SPELLBURN_ABILITIES`.
 */
export function validateSpellburn(
  abilities: AbilityScores,
  commitment: SpellburnCommitment,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): SpellburnValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const ability of committedAbilities(commitment)) {
    const burn = commitment[ability] ?? 0;
    const name = abilityName(ability);

    if (burn < 0) {
      errors.push(`Cannot burn negative ${name}`);
      continue;
    }

    if (burn === 0) {
      continue;
    }

    if (!burnable.includes(ability)) {
      errors.push(`Cannot burn ${name}: not a spellburn ability for this caster`);
      continue;
    }

    const current = abilities[ability].current;
    const maxBurn = current; // RAW: an ability may be burned to 0 (lethal)

    if (burn > maxBurn) {
      errors.push(`Cannot burn ${String(burn)} ${name} (current: ${String(current)}, max burn: ${String(maxBurn)})`);
    }

    // Warn if burning to dangerous levels
    if (current - burn <= 3) {
      warnings.push(`Burning ${String(burn)} ${name} will reduce it to ${String(current - burn)}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Get the maximum spellburn possible for each burnable ability
 *
 * @param burnable - Abilities to include. Defaults to `DEFAULT_SPELLBURN_ABILITIES`.
 */
export function getMaxSpellburn(
  abilities: AbilityScores,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): SpellburnCommitment {
  // RAW: an ability may be burned all the way to 0, so the maximum burn is
  // the full current score (clamped at 0 to guard malformed input).
  const max: SpellburnCommitment = {};
  for (const ability of burnable) {
    max[ability] = Math.max(0, abilities[ability].current);
  }
  return max;
}

/**
 * Get total maximum spellburn across all burnable abilities
 *
 * @param burnable - Abilities to include. Defaults to `DEFAULT_SPELLBURN_ABILITIES`.
 */
export function getTotalMaxSpellburn(
  abilities: AbilityScores,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): number {
  return totalSpellburn(getMaxSpellburn(abilities, burnable));
}

// =============================================================================
// Spellburn Application
// =============================================================================

/**
 * Apply spellburn to ability scores.
 * Returns new ability scores with reduced current values for every ability
 * in the commitment.
 *
 * Note: This function does NOT validate - call validateSpellburn first.
 */
export function applySpellburn(
  abilities: AbilityScores,
  commitment: SpellburnCommitment
): AbilityScores {
  return mapAbilities(abilities, (ability, score) =>
    applyBurnToAbility(score, commitment[ability] ?? 0)
  );
}

/**
 * Apply burn to a single ability score
 */
function applyBurnToAbility(ability: AbilityScore, burn: number): AbilityScore {
  if (burn === 0) {
    return { ...ability };
  }

  // RAW: spellburn may reduce an ability to 0 (lethal). Clamp at 0 only to
  // guard against a commitment larger than the current score.
  return {
    current: Math.max(0, ability.current - burn),
    max: ability.max,
  };
}

// =============================================================================
// Spellburn Recovery
// =============================================================================

/**
 * Recover spellburn damage (1 point per day per ability).
 * Returns new ability scores with recovered values.
 *
 * @param burnable - Abilities to recover. Defaults to `DEFAULT_SPELLBURN_ABILITIES`;
 *   pass the same list the caster burns from.
 */
export function recoverSpellburn(
  abilities: AbilityScores,
  pointsPerAbility = 1,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): AbilityScores {
  return mapAbilities(abilities, (ability, score) =>
    burnable.includes(ability) ? recoverAbility(score, pointsPerAbility) : { ...score }
  );
}

/**
 * Recover a single ability score
 */
function recoverAbility(ability: AbilityScore, points: number): AbilityScore {
  if (ability.current >= ability.max) {
    return { ...ability };
  }

  return {
    current: Math.min(ability.max, ability.current + points),
    max: ability.max,
  };
}

/**
 * Fully recover all spellburn damage.
 * Restores every burnable ability to its max value.
 *
 * @param burnable - Abilities to recover. Defaults to `DEFAULT_SPELLBURN_ABILITIES`;
 *   pass the same list the caster burns from.
 */
export function fullyRecoverSpellburn(
  abilities: AbilityScores,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): AbilityScores {
  return mapAbilities(abilities, (ability, score) =>
    burnable.includes(ability) ? { current: score.max, max: score.max } : { ...score }
  );
}

/**
 * Get the current spellburn damage (difference between max and current)
 * for each burnable ability.
 *
 * @param burnable - Abilities to include. Defaults to `DEFAULT_SPELLBURN_ABILITIES`;
 *   pass the same list the caster burns from.
 */
export function getSpellburnDamage(
  abilities: AbilityScores,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): SpellburnCommitment {
  const damage: SpellburnCommitment = {};
  for (const ability of burnable) {
    damage[ability] = Math.max(0, abilities[ability].max - abilities[ability].current);
  }
  return damage;
}

/**
 * Check if any spellburn damage remains on a burnable ability
 *
 * @param burnable - Abilities to check. Defaults to `DEFAULT_SPELLBURN_ABILITIES`;
 *   pass the same list the caster burns from.
 */
export function hasSpellburnDamage(
  abilities: AbilityScores,
  burnable: readonly DCCAbilityId[] = DEFAULT_SPELLBURN_ABILITIES
): boolean {
  return burnable.some((ability) => abilities[ability].current < abilities[ability].max);
}

// =============================================================================
// Helpers
// =============================================================================

/** The abilities a commitment names, in standard DCC order. */
function committedAbilities(commitment: SpellburnCommitment): DCCAbilityId[] {
  return DCC_ABILITY_IDS.filter((ability) => commitment[ability] !== undefined);
}

/** An ability's full name, for messages. */
function abilityName(ability: DCCAbilityId): string {
  return DCC_ABILITIES.find((definition) => definition.id === ability)?.name ?? ability;
}

/** Build a new AbilityScores record, transforming each score. */
function mapAbilities(
  abilities: AbilityScores,
  transform: (ability: DCCAbilityId, score: AbilityScore) => AbilityScore
): AbilityScores {
  return {
    str: transform("str", abilities.str),
    agl: transform("agl", abilities.agl),
    sta: transform("sta", abilities.sta),
    per: transform("per", abilities.per),
    int: transform("int", abilities.int),
    lck: transform("lck", abilities.lck),
  };
}
