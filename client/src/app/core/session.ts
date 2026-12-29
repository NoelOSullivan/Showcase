import { Injectable, computed, signal } from '@angular/core';
import type { AccountPlan, UserRole } from '../../../../shared/huddle-contracts';

export type { AccountPlan, UserRole };
export type EntryTrack = 'pseudo' | 'known' | 'event';

export interface SessionIdentity {
  alias: string;
  track: EntryTrack;
  userId?: string | number;
  username?: string;
  role?: UserRole;
  plan?: AccountPlan;
  eventCode?: string;
}

export interface KnownSessionInput {
  alias?: string;
  username: string;
  userId?: string | number;
  role?: UserRole;
  plan?: AccountPlan;
}

export interface CheckAliasResponse {
  available: boolean;
  alias?: string;
  error?: string;
}

const SESSION_STORAGE_KEY = 'huddle_session';
const VALID_TRACKS: ReadonlySet<EntryTrack> = new Set(['pseudo', 'known', 'event']);
const VALID_ROLES: ReadonlySet<UserRole> = new Set(['player', 'admin', 'superAdmin']);
const VALID_PLANS: ReadonlySet<AccountPlan> = new Set(['tier1', 'teamcraft']);

function readPersistedSession(): SessionIdentity | null {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') {
    return null;
  }

  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<SessionIdentity>;
    const alias = typeof parsed.alias === 'string' ? parsed.alias.trim().slice(0, 24) : '';
    if (!alias) {
      return null;
    }

    const track: EntryTrack =
      parsed.track && VALID_TRACKS.has(parsed.track) ? parsed.track : 'pseudo';
    const role: UserRole | undefined =
      parsed.role && VALID_ROLES.has(parsed.role) ? parsed.role : undefined;
    const plan: AccountPlan | undefined =
      parsed.plan && VALID_PLANS.has(parsed.plan) ? parsed.plan : undefined;
    const username =
      typeof parsed.username === 'string' && parsed.username.trim()
        ? parsed.username.trim()
        : undefined;
    const eventCode =
      typeof parsed.eventCode === 'string' && parsed.eventCode.trim()
        ? parsed.eventCode.trim()
        : undefined;

    return {
      alias,
      track,
      userId:
        typeof parsed.userId === 'number' || typeof parsed.userId === 'string'
          ? parsed.userId
          : undefined,
      username,
      role,
      plan,
      eventCode,
    };
  } catch {
    return null;
  }
}

function writePersistedSession(value: SessionIdentity | null): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') {
    return;
  }

  try {
    if (!value || !value.alias.trim()) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

@Injectable({ providedIn: 'root' })
export class SessionService {
  readonly identity = signal<SessionIdentity | null>(readPersistedSession());
  readonly alias = computed(() => this.identity()?.alias ?? '');
  readonly track = computed<EntryTrack>(() => this.identity()?.track ?? 'pseudo');
  readonly role = computed<UserRole | null>(() => this.identity()?.role ?? null);
  readonly plan = computed<AccountPlan>(() => this.identity()?.plan ?? 'tier1');
  readonly eventCode = computed(() => this.identity()?.eventCode ?? '');

  readonly isSignedIn = computed(() => this.alias().length > 0);
  readonly isOpenPseudo = computed(() => this.track() === 'pseudo');
  readonly isKnownUser = computed(() => this.track() === 'known');
  readonly isEventGuest = computed(() => this.track() === 'event');

  readonly isTier1 = computed(() => this.isKnownUser() && this.plan() === 'tier1');
  readonly isTeamcraft = computed(() => this.isKnownUser() && this.plan() === 'teamcraft');

  readonly isAdmin = computed(() => this.role() === 'admin' || this.role() === 'superAdmin');
  readonly isSuperAdmin = computed(() => this.role() === 'superAdmin');

  setSession(next: SessionIdentity): void {
    const cleanAlias = (next.alias ?? '').trim();
    const cleanUsername = (next.username ?? '').trim();
    const resolvedAlias = (cleanAlias || cleanUsername).slice(0, 24);
    if (!resolvedAlias) {
      this.clearAlias();
      return;
    }

    const cleanEventCode = next.eventCode?.trim();
    const normalized: SessionIdentity = {
      alias: resolvedAlias,
      track: next.track,
      ...(next.userId !== undefined ? { userId: next.userId } : {}),
      ...(cleanUsername ? { username: cleanUsername } : {}),
      ...(next.role ? { role: next.role } : {}),
      ...(next.plan ? { plan: next.plan } : {}),
      ...(cleanEventCode ? { eventCode: cleanEventCode } : {}),
    };
    this.identity.set(normalized);
    writePersistedSession(normalized);
  }

  setAlias(value: string): void {
    this.setSession({ alias: value, track: 'pseudo' });
  }

  setKnownSession(input: KnownSessionInput): void {
    const cleanUsername = input.username.trim();
    const resolvedAlias = ((input.alias ?? '').trim() || cleanUsername).slice(0, 24);

    this.setSession({
      alias: resolvedAlias,
      track: 'known',
      userId: input.userId,
      username: cleanUsername,
      role: input.role ?? 'player',
      plan: input.plan ?? 'tier1',
    });
  }

  clearAlias(): void {
    this.identity.set(null);
    writePersistedSession(null);
  }

  async checkAlias(candidate: string): Promise<CheckAliasResponse> {
    const trimmed = candidate.trim().slice(0, 24);
    if (!trimmed) {
      return { available: false, error: 'Please enter a pseudo.' };
    }

    const url = `/check-alias?alias=${encodeURIComponent(trimmed)}`;
    const response = await fetch(url);
    const rawText = await response.text();

    let data: Partial<CheckAliasResponse> = {};
    if (rawText.trim()) {
      try {
        data = JSON.parse(rawText) as Partial<CheckAliasResponse>;
      } catch {
        return {
          available: false,
          error: `Unexpected non-JSON response (${response.status}) from /check-alias.`,
        };
      }
    }

    if (!response.ok) {
      return {
        available: false,
        error: data.error || `Could not validate pseudo (HTTP ${response.status}).`,
      };
    }

    return {
      available: Boolean(data.available),
      alias: data.alias || trimmed,
      error: data.error,
    };
  }
}