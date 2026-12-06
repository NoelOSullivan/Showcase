# Enigma Collective — Unified Room & Connection Schema

```mermaid
flowchart TD
    %% 1. Entry & Alias Gate
    B1[Landing: Enter Pseudo] --> B2[HTTP GET /check-alias]
    B2 --> D1{Alias Valid & Free?}
    D1 -- No --> B3[Show Landing Refusal Error]
    B3 --> B1
    D1 -- Yes --> B4[Navigate /lobby & Send WS join]
    B4 --> D2{Still Free on WS join?}
    D2 -- No --> B5[Server Sends alias-taken]
    B5 --> B3
    D2 -- Yes --> B6["Register Session (status: lobby) & Broadcast Presence + Open Rooms"]

    %% 2. Lobby Entry Choice
    B6 --> D3{Lobby Action?}

    %% Path A: Mode 2 Guest Joining by Code
    D3 -- "Join by Code" --> B7[Send join-room with Code]
    B7 --> D4{Room Exists, Waiting & Not Full?}
    D4 -- No --> B8[Send room-error to Client]
    B8 --> B6
    D4 -- Yes --> B12

    %% Path B: Join an Open Public Room (Mode 1)
    D3 -- "Join Open Public Room" --> B9[Send join-public-room]
    B9 --> D4

    %% Path C: Pick a Game (Create Mode 1 Public or Mode 2 Private Room)
    D3 -- "Pick a Game (e.g. showcase)" --> D5{Public or Private?}
    D5 -- "Mode 1 (Public)" --> B10["Create Public Room (visibility: public) & Broadcast"]
    D5 -- "Mode 2 (Private)" --> B11["Create Private Room (Generate Code, visibility: private)"]
    B10 --> B12
    B11 --> B12

    %% 3. Unified Waiting Room
    B12["Waiting Room (status: in-room) — Players Ready Up / Host Invites"]
    B12 --> D6{Min Players Met & All Ready?}
    D6 -- No --> B12
    D6 -- "Yes (Host Launch)" --> B13["Activate Room (state: active, status: in-game) -> Launch Game"]

    %% 4. Disconnect & Leave Cleanup
    B12 -- "leave-room / close" --> D7{Room Empty After Leave?}
    B13 -- "leave-room / close" --> D7
    D7 -- Yes --> B14[Delete Room & Broadcast Presence + Open Rooms]
    D7 -- No --> B15[Remove Player, Reassign Host if Needed & Broadcast Room + Lobby]
    B14 --> B6
    B15 --> B6