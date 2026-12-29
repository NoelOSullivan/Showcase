import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AccountPlan, SessionService, UserRole } from '../../core/session';

export type LandingMode = 'pseudo' | 'known' | 'event';

interface AuthApiResponse {
  ok?: boolean;
  error?: string;
  user?: {
    id: string | number;
    username: string;
    displayAlias: string;
    role?: UserRole;
    plan?: AccountPlan;
  };
}

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './landing.html',
  styleUrl: './landing.scss',
})
export class Landing implements OnInit {
  private readonly router = inject(Router);
  protected readonly session = inject(SessionService);
  private readonly baseUrl = '';

  readonly mode = signal<LandingMode>('pseudo');
  readonly creatingAccount = signal<boolean>(false);
  readonly busy = signal<boolean>(false);
  readonly errorMessage = signal<string>('');

  // Mode 1: Anonymous pseudo
  pseudo = '';

  // Mode 2: Known user sign-in & account creation
  username = '';
  password = '';
  confirmPassword = '';
  displayAlias = '';

  // Mode 3: Admin / corporate event code
  eventCode = '';
  eventParticipantName = '';

  readonly knownSubmitLabel = computed(() =>
    this.creatingAccount() ? 'Create account & enter' : 'Sign in'
  );

  ngOnInit(): void {
    this.busy.set(false);
    this.errorMessage.set('');

    if (this.session.isSignedIn()) {
      void this.goToLobby();
    }
  }

  selectMode(nextMode: LandingMode): void {
    this.mode.set(nextMode);
    this.errorMessage.set('');
  }

  toggleCreateAccount(showCreate: boolean): void {
    this.creatingAccount.set(showCreate);
    this.errorMessage.set('');
    this.password = '';
    this.confirmPassword = '';
  }

  private async goToLobby(extras?: Parameters<Router['navigate']>[1]): Promise<void> {
    const navigated = extras
      ? await this.router.navigate(['/lobby'], extras)
      : await this.router.navigate(['/lobby']);

    if (!navigated) {
      console.warn('[Landing] Navigation to /lobby returned false. Check routes and guards.');
      this.errorMessage.set('Could not open /lobby. Check route configuration or session guard.');
    }
  }

  async submitPseudo(): Promise<void> {
    const candidate = this.pseudo.trim().slice(0, 24);
    if (!candidate) {
      this.errorMessage.set('Enter a pseudo to join waiting huddles.');
      return;
    }

    this.busy.set(true);
    this.errorMessage.set('');

    let check: Awaited<ReturnType<SessionService['checkAlias']>>;
    try {
      check = await this.session.checkAlias(candidate);
    } catch {
      this.errorMessage.set('Could not reach the server to validate your pseudo.');
      this.busy.set(false);
      return;
    }

    const isAvailable = Boolean(check.available);
    if (!isAvailable) {
      this.errorMessage.set(check.error || 'That pseudo is already in use.');
      this.busy.set(false);
      return;
    }

    try {
      this.session.setAlias(check.alias || candidate);
      await this.goToLobby();
    } finally {
      this.busy.set(false);
    }
  }

  async submitKnownUser(): Promise<void> {
    const cleanUser = this.username.trim();
    const cleanPass = this.password;

    if (!cleanUser || !cleanPass) {
      this.errorMessage.set('Enter both your username and password.');
      return;
    }

    if (this.creatingAccount()) {
      if (cleanPass.length < 6) {
        this.errorMessage.set('Password must be at least 6 characters.');
        return;
      }
      if (cleanPass !== this.confirmPassword) {
        this.errorMessage.set('Passwords do not match.');
        return;
      }
    }

    this.busy.set(true);
    this.errorMessage.set('');

    const endpoint = this.creatingAccount() ? '/auth/register' : '/auth/login';
    const payload: Record<string, string> = {
      username: cleanUser,
      password: cleanPass,
    };

    if (this.creatingAccount() && this.displayAlias.trim()) {
      payload['displayAlias'] = this.displayAlias.trim().slice(0, 24);
    }

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as AuthApiResponse;

      if (!response.ok || !data.user) {
        this.errorMessage.set(
          data.error ||
            (this.creatingAccount()
              ? 'Could not create account.'
              : 'Invalid username or password.')
        );
        return;
      }

      this.session.setSession({
        alias: data.user.displayAlias || data.user.username,
        track: 'known',
        userId: data.user.id,
        username: data.user.username,
        role: data.user.role,
        plan: data.user.plan ?? 'tier1',
      });
      await this.goToLobby();
    } catch {
      this.errorMessage.set('Authentication request failed. Check server connection.');
    } finally {
      this.busy.set(false);
    }
  }

  async submitEventCode(): Promise<void> {
    const cleanCode = this.eventCode.trim().toUpperCase();
    const cleanName = this.eventParticipantName.trim().slice(0, 24);

    if (!cleanCode) {
      this.errorMessage.set('Enter an event code from your organizer.');
      return;
    }

    this.busy.set(true);
    this.errorMessage.set('');

    try {
      const response = await fetch(`${this.baseUrl}/events/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: cleanCode,
          participantName: cleanName || undefined,
        }),
      });
      const data = (await response.json()) as {
        valid?: boolean;
        alias?: string;
        error?: string;
      };

      if (!response.ok || !data.valid) {
        this.errorMessage.set(data.error || 'Event code not found or inactive.');
        return;
      }

      const fallbackAlias = cleanName || `Guest-${cleanCode.slice(0, 6)}`;
      this.session.setSession({
        alias: data.alias || fallbackAlias,
        track: 'event',
        eventCode: cleanCode,
      });
      await this.goToLobby({ queryParams: { eventCode: cleanCode } });
    } catch {
      this.errorMessage.set('Could not verify event code right now.');
    } finally {
      this.busy.set(false);
    }
  }
}