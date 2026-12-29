import type {
  AccountPlan,
  HuddleAccessContext,
  HuddleCapabilities,
  HuddleSummary,
  HuddleVisibility,
  UserRole,
} from '../shared/huddle-contracts';

export function resolveHuddleCapabilities(ctx: HuddleAccessContext): HuddleCapabilities {
  const role: UserRole = ctx.role ?? 'player';
  const plan: AccountPlan = ctx.plan ?? 'tier1';

  const isPrivilegedRole = role === 'admin' || role === 'superAdmin';
  const isSuperAdmin = role === 'superAdmin';
  const isKnownAccount = ctx.kind === 'known';

  return {
    canCreatePublicHuddle: isKnownAccount || isPrivilegedRole,
    canCreatePrivateHuddle: isPrivilegedRole || (isKnownAccount && plan === 'teamcraft'),
    canJoinActiveHuddle: isPrivilegedRole || (isKnownAccount && plan === 'teamcraft'),
    canManageEvents: isPrivilegedRole,
    canAdministerPlatform: isSuperAdmin,
  };
}

export function canCreateHuddleWithVisibility(
  ctx: HuddleAccessContext,
  visibility: HuddleVisibility
): { allowed: boolean; reason?: string } {
  const caps = resolveHuddleCapabilities(ctx);
  if (visibility === 'private' && !caps.canCreatePrivateHuddle) {
    return {
      allowed: false,
      reason: 'Private huddles require a Teamcraft account or admin privileges.',
    };
  }
  if (visibility === 'public' && !caps.canCreatePublicHuddle) {
    return {
      allowed: false,
      reason: 'Sign in with an account to create a public huddle.',
    };
  }
  return { allowed: true };
}

export function canJoinHuddle(
  ctx: HuddleAccessContext,
  huddle: Pick<HuddleSummary, 'status' | 'visibility'>
): { allowed: boolean; reason?: string } {
  const caps = resolveHuddleCapabilities(ctx);
  if (huddle.status === 'active' && !caps.canJoinActiveHuddle) {
    return {
      allowed: false,
      reason: 'This huddle is already active and requires a Teamcraft plan or host invite.',
    };
  }
  return { allowed: true };
}