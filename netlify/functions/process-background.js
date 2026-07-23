const Anthropic = require('@anthropic-ai/sdk');
const { getStore, connectLambda } = require('@netlify/blobs');

const MODEL = 'claude-sonnet-5';

const EXTRACTION_INSTRUCTIONS = `
Ты обрабатываешь финансовый документ для внутреннего управленческого отчета компании.
Извлеки ВСЕ операции (транзакции), которые реально присутствуют в документе/сообщении.

Правила:
- Не придумывай и не дополняй данные, которых нет в документе. Если дата не ясна - верни null.
- Если это выписка с несколькими операциями - верни каждую отдельной строкой массива.
- Если это чек/квитанция - обычно одна операция (сумма из "TOTAL"/"Итого").
- Если это текстовое сообщение о получении/передаче наличных - одна операция.
- Суммы указывай числом без символов валюты, десятичный разделитель - точка.
- description - краткое человекочитаемое назначение (контрагент/повод), НЕ копируй весь мусор из банковских кодов.
- date - в формате DD.MM.YYYY, если год не указан явно, но понятен из контекста документа - подставь его.

Ответь СТРОГО валидным JSON без пояснений и без markdown-разметки, в виде массива:
[{"date": "DD.MM.YYYY" | null, "description": "string", "amount": number, "currency": "AED|USD|USDT|OMR|..." }]

Если операций нет вообще - верни [].
`.trim();

exports.handler = async function (event) {
  connectLambda(event);
  const jobsStore = getStore('jobs');
  let body;
  try {
    body = JSON.parse(event.body);
  } catch (e) {
    return;
  }

  const { jobId, docType, kassa, statya, proekt, comment, fileBase64, mimeType, textMessage, sourceLabel } = body;

  try {
    await jobsStore.setJSON(jobId, { status: 'processing' });

    const transactions = await extractTransactions({ docType, fileBase64, mimeType, textMessage });

    if (!transactions.length) {
      await jobsStore.setJSON(jobId, {
        status: 'done',
        rowsWritten: 0,
        message: 'AI не нашёл ни одной операции в документе. Проверьте файл вручную.',
      });
      return;
    }

    const rowsWritten = await writeToSheet({ transactions, kassa, statya, proekt, comment, sourceLabel });

    await jobsStore.setJSON(jobId, {
      status: 'done',
      rowsWritten,
      transactions,
    });
  } catch (err) {
    await jobsStore.setJSON(jobId, { status: 'error', error: err.message });
  }
};

async function extractTransactions({ docType, fileBase64, mimeType, textMessage }) {
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const contentBlocks = [];

  if (docType === 'cash_message') {
    contentBlocks.push({ type: 'text', text: `Сообщение от собственника:\n"""${textMessage}"""` });
  } else if (fileBase64 && mimeType === 'application/pdf') {
    contentBlocks.push({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 },
    });
  } else if (fileBase64) {
    contentBlocks.push({
      type: 'image',
      source: { type: 'base64', media_type: mimeType, data: fileBase64 },
    });
  }

  contentBlocks.push({ type: 'text', text: EXTRACTION_INSTRUCTIONS });

  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 8192,
    messages: [{ role: 'user', content: contentBlocks }],
  });

  const textOut = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();

  const cleaned = textOut.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');

  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    throw new Error('Не удалось разобрать ответ AI как JSON: ' + textOut.slice(0, 300));
  }
}

async function writeToSheet({ transactions, kassa, statya, proekt, comment, sourceLabel }) {
  const addedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const rows = transactions.map((t) => [
    t.date || '',
    t.currency ? `${t.description || ''} (${t.currency})` : t.description || '',
    kassa || '',
    statya || '',
    typeof t.amount === 'number' ? t.amount : '',
    '', // Без НДС - заполняется вручную в v1
    proekt || '',
    sourceLabel || '',
    comment || '',
    addedAt,
  ]);

  const res = await fetch(process.env.APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: process.env.APPS_SCRIPT_SECRET, action: 'appendRows', rows }),
  });
  const data = await res.json();

  if (data.error) throw new Error('Apps Script: ' + data.error);

  return data.rowsWritten;
}
