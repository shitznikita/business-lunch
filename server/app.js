import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { DAYS, DISH_TYPES } from './db.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const menuTitle = ({ day, variant }) => (variant ? `${day}, вариант ${variant}` : day);

export function createApp(db) {
  const app = express();
  app.use(express.json());
  app.use(express.static(PUBLIC_DIR));

  // ---------- Чтение данных ----------

  const ITEM_COLUMNS = `
    SELECT i.id, i.menu_id AS menuId, i.dish_id AS dishId, d.name, i.type
    FROM menu_items i
    JOIN dishes d ON d.id = i.dish_id
    JOIN dish_types t ON t.name = i.type`;

  const getItems = (menuId) =>
    db.prepare(`${ITEM_COLUMNS} WHERE i.menu_id = ? ORDER BY t.serving_order`).all(menuId);

  function getItem(id) {
    const item = db.prepare(`${ITEM_COLUMNS} WHERE i.id = ?`).get(id);
    if (!item) throw new HttpError(404, 'Блюдо в меню не найдено');
    return item;
  }

  function getMenu(id) {
    const menu = db.prepare('SELECT id, day, variant FROM menus WHERE id = ?').get(id);
    if (!menu) throw new HttpError(404, 'Вариант меню не найден');
    return menu;
  }

  function getDish(id) {
    const dish = db.prepare('SELECT id, name, type FROM dishes WHERE id = ?').get(String(id ?? ''));
    if (!dish) throw new HttpError(400, 'Выберите блюдо из номенклатуры');
    return dish;
  }

  // ---------- Проверки ----------

  function parseMenu(body) {
    const day = body?.day;
    const variant = String(body?.variant ?? '').trim();
    if (!DAYS.includes(day)) throw new HttpError(400, 'Выберите день недели');
    if (!/^([1-9]\d?)?$/.test(variant)) {
      throw new HttpError(400, 'Номер варианта — число от 1 до 99 или пустое поле');
    }
    return { day, variant };
  }

  function assertMenuIsUnique(menu, ownId = '') {
    const same = db
      .prepare('SELECT id FROM menus WHERE day = ? AND variant = ? AND id <> ?')
      .get(menu.day, menu.variant, ownId);
    if (same) throw new HttpError(409, `Меню «${menuTitle(menu)}» уже существует`);
  }

  // В меню может быть только одно блюдо каждого типа.
  function assertTypeIsFree(menu, dish, ownId = '') {
    const other = db
      .prepare(`${ITEM_COLUMNS} WHERE i.menu_id = ? AND i.type = ? AND i.id <> ?`)
      .get(menu.id, dish.type, ownId);
    if (other) {
      throw new HttpError(
        409,
        `Операция невозможна: в меню «${menuTitle(menu)}» уже есть блюдо типа «${dish.type}» — ${other.name}`,
      );
    }
  }

  // ---------- Справочники и номенклатура ----------

  app.get('/api/dictionaries', (req, res) => {
    res.json({ days: DAYS, dishTypes: DISH_TYPES });
  });

  const listDishes = () =>
    db
      .prepare(`SELECT d.id, d.name, d.type FROM dishes d
                JOIN dish_types t ON t.name = d.type
                ORDER BY t.serving_order, d.name`)
      .all();

  app.get('/api/dishes', (req, res) => {
    res.json(listDishes());
  });

  app.post('/api/dishes', (req, res) => {
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
    const type = req.body?.type;
    if (!name || name.length > 100) {
      throw new HttpError(400, 'Введите наименование блюда (до 100 символов)');
    }
    if (!DISH_TYPES.includes(type)) throw new HttpError(400, 'Выберите тип блюда');
    // Сравнение в JS: SQLite не умеет сравнивать кириллицу без учёта регистра.
    if (listDishes().some((dish) => dish.name.toLowerCase() === name.toLowerCase())) {
      throw new HttpError(409, `Блюдо «${name}» уже есть в номенклатуре`);
    }
    const dish = { id: randomUUID(), name, type };
    db.prepare('INSERT INTO dishes (id, name, type) VALUES (?, ?, ?)').run(dish.id, name, type);
    res.status(201).json(dish);
  });

  // ---------- Варианты меню ----------

  app.get('/api/menus', (req, res) => {
    const menus = db.prepare('SELECT id, day, variant FROM menus').all();
    menus.sort(
      (a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || Number(a.variant) - Number(b.variant),
    );
    res.json(menus.map((menu) => ({ ...menu, items: getItems(menu.id) })));
  });

  app.post('/api/menus', (req, res) => {
    const menu = { id: randomUUID(), ...parseMenu(req.body) };
    assertMenuIsUnique(menu);
    db.prepare('INSERT INTO menus (id, day, variant) VALUES (?, ?, ?)')
      .run(menu.id, menu.day, menu.variant);
    res.status(201).json({ ...menu, items: [] });
  });

  app.put('/api/menus/:id', (req, res) => {
    const { id } = getMenu(req.params.id);
    const menu = { id, ...parseMenu(req.body) };
    assertMenuIsUnique(menu, id);
    db.prepare('UPDATE menus SET day = ?, variant = ? WHERE id = ?').run(menu.day, menu.variant, id);
    res.json({ ...menu, items: getItems(id) });
  });

  app.delete('/api/menus/:id', (req, res) => {
    const { id } = getMenu(req.params.id);
    db.prepare('DELETE FROM menus WHERE id = ?').run(id);
    res.status(204).end();
  });

  // ---------- Блюда в меню ----------

  app.post('/api/menus/:id/items', (req, res) => {
    const menu = getMenu(req.params.id);
    const dish = getDish(req.body?.dishId);
    assertTypeIsFree(menu, dish);
    const id = randomUUID();
    db.prepare('INSERT INTO menu_items (id, menu_id, dish_id, type) VALUES (?, ?, ?, ?)')
      .run(id, menu.id, dish.id, dish.type);
    res.status(201).json(getItem(id));
  });

  // dishId меняет блюдо, menuId переводит его в другое меню.
  app.patch('/api/items/:id', (req, res) => {
    const item = getItem(req.params.id);
    const menu = getMenu(req.body?.menuId ?? item.menuId);
    const dish = getDish(req.body?.dishId ?? item.dishId);
    assertTypeIsFree(menu, dish, item.id);
    db.prepare('UPDATE menu_items SET menu_id = ?, dish_id = ?, type = ? WHERE id = ?')
      .run(menu.id, dish.id, dish.type, item.id);
    res.json(getItem(item.id));
  });

  app.delete('/api/items/:id', (req, res) => {
    const { id } = getItem(req.params.id);
    db.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
    res.status(204).end();
  });

  // ---------- Ошибки ----------

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Метод API не найден' });
  });

  app.use((err, req, res, next) => {
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    const message = err instanceof HttpError ? err.message
      : status < 500 ? 'Некорректный запрос' : 'Внутренняя ошибка сервера';
    res.status(status).json({ error: message });
  });

  return app;
}
