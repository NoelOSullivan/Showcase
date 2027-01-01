import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, tap, throwError } from 'rxjs';
import { AccountPlan } from '../../../../../shared/huddle-contracts';
import { SessionAccount, SessionService } from '../session';

export interface RegisterPayload {
  username: string;
  email?: string;
  displayAlias?: string;
  password: string;
  plan: AccountPlan;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface AuthResponse {
  account?: SessionAccount;
  user?: SessionAccount;
  alias?: string;
  plan?: AccountPlan;
  message?: string;
}

export interface EventCodeResponse {
  valid?: boolean;
  code?: string;
  alias?: string;
  message?: string;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);

  enterPseudo(pseudo: string): Observable<{ alias: string }> {
    const clean = pseudo.trim();
    return of({ alias: clean }).pipe(
      tap(({ alias }) => {
        this.session.setGuestAlias(alias);
      }),
    );
  }

  register(payload: RegisterPayload): Observable<SessionAccount> {
    const cleanUsername = payload.username.trim();
    const cleanAlias = payload.displayAlias?.trim() || cleanUsername;
    const cleanEmail = payload.email?.trim() || undefined;

    return this.http
      .post<AuthResponse>('/auth/register', {
        username: cleanUsername,
        ...(cleanEmail ? { email: cleanEmail } : {}),
        displayAlias: cleanAlias,
        password: payload.password,
        plan: payload.plan,
      })
      .pipe(
        map((res) => this.normalizeAccount(res, cleanUsername, cleanAlias, cleanEmail, payload.plan)),
        tap((account) => this.session.setAuthenticatedUser(account)),
        catchError((err: unknown) => this.handleAuthError(err, 'Could not create account.')),
      );
  }

  login(payload: LoginPayload): Observable<SessionAccount> {
    const cleanUsername = payload.username.trim();

    return this.http
      .post<AuthResponse>('/auth/login', {
        username: cleanUsername,
        password: payload.password,
      })
      .pipe(
        map((res) => this.normalizeAccount(res, cleanUsername, cleanUsername)),
        tap((account) => this.session.setAuthenticatedUser(account)),
        catchError((err: unknown) => this.handleAuthError(err, 'Invalid username or password.')),
      );
  }

  enterEventCode(code: string, participantName?: string): Observable<{ alias: string; code: string }> {
    const cleanCode = code.trim().toUpperCase();
    const requestedAlias = participantName?.trim() || '';

    return this.http
      .post<EventCodeResponse>('/auth/event-code', {
        code: cleanCode,
        ...(requestedAlias ? { alias: requestedAlias } : {}),
      })
      .pipe(
        map((res) => {
          const resolvedCode = (res.code ?? cleanCode).trim().toUpperCase();
          const resolvedAlias =
            (res.alias ?? requestedAlias).trim() || `Guest (${resolvedCode})`;
          return { alias: resolvedAlias, code: resolvedCode };
        }),
        tap(({ alias, code: resolvedCode }) => {
          this.session.setCodeGuest(alias, resolvedCode);
        }),
        catchError((err: unknown) =>
          this.handleAuthError(err, 'Could not validate that event code.'),
        ),
      );
  }

  private normalizeAccount(
    res: AuthResponse,
    fallbackUsername: string,
    fallbackAlias: string,
    fallbackEmail?: string,
    fallbackPlan?: AccountPlan,
  ): SessionAccount {
    const raw = res.account ?? res.user;
    return {
      id: raw?.id ?? fallbackUsername,
      username: raw?.username ?? fallbackUsername,
      displayAlias: raw?.displayAlias ?? res.alias ?? fallbackAlias,
      ...(raw?.email ?? fallbackEmail ? { email: raw?.email ?? fallbackEmail } : {}),
      ...(raw?.role ? { role: raw.role } : {}),
      plan: raw?.plan ?? res.plan ?? fallbackPlan ?? 'free',
    };
  }

  private handleAuthError(err: unknown, fallbackMessage: string): Observable<never> {
    const message = this.extractMessage(err, fallbackMessage);
    this.session.setError(message);
    return throwError(() => new Error(message));
  }

  private extractMessage(err: unknown, fallback: string): string {
    if (err && typeof err === 'object') {
      const record = err as { error?: { message?: unknown }; message?: unknown };
      if (record.error && typeof record.error.message === 'string' && record.error.message.trim()) {
        return record.error.message;
      }
      if (typeof record.message === 'string' && record.message.trim()) {
        return record.message;
      }
    }
    return fallback;
  }
}