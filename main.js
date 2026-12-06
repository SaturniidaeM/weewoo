'use strict';

/* ============================================================
   Will Wood · панель фаната
   Два сетевых источника: Open-Meteo (погода) и Open Library (книги).
   Локальные виджеты: сетлист и чек-лист вещей.
   ============================================================ */

const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const OPEN_LIBRARY_ENDPOINT = 'https://openlibrary.org/search.json';

const WEATHER_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'weather_code',
  'wind_speed_10m',
  'precipitation',
  'is_day',
].join(',');

const BOOK_LIMIT = 3;
const DEFAULT_BOOK_QUERY = 'Кафка';
const MAX_SETLIST_LENGTH = 40;
const SETLIST_STORAGE_KEY = 'willwood.dashboard.setlist.v1';
const PACK_STORAGE_KEY = 'willwood.dashboard.pack.v1';
const THEME_STORAGE_KEY = 'willwood.dashboard.theme.v1';

const DEFAULT_THEME = 'normal';
const THEMES = {
  normal: { label: 'The Normal Album', year: '2020', color: '#141110' },
  everything: { label: 'Everything Is a Lot', year: '2015', color: '#121110' },
  selfish: { label: 'SELF-iSH', year: '2016', color: '#08070f' },
  'in-case': { label: 'In case I make it,', year: '2022', color: '#0a0805' },
};

const CITIES = [
  { id: 'new-york', label: 'Нью-Йорк', lat: 40.7128, lon: -74.006 },
  { id: 'philadelphia', label: 'Филадельфия', lat: 39.9526, lon: -75.1652 },
  { id: 'chicago', label: 'Чикаго', lat: 41.8781, lon: -87.6298 },
  { id: 'los-angeles', label: 'Лос-Анджелес', lat: 34.0522, lon: -118.2437 },
  { id: 'london', label: 'Лондон', lat: 51.5072, lon: -0.1276 },
  { id: 'berlin', label: 'Берлин', lat: 52.52, lon: 13.405 },
  { id: 'amsterdam', label: 'Амстердам', lat: 52.3676, lon: 4.9041 },
];

const WEATHER_CODES = {
  0: 'Ясно',
  1: 'Преимущественно ясно',
  2: 'Переменная облачность',
  3: 'Пасмурно',
  45: 'Туман',
  48: 'Изморозь и туман',
  51: 'Слабая морось',
  53: 'Морось',
  55: 'Сильная морось',
  56: 'Ледяная морось',
  57: 'Сильная ледяная морось',
  61: 'Небольшой дождь',
  63: 'Дождь',
  65: 'Сильный дождь',
  66: 'Ледяной дождь',
  67: 'Сильный ледяной дождь',
  71: 'Небольшой снег',
  73: 'Снег',
  75: 'Сильный снег',
  77: 'Снежные зёрна',
  80: 'Небольшой ливень',
  81: 'Ливень',
  82: 'Сильный ливень',
  85: 'Небольшой снегопад',
  86: 'Сильный снегопад',
  95: 'Гроза',
  96: 'Гроза с градом',
  99: 'Сильная гроза с градом',
};

const PACK_ITEMS = [
  { id: 'ticket', label: 'Билет распечатан или в телефоне' },
  { id: 'documents', label: 'Документы' },
  { id: 'powerbank', label: 'Зарядка и павербанк' },
  { id: 'water', label: 'Бутылка воды' },
  { id: 'earplugs', label: 'Беруши' },
  { id: 'raincoat', label: 'Дождевик или зонт' },
  { id: 'cash', label: 'Наличные' },
  { id: 'poster', label: 'Плакат для автографа' },
];

const DEFAULT_SETLIST = [
  'I/Me/Myself',
  'The Main Character',
  "Laplace's Angel (Hurt People? Hurt People!)",
];

const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

const state = {
  weather: {
    cityId: 'berlin',
    requestId: 0,
    controller: null,
    loading: false,
    hasData: false,
    updatedAt: null,
  },
  books: {
    requestId: 0,
    controller: null,
    loading: false,
    hasData: false,
    updatedAt: null,
    lastQuery: '',
  },
};

let ui = {};
let setlist = [];
let packDone = new Set();

/* ============================================================
   Вспомогательные функции
   ============================================================ */

function num(value) {
  return Number.isFinite(value) ? numberFormat.format(value) : '—';
}

function formatMoment(date) {
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function announce(message) {
  if (!ui.live || !message) return;
  ui.live.textContent = '';
  window.setTimeout(() => {
    ui.live.textContent = message;
  }, 40);
}

function setUpdatedText(element, date) {
  if (!element) return;
  element.textContent = date ? `обновлено ${formatMoment(date)}` : 'ещё не обновлялось';
}

function wmoText(code) {
  if (!Number.isFinite(code)) return 'Без описания';
  const text = WEATHER_CODES[code];
  return typeof text === 'string' ? text : `Код погоды ${code}`;
}

function wmoGlyph(code, isDay) {
  if (code === 0 || code === 1) return isDay === 0 ? '☾' : '☀';
  if (code === 2) return '⛅';
  if (code === 3) return '☁';
  if (code === 45 || code === 48) return '≋';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return '☂';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return '❄';
  if ([95, 96, 99].includes(code)) return '⚡';
  return '○';
}

function describeError(error) {
  const message = error && typeof error.message === 'string' ? error.message : '';
  const httpMatch = message.match(/^HTTP (\d{3})$/);
  if (httpMatch) {
    return `Сервис ответил ошибкой ${httpMatch[1]}. Попробуйте ещё раз.`;
  }
  if (message === 'Неожиданный ответ сервиса') {
    return 'Сервис вернул неожиданный ответ. Попробуйте ещё раз.';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Нет подключения к интернету. Проверьте сеть и повторите.';
  }
  return 'Сервис недоступен или запрос заблокирован. Проверьте соединение и повторите.';
}

function makeId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readStore(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null ? fallback : parsed;
  } catch (error) {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    /* Приватный режим или переполнение — виджет продолжает работать без сохранения. */
  }
}

/* ============================================================
   Тема по альбому
   ============================================================ */

function normalizeTheme(value) {
  return Object.prototype.hasOwnProperty.call(THEMES, value) ? value : DEFAULT_THEME;
}

function readTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) || '';
  } catch (error) {
    return '';
  }
}

function saveTheme(theme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (error) {
    /* Без сохранения тема всё равно применится до перезагрузки. */
  }
}

function applyTheme(value, options) {
  const settings = options || {};
  const theme = normalizeTheme(value);
  const meta = THEMES[theme];

  document.documentElement.dataset.theme = theme;

  if (ui.themeMeta) {
    ui.themeMeta.setAttribute('content', meta.color);
  }

  if (ui.stampYear) {
    ui.stampYear.textContent = `LP ${meta.year}`;
  }

  (ui.themeRadios || []).forEach((radio) => {
    radio.checked = radio.value === theme;
  });

  if (settings.persist) saveTheme(theme);
  if (settings.announce) announce(`Тема: ${meta.label}.`);
}

function initTheme() {
  const saved = readTheme();
  const initial = normalizeTheme(saved || document.documentElement.dataset.theme || DEFAULT_THEME);
  applyTheme(initial, { persist: false });

  (ui.themeRadios || []).forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      applyTheme(radio.value, { persist: true, announce: true });
    });
  });
}

/* ============================================================
   Погода · Open-Meteo
   ============================================================ */

function setWeatherStatus(kind, message) {
  if (kind === 'success') {
    ui.weatherState.removeAttribute('data-kind');
    ui.weatherState.textContent = '';
    announce(message);
    return;
  }
  ui.weatherState.dataset.kind = kind;
  ui.weatherState.textContent = message;
}

function clearWeatherValues() {
  ui.weatherTemp.textContent = '—';
  ui.weatherGlyph.textContent = '';
  ui.weatherCondition.textContent = 'Данные ещё не получены';
  ui.weatherFeels.textContent = '—';
  ui.weatherWind.textContent = '—';
  ui.weatherHumidity.textContent = '—';
  ui.weatherPrecip.textContent = '—';
}

function markWeatherStale(stale) {
  ui.weatherCard.classList.toggle('is-stale', stale);
  ui.weatherStale.hidden = !stale;
}

function renderWeather(city, current) {
  const localTime = typeof current.time === 'string' && current.time.length >= 16
    ? current.time.slice(11, 16)
    : '';

  ui.weatherTemp.textContent = num(current.temperature_2m);
  ui.weatherGlyph.textContent = wmoGlyph(current.weather_code, current.is_day);
  ui.weatherCondition.textContent = localTime
    ? `${wmoText(current.weather_code)} · ${city.label}, ${localTime} по местному`
    : `${wmoText(current.weather_code)} · ${city.label}`;
  ui.weatherFeels.textContent = Number.isFinite(current.apparent_temperature)
    ? `${num(current.apparent_temperature)} °C`
    : '—';
  ui.weatherWind.textContent = Number.isFinite(current.wind_speed_10m)
    ? `${num(current.wind_speed_10m)} км/ч`
    : '—';
  ui.weatherHumidity.textContent = Number.isFinite(current.relative_humidity_2m)
    ? `${num(current.relative_humidity_2m)} %`
    : '—';
  ui.weatherPrecip.textContent = Number.isFinite(current.precipitation)
    ? `${num(current.precipitation)} мм`
    : '—';

  markWeatherStale(false);
  ui.weatherRetry.hidden = true;
}

async function loadWeather(cityId) {
  const city = CITIES.find((item) => item.id === cityId) || CITIES[0];
  state.weather.cityId = city.id;

  const requestId = state.weather.requestId + 1;
  state.weather.requestId = requestId;

  if (state.weather.controller) state.weather.controller.abort();
  const controller = new AbortController();
  state.weather.controller = controller;
  state.weather.loading = true;

  ui.city.value = city.id;
  ui.weatherSubmit.disabled = true;
  ui.weatherRetry.hidden = true;
  ui.weatherBody.setAttribute('aria-busy', 'true');
  setWeatherStatus('loading', `Загрузка прогноза: ${city.label}…`);

  const params = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    current: WEATHER_FIELDS,
    timezone: 'auto',
    forecast_days: '1',
  });

  try {
    const response = await fetch(`${OPEN_METEO_ENDPOINT}?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    // Пока шёл запрос, пользователь мог выбрать другой город: старый ответ не показываем.
    if (requestId !== state.weather.requestId) return;

    const current = data && typeof data === 'object' ? data.current : null;

    if (!current || !Number.isFinite(current.temperature_2m)) {
      if (state.weather.hasData) {
        markWeatherStale(true);
      } else {
        clearWeatherValues();
      }
      ui.weatherRetry.hidden = false;
      setWeatherStatus('empty', `Сервис не вернул температуру для города ${city.label}.`);
      return;
    }

    renderWeather(city, current);
    state.weather.hasData = true;
    state.weather.updatedAt = new Date();
    setUpdatedText(ui.weatherUpdated, state.weather.updatedAt);
    setWeatherStatus('success', `Погода в городе ${city.label} обновлена.`);
  } catch (error) {
    if (requestId !== state.weather.requestId) return;
    if (error && error.name === 'AbortError') return;

    if (state.weather.hasData) {
      markWeatherStale(true);
    } else {
      clearWeatherValues();
      markWeatherStale(false);
    }
    ui.weatherRetry.hidden = false;
    setWeatherStatus('error', `Не удалось загрузить погоду. ${describeError(error)}`);
  } finally {
    if (requestId === state.weather.requestId) {
      state.weather.loading = false;
      ui.weatherSubmit.disabled = false;
      ui.weatherBody.setAttribute('aria-busy', 'false');
    }
  }
}

/* ============================================================
   Книги · Open Library
   ============================================================ */

function bookAuthors(doc) {
  const names = Array.isArray(doc.author_name)
    ? doc.author_name.filter((name) => typeof name === 'string' && name.trim() !== '')
    : [];

  if (names.length === 0) return 'Автор не указан';
  const shown = names.slice(0, 2).join(', ');
  return names.length > 2 ? `${shown} и др.` : shown;
}

function bookYear(doc) {
  return Number.isFinite(doc.first_publish_year) ? `${doc.first_publish_year} г.` : 'Год не указан';
}

function bookUrl(key) {
  return typeof key === 'string' && /^\/works\/[A-Za-z0-9]+$/.test(key)
    ? `https://openlibrary.org${key}`
    : '';
}

function setBooksStatus(kind, message) {
  if (kind === 'success') {
    ui.booksState.removeAttribute('data-kind');
    ui.booksState.textContent = '';
    announce(message);
    return;
  }
  ui.booksState.dataset.kind = kind;
  ui.booksState.textContent = message;
}

function markBooksStale(stale) {
  ui.booksCard.classList.toggle('is-stale', stale);
  ui.booksStale.hidden = !stale;
}

function renderBooks(items) {
  const fragment = document.createDocumentFragment();

  items.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = 'book';

    const indexEl = document.createElement('p');
    indexEl.className = 'book__index';
    indexEl.textContent = String(index + 1).padStart(2, '0');

    const titleEl = document.createElement('h3');
    titleEl.className = 'book__title';
    titleEl.textContent = item.title;

    const metaEl = document.createElement('p');
    metaEl.className = 'book__meta';
    metaEl.textContent = `${item.author} · ${item.year}`;

    li.append(indexEl, titleEl, metaEl);

    if (item.url) {
      const link = document.createElement('a');
      link.className = 'book__link';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Открыть карточку';
      link.setAttribute('aria-label', `Открыть карточку «${item.title}» на Open Library`);
      li.append(link);
    }

    fragment.append(li);
  });

  ui.booksList.replaceChildren(fragment);
}

async function searchBooks(rawQuery) {
  const query = String(rawQuery === undefined ? '' : rawQuery).trim();

  if (query === '') {
    setBooksStatus('empty', 'Введите тему или автора — пустой запрос не отправляем.');
    ui.booksInput.focus();
    return;
  }

  if (state.books.loading) return;

  state.books.lastQuery = query;
  const requestId = state.books.requestId + 1;
  state.books.requestId = requestId;

  if (state.books.controller) state.books.controller.abort();
  const controller = new AbortController();
  state.books.controller = controller;
  state.books.loading = true;

  ui.booksSubmit.disabled = true;
  ui.booksCard.setAttribute('aria-busy', 'true');
  setBooksStatus('loading', `Ищем «${query}» в каталоге Open Library…`);

  const url = `${OPEN_LIBRARY_ENDPOINT}?q=${encodeURIComponent(query)}`
    + `&limit=${BOOK_LIMIT}&fields=title,author_name,first_publish_year,key`;

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    if (requestId !== state.books.requestId) return;

    if (!data || !Array.isArray(data.docs)) {
      throw new Error('Неожиданный ответ сервиса');
    }

    const items = data.docs
      .filter((doc) => doc && typeof doc.title === 'string' && doc.title.trim() !== '')
      .slice(0, BOOK_LIMIT)
      .map((doc) => ({
        title: doc.title.trim(),
        author: bookAuthors(doc),
        year: bookYear(doc),
        url: bookUrl(doc.key),
      }));

    if (items.length === 0) {
      ui.booksList.replaceChildren();
      state.books.hasData = false;
      markBooksStale(false);
      setBooksStatus('empty', `По запросу «${query}» книг не найдено. Попробуйте другую тему.`);
      return;
    }

    renderBooks(items);
    state.books.hasData = true;
    state.books.updatedAt = new Date();
    setUpdatedText(ui.booksUpdated, state.books.updatedAt);
    markBooksStale(false);
    ui.booksRetry.hidden = true;
    setBooksStatus('success', `Найдено книг: ${items.length}.`);
  } catch (error) {
    if (requestId !== state.books.requestId) return;
    if (error && error.name === 'AbortError') return;

    if (state.books.hasData) {
      markBooksStale(true);
    } else {
      markBooksStale(false);
    }
    ui.booksRetry.hidden = false;
    setBooksStatus('error', `Не удалось загрузить книги. ${describeError(error)}`);
  } finally {
    if (requestId === state.books.requestId) {
      state.books.loading = false;
      ui.booksSubmit.disabled = false;
      ui.booksCard.setAttribute('aria-busy', 'false');
    }
  }
}

/* ============================================================
   Сетлист · локальный список
   ============================================================ */

function normalizeSetlist(raw) {
  if (!Array.isArray(raw)) return [];

  const seen = new Set();
  const items = [];

  raw.forEach((item) => {
    if (!item || typeof item !== 'object') return;

    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 80) : '';
    if (title === '') return;

    const key = title.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    items.push({
      id: typeof item.id === 'string' && item.id !== '' ? item.id : makeId(),
      title,
      done: item.done === true,
    });
  });

  return items.slice(0, MAX_SETLIST_LENGTH);
}

function persistSetlist() {
  writeStore(SETLIST_STORAGE_KEY, setlist);
}

function updateSetlistProgress() {
  const total = setlist.length;
  const done = setlist.filter((track) => track.done).length;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);

  ui.setlistCount.textContent = `${done} из ${total} сыграно`;
  ui.setlistBar.style.width = `${percent}%`;
  ui.setlistBar.parentElement.setAttribute('aria-valuenow', String(percent));
  ui.setlistBar.parentElement.setAttribute('aria-valuetext', `${done} из ${total} треков`);
}

function renderSetlist() {
  const fragment = document.createDocumentFragment();

  setlist.forEach((track) => {
    const li = document.createElement('li');
    li.className = 'track';
    li.classList.toggle('is-done', track.done);

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'track__check';
    checkbox.checked = track.done;
    checkbox.id = `track-${track.id}`;
    checkbox.addEventListener('change', () => {
      track.done = checkbox.checked;
      li.classList.toggle('is-done', track.done);
      persistSetlist();
      updateSetlistProgress();
      announce(`${track.title}: ${track.done ? 'сыграно' : 'снова в плане'}.`);
    });

    const label = document.createElement('label');
    label.className = 'track__title';
    label.htmlFor = checkbox.id;
    label.textContent = track.title;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'track__remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Удалить «${track.title}» из сетлиста`);
    remove.addEventListener('click', () => {
      setlist = setlist.filter((item) => item.id !== track.id);
      persistSetlist();
      renderSetlist();
      announce(`Удалено: ${track.title}.`);
    });

    li.append(checkbox, label, remove);
    fragment.append(li);
  });

  ui.setlistList.replaceChildren(fragment);
  ui.setlistEmpty.hidden = setlist.length > 0;
  ui.setlistClear.disabled = setlist.length === 0;
  updateSetlistProgress();
}

function addTrack(event) {
  event.preventDefault();

  const title = ui.trackInput.value.trim().replace(/\s+/g, ' ');

  if (title === '') {
    ui.setlistNote.textContent = 'Сначала введите название трека.';
    ui.trackInput.focus();
    return;
  }

  if (setlist.some((track) => track.title.toLowerCase() === title.toLowerCase())) {
    ui.setlistNote.textContent = 'Такой трек уже в списке.';
    ui.trackInput.select();
    return;
  }

  if (setlist.length >= MAX_SETLIST_LENGTH) {
    ui.setlistNote.textContent = `В списке уже ${MAX_SETLIST_LENGTH} треков — сначала уберите лишние.`;
    return;
  }

  setlist.push({ id: makeId(), title: title.slice(0, 80), done: false });
  ui.setlistNote.textContent = '';
  ui.trackInput.value = '';
  persistSetlist();
  renderSetlist();
  announce(`Добавлено: ${title}.`);
}

function clearSetlist() {
  if (setlist.length === 0) return;
  if (!window.confirm('Очистить сетлист?')) return;

  setlist = [];
  persistSetlist();
  renderSetlist();
  ui.setlistNote.textContent = 'Сетлист очищен.';
  announce('Сетлист очищен.');
}

/* ============================================================
   Чек-лист · локальный список
   ============================================================ */

function buildPackList() {
  const fragment = document.createDocumentFragment();

  PACK_ITEMS.forEach((item) => {
    const label = document.createElement('label');
    label.className = 'pack__item';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = item.id;
    input.checked = packDone.has(item.id);
    input.addEventListener('change', () => {
      if (input.checked) {
        packDone.add(item.id);
      } else {
        packDone.delete(item.id);
      }
      writeStore(PACK_STORAGE_KEY, [...packDone]);
      updatePackProgress();
      announce(`${item.label}: ${input.checked ? 'готово' : 'не готово'}.`);
    });

    const text = document.createElement('span');
    text.textContent = item.label;

    label.append(input, text);
    fragment.append(label);
  });

  ui.packList.replaceChildren(fragment);
}

function updatePackProgress() {
  const total = PACK_ITEMS.length;
  const done = PACK_ITEMS.filter((item) => packDone.has(item.id)).length;
  const percent = Math.round((done / total) * 100);

  ui.packCount.textContent = `${done} из ${total} собрано`;
  ui.packBar.style.width = `${percent}%`;
  ui.packBar.parentElement.setAttribute('aria-valuenow', String(percent));
  ui.packBar.parentElement.setAttribute('aria-valuetext', `${done} из ${total} вещей`);
}

function resetPack() {
  packDone = new Set();
  writeStore(PACK_STORAGE_KEY, []);

  ui.packList.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.checked = false;
  });

  updatePackProgress();
  announce('Чек-лист сброшен.');
}

/* ============================================================
   Общее обновление
   ============================================================ */

async function refreshAll() {
  ui.refreshAll.disabled = true;
  ui.refreshAll.textContent = 'Обновляем…';

  try {
    await Promise.allSettled([
      loadWeather(ui.city.value),
      searchBooks(ui.booksInput.value || state.books.lastQuery || DEFAULT_BOOK_QUERY),
    ]);
  } finally {
    ui.refreshAll.disabled = false;
    ui.refreshAll.textContent = 'Обновить данные';
  }
}

/* ============================================================
   Запуск
   ============================================================ */

function cacheElements() {
  ui = {
    live: document.getElementById('live'),
    refreshAll: document.getElementById('refresh-all'),

    themeMeta: document.querySelector('meta[name="theme-color"]'),
    themeRadios: Array.from(document.querySelectorAll('input[name="theme"]')),
    stampYear: document.getElementById('hero-stamp-year'),

    city: document.getElementById('city'),
    weatherForm: document.getElementById('weather-form'),
    weatherSubmit: document.getElementById('weather-submit'),
    weatherCard: document.getElementById('weather-card'),
    weatherBody: document.getElementById('weather-body'),
    weatherTemp: document.getElementById('weather-temp'),
    weatherGlyph: document.getElementById('weather-glyph'),
    weatherCondition: document.getElementById('weather-cond'),
    weatherFeels: document.getElementById('weather-feels'),
    weatherWind: document.getElementById('weather-wind'),
    weatherHumidity: document.getElementById('weather-humidity'),
    weatherPrecip: document.getElementById('weather-precip'),
    weatherState: document.getElementById('weather-state'),
    weatherUpdated: document.getElementById('weather-updated'),
    weatherStale: document.getElementById('weather-stale'),
    weatherRetry: document.getElementById('weather-retry'),

    booksForm: document.getElementById('books-form'),
    booksInput: document.getElementById('books-query'),
    booksSubmit: document.getElementById('books-submit'),
    booksCard: document.getElementById('books-card'),
    booksState: document.getElementById('books-state'),
    booksList: document.getElementById('books-list'),
    booksUpdated: document.getElementById('books-updated'),
    booksStale: document.getElementById('books-stale'),
    booksRetry: document.getElementById('books-retry'),

    setlistForm: document.getElementById('setlist-form'),
    trackInput: document.getElementById('track'),
    setlistList: document.getElementById('setlist-list'),
    setlistEmpty: document.getElementById('setlist-empty'),
    setlistCount: document.getElementById('setlist-count'),
    setlistBar: document.getElementById('setlist-bar'),
    setlistNote: document.getElementById('setlist-note'),
    setlistClear: document.getElementById('setlist-clear'),

    packList: document.getElementById('pack-list'),
    packCount: document.getElementById('pack-count'),
    packBar: document.getElementById('pack-bar'),
    packReset: document.getElementById('pack-reset'),
  };
}

function bindEvents() {
  ui.weatherForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.weather.loading) return;
    loadWeather(ui.city.value);
  });

  ui.city.addEventListener('change', () => loadWeather(ui.city.value));
  ui.weatherRetry.addEventListener('click', () => loadWeather(state.weather.cityId));

  ui.booksForm.addEventListener('submit', (event) => {
    event.preventDefault();
    searchBooks(ui.booksInput.value);
  });

  ui.booksRetry.addEventListener('click', () => {
    searchBooks(state.books.lastQuery || ui.booksInput.value);
  });

  ui.setlistForm.addEventListener('submit', addTrack);
  ui.setlistClear.addEventListener('click', clearSetlist);
  ui.packReset.addEventListener('click', resetPack);
  ui.refreshAll.addEventListener('click', refreshAll);
}

function init() {
  cacheElements();
  initTheme();

  // Сетлист: сохранённый список или стартовый набор из трёх треков.
  const storedSetlist = readStore(SETLIST_STORAGE_KEY, null);
  setlist = storedSetlist === null
    ? DEFAULT_SETLIST.map((title) => ({ id: makeId(), title, done: false }))
    : normalizeSetlist(storedSetlist);

  const storedPack = readStore(PACK_STORAGE_KEY, []);
  const validPackIds = new Set(PACK_ITEMS.map((item) => item.id));
  packDone = new Set(
    Array.isArray(storedPack) ? storedPack.filter((id) => validPackIds.has(id)) : [],
  );

  buildPackList();
  renderSetlist();
  updatePackProgress();
  updateSetlistProgress();
  bindEvents();

  // Первичная загрузка: погода для выбранного города и демонстрационная подборка книг.
  loadWeather(ui.city.value);
  searchBooks(ui.booksInput.value.trim() || DEFAULT_BOOK_QUERY);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
