// Просто проксирует запрос в Apps Script Web App - там таблица создаётся
// (или уже существует) и хранится в Script Properties самого скрипта.
exports.handler = async function () {
  try {
    const res = await fetch(process.env.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: process.env.APPS_SCRIPT_SECRET, action: 'getSheetUrl' }),
    });
    const data = await res.json();

    if (data.error) throw new Error(data.error);

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
