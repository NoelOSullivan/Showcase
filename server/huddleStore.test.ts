import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HuddleStore, toHuddleSummary } from './huddleStore';

describe('HuddleStore', () => {
  it('creates public and private huddles and filters public list', () => {
    const store = new HuddleStore<string>();

    const pub = store.createHuddle({
      code: 'PUB1',
      name: 'Team Sync',
      visibility: 'public',
      alias: 'Alice',
      kind: 'guest',
    });
    const priv = store.createHuddle({
      code: 'PRIV1',
      visibility: 'private',
      alias: 'Bob',
      kind: 'guest',
    });

    assert.equal(pub.ok, true);
    assert.equal(priv.ok, true);

    const publicList = store.toPublicHuddleList();
    assert.equal(publicList.length, 1);
    assert.equal(publicList[0].code, 'PUB1');
    assert.equal(publicList[0].hostAlias, 'Alice');
    assert.equal(publicList[0].players[0].isHost, true);
  });

  it('prevents creating or joining a second huddle while already in one', () => {
    const store = new HuddleStore<string>();
    store.createHuddle({ code: 'H1', visibility: 'public', alias: 'Alice', kind: 'guest' });
    store.createHuddle({ code: 'H2', visibility: 'public', alias: 'Bob', kind: 'guest' });

    const secondCreate = store.createHuddle({
      code: 'H3',
      visibility: 'public',
      alias: 'Alice',
      kind: 'guest',
    });
    assert.equal(secondCreate.ok, false);

    const joinSecond = store.joinHuddle({
      code: 'H2',
      alias: 'Alice',
      kind: 'guest',
    });
    assert.equal(joinSecond.ok, false);
  });

  it('rejects duplicate guest aliases and reserved account usernames', () => {
    const store = new HuddleStore<string>();
    const reserved = new Set(['adminuser']);

    const first = store.bindSession('sock-1', { alias: 'Scout', kind: 'guest' }, undefined, reserved);
    const dup = store.bindSession('sock-2', { alias: 'scout', kind: 'guest' }, undefined, reserved);
    const taken = store.bindSession(
      'sock-3',
      { alias: 'AdminUser', kind: 'guest' },
      undefined,
      reserved
    );

    assert.equal(first.ok, true);
    assert.equal(dup.ok, false);
    assert.equal(taken.ok, false);
  });

  it('transfers host to a connected player when host leaves, and closes when empty', () => {
    const store = new HuddleStore<string>();
    store.createHuddle({ code: 'H1', visibility: 'public', alias: 'Host1', kind: 'guest' });
    store.joinHuddle({ code: 'H1', alias: 'Player2', kind: 'guest' });
    store.joinHuddle({ code: 'H1', alias: 'Player3', kind: 'guest' });

    const huddle = store.huddles.get('H1')!;
    const initialSummary = toHuddleSummary(huddle);
    initialSummary.players[1].connected = false; // Player2 is offline

    const afterHostLeaves = store.removePlayer('Host1', 'guest', undefined, 'H1');
    assert.equal(afterHostLeaves.closedHuddleCode, null);
    assert.ok(afterHostLeaves.updatedHuddle);
    assert.equal(toHuddleSummary(afterHostLeaves.updatedHuddle).hostAlias, 'Player3');

    store.removePlayer('Player2', 'guest', undefined, 'H1');
    const afterLastLeaves = store.removePlayer('Player3', 'guest', undefined, 'H1');
    assert.equal(afterLastLeaves.closedHuddleCode, 'H1');
    assert.equal(store.huddles.has('H1'), false);
  });
});