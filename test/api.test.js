import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

let server;
let dishes;

before(async () => {
  server = createApp(openDatabase(':memory:')).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  dishes = (await api('GET', '/dishes')).body;
});

after(() => server.close());

async function api(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

const dish = (type, index = 0) => dishes.filter((d) => d.type === type)[index].id;
const newMenu = async (day, variant) => (await api('POST', '/menus', { day, variant })).body;
const findMenu = async (id) => (await api('GET', '/menus')).body.find((m) => m.id === id);

test('меню: создание, изменение, удаление', async () => {
  const menu = await newMenu('Понедельник', '1');
  assert.equal((await api('PUT', `/menus/${menu.id}`, { day: 'Вторник', variant: '' })).status, 200);
  const changed = await findMenu(menu.id);
  assert.equal(changed.day, 'Вторник');
  assert.equal(changed.variant, '');
  assert.equal((await api('DELETE', `/menus/${menu.id}`)).status, 204);
  assert.equal(await findMenu(menu.id), undefined);
});

test('меню: ошибки в данных и повтор', async () => {
  assert.equal((await api('POST', '/menus', { day: 'Пн' })).status, 400);
  assert.equal((await api('POST', '/menus', { day: 'Среда', variant: 'abc' })).status, 400);
  await newMenu('Среда', '1');
  assert.equal((await api('POST', '/menus', { day: 'Среда', variant: '1' })).status, 409);
  assert.equal((await api('PUT', '/menus/нет', { day: 'Среда' })).status, 404);
});

test('блюда сортируются в порядке подачи', async () => {
  const menu = await newMenu('Четверг', '1');
  for (const type of ['десерт', 'второе', 'салат', 'напиток', 'первое']) {
    assert.equal((await api('POST', `/menus/${menu.id}/items`, { dishId: dish(type) })).status, 201);
  }
  const types = (await findMenu(menu.id)).items.map((i) => i.type);
  assert.deepEqual(types, ['салат', 'первое', 'второе', 'напиток', 'десерт']);
});

test('второе блюдо того же типа нельзя добавить, получить заменой или переводом', async () => {
  const from = await newMenu('Пятница', '1');
  const to = await newMenu('Пятница', '2');
  const soup = (await api('POST', `/menus/${from.id}/items`, { dishId: dish('первое') })).body;
  const salad = (await api('POST', `/menus/${from.id}/items`, { dishId: dish('салат') })).body;
  await api('POST', `/menus/${to.id}/items`, { dishId: dish('первое', 1) });

  const add = await api('POST', `/menus/${from.id}/items`, { dishId: dish('первое', 1) });
  assert.equal(add.status, 409);
  assert.match(add.body.error, /уже есть блюдо типа «первое»/);
  assert.equal((await api('PATCH', `/items/${salad.id}`, { dishId: dish('первое', 1) })).status, 409);
  assert.equal((await api('PATCH', `/items/${soup.id}`, { menuId: to.id })).status, 409);
  assert.equal((await findMenu(from.id)).items.length, 2);
  assert.equal((await findMenu(to.id)).items.length, 1);

  // Допустимые операции
  assert.equal((await api('PATCH', `/items/${soup.id}`, { dishId: dish('первое', 2) })).status, 200);
  assert.equal((await api('PATCH', `/items/${salad.id}`, { menuId: to.id })).status, 200);
  assert.deepEqual((await findMenu(to.id)).items.map((i) => i.type), ['салат', 'первое']);
  assert.equal((await api('DELETE', `/items/${salad.id}`)).status, 204);
  assert.equal((await findMenu(to.id)).items.length, 1);
});

test('номенклатура пополняется, повтор отклоняется', async () => {
  assert.equal((await api('POST', '/dishes', { name: 'Окрошка', type: 'первое' })).status, 201);
  assert.equal((await api('POST', '/dishes', { name: ' ОКРОШКА ', type: 'первое' })).status, 409);
  assert.equal((await api('POST', '/dishes', { name: '', type: 'первое' })).status, 400);
  assert.equal((await api('POST', '/dishes', { name: 'Суши', type: 'закуска' })).status, 400);
});
