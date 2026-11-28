import crypto from 'crypto';
import fs from 'fs';
import {createRequire} from 'module';
import path from 'path';
import type nodemailerType from 'nodemailer';
import type webpushType from 'web-push';
import type {DeliveryStatus, UserNotification} from '../src/types/escritosia.ts';

const require = createRequire(import.meta.url);
const nodemailer = require('nodemailer') as typeof nodemailerType;
const webpush = require('web-push') as typeof webpushType;

const DATA_DIR = path.resolve(process.cwd(), '.data');
const VAPID_PATH = path.join(DATA_DIR, 'vapid.json');

interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedVapid: VapidKeys | null = null;

export function getVapidConfig(): VapidKeys {
  if (cachedVapid) return cachedVapid;

  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const envSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:seguridad@escritosia.local';

  if (envPublic && envPrivate) {
    cachedVapid = {publicKey: envPublic, privateKey: envPrivate, subject: envSubject};
    webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
    return cachedVapid;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }

  if (fs.existsSync(VAPID_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VAPID_PATH, 'utf-8')) as Partial<VapidKeys>;
      if (parsed.publicKey && parsed.privateKey) {
        cachedVapid = {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject: parsed.subject || envSubject,
        };
        webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
        return cachedVapid;
      }
    } catch {
      // Regenerate below if corrupted
    }
  }

  const generated = webpush.generateVAPIDKeys();
  cachedVapid = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject: envSubject,
  };
  fs.writeFileSync(VAPID_PATH, JSON.stringify(cachedVapid, null, 2), 'utf-8');
  webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
  return cachedVapid;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

export interface StoredPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  createdAt: string;
}

export async function dispatchRealEmail(params: {
  toEmail: string;
  subject: string;
  textBody: string;
}): Promise<{status: DeliveryStatus; detail: string; messageId?: string}> {
  if (!isSmtpConfigured()) {
    return {
      status: 'not_configured',
      detail:
        'Servicio de correo SMTP no configurado en el servidor (SMTP_HOST, SMTP_USER, SMTP_PASS). No se simuló ningún envío.',
    };
  }

  try {
    const port = Number(process.env.SMTP_PORT || '587');
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST!.trim(),
      port: Number.isFinite(port) ? port : 587,
      secure: port === 465,
      connectionTimeout: 3000,
      greetingTimeout: 3000,
      socketTimeout: 4000,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!.trim(),
      },
    });

    const fromAddress =
      process.env.SMTP_FROM?.trim() || `ESCRITOSIA Seguridad <${process.env.SMTP_USER!.trim()}>`;

    const info = await Promise.race([
      transporter.sendMail({
        from: fromAddress,
        to: params.toEmail,
        subject: params.subject,
        text: params.textBody,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Tiempo de espera agotado al conectar con el servidor SMTP.')), 4500)
      ),
    ]);

    const accepted = Array.isArray(info.accepted) && info.accepted.length > 0;
    return {
      status: accepted ? 'delivered' : 'sent',
      detail: accepted
        ? `Correo aceptado por el servidor SMTP (${info.messageId || 'sin ID'}).`
        : `Correo enviado (${info.messageId || 'sin ID'}).`,
      messageId: info.messageId,
    };
  } catch (err) {
    return {
      status: 'failed',
      detail: err instanceof Error ? err.message : 'Error inesperado al enviar correo SMTP.',
    };
  }
}

export async function dispatchRealWebPush(params: {
  subscriptions: StoredPushSubscription[];
  category: UserNotification['category'];
}): Promise<{
  status: DeliveryStatus;
  detail: string;
  expiredEndpoints: string[];
}> {
  if (!params.subscriptions || params.subscriptions.length === 0) {
    return {
      status: 'not_subscribed',
      detail: 'El usuario no tiene notificaciones push activadas en este navegador o dispositivo.',
      expiredEndpoints: [],
    };
  }

  getVapidConfig();

  // Privacy rule (Section 10): Never include sensitive PII or reporter identity in push payloads.
  const genericBody =
    params.category === 'moderation'
      ? 'Tienes una resolución en tu Centro de notificaciones y seguridad de ESCRITOSIA.'
      : params.category === 'legal'
        ? 'Actualización importante de políticas en el Centro legal y de seguridad.'
        : 'Tienes un nuevo aviso en ESCRITOSIA.';

  const payload = JSON.stringify({
    title: 'ESCRITOSIA · Aviso de cuenta',
    body: genericBody,
    url: '/',
  });

  let sentCount = 0;
  let lastError = '';
  const expiredEndpoints: string[] = [];

  for (const sub of params.subscriptions) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: sub.keys,
        },
        payload
      );
      sentCount += 1;
    } catch (err: unknown) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as {statusCode?: number}).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        expiredEndpoints.push(sub.endpoint);
      }
      lastError = err instanceof Error ? err.message : 'Fallo en servicio push del navegador.';
    }
  }

  if (sentCount > 0) {
    return {
      status: 'sent',
      detail: `Notificación push enviada a ${sentCount} dispositivo(s).`,
      expiredEndpoints,
    };
  }

  return {
    status: 'failed',
    detail: lastError || 'No se pudo entregar la notificación push.',
    expiredEndpoints,
  };
}

export function buildModerationEmailText(notification: UserNotification): string {
  const m = notification.moderationDetails;
  if (!m) {
    return `${notification.title}\n\n${notification.message}\n\nFecha: ${new Date(notification.createdAt).toLocaleString('es-AR')}`;
  }
  return [
    'ESCRITOSIA – Aviso de moderación',
    '',
    notification.message,
    '',
    `Contenido involucrado: ${m.involvedContent}`,
    `Norma incumplida: ${m.ruleViolated}`,
    `Motivo: ${m.reason}`,
    `Medida aplicada: ${m.measureTaken}`,
    m.durationText ? `Duración de la medida: ${m.durationText}` : null,
    `Fecha y hora de la decisión: ${new Date(m.decisionAt).toLocaleString('es-AR')}`,
    m.appealable
      ? 'Apelación: Podés consultar los detalles completos e iniciar una apelación desde Cuenta y Seguridad > Centro de notificaciones y seguridad.'
      : 'Esta resolución no admite apelación ordinaria.',
    '',
    'Nota de confidencialidad: Este aviso protege tu privacidad y nunca expone datos de terceros denunciantes.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function makeNotificationId(): string {
  return `notif-${crypto.randomUUID().slice(0, 12)}`;
}
