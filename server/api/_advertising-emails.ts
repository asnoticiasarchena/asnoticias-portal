import { readEnv } from './_env.js';

const sendgridKey = readEnv('SENDGRID_API_KEY');
const sendgridFromEmail = readEnv('SENDGRID_FROM_EMAIL') || 'noreply@asnoticias.es';
const sendgridFromName = readEnv('SENDGRID_FROM_NAME') || 'AS Noticias';
const supportEmail = readEnv('ASNOTICIAS_SUPPORT_EMAIL') || 'support@asnoticias.es';

function escapeHtml(value: unknown) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrency(cents: number, currency = 'eur') {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: currency.toUpperCase() }).format((Number(cents) || 0) / 100);
}

async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}) {
  if (!sendgridKey || !params.to) return false;
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sendgridKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: params.to }], subject: params.subject }],
      from: { email: sendgridFromEmail, name: sendgridFromName },
      reply_to: { email: supportEmail, name: 'AS Noticias' },
      subject: params.subject,
      content: [
        { type: 'text/plain', value: params.text },
        { type: 'text/html', value: params.html },
      ],
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
      },
    }),
  });
  if (!response.ok) throw new Error(`SendGrid publicidad ${response.status}: ${await response.text()}`);
  return true;
}

function emailShell(title: string, body: string) {
  return `
    <div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6;max-width:680px;margin:0 auto;padding:24px;">
      <div style="border-bottom:1px solid #e5e7eb;padding-bottom:16px;margin-bottom:20px;">
        <p style="margin:0;color:#087ea4;font-weight:700;font-size:13px;">AS Noticias</p>
        <h1 style="font-size:24px;line-height:1.25;margin:6px 0 0;">${escapeHtml(title)}</h1>
      </div>
      ${body}
      <p style="margin-top:24px;color:#6b7280;font-size:12px;">Email transaccional sobre tu campaña publicitaria. Para soporte: ${escapeHtml(supportEmail)}.</p>
    </div>
  `;
}

export async function sendPaymentConfirmationEmail(params: {
  email: string;
  companyName: string;
  campaignCode: string;
  priceCents: number;
  currency?: string;
  paidAt?: string;
  panelUrl: string;
}) {
  const subject = `Pago confirmado - ${params.companyName}`;
  const amount = formatCurrency(params.priceCents, params.currency);
  const paidAt = params.paidAt || new Date().toISOString();
  const text = [
    `Pago confirmado`,
    `Marca: ${params.companyName}`,
    `Campaña: ${params.campaignCode}`,
    `Importe: ${amount}`,
    `Fecha: ${paidAt}`,
    '',
    `Tu campaña queda registrada y pasa a revisión editorial antes de activarse.`,
    `Panel: ${params.panelUrl}`,
  ].join('\n');
  const html = emailShell('Pago confirmado', `
    <p style="margin:0 0 14px;">Hemos recibido correctamente el pago de la campaña publicitaria.</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 18px;font-size:14px;">
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Marca</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(params.companyName)}</td></tr>
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Campaña</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(params.campaignCode)}</td></tr>
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Importe</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(amount)}</td></tr>
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Fecha</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(paidAt)}</td></tr>
    </table>
    <p style="margin:0 0 18px;color:#374151;">La campaña pasa ahora a revisión editorial antes de activarse.</p>
    <p style="margin:0;"><a href="${escapeHtml(params.panelUrl)}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;border-radius:999px;padding:10px 16px;font-weight:700;">Ver campaña</a></p>
  `);
  return sendTransactionalEmail({ to: params.email, subject, text, html });
}

export async function sendPaymentPendingEmail(params: {
  email: string;
  companyName: string;
  campaignCode: string;
  priceCents: number;
  currency?: string;
  createdAt?: string;
  panelUrl: string;
}) {
  const subject = `Pago pendiente - ${params.companyName}`;
  const amount = formatCurrency(params.priceCents, params.currency);
  const text = [
    `Pago pendiente`,
    `Marca: ${params.companyName}`,
    `Campaña: ${params.campaignCode}`,
    `Importe: ${amount}`,
    '',
    `La campaña todavía no tiene el pago confirmado. Puedes retomarlo desde tu panel.`,
    `Panel: ${params.panelUrl}`,
  ].join('\n');
  const html = emailShell('Pago pendiente', `
    <p style="margin:0 0 14px;">Tu campaña publicitaria está creada, pero todavía no tenemos el pago confirmado.</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 18px;font-size:14px;">
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Marca</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(params.companyName)}</td></tr>
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Campaña</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(params.campaignCode)}</td></tr>
      <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Importe</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(amount)}</td></tr>
    </table>
    <p style="margin:0 0 18px;color:#374151;">Puedes volver al panel y pulsar <strong>Pagar</strong> para completar el proceso.</p>
    <p style="margin:0;"><a href="${escapeHtml(params.panelUrl)}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;border-radius:999px;padding:10px 16px;font-weight:700;">Retomar pago</a></p>
  `);
  return sendTransactionalEmail({ to: params.email, subject, text, html });
}
