import { readEnv } from './_env.js';

function cleanText(value: unknown, maxLength = 4000) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function escapeHtml(value: string) {
  return value.replace(/[<>&"]/g, (char) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
  }[char] || char));
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.status(405).json({ success: false, error: 'Método no permitido.' });
    return;
  }

  try {
    const name = cleanText(request.body?.name, 120);
    const contact = cleanText(request.body?.contact, 180);
    const referenceUrl = cleanText(request.body?.referenceUrl || request.body?.url, 600);
    const message = cleanText(request.body?.message || request.body?.prompt, 6000);

    if (message.length < 12) {
      response.status(400).json({ success: false, error: 'Cuéntanos un poco más sobre la pauta.' });
      return;
    }
    if (contact.includes('@') && !isValidEmail(contact)) {
      response.status(400).json({ success: false, error: 'El email de contacto no parece válido.' });
      return;
    }

    const apiKey = readEnv('SENDGRID_API_KEY');
    const fromEmail = readEnv('SENDGRID_FROM_EMAIL') || 'news@asnoticias.es';
    const toEmail = readEnv('PUBLIC_SUGGESTION_TO_EMAIL', 'ASNOTICIAS_PUBLIC_SUGGESTION_EMAIL') || 'support@asnoticias.es';
    if (!apiKey) {
      response.status(503).json({ success: false, error: 'El formulario no está configurado para enviar ahora.' });
      return;
    }

    const subject = `Sugerencia de pauta${name ? ` de ${name}` : ''}`;
    const html = `
      <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111827">
        <h2>Nueva sugerencia de pauta</h2>
        <p><strong>Nombre:</strong> ${escapeHtml(name || 'No informado')}</p>
        <p><strong>Contacto:</strong> ${escapeHtml(contact || 'No informado')}</p>
        <p><strong>Referencia:</strong> ${referenceUrl ? `<a href="${escapeHtml(referenceUrl)}">${escapeHtml(referenceUrl)}</a>` : 'No informada'}</p>
        <hr />
        <p style="white-space:pre-wrap">${escapeHtml(message)}</p>
      </div>
    `;

    const sendResponse = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: toEmail }], subject }],
        from: { email: fromEmail, name: 'AS Noticias' },
        reply_to: isValidEmail(contact) ? { email: contact, name: name || contact } : undefined,
        content: [
          {
            type: 'text/plain',
            value: [
              'Nueva sugerencia de pauta',
              `Nombre: ${name || 'No informado'}`,
              `Contacto: ${contact || 'No informado'}`,
              `Referencia: ${referenceUrl || 'No informada'}`,
              '',
              message,
            ].join('\n'),
          },
          { type: 'text/html', value: html },
        ],
      }),
    });

    if (!sendResponse.ok) {
      const text = await sendResponse.text().catch(() => '');
      throw new Error(text || `SendGrid ${sendResponse.status}`);
    }

    response.status(200).json({ success: true });
  } catch (error) {
    console.error('public-suggestion error', error);
    response.status(500).json({ success: false, error: 'No se pudo enviar la sugerencia ahora.' });
  }
}
