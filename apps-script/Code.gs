/**
 * GTA — учет ДДС. Веб-приложение Apps Script: принимает запросы от Netlify-функции
 * и пишет строки в Google Sheet. Работает полностью внутри твоего Google-аккаунта,
 * Cloud Console и сервис-аккаунты не нужны.
 *
 * НАСТРОЙКА:
 * 1. Замени SECRET ниже на свою длинную случайную строку (тот же секрет пропишешь
 *    в Netlify как переменную APPS_SCRIPT_SECRET).
 * 2. Deploy → New deployment → тип "Web app".
 *    Execute as: Me. Who has access: Anyone.
 * 3. Скопируй выданный URL (заканчивается на /exec) — это APPS_SCRIPT_URL для Netlify.
 * 4. Таблица создаётся автоматически при первом запросе и сохраняется в
 *    Script Properties — повторно не пересоздаётся.
 */

const SECRET = 'ЗАМЕНИ_НА_СВОЙ_СЕКРЕТ';
const SHEET_TITLE = 'GTA - Управленческий отчет ДДС';
const TAB_NAME = 'Операции';
const HEADER = [
  'Дата',
  'Назначение',
  'Касса',
  'Статья учета',
  'Сумма с НДС',
  'Без НДС',
  'Проект',
  'Источник документа',
  'Комментарий',
  'Добавлено',
];

function doGet() {
  return jsonOut({ status: 'ok' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut({ error: 'Некорректный JSON в запросе' });
  }

  if (body.secret !== SECRET) {
    return jsonOut({ error: 'unauthorized' });
  }

  if (body.action === 'getSheetUrl') {
    const ss = getOrCreateSheet();
    return jsonOut({ url: ss.getUrl() });
  }

  if (body.action === 'appendRows') {
    if (!Array.isArray(body.rows) || !body.rows.length) {
      return jsonOut({ error: 'rows пуст или отсутствует' });
    }
    const ss = getOrCreateSheet();
    const tab = ss.getSheetByName(TAB_NAME);
    tab.getRange(tab.getLastRow() + 1, 1, body.rows.length, HEADER.length).setValues(body.rows);
    return jsonOut({ rowsWritten: body.rows.length });
  }

  return jsonOut({ error: 'Неизвестный action: ' + body.action });
}

function getOrCreateSheet() {
  const props = PropertiesService.getScriptProperties();
  const existingId = props.getProperty('SHEET_ID');

  if (existingId) {
    try {
      return SpreadsheetApp.openById(existingId);
    } catch (err) {
      // Таблицу удалили вручную — пересоздаём ниже
    }
  }

  const ss = SpreadsheetApp.create(SHEET_TITLE);
  const tab = ss.getSheets()[0];
  tab.setName(TAB_NAME);
  tab.appendRow(HEADER);
  tab.setFrozenRows(1);
  tab.getRange(1, 1, 1, HEADER.length).setFontWeight('bold');

  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
