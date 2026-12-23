const $ = (id) => document.getElementById(id);

const state = { days: [], dishTypes: [], dishes: [], menus: [] };

// ---------- Работа с API ----------

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Сервер недоступен. Проверьте, что он запущен, и повторите попытку.');
  }
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

async function refresh() {
  try {
    [state.menus, state.dishes] = await Promise.all([api('GET', '/menus'), api('GET', '/dishes')]);
    $('page-error').hidden = true;
    render();
  } catch (err) {
    $('page-error').textContent = err.message;
    $('page-error').hidden = false;
  }
}

// ---------- Построение страницы ----------

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const menuTitle = ({ day, variant }) => (variant ? `${day}, вариант ${variant}` : day);

const linkButton = (text, label, onclick, extra = '') =>
  el('button', { type: 'button', className: `link ${extra}`, ariaLabel: `${text}: ${label}`, onclick }, text);

function renderItem(item, menu) {
  return el('li', {},
    el('span', { className: 'type' }, item.type),
    el('div', {},
      el('div', {}, item.name),
      el('div', { className: 'id' }, `ID: ${item.id}`),
      el('div', { className: 'actions' },
        linkButton('Изменить', item.name, () => editItem(item)),
        linkButton('Перевести', item.name, () => moveItem(item, menu)),
        linkButton('Удалить', item.name, () => deleteItem(item, menu), 'danger'))));
}

function renderMenu(menu) {
  const title = menuTitle(menu);
  return el('article', { className: 'menu' },
    el('div', { className: 'menu-header' },
      el('h4', {}, title),
      el('div', { className: 'actions' },
        linkButton('Изменить', title, () => editMenu(menu)),
        linkButton('Удалить', title, () => deleteMenu(menu), 'danger'))),
    el('div', { className: 'id' }, `ID: ${menu.id}`),
    menu.items.length
      ? el('ul', { className: 'items' }, ...menu.items.map((item) => renderItem(item, menu)))
      : el('p', { className: 'empty' }, 'В меню пока нет блюд'),
    el('button', { type: 'button', ariaLabel: `Добавить блюдо в меню: ${title}`, onclick: () => addItem(menu) },
      'Добавить блюдо'));
}

function render() {
  const days = state.days
    .map((day) => [day, state.menus.filter((menu) => menu.day === day)])
    .filter(([, menus]) => menus.length)
    .map(([day, menus]) =>
      el('div', { className: 'day' },
        el('h3', {}, day),
        el('div', { className: 'day-menus' }, ...menus.map(renderMenu))));

  $('menus').replaceChildren(
    ...(days.length ? days : [el('p', { className: 'empty' }, 'Меню пока нет. Добавьте первый вариант.')]));

  $('dishes').replaceChildren(...state.dishTypes.map((type) =>
    el('div', { className: 'dish-group' },
      el('h3', {}, type),
      el('ul', {}, ...state.dishes.filter((d) => d.type === type).map((d) => el('li', {}, d.name))))));
}

// ---------- Диалог ----------

let submitDialog = null;

function openDialog({ title, text = '', fields = [], submitLabel, onSubmit }) {
  $('dialog-title').textContent = title;
  $('dialog-text').textContent = text;
  $('dialog-fields').replaceChildren(...fields);
  $('dialog-submit').textContent = submitLabel;
  $('dialog-error').hidden = true;
  submitDialog = onSubmit;
  $('dialog').showModal();
}

$('dialog-cancel').onclick = () => $('dialog').close();

$('dialog-form').onsubmit = async (event) => {
  event.preventDefault();
  $('dialog-submit').disabled = true;
  $('dialog-error').hidden = true;
  try {
    await submitDialog();
    $('dialog').close();
    await refresh();
  } catch (err) {
    $('dialog-error').textContent = err.message;
    $('dialog-error').hidden = false;
  } finally {
    $('dialog-submit').disabled = false;
  }
};

const field = (label, control) => el('label', {}, label, control);
const idField = (id) => field('ID (не редактируется)', el('input', { value: id, readOnly: true }));

function select(options, value) {
  const node = el('select', {}, ...options.map(([val, text]) => el('option', { value: val }, text)));
  if (value !== undefined) node.value = value;
  return node;
}

const typeSelect = (value) => select(state.dishTypes.map((type) => [type, type]), value);

// ---------- Варианты меню ----------

function menuDialog(menu, title, submitLabel, save) {
  const day = select(state.days.map((d) => [d, d]), menu?.day);
  const variant = el('input', { value: menu?.variant ?? '', inputMode: 'numeric', maxLength: 2 });
  openDialog({
    title,
    fields: [
      ...(menu ? [idField(menu.id)] : []),
      field('День недели', day),
      field('Номер варианта (если их несколько на день)', variant),
    ],
    submitLabel,
    onSubmit: () => save({ day: day.value, variant: variant.value }),
  });
}

const addMenu = () =>
  menuDialog(null, 'Новое меню', 'Добавить', (data) => api('POST', '/menus', data));

const editMenu = (menu) =>
  menuDialog(menu, 'Изменить меню', 'Сохранить', (data) => api('PUT', `/menus/${menu.id}`, data));

const deleteMenu = (menu) =>
  openDialog({
    title: 'Удалить меню?',
    text: `«${menuTitle(menu)}» будет удалено вместе со списком блюд.`,
    submitLabel: 'Удалить',
    onSubmit: () => api('DELETE', `/menus/${menu.id}`),
  });

// ---------- Блюда в меню ----------

function itemDialog(item, title, submitLabel, save) {
  const type = typeSelect(item?.type);
  const dish = select([]);
  const fillDishes = () => {
    const options = state.dishes.filter((d) => d.type === type.value);
    dish.replaceChildren(...options.map((d) => el('option', { value: d.id }, d.name)));
  };
  type.onchange = fillDishes;
  fillDishes();
  if (item) dish.value = item.dishId;

  openDialog({
    title,
    fields: [
      ...(item ? [idField(item.id)] : []),
      field('Тип блюда', type),
      field('Наименование', dish),
    ],
    submitLabel,
    onSubmit: () => save({ dishId: dish.value }),
  });
}

const addItem = (menu) =>
  itemDialog(null, `Новое блюдо: ${menuTitle(menu)}`, 'Добавить',
    (data) => api('POST', `/menus/${menu.id}/items`, data));

const editItem = (item) =>
  itemDialog(item, 'Изменить блюдо', 'Сохранить', (data) => api('PATCH', `/items/${item.id}`, data));

function moveItem(item, menu) {
  const others = state.menus.filter((m) => m.id !== menu.id);
  if (!others.length) {
    openDialog({
      title: 'Перевести блюдо',
      text: 'Других меню нет. Сначала добавьте ещё один вариант.',
      submitLabel: 'Понятно',
      onSubmit: () => {},
    });
    return;
  }
  const target = select(others.map((m) => [m.id, menuTitle(m)]));
  openDialog({
    title: 'Перевести блюдо',
    text: `«${item.name}» из меню «${menuTitle(menu)}»`,
    fields: [field('В какое меню', target)],
    submitLabel: 'Перевести',
    onSubmit: () => api('PATCH', `/items/${item.id}`, { menuId: target.value }),
  });
}

const deleteItem = (item, menu) =>
  openDialog({
    title: 'Удалить блюдо?',
    text: `«${item.name}» будет удалено из меню «${menuTitle(menu)}».`,
    submitLabel: 'Удалить',
    onSubmit: () => api('DELETE', `/items/${item.id}`),
  });

// ---------- Номенклатура ----------

function addDish() {
  const type = typeSelect();
  const name = el('input', { maxLength: 100 });
  openDialog({
    title: 'Новое блюдо в номенклатуре',
    fields: [field('Тип блюда', type), field('Наименование', name)],
    submitLabel: 'Добавить',
    onSubmit: () => api('POST', '/dishes', { type: type.value, name: name.value }),
  });
}

// ---------- Запуск ----------

$('add-menu').onclick = addMenu;
$('add-dish').onclick = addDish;

try {
  Object.assign(state, await api('GET', '/dictionaries'));
  await refresh();
} catch (err) {
  $('page-error').textContent = err.message;
  $('page-error').hidden = false;
}
