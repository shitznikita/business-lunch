import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Порядок элементов задаёт порядок подачи блюд.
export const DISH_TYPES = ['салат', 'первое', 'второе', 'напиток', 'десерт'];

export const DAYS = [
  'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье',
];

const INITIAL_DISHES = {
  салат: ['Цезарь с курицей', 'Греческий', 'Винегрет'],
  первое: ['Борщ', 'Куриная лапша', 'Грибной крем-суп'],
  второе: ['Котлета с пюре', 'Паста карбонара', 'Рыба с рисом'],
  напиток: ['Морс клюквенный', 'Чай чёрный', 'Компот'],
  десерт: ['Чизкейк', 'Медовик', 'Яблочный штрудель'],
};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS dish_types (
    name       TEXT PRIMARY KEY,
    serving_order INTEGER NOT NULL UNIQUE
  );

  -- Номенклатура блюд
  CREATE TABLE IF NOT EXISTS dishes (
    id   TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL REFERENCES dish_types(name),
    UNIQUE (id, type)
  );

  -- Варианты меню
  CREATE TABLE IF NOT EXISTS menus (
    id      TEXT PRIMARY KEY,
    day     TEXT NOT NULL,
    variant TEXT NOT NULL DEFAULT '',
    UNIQUE (day, variant)
  );

  -- Блюда в вариантах меню. UNIQUE (menu_id, type) не даёт
  -- добавить в одно меню два блюда одного типа.
  CREATE TABLE IF NOT EXISTS menu_items (
    id      TEXT PRIMARY KEY,
    menu_id TEXT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
    dish_id TEXT NOT NULL,
    type    TEXT NOT NULL,
    FOREIGN KEY (dish_id, type) REFERENCES dishes(id, type),
    UNIQUE (menu_id, type)
  );
`;

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  seed(db);
  return db;
}

// Начальные данные добавляются только в пустую базу.
function seed(db) {
  if (db.prepare('SELECT count(*) AS n FROM dish_types').get().n > 0) return;

  const addType = db.prepare('INSERT INTO dish_types (name, serving_order) VALUES (?, ?)');
  const addDish = db.prepare('INSERT INTO dishes (id, name, type) VALUES (?, ?, ?)');

  db.exec('BEGIN');
  DISH_TYPES.forEach((type, index) => {
    addType.run(type, index + 1);
    for (const name of INITIAL_DISHES[type]) addDish.run(randomUUID(), name, type);
  });
  db.exec('COMMIT');
}
