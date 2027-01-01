import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { SessionService } from './core/session';
import { Landing } from './features/landing/landing';
import { Lobby } from './features/lobby/lobby';
import { Plans } from './features/landing/plans/plans';

const requireAliasGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);

  return session.isSignedIn() ? true : router.createUrlTree(['/']);
};

export const routes: Routes = [
  { path: '', component: Landing, pathMatch: 'full' },
  { path: 'lobby', component: Lobby, canActivate: [requireAliasGuard] },
  { path: '**', redirectTo: '' },
  { path: 'plans', component: Plans },
];