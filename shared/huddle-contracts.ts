export type UserRole = 'player' | 'admin' | 'superAdmin';

export type AccountPlan = 'free' | 'tier1' | 'tier2' | 'tier3' | 'corporate';

export type GameAccessTier = AccountPlan;

export type PlayerKind = 'guest' | 'code_guest' | 'known';

export type HuddleVisibility = 'public' | 'private';

export type HuddleStatus = 'waiting' | 'active' | 'finished';

export interface Player {
  alias: string;
  kind: PlayerKind;
  userId?: number;
  isHost?: boolean;
  connected?: boolean;
}

export interface HuddleSummary {
  code: string;
  name: string;
  visibility: HuddleVisibility;
  status: HuddleStatus;
  hostAlias: string;
  players: Player[];
  maxPlayers?: number;
}

export interface HuddleCapabilities {
  canCreatePublicHuddle: boolean;
  canCreatePrivateHuddle: boolean;
  canJoinPrivateHuddles: boolean;
  canJoinActiveHuddle: boolean;
  canManageEvents: boolean;
  canAdministerPlatform: boolean;
  canInvite: boolean;
  canManageTeams: boolean;
  canImportCsv: boolean;
  canUseLiveScoreboard: boolean;
  canUseIncognitoWithReveal: boolean;
  canUseCustomBranding: boolean;
  canUseCustomEventCodes: boolean;
  showsAds: boolean;
  maxGameAccessTier: GameAccessTier;
  libraryOptionLimit: number | null;
  maxPlayersPerHuddle: number;
  maxConcurrentHostedHuddles: number;
}

export interface PlanCapabilities extends HuddleCapabilities {
  label: string;
}

export interface GuestCapabilities extends HuddleCapabilities {
  label: string;
  canJoinPublicHuddles: boolean;
}

export const DEFAULT_ACCOUNT_PLAN: AccountPlan = 'free';

export const ACCOUNT_PLANS: readonly AccountPlan[] = [
  'free',
  'tier1',
  'tier2',
  'tier3',
  'corporate',
];

export const TIER_RANK: Record<GameAccessTier, number> = {
  free: 0,
  tier1: 1,
  tier2: 2,
  tier3: 3,
  corporate: 4,
};

export const GUEST_CAPABILITIES: GuestCapabilities = {
  label: 'Guest',
  showsAds: true,
  canInvite: false,
  canCreatePublicHuddle: true,
  canCreatePrivateHuddle: false,
  canJoinPublicHuddles: true,
  canJoinPrivateHuddles: false,
  canJoinActiveHuddle: false,
  canManageEvents: false,
  canAdministerPlatform: false,
  canManageTeams: false,
  canImportCsv: false,
  canUseLiveScoreboard: false,
  canUseIncognitoWithReveal: false,
  canUseCustomBranding: false,
  canUseCustomEventCodes: false,
  maxGameAccessTier: 'free',
  libraryOptionLimit: 1,
  maxPlayersPerHuddle: 6,
  maxConcurrentHostedHuddles: 1,
};

export const PLAN_CAPABILITIES: Record<AccountPlan, PlanCapabilities> = {
  free: {
    label: 'Free (Email + Ads)',
    showsAds: true,
    canInvite: false,
    canCreatePublicHuddle: true,
    canCreatePrivateHuddle: false,
    canJoinPrivateHuddles: true,
    canJoinActiveHuddle: false,
    canManageEvents: false,
    canAdministerPlatform: false,
    canManageTeams: false,
    canImportCsv: false,
    canUseLiveScoreboard: false,
    canUseIncognitoWithReveal: false,
    canUseCustomBranding: false,
    canUseCustomEventCodes: false,
    maxGameAccessTier: 'free',
    libraryOptionLimit: 2,
    maxPlayersPerHuddle: 8,
    maxConcurrentHostedHuddles: 1,
  },
  tier1: {
    label: 'Tier 1',
    showsAds: false,
    canInvite: true,
    canCreatePublicHuddle: true,
    canCreatePrivateHuddle: true,
    canJoinPrivateHuddles: true,
    canJoinActiveHuddle: true,
    canManageEvents: false,
    canAdministerPlatform: false,
    canManageTeams: true,
    canImportCsv: false,
    canUseLiveScoreboard: true,
    canUseIncognitoWithReveal: false,
    canUseCustomBranding: false,
    canUseCustomEventCodes: false,
    maxGameAccessTier: 'tier1',
    libraryOptionLimit: 10,
    maxPlayersPerHuddle: 16,
    maxConcurrentHostedHuddles: 2,
  },
  tier2: {
    label: 'Tier 2',
    showsAds: false,
    canInvite: true,
    canCreatePublicHuddle: true,
    canCreatePrivateHuddle: true,
    canJoinPrivateHuddles: true,
    canJoinActiveHuddle: true,
    canManageEvents: true,
    canAdministerPlatform: false,
    canManageTeams: true,
    canImportCsv: true,
    canUseLiveScoreboard: true,
    canUseIncognitoWithReveal: true,
    canUseCustomBranding: false,
    canUseCustomEventCodes: false,
    maxGameAccessTier: 'tier2',
    libraryOptionLimit: 50,
    maxPlayersPerHuddle: 24,
    maxConcurrentHostedHuddles: 4,
  },
  tier3: {
    label: 'Tier 3',
    showsAds: false,
    canInvite: true,
    canCreatePublicHuddle: true,
    canCreatePrivateHuddle: true,
    canJoinPrivateHuddles: true,
    canJoinActiveHuddle: true,
    canManageEvents: true,
    canAdministerPlatform: false,
    canManageTeams: true,
    canImportCsv: true,
    canUseLiveScoreboard: true,
    canUseIncognitoWithReveal: true,
    canUseCustomBranding: true,
    canUseCustomEventCodes: false,
    maxGameAccessTier: 'tier3',
    libraryOptionLimit: null,
    maxPlayersPerHuddle: 40,
    maxConcurrentHostedHuddles: 8,
  },
  corporate: {
    label: 'Corporate',
    showsAds: false,
    canInvite: true,
    canCreatePublicHuddle: true,
    canCreatePrivateHuddle: true,
    canJoinPrivateHuddles: true,
    canJoinActiveHuddle: true,
    canManageEvents: true,
    canAdministerPlatform: false,
    canManageTeams: true,
    canImportCsv: true,
    canUseLiveScoreboard: true,
    canUseIncognitoWithReveal: true,
    canUseCustomBranding: true,
    canUseCustomEventCodes: true,
    maxGameAccessTier: 'corporate',
    libraryOptionLimit: null,
    maxPlayersPerHuddle: 100,
    maxConcurrentHostedHuddles: 25,
  },
};

export function normalizeAccountPlan(
  raw: unknown,
  fallback: AccountPlan = DEFAULT_ACCOUNT_PLAN
): AccountPlan {
  if (
    raw === 'free' ||
    raw === 'tier1' ||
    raw === 'tier2' ||
    raw === 'tier3' ||
    raw === 'corporate'
  ) {
    return raw;
  }
  return fallback;
}

export function normalizePlayerKind(raw: unknown): PlayerKind {
  if (raw === 'known' || raw === 'code_guest' || raw === 'guest') {
    return raw;
  }
  return 'guest';
}

export function getPlanCapabilities(plan: AccountPlan): PlanCapabilities {
  return PLAN_CAPABILITIES[plan] ?? PLAN_CAPABILITIES[DEFAULT_ACCOUNT_PLAN];
}

export function canAccessGameTier(
  effectiveTier: GameAccessTier,
  requiredGameTier: GameAccessTier
): boolean {
  return TIER_RANK[effectiveTier] >= TIER_RANK[requiredGameTier];
}