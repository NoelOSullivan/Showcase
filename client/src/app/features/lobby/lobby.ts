import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SessionService } from '../../core/session';
import {
  AccountPlan,
  HuddleCapabilities,
  HuddleSummary,
  HuddleVisibility,
  Player,
  PlayerKind,
  UserRole,
} from '../../../../../shared/huddle-contracts';

export type {
  AccountPlan,
  HuddleCapabilities,
  HuddleSummary,
  HuddleVisibility,
  Player,
  PlayerKind,
  UserRole,
};

@Component({
  selector: 'app-lobby',
  standalone: true,
  templateUrl: './lobby.html',
  styleUrl: './lobby.scss',
})
export class Lobby implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly sessionService = inject(SessionService);

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private leaveTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private manualClose = false;

  readonly currentAlias = computed(() => this.sessionService.alias());
  readonly currentTrack = computed(() => this.sessionService.track());
  readonly currentKind = computed<PlayerKind>(() =>
    this.sessionService.isKnownUser() ? 'known' : 'guest'
  );
  readonly currentRole = computed<UserRole>(() => this.sessionService.role() ?? 'player');
  readonly currentPlan = computed<AccountPlan>(() => this.sessionService.plan());
  readonly currentUserId = computed<number | undefined>(() => {
    const rawId = this.sessionService.identity()?.userId;
    if (typeof rawId === 'number') {
      return rawId;
    }
    if (typeof rawId === 'string' && rawId.trim() !== '') {
      const parsed = Number(rawId);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
  });

  readonly capabilities = computed<HuddleCapabilities>(() => {
    const isKnownAccount = this.sessionService.isKnownUser();
    const isPrivilegedRole = this.sessionService.isAdmin();
    const isTeamcraft = this.sessionService.isTeamcraft();

    return {
      canCreatePublicHuddle: isKnownAccount || isPrivilegedRole,
      canCreatePrivateHuddle: isPrivilegedRole || isTeamcraft,
      canJoinActiveHuddle: isPrivilegedRole || isTeamcraft,
      canManageEvents: isPrivilegedRole,
      canAdministerPlatform: this.sessionService.isSuperAdmin(),
    };
  });

  readonly huddles = signal<HuddleSummary[]>([]);
  readonly activeHuddle = signal<HuddleSummary | null>(null);
  readonly busy = signal<boolean>(false);
  readonly errorMessage = signal<string>('');

  readonly huddleNameInput = signal<string>('');
  readonly joinCodeInput = signal<string>('');

  readonly isInHuddle = computed(() => this.activeHuddle() !== null);

  ngOnInit(): void {
    this.manualClose = false;
    if (!this.sessionService.isSignedIn()) {
      void this.router.navigate(['/'], { replaceUrl: true });
      return;
    }

    this.connectWebSocket();
  }

  ngOnDestroy(): void {
    this.clearLeaveTimeout();
    this.closeSocket(true);
  }

  canJoinHuddleSummary(huddle: HuddleSummary): boolean {
    if (huddle.status === 'active' && !this.capabilities().canJoinActiveHuddle) {
      return false;
    }
    return true;
  }

  private baseIdentityPayload(): Record<string, unknown> {
    const kind = this.currentKind();
    const userId = this.currentUserId();
    return {
      alias: this.currentAlias().trim(),
      kind,
      ...(kind === 'known'
        ? {
            ...(typeof userId === 'number' ? { userId } : {}),
            role: this.currentRole(),
            plan: this.currentPlan(),
          }
        : {}),
    };
  }

  createHuddle(visibility: HuddleVisibility = 'public'): void {
    const alias = this.currentAlias().trim();
    if (!alias) {
      this.errorMessage.set('Missing display name.');
      return;
    }

    if (visibility === 'private' && !this.capabilities().canCreatePrivateHuddle) {
      this.errorMessage.set('Private huddles require a Teamcraft plan or admin role.');
      return;
    }

    if (visibility === 'public' && !this.capabilities().canCreatePublicHuddle) {
      this.errorMessage.set('Sign in with an account to create a public huddle.');
      return;
    }

    const current = this.activeHuddle();
    if (current) {
      this.errorMessage.set(
        `You are already in huddle ${current.code}. Leave it before creating a new huddle.`
      );
      return;
    }

    const trimmedName = this.huddleNameInput().trim().slice(0, 40);

    this.busy.set(true);
    this.errorMessage.set('');
    this.sendWs({
      type: 'huddle:create',
      ...this.baseIdentityPayload(),
      visibility,
      ...(trimmedName ? { name: trimmedName } : {}),
    });
  }

  joinHuddle(code: string): void {
    const normalizedCode = code.trim().toUpperCase();
    const alias = this.currentAlias().trim();
    if (!normalizedCode || !alias) {
      this.errorMessage.set('Enter a huddle code first.');
      return;
    }

    const current = this.activeHuddle();
    if (current && current.code !== normalizedCode) {
      this.errorMessage.set(
        `You are already in huddle ${current.code}. Leave it before joining ${normalizedCode}.`
      );
      return;
    }

    this.busy.set(true);
    this.errorMessage.set('');
    this.sendWs({
      type: 'huddle:join',
      ...this.baseIdentityPayload(),
      code: normalizedCode,
    });
  }

  submitJoinByCode(): void {
    const code = this.joinCodeInput().trim().toUpperCase();
    if (!code) {
      this.errorMessage.set('Enter a huddle code to join.');
      return;
    }
    this.joinHuddle(code);
  }

  leaveHuddle(code?: string): void {
    const targetCode = (code ?? this.activeHuddle()?.code ?? '').trim().toUpperCase();
    if (!targetCode || this.busy()) {
      return;
    }

    this.busy.set(true);
    this.errorMessage.set('');
    this.sendWs({
      type: 'huddle:leave',
      ...this.baseIdentityPayload(),
      code: targetCode,
    });

    this.clearLeaveTimeout();
    this.leaveTimeoutTimer = setTimeout(() => {
      if (this.busy() && this.activeHuddle()?.code === targetCode) {
        this.busy.set(false);
        this.activeHuddle.set(null);
      }
    }, 2000);
  }

  leaveOrLogout(): void {
    const currentHuddle = this.activeHuddle()?.code;
    const identity = this.baseIdentityPayload();

    if (currentHuddle) {
      this.sendWs({
        type: 'huddle:leave',
        ...identity,
        code: currentHuddle,
      });
    }

    this.sendWs({
      type: 'session:logout',
      ...identity,
    });

    this.clearLeaveTimeout();
    this.closeSocket(true);
    this.activeHuddle.set(null);
    this.busy.set(false);
    this.errorMessage.set('');
    this.sessionService.clearAlias();

    void this.router.navigate(['/'], { replaceUrl: true, queryParams: {} }).then((navigated) => {
      if (!navigated && typeof window !== 'undefined') {
        window.location.assign('/');
      }
    });
  }

  private clearLeaveTimeout(): void {
    if (this.leaveTimeoutTimer) {
      clearTimeout(this.leaveTimeoutTimer);
      this.leaveTimeoutTimer = null;
    }
  }

  private closeSocket(permanent: boolean): void {
    if (permanent) {
      this.manualClose = true;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
  }

  private connectWebSocket(): void {
    if (this.manualClose) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    this.socket = ws;

    ws.onopen = () => {
      this.errorMessage.set('');
      this.sendWs({
        type: 'session:register',
        ...this.baseIdentityPayload(),
      });
    };

    ws.onmessage = (event: MessageEvent) => {
      let data: {
        type?: string;
        huddles?: HuddleSummary[];
        huddle?: HuddleSummary;
        code?: string;
        message?: string;
      };

      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }

      switch (data.type) {
        case 'huddles:list':
          this.huddles.set(
            Array.isArray(data.huddles)
              ? data.huddles.filter((h) => h.visibility !== 'private')
              : []
          );
          break;

        case 'huddle:joined':
          this.busy.set(false);
          if (data.huddle) {
            this.activeHuddle.set(data.huddle);
            this.joinCodeInput.set('');
            this.huddleNameInput.set('');
          }
          break;

        case 'huddle:updated':
          if (data.huddle) {
            if (this.activeHuddle()?.code === data.huddle.code) {
              this.activeHuddle.set(data.huddle);
            }
            if (data.huddle.visibility === 'public') {
              this.huddles.update((list) => {
                const exists = list.some((h) => h.code === data.huddle!.code);
                return exists
                  ? list.map((h) => (h.code === data.huddle!.code ? data.huddle! : h))
                  : [...list, data.huddle!];
              });
            } else {
              this.huddles.update((list) => list.filter((h) => h.code !== data.huddle!.code));
            }
          }
          break;

        case 'huddle:left':
          this.clearLeaveTimeout();
          this.busy.set(false);
          if (!data.code || this.activeHuddle()?.code === data.code) {
            this.activeHuddle.set(null);
          }
          break;

        case 'huddle:closed':
          this.clearLeaveTimeout();
          this.busy.set(false);
          if (!data.code || this.activeHuddle()?.code === data.code) {
            this.activeHuddle.set(null);
            if (data.message) {
              this.errorMessage.set(data.message);
            }
          }
          if (data.code) {
            this.huddles.update((list) => list.filter((h) => h.code !== data.code));
          }
          break;

        case 'error':
          this.clearLeaveTimeout();
          this.busy.set(false);
          this.errorMessage.set(data.message || 'An error occurred.');
          break;
      }
    };

    ws.onerror = () => {
      this.errorMessage.set('Connection error with the Huddle server.');
    };

    ws.onclose = () => {
      if (this.manualClose) {
        return;
      }
      this.reconnectTimer = setTimeout(() => {
        this.connectWebSocket();
      }, 1500);
    };
  }

  private sendWs(payload: Record<string, unknown>): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(payload));
    }
  }
}