import type {
  AccountPlan,
  GameAccessTier,
  HuddleVisibility,
  PlayerKind,
  UserRole,
} from '../shared/huddle-contracts';
import {
  canAccessGameTier,
  getPlanCapabilities,
  GUEST_CAPABILITIES,
} from '../shared/huddle-contracts';

export interface HuddleAccessSubject {
  kind: PlayerKind;
  role?: UserRole;
  plan?: AccountPlan;
}

export interface HuddleTargetLike {
  visibility: HuddleVisibility;
  code?: string;
}

export interface AccessDecision {
  allowed: boolean;
  reason?: string;
}

function isPrivilegedStaff(role?: UserRole): boolean {
  return role === 'admin' || role === 'superAdmin';
}

function getEffectiveGameTier(subject: HuddleAccessSubject): GameAccessTier {
  if (isPrivilegedStaff(subject.role)) {
    return 'corporate';
  }
  if (subject.kind !== 'known') {
    return GUEST_CAPABILITIES.maxGameAccessTier;
  }
  return getPlanCapabilities(subject.plan ?? 'free').maxGameAccessTier;
}

export function canCreateHuddleWithVisibility(
  subject: HuddleAccessSubject,
  visibility: HuddleVisibility
): AccessDecision {
  if (isPrivilegedStaff(subject.role)) {
    return { allowed: true };
  }

  if (subject.kind === 'code_guest') {
    return {
      allowed: false,
      reason: 'Huddle code holders join directly by code rather than creating a new huddle.',
    };
  }

  if (subject.kind === 'guest') {
    if (visibility === 'private' || !GUEST_CAPABILITIES.canCreatePrivateHuddle) {
      return {
        allowed: false,
        reason: 'Guests can only create a public huddle. Create an account for private huddles.',
      };
    }
    return { allowed: GUEST_CAPABILITIES.canCreatePublicHuddle };
  }

  const caps = getPlanCapabilities(subject.plan ?? 'free');

  if (visibility === 'private' && !caps.canCreatePrivateHuddle) {
    return {
      allowed: false,
      reason: `Your ${caps.label} plan does not include private huddles. Upgrade to Tier 1 or higher.`,
    };
  }

  if (visibility === 'public' && !caps.canCreatePublicHuddle) {
    return {
      allowed: false,
      reason: `Your ${caps.label} plan does not include creating public huddles.`,
    };
  }

  return { allowed: true };
}

export function canJoinHuddle(
  subject: HuddleAccessSubject,
  huddle: HuddleTargetLike,
  options?: { hasHuddleCode?: boolean }
): AccessDecision {
  if (isPrivilegedStaff(subject.role)) {
    return { allowed: true };
  }

  if (subject.kind === 'code_guest' || options?.hasHuddleCode) {
    return { allowed: true };
  }

  if (huddle.visibility === 'public') {
    return { allowed: true };
  }

  if (subject.kind === 'guest') {
    return {
      allowed: false,
      reason: 'Enter a huddle code to join a private huddle directly.',
    };
  }

  const caps = getPlanCapabilities(subject.plan ?? 'free');
  if (!caps.canJoinPrivateHuddles) {
    return {
      allowed: false,
      reason: `Your ${caps.label} plan cannot join private huddles.`,
    };
  }

  return { allowed: true };
}

export function canUseCustomEventCodes(subject: HuddleAccessSubject): boolean {
  if (subject.kind !== 'known') {
    return false;
  }
  if (isPrivilegedStaff(subject.role)) {
    return true;
  }
  return getPlanCapabilities(subject.plan ?? 'free').canUseCustomEventCodes;
}

export function canLaunchGameType(
  subject: HuddleAccessSubject,
  requiredGameTier: GameAccessTier
): AccessDecision {
  const effectiveTier = getEffectiveGameTier(subject);
  if (canAccessGameTier(effectiveTier, requiredGameTier)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `This game mode requires the ${requiredGameTier} tier or higher.`,
  };
}