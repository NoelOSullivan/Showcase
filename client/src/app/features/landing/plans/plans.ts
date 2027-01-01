import { Component, input, output } from '@angular/core';
import type { AccountPlan } from '../../../../../../shared/huddle-contracts';

export type PlanTier = AccountPlan;

export interface PlanOption {
  id: PlanTier;
  label: string;
  priceMonthly: number;
  summary: string;
  highlights: readonly string[];
}

export const PLAN_OFFERS: readonly PlanOption[] = [
  {
    id: 'free',
    label: 'HuddleUp',
    priceMonthly: 0,
    summary: 'Core 2–4 player huddles via public rooms and instant guest/pseudo entry.',
    highlights: [
      '2–4 player huddles where each player has their own space',
      'Public rooms & instant guest/pseudo entry',
      'In-world note & object sharing (no chat box)',
    ],
  },
  {
    id: 'tier1',
    label: 'CrewUp',
    priceMonthly: 9,
    summary: 'Private invite-code huddles, custom labels, and slightly bigger groups.',
    highlights: [
      'Private invite-code huddles beyond the 2–4 player sweet spot',
      'Custom labels & objectives per space',
      'Player-driven coordination without a gamemaster',
    ],
  },
  {
    id: 'tier2',
    label: 'LinkUp',
    priceMonthly: 24,
    summary: 'Ongoing huddles, saved templates, and connected multi-space setups.',
    highlights: [
      'Ongoing huddles & reusable templates',
      'Linked multi-space continuity across sessions',
      'Reconnection protection for smoother play',
    ],
  },
  {
    id: 'tier3',
    label: 'MasterUp',
    priceMonthly: 59,
    summary: 'Adds a gamemaster who can intervene in-world to nudge, twist, or guide play.',
    highlights: [
      'Gamemaster intervention in-world during huddles',
      'Adjust challenges, drop/move objects, or cue prompts',
      'Session & coordination insights',
    ],
  },
  {
    id: 'corporate',
    label: 'TeamCraft',
    priceMonthly: 0,
    summary: 'Custom event codes, higher capacity, and tailored team setups.',
    highlights: [
      'Custom event codes for workshops & group events',
      'Higher group capacity & custom branding',
      'Tailored team & facilitation configurations',
    ],
  },
];

@Component({
  selector: 'app-plans',
  standalone: true,
  templateUrl: './plans.html',
  styleUrl: './plans.scss',
})
export class Plans {
  readonly embedded = input<boolean>(false);
  readonly closed = output<void>();

  protected readonly plans: readonly PlanOption[] = PLAN_OFFERS;
}