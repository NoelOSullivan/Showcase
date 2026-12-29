import type {
    AccountPlan,
    HuddleCapabilities,
    HuddleStatus,
    HuddleVisibility,
    PlayerKind,
    UserRole,
} from './huddle-contracts';

export type {
    AccountPlan,
    HuddleCapabilities,
    HuddleStatus,
    HuddleVisibility,
    PlayerKind,
    UserRole,
};

export type HuddleState = HuddleStatus;
export type PlayerStatus = 'idle' | 'in-huddle' | 'in-game' | 'offline';

export interface GameDefinition {
    id: string;
    title: string;
    description?: string;
    minPlayers: number;
    maxPlayers: number;
    supportsTeams?: boolean;
}

export interface HuddlePlayer {
    alias: string;
    kind: PlayerKind;
    userId?: number;
    role?: UserRole;
    plan?: AccountPlan;
    isHost: boolean;
    connected: boolean;
    ready: boolean;
    status?: PlayerStatus;
}

export interface ActiveHuddle {
    huddleId: string;
    code: string;
    name?: string;
    gameId?: string;
    visibility: HuddleVisibility;
    state: HuddleState;
    hostAlias: string;
    players: HuddlePlayer[];
}

export interface OpenPublicHuddle {
    huddleId: string;
    code: string;
    name?: string;
    gameId?: string;
    visibility: 'public';
    state: HuddleState;
    hostAlias: string;
    playerCount: number;
    maxPlayers?: number;
}

export interface LobbyUser {
    alias: string;
    kind: PlayerKind;
    userId?: number;
    role?: UserRole;
    plan?: AccountPlan;
    status: PlayerStatus;
    huddleCode?: string;
}

export interface IncomingHuddleInvite {
    inviteId: string;
    huddleId: string;
    code: string;
    huddleName?: string;
    fromAlias: string;
    fromUserId?: number;
    gameId?: string;
    createdAt: number;
}

export type ClientMessage =
    | {
        type: 'session:register';
        alias: string;
        kind: PlayerKind;
        userId?: number;
        role?: UserRole;
        plan?: AccountPlan;
    }
    | {
        type: 'session:logout';
        alias?: string;
        kind?: PlayerKind;
        userId?: number;
    }
    | {
        type: 'huddle:create';
        alias: string;
        kind: PlayerKind;
        userId?: number;
        role?: UserRole;
        plan?: AccountPlan;
        visibility: HuddleVisibility;
        name?: string;
        gameId?: string;
    }
    | {
        type: 'huddle:join';
        code: string;
        alias: string;
        kind: PlayerKind;
        userId?: number;
        role?: UserRole;
        plan?: AccountPlan;
    }
    | {
        type: 'huddle:leave';
        code: string;
        alias?: string;
        kind?: PlayerKind;
        userId?: number;
    }
    | {
        type: 'huddle:ready';
        code: string;
        ready: boolean;
    }
    | {
        type: 'huddle:select-game';
        code: string;
        gameId: string;
    }
    | {
        type: 'huddle:launch-game';
        code: string;
        gameId?: string;
    }
    | {
        type: 'huddle:invite';
        code: string;
        targetAlias: string;
        targetUserId?: number;
    };

export type ServerMessage =
    | {
        type: 'huddles:list';
        huddles: OpenPublicHuddle[];
    }
    | {
        type: 'huddle:joined';
        huddle: ActiveHuddle;
    }
    | {
        type: 'huddle:updated';
        huddle: ActiveHuddle;
    }
    | {
        type: 'huddle:left';
        code: string;
    }
    | {
        type: 'huddle:closed';
        code: string;
        message?: string;
    }
    | {
        type: 'huddle:invite';
        invite: IncomingHuddleInvite;
    }
    | {
        type: 'game:launched';
        code: string;
        huddleId: string;
        gameId: string;
    }
    | {
        type: 'error';
        message: string;
        code?: string;
    };