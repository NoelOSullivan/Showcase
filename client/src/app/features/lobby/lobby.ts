import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  type HuddleCapabilities,
  type HuddleSummary,
  type HuddleVisibility,
} from '../../../../../shared/huddle-contracts';
import { SessionService } from '../../core/session';

export type LobbyModalKind = 'create' | 'join-code' | null;

@Component({
  selector: 'app-lobby',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './lobby.html',
  styleUrl: './lobby.scss',
})
export class LobbyComponent {
  private readonly router = inject(Router);
  readonly sessionService = inject(SessionService);

  readonly huddles = signal<HuddleSummary[]>([]);
  readonly activeModal = signal<LobbyModalKind>(null);
  readonly busy = signal<boolean>(false);
  readonly feedbackError = signal<string | null>(null);
  readonly huddleNameInput = signal<string>('');
  readonly huddleVisibilityInput = signal<HuddleVisibility>('public');
  readonly joinCodeInput = signal<string>('');

  readonly currentAlias = computed(() => this.sessionService.alias());
  readonly currentKind = computed(() => this.sessionService.kind());
  readonly currentTrack = computed(() => this.sessionService.track());
  readonly activeHuddle = computed(() => this.sessionService.activeHuddle());
  readonly isInHuddle = computed(
    () => Boolean(this.activeHuddle()?.code) || Boolean(this.sessionService.activeHuddleCode())
  );
  readonly errorMessage = computed(() => this.feedbackError() ?? this.sessionService.lastError());

  readonly parsedUserId = computed<number | undefined>(() => {
    const rawId = this.sessionService.identity()?.userId;
    if (typeof rawId === 'number' && Number.isFinite(rawId) && rawId > 0) {
      return rawId;
    }
    if (typeof rawId === 'string' && rawId.trim() !== '') {
      const parsed = Number(rawId.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
    return undefined;
  });

  readonly capabilities = computed<HuddleCapabilities>(() => {
    const base = this.sessionService.capabilities();
    const isPrivilegedRole = this.sessionService.isAdmin();
    const isTeamcraft = this.sessionService.isTeamcraft();

    return {
      ...base,
      canCreatePublicHuddle: base.canCreatePublicHuddle || isPrivilegedRole,
      canCreatePrivateHuddle: base.canCreatePrivateHuddle || isPrivilegedRole || isTeamcraft,
      canJoinActiveHuddle: base.canJoinActiveHuddle || isPrivilegedRole || isTeamcraft,
      canManageEvents: base.canManageEvents || isPrivilegedRole || isTeamcraft,
      canAdministerPlatform: this.sessionService.isSuperAdmin(),
    };
  });

  openCreateModal(visibility?: HuddleVisibility): void {
    this.feedbackError.set(null);
    this.sessionService.setError(null);
    if (!this.sessionService.isSignedIn()) {
      this.feedbackError.set('Please set a display name before creating a huddle.');
      return;
    }
    if (!this.capabilities().canCreatePublicHuddle && !this.capabilities().canCreatePrivateHuddle) {
      this.feedbackError.set('Your current session cannot create huddles.');
      return;
    }
    const defaultVis = this.capabilities().canCreatePrivateHuddle ? 'private' : 'public';
    this.huddleVisibilityInput.set(visibility ?? defaultVis);
    this.activeModal.set('create');
  }

  openJoinCodeModal(prefillCode = ''): void {
    this.feedbackError.set(null);
    this.sessionService.setError(null);
    this.joinCodeInput.set(prefillCode.trim().toUpperCase());
    this.activeModal.set('join-code');
  }

  closeModal(): void {
    this.feedbackError.set(null);
    this.activeModal.set(null);
  }

  canJoinHuddleItem(huddle: HuddleSummary): boolean {
    if (huddle.status === 'finished') {
      return false;
    }
    if (huddle.status === 'active' && !this.capabilities().canJoinActiveHuddle) {
      return false;
    }
    if (huddle.visibility === 'private' && !this.capabilities().canJoinPrivateHuddles) {
      return false;
    }
    return true;
  }

  joinHuddle(target: HuddleSummary | string): void {
    this.feedbackError.set(null);
    this.sessionService.setError(null);

    const huddle: HuddleSummary | undefined =
      typeof target === 'string'
        ? this.huddles().find((h) => h.code.toUpperCase() === target.trim().toUpperCase()) ?? {
            code: target.trim().toUpperCase(),
            name: `Huddle ${target.trim().toUpperCase()}`,
            visibility: 'public',
            status: 'waiting',
            hostAlias: '',
            players: [],
          }
        : target;

    if (!huddle.code) {
      this.feedbackError.set('Invalid huddle code.');
      return;
    }
    if (!this.canJoinHuddleItem(huddle)) {
      this.feedbackError.set('You cannot join this huddle right now.');
      return;
    }

    this.sessionService.setActiveHuddle(huddle);
    void this.router.navigate(['/huddle', huddle.code]);
  }

  submitJoinByCode(): void {
    const cleanCode = this.joinCodeInput().trim().toUpperCase();
    if (!cleanCode) {
      this.feedbackError.set('Please enter a huddle code.');
      return;
    }
    this.closeModal();
    this.joinHuddle(cleanCode);
  }

  createHuddle(visibility?: HuddleVisibility): void {
    this.feedbackError.set(null);
    this.sessionService.setError(null);
    this.busy.set(true);

    try {
      const targetVisibility = visibility ?? this.huddleVisibilityInput();
      this.huddleVisibilityInput.set(targetVisibility);

      if (targetVisibility === 'private' && !this.capabilities().canCreatePrivateHuddle) {
        this.feedbackError.set('Upgrade your plan to create private huddles.');
        return;
      }
      if (targetVisibility === 'public' && !this.capabilities().canCreatePublicHuddle) {
        this.feedbackError.set('Your current session cannot create public huddles.');
        return;
      }

      const name = this.huddleNameInput().trim() || 'Squad Huddle';
      const generatedCode = Math.random().toString(36).slice(2, 8).toUpperCase();
      const alias = this.currentAlias().trim() || 'Host';

      const created: HuddleSummary = {
        code: generatedCode,
        name,
        visibility: targetVisibility,
        status: 'waiting',
        hostAlias: alias,
        players: [
          {
            alias,
            kind: this.sessionService.kind(),
            ...(this.parsedUserId() !== undefined ? { userId: this.parsedUserId() } : {}),
            isHost: true,
            connected: true,
          },
        ],
      };

      this.huddles.update((list) => [created, ...list]);
      this.sessionService.setActiveHuddle(created);
      this.huddleNameInput.set('');
      this.closeModal();
      void this.router.navigate(['/huddle', created.code]);
    } finally {
      this.busy.set(false);
    }
  }

  submitCreateHuddle(): void {
    this.createHuddle(this.huddleVisibilityInput());
  }

  leaveHuddle(_code?: string): void {
    this.feedbackError.set(null);
    this.sessionService.setError(null);
    this.sessionService.clearActiveHuddle();
  }

  leaveLobby(): void {
    this.busy.set(true);
    this.feedbackError.set(null);
    this.sessionService.setError(null);
    this.activeModal.set(null);
    try {
      this.sessionService.clearSession();
      void this.router.navigate(['/']);
    } finally {
      this.busy.set(false);
    }
  }

  leaveOrLogout(): void {
    this.leaveLobby();
  }
}

export { LobbyComponent as Lobby };