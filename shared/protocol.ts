export type PlayerStatus = 'lobby' | 'in-room' | 'in-game';
export type RoomVisibility = 'public' | 'private';
export type RoomState = 'waiting' | 'active';

export interface GameDefinition {
    id: string;
    name: string;
    minPlayers: number;
    maxPlayers: number;
}

export interface LobbyUser {
    alias: string;
    status: PlayerStatus;
    gameId: string | null;
}

export interface OpenPublicRoom {
    roomId: string;
    gameId: string;
    gameName: string;
    hostAlias: string;
    playerCount: number;
    minPlayers: number;
    maxPlayers: number;
    players: string[];
}

export interface RoomPlayer {
    alias: string;
    ready: boolean;
}

export interface ActiveRoom {
    roomId: string;
    gameId: string;
    gameName: string;
    visibility: RoomVisibility;
    hostAlias: string;
    minPlayers: number;
    maxPlayers: number;
    state: RoomState;
    players: RoomPlayer[];
}

export interface IncomingRoomInvite {
    roomId: string;
    gameId: string;
    gameName: string;
    fromAlias: string;
}

/** Client -> Server WebSocket messages */
export type ClientMessage =
    | { type: 'join'; alias: string }
    | { type: 'create-room'; gameId: string; visibility: RoomVisibility }
    | { type: 'join-room'; roomId: string }
    | { type: 'invite-player'; targetAlias: string }
    | { type: 'toggle-ready'; ready?: boolean }
    | { type: 'launch-game' }
    | { type: 'leave-room' }
    | { type: 'leave' };

/** Server -> Client WebSocket messages */
export type ServerMessage =
    | { type: 'alias-taken'; alias: string }
    | { type: 'joined-lobby'; alias: string; games: GameDefinition[] }
    | {
        type: 'lobby-state';
        aliases: string[];
        users: LobbyUser[];
        count: number;
        openRooms: OpenPublicRoom[];
    }
    | { type: 'room-updated'; room: ActiveRoom }
    | {
        type: 'room-invite';
        roomId: string;
        gameId: string;
        gameName: string;
        fromAlias: string;
    }
    | { type: 'room-error'; message: string }
    | {
        type: 'game-launched';
        roomId: string;
        gameId: string;
        players: string[];
    };