const docTypeEl = document.getElementById('docType');
const fileZone = document.getElementById('fileZone');
const textZone = document.getElementById('textZone');
const fileInput = document.getElementById('fileInput');
const textMessage = document.getElementById('textMessage');
const form = document.getElementById('uploadForm');
const submitBtn = document.getElementById('submitBtn');
const resultBox = document.getElementById('resultBox');
const sheetLink = document.getElementById('sheetLink');

// Инициализация: создаём (или получаем) таблицу и показываем ссылку на неё
fetch('/.netlify/functions/setup-sheet')
  .then((r) => r.json())
  .then((data) => {
    if (data.url) sheetLink.href = data.url;
  })
  .catch(() => {
    sheetLink.textContent = 'Таблица недоступна — проверьте настройки';
  });

docTypeEl.addEventListener('change', toggleZones);
toggleZones();

function toggleZones() {
  const isMessage = docTypeEl.value === 'cash_message';
  fileZone.classList.toggle('hidden', isMessage);
  textZone.classList.toggle('hidden', !isMessage);
  fileInput.required = !isMessage;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  submitBtn.disabled = true;
  submitBtn.textContent = 'Обрабатываю...';
  showResult('', 'pending');

  try {
    const docType = docTypeEl.value;
    const kassa = document.getElementById('kassa').value;
    const statya = document.getElementById('statya').value;
    const proekt = document.getElementById('proekt').value;
    const comment = document.getElementById('comment').value;
    const jobId = crypto.randomUUID();

    let fileBase64 = null;
    let mimeType = null;
    let sourceLabel = '';

    if (docType === 'cash_message') {
      if (!textMessage.value.trim()) throw new Error('Введите текст сообщения');
      sourceLabel = 'Сообщение собственника';
    } else {
      const file = fileInput.files[0];
      if (!file) throw new Error('Прикрепите файл');
      mimeType = file.type || 'application/octet-stream';
      fileBase64 = await fileToBase64(file);
      sourceLabel = file.name;
    }

    const payload = {
      jobId,
      docType,
      kassa,
      statya,
      proekt,
      comment,
      fileBase64,
      mimeType,
      textMessage: textMessage.value,
      sourceLabel,
    };

    // Фоновая функция отвечает сразу (202), обработка идёт асинхронно
    await fetch('/.netlify/functions/process-background', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    await pollStatus(jobId);
    form.reset();
    toggleZones();
  } catch (err) {
    showResult(err.message, 'err');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Обработать и записать в таблицу';
  }
});

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

async function pollStatus(jobId) {
  const maxAttempts = 90; // ~4.5 минуты при интервале 3с — с запасом для длинных выписок
  for (let i = 0; i < maxAttempts; i++) {
    await sleep(3000);
    const res = await fetch(`/.netlify/functions/status?jobId=${jobId}`);
    const job = await res.json();

    if (job.status === 'done') {
      renderDone(job);
      return;
    }
    if (job.status === 'error') {
      showResult(job.error || 'Неизвестная ошибка обработки', 'err');
      return;
    }
    showResult('Обрабатываю документ (AI-распознавание может занять до пары минут для больших выписок)...', 'pending');
  }
  showResult('Обработка идёт дольше обычного — проверьте таблицу позже, задача выполняется в фоне.', 'pending');
}

function renderDone(job) {
  if (!job.rowsWritten) {
    showResult(job.message || 'Операции не найдены', 'err');
    return;
  }

  let html = `<h3>Готово</h3><p>Записано строк: <strong>${job.rowsWritten}</strong></p>`;
  if (job.transactions && job.transactions.length) {
    html += '<table><tr><th>Дата</th><th>Назначение</th><th>Сумма</th></tr>';
    job.transactions.forEach((t) => {
      html += `<tr><td>${t.date || '—'}</td><td>${escapeHtml(t.description || '')}</td><td>${t.amount ?? '—'} ${t.currency || ''}</td></tr>`;
    });
    html += '</table>';
  }
  resultBox.innerHTML = html;
  resultBox.className = 'card result ok';
}

function showResult(msg, kind) {
  resultBox.classList.remove('hidden');
  resultBox.className = `card result ${kind}`;
  resultBox.innerHTML = kind === 'pending' ? `<p>${msg}</p>` : `<p>${escapeHtml(msg)}</p>`;
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
