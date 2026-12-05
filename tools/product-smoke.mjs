#!/usr/bin/env node
// Проверка локальной среды двумя временными пользователями через Keycloak и edge.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { composeEnv, psql } from './lib.mjs';

const edge = 'http://localhost:8080/api';
const keycloak = process.env.SMOKE_KEYCLOAK_URL ?? 'http://localhost:8081';
const realm = 'sozhiteli';
const directory = `${keycloak}/admin/realms/${realm}/users`;
const users = [];
const runId = randomUUID()
  .replaceAll('-', '')
  .slice(0, 20)
  .replace(/\d/g, (digit) => 'ghijklmnop'[Number(digit)]);
let administrator;

async function token(realmName, client, username, password) {
  const response = await fetch(`${keycloak}/realms/${realmName}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: client, username, password }),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200, `Keycloak не выдал токен клиенту ${client}`);
  return (await response.json()).access_token;
}

async function api(viewer, resource, { method = 'GET', body, expected = 200 } = {}) {
  const response = await fetch(`${edge}/${resource}`, {
    method,
    headers: {
      Authorization: `Bearer ${viewer.token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const data = response.status === 204 ? undefined : await response.json();
  const fieldCodes = data?.errors?.map(({ field, code }) => `${field}=${code}`).join(', ');
  assert.ok(
    [expected].flat().includes(response.status),
    `${method} ${resource}: ${response.status} ${data?.code ?? ''}${fieldCodes ? ` (${fieldCodes})` : ''}`,
  );
  return data;
}

async function createUser(letter) {
  const name = `Проверка ${letter}`;
  const email = `smoke-${runId}-${letter}@example.test`;
  const password = `K+${randomUUID()}`;
  const response = await fetch(directory, {
    method: 'POST',
    headers: { Authorization: `Bearer ${administrator}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: email,
      email,
      firstName: 'Проверка',
      lastName: letter,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 201, 'Не удалось создать временного пользователя');
  const id = response.headers.get('location')?.split('/').pop();
  assert.match(id ?? '', /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  const user = { id, name };
  users.push(user);
  user.token = await token(realm, 'sozhiteli-dev-cli', email, password);
  return user;
}

async function awaitCard(viewer, peer) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const data = await api(viewer, `matching/v1/candidates/${peer.id}`, { expected: [200, 404, 409] });
    if (data.card?.user_id === peer.id) return;
    await sleep(500);
  }
  assert.fail('Анкета не появилась в проекции Matching');
}

async function publish(viewer, questionnaire) {
  const date = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await api(viewer, 'profile/v1/me/profile', {
    method: 'PUT',
    body: {
      display_name: viewer.name,
      birth_year: 2000,
      gender: 'male',
      occupation: 'Проверка сервиса',
      city_id: 412,
      districts: `Проверка ${runId}`,
      budget_min_rub: 15000,
      budget_max_rub: 22000,
      move_in_from: date(7),
      move_in_to: date(30),
      roommate_gender: 'any',
      questionnaire_version: questionnaire.version,
      habits: Object.fromEntries(questionnaire.questions.map(({ code, options }) => [code, options[0].code])),
      search_status: 'searching',
      scenario: 'pair',
    },
  });
}

async function verifyPair(viewer, peer, visible) {
  const feed = await api(
    viewer,
    `matching/v1/candidates?district=${encodeURIComponent(`Проверка ${runId}`)}&limit=1`,
  );
  assert.deepEqual(
    feed.items.map((card) => card.user_id),
    visible ? [peer.id] : [],
  );
  const lookup = await api(viewer, 'matching/v1/candidates/lookup', {
    method: 'POST',
    body: { user_ids: [peer.id] },
  });
  assert.deepEqual(
    lookup.items.map((card) => card.user_id),
    visible ? [peer.id] : [],
  );
  const detail = await api(viewer, `matching/v1/candidates/${peer.id}`, { expected: visible ? 200 : 404 });
  if (visible) assert.equal(detail.card.user_id, peer.id);
  else assert.equal(detail.code, 'candidate_not_found');
}

async function scenario() {
  const env = composeEnv();
  administrator = await token(
    'master',
    'admin-cli',
    env.KEYCLOAK_ADMIN_USERNAME,
    env.KEYCLOAK_ADMIN_PASSWORD,
  );
  const first = await createUser('a');
  const second = await createUser('b');
  await api(first, `interaction/internal/v1/candidate-exclusions?viewer_id=${first.id}`, { expected: 404 });
  const questionnaire = await api(first, 'profile/v1/questionnaire');
  await publish(first, questionnaire);
  await publish(second, questionnaire);
  await awaitCard(first, second);
  await verifyPair(first, second, true);
  console.log('PASS  Анкеты видны в каталоге, карточках и поиске по ID');

  const requests = 'interaction/v1/contact-requests';
  const pending = await api(first, requests, {
    method: 'POST',
    body: { recipient_id: second.id, introduction: 'Привет! Давайте обсудим условия.' },
    expected: 201,
  });
  assert.equal(pending.counterpart_contact, undefined);
  assert.equal(pending.chat_available, false);
  const incoming = await api(second, `${requests}?direction=incoming`);
  const received = incoming.items.find(({ id }) => id === pending.id);
  assert.equal(received?.status, 'pending');
  assert.equal(received.introduction, pending.introduction);
  assert.equal(received.chat_available, false);
  const accepted = await api(second, `${requests}/${pending.id}/accept`, { method: 'POST' });
  assert.equal(accepted.chat_available, true);
  assert.equal(accepted.counterpart_contact, undefined);
  const outgoing = await api(first, `${requests}?direction=outgoing`);
  const acceptedOutgoing = outgoing.items.find(({ id }) => id === pending.id);
  assert.equal(acceptedOutgoing?.chat_available, true);
  assert.equal(acceptedOutgoing.counterpart_contact, undefined);
  for (const viewer of [first, second]) {
    await api(viewer, 'interaction/v1/me/contact', { expected: 404 });
    const inbox = await api(viewer, 'interaction/v1/chats');
    assert.ok(inbox.items.some((item) => item.request_id === pending.id));
  }
  console.log('PASS  Приветствие получено, запрос принят и чат открыт без внешних контактов');

  const messages = `${requests}/${pending.id}/messages`;
  const text = 'Когда удобно обсудить правила проживания?';
  const sent = await api(first, messages, { method: 'POST', body: { text, client_id: randomUUID() } });
  const history = await api(second, messages);
  assert.equal(history.items.find(({ id }) => id === sent.id)?.text, text);
  const reply = await api(second, messages, {
    method: 'POST',
    body: { text: 'Давайте вечером.', client_id: randomUUID() },
  });
  assert.ok((await api(first, messages)).items.some(({ id }) => id === reply.id));
  const notifications = await api(second, 'interaction/v1/notifications');
  assert.ok(
    notifications.items.some((item) => item.request_id === pending.id && item.kind === 'chat_message'),
  );
  const agreement = `${requests}/${pending.id}/agreement`;
  await api(first, agreement, { method: 'PUT', body: { items: { cleaning: 'По очереди каждую неделю' } } });
  assert.equal((await api(second, agreement)).items.cleaning, 'По очереди каждую неделю');
  console.log('PASS  Сообщения получены с обеих сторон, уведомление и договорённости доступны');

  await api(second, `interaction/v1/blocks/${first.id}`, { method: 'PUT', expected: 204 });
  await verifyPair(first, second, false);
  await verifyPair(second, first, false);
  const blockedChat = await api(first, messages, { expected: 409 });
  assert.equal(blockedChat.code, 'blocked');
  const blockedRequest = await api(first, `${requests}?direction=outgoing`);
  assert.equal(blockedRequest.items.find(({ id }) => id === pending.id)?.chat_available, false);
  const firstNames = await api(first, 'matching/v1/blocks/names');
  assert.deepEqual(firstNames.items, []);
  const secondNames = await api(second, 'matching/v1/blocks/names');
  assert.deepEqual(secondNames.items, [{ user_id: first.id, display_name: first.name }]);
  await api(second, `interaction/v1/blocks/${first.id}`, { method: 'DELETE', expected: 204 });
  await verifyPair(first, second, true);
  console.log('PASS  Блокировка скрыла пару с обеих сторон, снятие вернуло карточку');
}

async function cleanup() {
  if (!users.length) return;
  const ids = users.map(({ id }) => `'${id}'`).join(', ');
  const operations = [
    () =>
      psql(
        'interaction_db',
        `
      DELETE FROM contact_request WHERE sender_id IN (${ids}) OR recipient_id IN (${ids});
      DELETE FROM user_block WHERE blocker_id IN (${ids}) OR blocked_id IN (${ids});
      DELETE FROM contact WHERE user_id IN (${ids});
    `,
      ),
    () => psql('profile_db', `DELETE FROM profile WHERE user_id IN (${ids});`),
    () =>
      psql(
        'matching_db',
        `DELETE FROM candidate_view WHERE viewer_id IN (${ids}) OR candidate_id IN (${ids});`,
      ),
    ...users.map(({ id }) => async () => {
      const response = await fetch(`${directory}/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${administrator}` },
        signal: AbortSignal.timeout(10_000),
      });
      assert.ok([204, 404].includes(response.status), 'Не удалось удалить временную учётную запись');
    }),
  ];
  const outcomes = await Promise.allSettled(operations.map(async (operation) => operation()));
  const failed = outcomes.filter((outcome) => outcome.status === 'rejected');
  if (failed.length) console.error(`Не завершилось операций очистки временных данных: ${failed.length}.`);
  if (failed.length) process.exitCode = 1;
}

try {
  await scenario();
} catch (error) {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
} finally {
  await cleanup();
}
