import { Injectable, computed, signal } from '@angular/core';

export type EntryTrack = 'pseudo' | 'known' | 'event';
export type UserRole = 'player' | 'admin' | 'superAdmin';

export interface SessionIdentity {
  alias: string;
  track: EntryTrack;
  userId?: string | number;
  username?: string;
  role?: UserRole;
  eventCode?: string;
}

export interface CheckAliasResponse {
  available: boolean;
  alias?: string;
  error?: string;
}

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly baseUrl = 'http://localhost:8080';

  readonly identity = signal<SessionIdentity | null>(null);
  readonly alias = computed(() => this.identity()?.alias ?? '');
  readonly track = computed<EntryTrack>(() => this.identity()?.track ?? 'pseudo');
  readonly role = computed<UserRole | null>(() => this.identity()?.role ?? null);
  readonly eventCode = computed(() => this.identity()?.eventCode ?? '');

  readonly isSignedIn = computed(() => this.alias().length > 0);
  readonly isOpenPseudo = computed(() => this.track() === 'pseudo');
  readonly isKnownUser = computed(() => this.track() === 'known');
  readonly isEventGuest = computed(() => this.track() === 'event');
  readonly isAdmin = computed(() => this.role() === 'admin' || this.role() === 'superAdmin');
  readonly isSuperAdmin = computed(() => this.role() === 'superAdmin');

  setSession(next: SessionIdentity): void {
    this.identity.set({
      ...next,
      alias: next.alias.trim().slice(0, 24),
    });
  }

  setAlias(value: string): void {
    this.setSession({ alias: value, track: 'pseudo' });
  }

  clearAlias(): void {
    this.identity.set(null);
  }

  async checkAlias(candidate: string): Promise<CheckAliasResponse> {
    const trimmed = candidate.trim().slice(0, 24);
    if (!trimmed) {
      return { available: false, error: 'Please enter a pseudo.' };
    }

    const url = `${this.baseUrl}/check-alias?alias=${encodeURIComponent(trimmed)}`;
    const response = await fetch(url);
    const data = (await response.json()) as CheckAliasResponse;

    if (!response.ok) {
      return { available: false, error: data.error || 'Could not validate pseudo.' };
    }

    return data;
  }
}