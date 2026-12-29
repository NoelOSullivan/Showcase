export type PlayerKind = 'guest' | 'known';
export type HuddleVisibility = 'public' | 'private';
export type HuddleStatus = 'waiting' | 'active';

export type UserRole = 'player' | 'admin' | 'superAdmin';
export type AccountPlan = 'tier1' | 'teamcraft';

export interface Player {
  alias: string;
  kind: PlayerKind;
  userId?: number;
  role?: UserRole;
  plan?: AccountPlan;
  isHost: boolean;
  connected: boolean;
}

export interface HuddleSummary {
  code: string;
  name?: string;
  visibility: HuddleVisibility;
  status: HuddleStatus;
  hostAlias: string;
  players: Player[];
}

export interface HuddleAccessContext {
  kind: PlayerKind;
  role?: UserRole;
  plan?: AccountPlan;
}

export interface HuddleCapabilities {
  canCreatePublicHuddle: boolean;
  canCreatePrivateHuddle: boolean;
  canJoinActiveHuddle: boolean;
  canManageEvents: boolean;
  canAdministerPlatform: boolean;
}