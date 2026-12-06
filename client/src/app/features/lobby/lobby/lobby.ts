import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionService } from '../../../core/session';

export interface LobbyRoomSummary {
  roomId: string;
  code: string;
  gameName: string;
  hostAlias: string;
  status: 'waiting' | 'active';
  playerCount: number;
  maxPlayers: number;
  isCorporate?: boolean;
  eventCode?: string;
}

export interface FriendPresence {
  userId: string | number;
  username: string;
  displayAlias: string;
  status: 'online' | 'in-room' | 'in-game' | 'offline';
}

export interface PendingInvite {
  inviteId: string;
  fromAlias: string;
  roomCode: string;
  gameName: string;
}

@Component({
  selector: 'app-lobby',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './lobby.html',
  styleUrl: './lobby.scss',
})
export class Lobby implements OnInit {
  private readonly router = inject(Router);
  protected readonly session = inject(SessionService);

  readonly rooms = signal<LobbyRoomSummary[]>([]);
  readonly friends = signal<FriendPresence[]>([]);
  readonly incomingInvites = signal<PendingInvite[]>([]);
  readonly activeRoomCode = signal<string>('');
  readonly joinCodeInput = signal<string>('');
  readonly friendUsernameInput = signal<string>('');
  readonly feedbackMessage = signal<string>('');

  // Open pseudo users only see waiting non-corporate rooms; event guests see their event's rooms.
  readonly visibleRooms = computed(() => {
    const all = this.rooms();
    if (this.session.isEventGuest()) {
      const code = this.session.eventCode().toUpperCase();
      return all.filter((r) => r.eventCode?.toUpperCase() === code);
    }
    if (this.session.isOpenPseudo()) {
      return all.filter((r) => !r.isCorporate && r.status === 'waiting');
    }
    return all.filter((r) => !r.isCorporate || this.session.isSuperAdmin());
  });

  // SuperAdmin oversight: all active or waiting corporate rooms across organizers.
  readonly corporateRooms = computed(() =>
    this.rooms().filter((r) => Boolean(r.isCorporate))
  );

  // Known/admin/superAdmin can always create a room; open pseudo only when no waiting rooms exist.
  readonly canCreateRoom = computed(() => {
    if (!this.session.isOpenPseudo()) {
      return true;
    }
    return this.visibleRooms().length === 0;
  });

  ngOnInit(): void {
    if (!this.session.isSignedIn()) {
      void this.router.navigate(['/']);
    }
  }

  leaveSession(): void {
    this.session.clearAlias();
    void this.router.navigate(['/']);
  }

  createWaitingRoom(gameName = 'Showcase'): void {
    if (!this.canCreateRoom()) {
      this.feedbackMessage.set(
        'Waiting rooms are already available. Join an existing waiting room first.'
      );
      return;
    }

    const generatedCode = `ROOM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const created: LobbyRoomSummary = {
      roomId: generatedCode,
      code: generatedCode,
      gameName,
      hostAlias: this.session.alias(),
      status: 'waiting',
      playerCount: 1,
      maxPlayers: 4,
      isCorporate: false,
    };

    this.rooms.update((current) => [created, ...current]);
    this.activeRoomCode.set(created.code);
    this.feedbackMessage.set(
      `Created waiting room ${created.code}. Waiting for other players to join...`
    );
  }

  joinRoom(room: LobbyRoomSummary): void {
    if (this.session.isOpenPseudo() && room.status !== 'waiting') {
      this.feedbackMessage.set('Anonymous players can only join rooms in waiting status.');
      return;
    }
    this.activeRoomCode.set(room.code);
  }

  joinByCode(): void {
    const code = this.joinCodeInput().trim().toUpperCase();
    if (!code) {
      return;
    }

    const match = this.rooms().find((r) => r.code.toUpperCase() === code);
    if (!match) {
      this.feedbackMessage.set(`Room ${code} was not found.`);
      return;
    }

    this.joinRoom(match);
  }

  observeCorporateRoom(room: LobbyRoomSummary): void {
    if (!this.session.isSuperAdmin()) {
      return;
    }
    void this.router.navigate(['/games/showcase'], {
      queryParams: { room: room.code, observe: '1' },
    });
  }

  addFriend(): void {
    const target = this.friendUsernameInput().trim();
    if (!target || !this.session.isKnownUser()) {
      return;
    }

    const exists = this.friends().some(
      (f) => f.username.toLowerCase() === target.toLowerCase()
    );
    if (exists) {
      this.feedbackMessage.set(`${target} is already in your friends list.`);
      return;
    }

    this.friends.update((list) => [
      ...list,
      {
        userId: `tmp-${Date.now()}`,
        username: target,
        displayAlias: target,
        status: 'online',
      },
    ]);
    this.friendUsernameInput.set('');
    this.feedbackMessage.set(`Added ${target} to your friends list.`);
  }

  inviteFriend(friend: FriendPresence): void {
    if (!this.activeRoomCode()) {
      this.feedbackMessage.set('Create or join a waiting room before inviting a friend.');
      return;
    }
    this.feedbackMessage.set(
      `Invite sent to ${friend.displayAlias} for room ${this.activeRoomCode()}.`
    );
  }

  acceptInvite(invite: PendingInvite): void {
    this.activeRoomCode.set(invite.roomCode);
    this.incomingInvites.update((list) =>
      list.filter((item) => item.inviteId !== invite.inviteId)
    );
  }
}