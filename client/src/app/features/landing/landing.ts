import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth';
import { SessionService } from '../../core/session';
import { PLAN_OFFERS, PlanTier, PlanOption } from './plans/plans';
import { Plans } from './plans/plans';

export type LandingMode = 'pseudo' | 'known' | 'event';

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [FormsModule, Plans],
  templateUrl: './landing.html',
  styleUrl: './landing.scss',
})
export class Landing {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  protected readonly session = inject(SessionService);

  protected readonly planOptions: readonly PlanOption[] = PLAN_OFFERS;

  protected readonly mode = signal<LandingMode>('pseudo');
  protected readonly aboutOpen = signal(false);
  protected readonly creatingAccount = signal(false);
  protected readonly selectedPlan = signal<PlanTier | null>('free');
  protected readonly planConfirmed = signal(false);
  protected readonly showPlansPreview = signal(false);
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected pseudo = '';
  protected username = '';
  protected displayAlias = '';
  protected password = '';
  protected confirmPassword = '';
  protected eventCode = '';
  protected eventParticipantName = '';

  protected readonly sessionPlanLabel = computed<string | null>(() => {
    const rawPlan: unknown = this.session.plan();
    if (typeof rawPlan !== 'string') {
      return null;
    }
    const trimmed = rawPlan.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

  protected readonly selectedPlanOption = computed<PlanOption | undefined>(() => {
    const planId = this.selectedPlan();
    return this.planOptions.find((option) => option.id === planId);
  });

  protected readonly activeCreationStep = computed<'select' | 'form'>(() => {
    if (!this.creatingAccount()) {
      return 'form';
    }
    return this.planConfirmed() && this.selectedPlan() ? 'form' : 'select';
  });

  protected readonly knownSubmitLabel = computed<string>(() => {
    if (!this.creatingAccount()) {
      return 'Sign in';
    }
    const tierName = this.selectedPlanOption()?.label;
    return tierName ? `Create ${tierName} account` : 'Create account';
  });

  protected toggleAbout(force?: boolean): void {
    this.aboutOpen.update((current) => (typeof force === 'boolean' ? force : !current));
  }

  protected selectMode(nextMode: LandingMode): void {
    this.mode.set(nextMode);
    this.errorMessage.set(null);
    if (nextMode !== 'known') {
      this.showPlansPreview.set(false);
    }
  }

  protected toggleCreateAccount(create: boolean): void {
    this.creatingAccount.set(create);
    this.errorMessage.set(null);
    this.showPlansPreview.set(false);
    if (create) {
      if (!this.selectedPlan()) {
        this.selectedPlan.set('free');
      }
      this.planConfirmed.set(false);
    } else {
      this.planConfirmed.set(true);
    }
  }

  protected choosePlan(planId: PlanTier): void {
    this.selectedPlan.set(planId);
    this.errorMessage.set(null);
  }

  protected togglePlansPreview(force?: boolean): void {
    this.showPlansPreview.update((current) => (typeof force === 'boolean' ? force : !current));
  }

  protected confirmPlanSelection(): void {
    if (!this.selectedPlan()) {
      this.errorMessage.set('Please select a tier to continue.');
      return;
    }
    this.planConfirmed.set(true);
    this.showPlansPreview.set(false);
    this.errorMessage.set(null);
  }

  protected changeSelectedPlan(): void {
    this.planConfirmed.set(false);
    this.showPlansPreview.set(false);
    this.errorMessage.set(null);
  }

  protected async resumeSession(): Promise<void> {
    this.errorMessage.set(null);
    await this.router.navigate(['/lobby']);
  }

  protected clearSavedSession(): void {
    this.session.clearSession();
    this.errorMessage.set(null);
  }

  protected async submitPseudo(): Promise<void> {
    const trimmed = this.pseudo.trim();
    if (!trimmed) {
      this.errorMessage.set('Please enter a pseudo.');
      return;
    }

    this.busy.set(true);
    this.errorMessage.set(null);

    try {
      await firstValueFrom(this.auth.enterPseudo(trimmed));
      await this.router.navigate(['/lobby']);
    } catch (err: unknown) {
      this.errorMessage.set(this.extractError(err, 'Could not enter with that pseudo.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async submitKnownUser(): Promise<void> {
    const trimmedUsername = this.username.trim();
    if (!trimmedUsername || !this.password) {
      this.errorMessage.set('Username and password are required.');
      return;
    }

    if (this.creatingAccount()) {
      const tier = this.selectedPlan();
      if (!tier) {
        this.planConfirmed.set(false);
        this.errorMessage.set('Please select a tier first.');
        return;
      }

      if (this.password !== this.confirmPassword) {
        this.errorMessage.set('Passwords do not match.');
        return;
      }

      this.busy.set(true);
      this.errorMessage.set(null);

      try {
        await firstValueFrom(
          this.auth.register({
            username: trimmedUsername,
            displayAlias: this.displayAlias.trim() || undefined,
            password: this.password,
            plan: tier,
          }),
        );
        await this.router.navigate(['/lobby']);
      } catch (err: unknown) {
        this.errorMessage.set(this.extractError(err, 'Could not create account.'));
      } finally {
        this.busy.set(false);
      }
      return;
    }

    this.busy.set(true);
    this.errorMessage.set(null);

    try {
      await firstValueFrom(
        this.auth.login({
          username: trimmedUsername,
          password: this.password,
        }),
      );
      await this.router.navigate(['/lobby']);
    } catch (err: unknown) {
      this.errorMessage.set(this.extractError(err, 'Invalid username or password.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async submitEventCode(): Promise<void> {
    const trimmedCode = this.eventCode.trim();
    if (!trimmedCode) {
      this.errorMessage.set('Please enter an event code.');
      return;
    }

    this.busy.set(true);
    this.errorMessage.set(null);

    try {
      await firstValueFrom(
        this.auth.enterEventCode(
          trimmedCode,
          this.eventParticipantName.trim() || undefined,
        ),
      );
      await this.router.navigate(['/lobby']);
    } catch (err: unknown) {
      this.errorMessage.set(this.extractError(err, 'Could not validate that event code.'));
    } finally {
      this.busy.set(false);
    }
  }

  private extractError(err: unknown, fallback: string): string {
    if (err && typeof err === 'object') {
      const record = err as { error?: { message?: unknown }; message?: unknown };
      if (record.error && typeof record.error.message === 'string') {
        return record.error.message;
      }
      if (typeof record.message === 'string') {
        return record.message;
      }
    }
    return fallback;
  }
}