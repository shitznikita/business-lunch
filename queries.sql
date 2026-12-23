-- Запросы для просмотра данных:
--   sqlite3 data/lunch.db < queries.sql
.mode box
.headers on

.print 'Варианты меню'
SELECT id, day, variant FROM menus;

.print 'Блюда в меню в порядке подачи'
SELECT m.day, m.variant, i.type, d.name, i.id
FROM menu_items i
JOIN menus m ON m.id = i.menu_id
JOIN dishes d ON d.id = i.dish_id
JOIN dish_types t ON t.name = i.type
ORDER BY m.day, m.variant, t.serving_order;

.print 'Номенклатура'
SELECT d.type, d.name
FROM dishes d
JOIN dish_types t ON t.name = d.type
ORDER BY t.serving_order, d.name;
