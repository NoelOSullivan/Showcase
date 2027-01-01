import { computed, Injectable, signal } from '@angular/core';
import {
  ACCOUNT_PLANS,
  canAccessGameTier,
  DEFAULT_ACCOUNT_PLAN,
  getPlanCapabilities,
  GUEST_CAPABILITIES,
  normalizeAccountPlan,
  normalizePlayerKind,
  type AccountPlan,
  type GameAccessTier,
  type HuddleCapabilities,
  type HuddleSummary,
  type PlayerKind,
  type UserRole,
} from '../../../../shared/huddle-contracts';

export type { AccountPlan, UserRole };

export type SessionTrack = AccountPlan | 'guest' | 'event' | 'known';

export interface SessionAccount {
  id: number | string;
  username: string;
  displayAlias: string;
  email?: string;
  role?: UserRole;
  plan?: AccountPlan;
}

export interface SessionIdentity {
  alias: string;
  kind: PlayerKind;
  userId?: number | string;
  username?: string;
  email?: string;
  role: UserRole;
  plan: AccountPlan;
  eventCode?: string;
  track?: SessionTrack;
}

export interface AliasCheckResult {
  available: boolean;
  alias?: string;
  error?: string;
}

export interface PersistedSessionState extends SessionIdentity {
  activeHuddleCode?: string;
}

const SESSION_STORAGE_KEY = 'huddle.session.v1';

const VALID_PLANS: ReadonlySet<AccountPlan> = new Set<AccountPlan>(ACCOUNT_PLANS);

function normalizeRole(raw: unknown): UserRole {
  if (raw === 'admin' || raw === 'superAdmin' || raw === 'player') {
    return raw;
  }
  return 'player';
}

function normalizeUserIdValue(raw: unknown): number | string | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const trimmed = raw.trim();
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) && String(numeric) === trimmed ? numeric : trimmed;
  }
  return undefined;
}

function readPersistedState(): PersistedSessionState | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedSessionState>;
    const alias = typeof parsed.alias === 'string' ? parsed.alias.trim() : '';
    const kind = normalizePlayerKind(parsed.kind);
    const role = normalizeRole(parsed.role);
    const plan = normalizeAccountPlan(parsed.plan, DEFAULT_ACCOUNT_PLAN);
    const userId = normalizeUserIdValue(parsed.userId);
    const username =
      typeof parsed.username === 'string' && parsed.username.trim()
        ? parsed.username.trim()
        : undefined;
    const email =
      typeof parsed.email === 'string' && parsed.email.trim()
        ? parsed.email.trim()
        : undefined;
    const eventCode =
      typeof parsed.eventCode === 'string' && parsed.eventCode.trim()
        ? parsed.eventCode.trim().toUpperCase()
        : undefined;
    const activeHuddleCode =
      typeof parsed.activeHuddleCode === 'string' && parsed.activeHuddleCode.trim()
        ? parsed.activeHuddleCode.trim().toUpperCase()
        : undefined;
    const track =
      parsed.track === 'guest' ||
      parsed.track === 'event' ||
      parsed.track === 'known' ||
      parsed.track === 'free' ||
      parsed.track === 'tier1' ||
      parsed.track === 'tier2' ||
      parsed.track === 'tier3' ||
      parsed.track === 'corporate'
        ? parsed.track
        : undefined;

    return {
      alias,
      kind,
      role,
      plan,
      ...(userId !== undefined ? { userId } : {}),
      ...(username !== undefined ? { username } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(eventCode !== undefined ? { eventCode } : {}),
      ...(activeHuddleCode !== undefined ? { activeHuddleCode } : {}),
      ...(track !== undefined ? { track } : {}),
    };
  } catch {
    return null;
  }
}

function writePersistedState(state: PersistedSessionState | null): void {
  try {
    if (!state) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

@Injectable({
  providedIn: 'root',
})
export class SessionService {
  private readonly initial = readPersistedState();

  readonly alias = signal<string>(this.initial?.alias ?? '');
  readonly kind = signal<PlayerKind>(this.initial?.kind ?? 'guest');
  readonly userId = signal<number | string | undefined>(this.initial?.userId);
  readonly username = signal<string | undefined>(this.initial?.username);
  readonly email = signal<string | undefined>(this.initial?.email);
  readonly role = signal<UserRole>(this.initial?.role ?? 'player');
  readonly plan = signal<AccountPlan>(this.initial?.plan ?? DEFAULT_ACCOUNT_PLAN);
  readonly eventCode = signal<string | undefined>(this.initial?.eventCode);
  readonly activeHuddleCode = signal<string | undefined>(this.initial?.activeHuddleCode);
  readonly activeHuddle = signal<HuddleSummary | null>(null);
  readonly lastError = signal<string | null>(null);
  private readonly explicitTrack = signal<SessionTrack | undefined>(this.initial?.track);

  readonly isKnownUser = computed(
    () => this.kind() === 'known' && this.userId() !== undefined
  );
  readonly isCodeGuest = computed(() => this.kind() === 'code_guest');
  readonly isGuest = computed(() => this.kind() === 'guest');
  readonly isSignedIn = computed(
    () => this.isKnownUser() || this.alias().trim().length > 0
  );

  readonly isAdmin = computed(() => this.role() === 'admin' || this.role() === 'superAdmin');
  readonly isSuperAdmin = computed(() => this.role() === 'superAdmin');
  readonly isPrivilegedStaff = computed(() => this.isAdmin());

  readonly effectivePlan = computed<AccountPlan>(() => {
    if (!this.isKnownUser()) {
      return DEFAULT_ACCOUNT_PLAN;
    }
    const current = this.plan();
    return VALID_PLANS.has(current) ? current : DEFAULT_ACCOUNT_PLAN;
  });

  readonly track = computed<SessionTrack>(() => {
    const explicit = this.explicitTrack();
    if (explicit) {
      return explicit;
    }
    if (this.isCodeGuest()) {
      return 'event';
    }
    if (!this.isKnownUser()) {
      return 'guest';
    }
    return this.effectivePlan();
  });

  readonly identity = computed<SessionIdentity>(() => ({
    alias: this.alias(),
    kind: this.kind(),
    ...(this.userId() !== undefined ? { userId: this.userId() } : {}),
    ...(this.username() !== undefined ? { username: this.username() } : {}),
    ...(this.email() !== undefined ? { email: this.email() } : {}),
    role: this.role(),
    plan: this.effectivePlan(),
    ...(this.eventCode() !== undefined ? { eventCode: this.eventCode() } : {}),
    track: this.track(),
  }));

  readonly capabilities = computed<HuddleCapabilities>(() => {
    if (!this.isKnownUser()) {
      return GUEST_CAPABILITIES;
    }
    return getPlanCapabilities(this.effectivePlan());
  });

  readonly showsAds = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return false;
    }
    return this.capabilities().showsAds;
  });

  readonly canInvite = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canInvite;
  });

  readonly canCreatePublicHuddle = computed<boolean>(() => {
    if (this.isCodeGuest()) {
      return false;
    }
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canCreatePublicHuddle;
  });

  readonly canCreatePrivateHuddle = computed<boolean>(() => {
    if (this.isCodeGuest()) {
      return false;
    }
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canCreatePrivateHuddle;
  });

  readonly canManageTeams = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canManageTeams;
  });

  readonly canImportCsv = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canImportCsv;
  });

  readonly canUseLiveScoreboard = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canUseLiveScoreboard;
  });

  readonly canUseIncognitoWithReveal = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canUseIncognitoWithReveal;
  });

  readonly canUseCustomBranding = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canUseCustomBranding;
  });

  readonly canUseCustomEventCodes = computed<boolean>(() => {
    if (!this.isKnownUser()) {
      return false;
    }
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.capabilities().canUseCustomEventCodes;
  });

  readonly isTeamcraft = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return (
      this.isKnownUser() &&
      (this.effectivePlan() === 'tier3' || this.effectivePlan() === 'corporate')
    );
  });

  readonly hasCorporateAccess = computed<boolean>(() => {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    return this.isKnownUser() && this.effectivePlan() === 'corporate';
  });

  readonly libraryOptionLimit = computed<number | null>(() => {
    if (this.isPrivilegedStaff()) {
      return null;
    }
    return this.capabilities().libraryOptionLimit;
  });

  canLaunchGame(requiredTier: GameAccessTier): boolean {
    if (this.isPrivilegedStaff()) {
      return true;
    }
    const effectiveTier: GameAccessTier = this.isKnownUser()
      ? this.capabilities().maxGameAccessTier
      : GUEST_CAPABILITIES.maxGameAccessTier;
    return canAccessGameTier(effectiveTier, requiredTier);
  }

  async checkAlias(candidate: string): Promise<AliasCheckResult> {
    const clean = candidate.trim();
    if (!clean) {
      return { available: false, error: 'Please enter a pseudo.' };
    }
    try {
      const response = await fetch(`/check-alias?alias=${encodeURIComponent(clean)}`);
      const data = (await response.json()) as AliasCheckResult;
      return {
        available: Boolean(data.available),
        alias: data.alias ?? clean,
        ...(data.error ? { error: data.error } : {}),
      };
    } catch {
      return { available: false, alias: clean, error: 'Unable to check alias availability.' };
    }
  }

  setAlias(alias: string): void {
    const clean = alias.trim();
    this.alias.set(clean);
    if (!this.isKnownUser() && !this.isCodeGuest()) {
      this.kind.set('guest');
      this.explicitTrack.set('guest');
    }
    this.lastError.set(null);
    this.persist();
  }

  clearAlias(): void {
    this.alias.set('');
    if (!this.isKnownUser()) {
      this.kind.set('guest');
      this.eventCode.set(undefined);
      this.explicitTrack.set('guest');
    }
    this.persist();
  }

  setGuestAlias(alias: string): void {
    const clean = alias.trim();
    this.alias.set(clean);
    this.kind.set('guest');
    this.userId.set(undefined);
    this.username.set(undefined);
    this.email.set(undefined);
    this.role.set('player');
    this.plan.set(DEFAULT_ACCOUNT_PLAN);
    this.eventCode.set(undefined);
    this.explicitTrack.set('guest');
    this.lastError.set(null);
    this.persist();
  }

  setCodeGuest(alias: string, code: string): void {
    const cleanAlias = alias.trim();
    const cleanCode = code.trim().toUpperCase();
    this.alias.set(cleanAlias);
    this.kind.set('code_guest');
    this.userId.set(undefined);
    this.username.set(undefined);
    this.email.set(undefined);
    this.role.set('player');
    this.plan.set(DEFAULT_ACCOUNT_PLAN);
    this.eventCode.set(cleanCode || undefined);
    this.activeHuddleCode.set(cleanCode || undefined);
    this.explicitTrack.set('event');
    this.lastError.set(null);
    this.persist();
  }

  setAuthenticatedUser(account: SessionAccount): void {
    const cleanAlias = (account.displayAlias || account.username).trim();
    const normalizedPlan = normalizeAccountPlan(account.plan, DEFAULT_ACCOUNT_PLAN);
    const normalizedRole = normalizeRole(account.role);
    const normalizedId = normalizeUserIdValue(account.id);

    this.alias.set(cleanAlias);
    this.kind.set('known');
    this.userId.set(normalizedId);
    this.username.set(account.username);
    this.email.set(account.email);
    this.role.set(normalizedRole);
    this.plan.set(normalizedPlan);
    this.eventCode.set(undefined);
    this.explicitTrack.set(normalizedPlan);
    this.lastError.set(null);
    this.persist();
  }

  setSession(input: {
    alias?: string;
    kind?: PlayerKind;
    userId?: number | string;
    username?: string;
    email?: string;
    role?: UserRole;
    plan?: AccountPlan;
    eventCode?: string;
    track?: SessionTrack;
  }): void {
    const inferredKind =
      input.kind ??
      (input.track === 'event'
        ? 'code_guest'
        : input.userId !== undefined
          ? 'known'
          : this.kind());
    const nextKind = normalizePlayerKind(inferredKind);
    const nextRole = normalizeRole(input.role ?? this.role());
    const nextPlan = normalizeAccountPlan(input.plan ?? this.plan(), DEFAULT_ACCOUNT_PLAN);
    const normalizedUserId =
      input.userId !== undefined ? normalizeUserIdValue(input.userId) : this.userId();

    if (typeof input.alias === 'string') {
      this.alias.set(input.alias.trim());
    }
    this.kind.set(nextKind);
    if (nextKind === 'known') {
      this.userId.set(normalizedUserId);
      if (input.username !== undefined) {
        this.username.set(input.username);
      }
      if (input.email !== undefined) {
        this.email.set(input.email);
      }
    } else {
      this.userId.set(undefined);
      this.username.set(undefined);
      this.email.set(undefined);
    }

    this.role.set(nextRole);
    this.plan.set(nextPlan);

    if (input.eventCode !== undefined) {
      this.eventCode.set(input.eventCode.trim().toUpperCase() || undefined);
    } else if (nextKind !== 'code_guest') {
      this.eventCode.set(undefined);
    }

    if (input.track !== undefined) {
      this.explicitTrack.set(input.track);
    } else if (nextKind === 'code_guest') {
      this.explicitTrack.set('event');
    } else if (nextKind === 'guest') {
      this.explicitTrack.set('guest');
    } else {
      this.explicitTrack.set(nextPlan);
    }

    this.lastError.set(null);
    this.persist();
  }

  setPlan(plan: AccountPlan): void {
    const normalized = normalizeAccountPlan(plan, DEFAULT_ACCOUNT_PLAN);
    this.plan.set(normalized);
    if (this.isKnownUser()) {
      this.explicitTrack.set(normalized);
    }
    this.persist();
  }

  setActiveHuddle(huddle: HuddleSummary | null): void {
    this.activeHuddle.set(huddle);
    this.activeHuddleCode.set(huddle?.code);
    this.persist();
  }

  clearActiveHuddle(): void {
    this.activeHuddle.set(null);
    this.activeHuddleCode.set(undefined);
    this.persist();
  }

  setError(message: string | null): void {
    this.lastError.set(message);
  }

  clearSession(): void {
    this.alias.set('');
    this.kind.set('guest');
    this.userId.set(undefined);
    this.username.set(undefined);
    this.email.set(undefined);
    this.role.set('player');
    this.plan.set(DEFAULT_ACCOUNT_PLAN);
    this.eventCode.set(undefined);
    this.activeHuddleCode.set(undefined);
    this.activeHuddle.set(null);
    this.explicitTrack.set(undefined);
    this.lastError.set(null);
    writePersistedState(null);
  }

  private persist(): void {
    writePersistedState({
      alias: this.alias(),
      kind: this.kind(),
      ...(this.userId() !== undefined ? { userId: this.userId() } : {}),
      ...(this.username() !== undefined ? { username: this.username() } : {}),
      ...(this.email() !== undefined ? { email: this.email() } : {}),
      role: this.role(),
      plan: this.effectivePlan(),
      ...(this.eventCode() !== undefined ? { eventCode: this.eventCode() } : {}),
      ...(this.activeHuddleCode() !== undefined
        ? { activeHuddleCode: this.activeHuddleCode() }
        : {}),
      ...(this.explicitTrack() !== undefined ? { track: this.explicitTrack() } : {}),
    });
  }
}