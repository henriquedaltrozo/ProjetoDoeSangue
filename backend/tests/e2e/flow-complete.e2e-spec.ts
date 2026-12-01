/**
 * E2E multiprocesso: cada serviço é um processo Node separado, executando o
 * build (`services/<nome>/dist`) com seu próprio node_modules, e cada um com
 * seu próprio banco (`<schema>_db`). O teste só fala HTTP com o gateway e
 * consulta os bancos para observar os efeitos assíncronos.
 * Pré-requisitos: Postgres e Redis no ar e `pnpm run build` em cada serviço.
 */
import { ChildProcess, spawn } from 'child_process';
import { createDecipheriv, createHmac } from 'crypto';
import * as path from 'path';
import axios, { AxiosInstance } from 'axios';
import { Client } from 'pg';
import { EligibilityResult, Role, NotificationJobType } from '@shared/contracts';

const AppointmentStatus = {
  ELIGIBILITY_CONFIRMED: 'ELIGIBILITY_CONFIRMED',
  CONFIRMED: 'CONFIRMED',
  CHECKIN_PERFORMED: 'CHECKIN_PERFORMED',
  COMPLETED: 'COMPLETED',
} as const;
const NotificationStatus = { SENT: 'SENT' } as const;

const PORTS = {
  gateway: 13000,
  auth: 13001,
  eligibility: 13002,
  scheduling: 13003,
  notification: 13004,
};
const SERVICES = ['auth', 'eligibility', 'scheduling', 'notification', 'gateway'] as const;
const SCHEMAS = ['auth', 'eligibility', 'scheduling', 'notification'] as const;
const SETUP_TOKEN = 'e2e-setup-token';
const FRONT_ORIGIN = 'http://localhost:5173';
const ROOT = path.resolve(__dirname, '../..');

const dbConfig = (database: string) => {
  const service = database.replace(/_db$/, '').toUpperCase();
  return {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env[`${service}_DB_USERNAME`] ?? process.env.DB_USERNAME ?? 'postgres',
    password: process.env[`${service}_DB_PASSWORD`] ?? process.env.DB_PASSWORD ?? 'postgres',
    database,
  };
};

/** Recria um banco por serviço (auth_db, eligibility_db, ...), cada um com seu schema. */
async function resetDatabases(): Promise<void> {
  if (process.env.E2E_SKIP_RESET === '1') return;
  const admin = new Client(dbConfig(process.env.DB_ADMIN_DATABASE ?? 'postgres'));
  await admin.connect();
  try {
    for (const s of SCHEMAS) {
      await admin.query(`DROP DATABASE IF EXISTS ${s}_db WITH (FORCE)`);
      await admin.query(`CREATE DATABASE ${s}_db`);
    }
  } finally {
    await admin.end();
  }
  for (const s of SCHEMAS) {
    const c = new Client(dbConfig(`${s}_db`));
    await c.connect();
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${s}`);
    await c.end();
  }
}

const processes: ChildProcess[] = [];

async function waitHealth(port: number, name: string): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < 40_000) {
    try {
      const res = await axios.get(`http://localhost:${port}/health`, {
        validateStatus: () => true,
      });
      if (res.status === 200) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Serviço ${name} não ficou saudável a tempo.`);
}

/**
 * Assina um link como os serviços fazem (HMAC com chave derivada do JWT_SECRET e de um rótulo). O
 * registro de envios guarda os e-mails com os tokens omitidos, então o teste monta o link que o
 * doador recebeu em vez de lê-lo de lá.
 */
function signLink(label: string, payload: object): string {
  const key = createHmac('sha256', process.env.JWT_SECRET ?? '')
    .update(label)
    .digest();
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
}

async function startServices(): Promise<void> {
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    ADMIN_SETUP_TOKEN: SETUP_TOKEN,
    CORS_ORIGINS: FRONT_ORIGIN,
    GATEWAY_PORT: String(PORTS.gateway),
    AUTH_SERVICE_PORT: String(PORTS.auth),
    ELIGIBILITY_SERVICE_PORT: String(PORTS.eligibility),
    SCHEDULING_SERVICE_PORT: String(PORTS.scheduling),
    NOTIFICATION_SERVICE_PORT: String(PORTS.notification),
    AUTH_SERVICE_URL: `http://localhost:${PORTS.auth}`,
    ELIGIBILITY_SERVICE_URL: `http://localhost:${PORTS.eligibility}`,
    SCHEDULING_SERVICE_URL: `http://localhost:${PORTS.scheduling}`,
    NOTIFICATION_SERVICE_URL: `http://localhost:${PORTS.notification}`,
    ...Object.fromEntries(SCHEMAS.map((s) => [`${s.toUpperCase()}_DB_DATABASE`, `${s}_db`])),
  };
  for (const name of SERVICES) {
    const dir = path.join(ROOT, 'services', name);
    const child = spawn('node', [`dist/services/${name}/src/main.js`], {
      cwd: dir,
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    processes.push(child);
  }
  await Promise.all(SERVICES.map((name) => waitHealth(PORTS[name], name)));
}

/**
 * Os dados pessoais ficam cifrados no banco (AES-256-GCM, formato `gcm:` + base64(iv | etiqueta |
 * cifra)) e os destinatários são achados por um índice cego (HMAC do e-mail em minúsculas com uma
 * subchave da DATA_ENCRYPTION_KEY). O teste é caixa-preta: refaz as duas contas aqui, a partir do
 * formato, em vez de importar o código dos serviços.
 */
const dataKey = () => Buffer.from(process.env.DATA_ENCRYPTION_KEY ?? '', 'hex');

function decryptStored(value: string): string {
  const raw = Buffer.from(value.slice('gcm:'.length), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', dataKey(), raw.subarray(0, 12), {
    authTagLength: 16,
  });
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

function emailIndexOf(email: string): string {
  const subkey = createHmac('sha256', dataKey()).update('doesangue:blind-index:v1').digest();
  return createHmac('sha256', subkey)
    .update(`email\u0000${email.trim().toLowerCase()}`)
    .digest('hex');
}

async function poll<T>(
  fn: () => Promise<T | null | undefined>,
  { timeoutMs = 15_000, intervalMs = 250 } = {},
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const result = await fn();
    if (result) return result;
    if (Date.now() - start > timeoutMs) throw new Error('Timeout aguardando condição no polling.');
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

describe('Fluxo completo (e2e via gateway)', () => {
  let db: Client;
  let dbEligibility: Client;
  let dbScheduling: Client;
  let dbAuth: Client;
  let http: AxiosInstance;

  /** O check-in só vale no dia do agendamento: trazê-lo para agora faz o teste passar a qualquer hora. */
  const moveAppointmentToNow = (id: string) =>
    dbScheduling.query('UPDATE scheduling.appointments SET "dateTime" = $2 WHERE id = $1', [
      id,
      new Date(),
    ]);

  const suffix = Date.now();
  const adminEmail = `admin.e2e.${suffix}@example.com`;
  const donorEmail = `donor.e2e.${suffix}@example.com`;
  const cpf = validCpf(suffix);

  let adminToken: string;
  let donorToken: string;
  let donorId: string;
  let donorUserId: string;
  let unitId: string;
  let appointmentId: string;
  let appointmentDateTime: string;

  beforeAll(async () => {
    await resetDatabases();
    await startServices();
    db = new Client(dbConfig('notification_db'));
    await db.connect();
    dbEligibility = new Client(dbConfig('eligibility_db'));
    await dbEligibility.connect();
    dbScheduling = new Client(dbConfig('scheduling_db'));
    await dbScheduling.connect();
    dbAuth = new Client(dbConfig('auth_db'));
    await dbAuth.connect();
    http = axios.create({
      baseURL: `http://localhost:${PORTS.gateway}`,
      validateStatus: () => true,
    });
  }, 120_000);

  afterAll(async () => {
    await db?.end();
    await dbEligibility?.end();
    await dbScheduling?.end();
    await dbAuth?.end();
    for (const p of processes) p.kill('SIGTERM');
  });

  it('bootstrap: cria o primeiro admin sem autenticação (BootstrapOrAdminGuard)', async () => {
    const adminBody = { email: adminEmail, password: 'passwordAdmin123', name: 'Admin E2E' };

    const withoutToken = await http.post('/auth/admin', adminBody);
    expect(withoutToken.status).toBe(403);
    const wrongToken = await http.post('/auth/admin', adminBody, {
      headers: { 'x-setup-token': 'wrong' },
    });
    expect(wrongToken.status).toBe(403);

    const res = await http.post('/auth/admin', adminBody, {
      headers: { 'x-setup-token': SETUP_TOKEN },
    });
    expect(res.status).toBe(201);
    expect(res.data.role).toBe(Role.ADMIN);

    const secondAttempt = await http.post('/auth/admin', {
      email: `other.${suffix}@example.com`,
      password: 'passwordAdmin123',
      name: 'Outro Admin',
    });
    expect([401, 403]).toContain(secondAttempt.status);

    const login = await http.post('/auth/login', {
      email: adminEmail,
      password: 'passwordAdmin123',
    });
    expect(login.status).toBe(200);
    adminToken = login.data.accessToken;
    expect(adminToken).toBeTruthy();
  });

  it('cadastra um doador (auth-service + eligibility-service orquestrados)', async () => {
    const res = await http.post('/auth/register', {
      email: donorEmail,
      password: 'donorPassword123',
      name: 'Donor E2E',
      cpf,
      birthDate: '1995-04-12',
      sex: 'F',
      weightKg: 65,
      healthDataConsent: true,
      consentTermVersion: '2026-11-18',
    });
    expect(res.status).toBe(201);
    expect(res.data.user.donorId).toBeTruthy();
    donorToken = res.data.accessToken;
    donorId = res.data.user.donorId;
    donorUserId = res.data.user.id;
    expect(res.data.user.emailVerified).toBe(false);
  });

  it('o cadastro grava a versão do termo e a base legal, e recusa um termo de outra versão', async () => {
    const donorRow = (
      await dbEligibility.query('SELECT * FROM eligibility.donors WHERE id = $1', [donorId])
    ).rows[0];
    expect(donorRow.consentTermVersion).toBe('2026-11-18');
    expect(donorRow.healthDataLegalBasis).toBe('LGPD_ART_11_I');
    expect(donorRow.personalDataLegalBasis).toBe('LGPD_ART_7_I');

    const outdated = await http.post('/auth/register', {
      email: `termo-antigo-${Date.now()}@example.com`,
      password: 'donorPassword123',
      name: 'Termo Antigo',
      cpf: '52998224725',
      birthDate: '1995-04-12',
      sex: 'F',
      weightKg: 65,
      healthDataConsent: true,
      consentTermVersion: '2020-01-01',
    });
    expect(outdated.status).toBe(400);
    expect(JSON.stringify(outdated.data)).toMatch(/termo de consentimento mudou/);

    const withoutVersion = await http.post('/auth/register', {
      email: `sem-termo-${Date.now()}@example.com`,
      password: 'donorPassword123',
      name: 'Sem Termo',
      cpf: '52998224725',
      birthDate: '1995-04-12',
      sex: 'F',
      weightKg: 65,
      healthDataConsent: true,
    });
    expect(withoutVersion.status).toBe(400);
    expect(JSON.stringify(withoutVersion.data)).toMatch(/versão do termo de consentimento/);
  });

  it('os dados pessoais do doador ficam cifrados em repouso (elegibilidade e autenticação)', async () => {
    const donorRow = (
      await dbEligibility.query('SELECT * FROM eligibility.donors WHERE id = $1', [donorId])
    ).rows[0];
    for (const column of ['completeName', 'cpf', 'birthDate', 'email', 'weightKg']) {
      expect(String(donorRow[column])).toMatch(/^gcm:/);
    }
    expect(decryptStored(donorRow.cpf)).toBe(cpf);
    expect(decryptStored(donorRow.email)).toBe(donorEmail);
    expect(decryptStored(donorRow.birthDate)).toBe('1995-04-12');
    const stored = JSON.stringify(donorRow);
    for (const clear of [cpf, donorEmail, 'Donor E2E', '1995-04-12']) {
      expect(stored).not.toContain(clear);
    }

    const userRow = (await dbAuth.query('SELECT * FROM auth.users WHERE id = $1', [donorUserId]))
      .rows[0];
    expect(String(userRow.email)).toMatch(/^gcm:/);
    expect(String(userRow.name)).toMatch(/^gcm:/);
    expect(decryptStored(userRow.email)).toBe(donorEmail);
    expect(JSON.stringify(userRow)).not.toContain(donorEmail);
    expect(userRow.emailIndex).toBe(emailIndexOf(donorEmail));
  });

  it('o doador confirma o e-mail pelo link das boas-vindas', async () => {
    const welcome = await poll(async () => {
      const { rows } = await db.query(
        `SELECT * FROM notification.sent_notifications WHERE type = $1 AND "recipientIndex" = $2`,
        [NotificationJobType.WELCOME, emailIndexOf(donorEmail)],
      );
      return rows[0] ?? null;
    });
    expect(decryptStored(welcome.message)).toContain('verify-email?token=[omitido]');
    expect(decryptStored(welcome.recipient)).toBe(donorEmail);

    const token = signLink('email-verification:v1', {
      u: donorUserId,
      e: donorEmail,
      x: Date.now() + 3_600_000,
      v: 1,
    });
    const verified = await http.post('/auth/verify-email', { token });
    expect(verified.status).toBe(200);
    expect(verified.data).toEqual({ email: donorEmail, changed: false });

    const login = await http.post('/auth/login', {
      email: donorEmail,
      password: 'donorPassword123',
    });
    expect(login.data.user.emailVerified).toBe(true);
    donorToken = login.data.accessToken;
  });

  it('o eligibility-service informa o doador de um usuário (consulta interna da reconciliação do cadastro)', async () => {
    const internal = axios.create({
      baseURL: `http://localhost:${PORTS.eligibility}`,
      validateStatus: () => true,
      headers: { 'x-internal-api-key': process.env.INTERNAL_API_KEY ?? '' },
    });

    const found = await internal.get(`/donors/internal/by-user/${donorUserId}`);
    const missing = await internal.get(
      '/donors/internal/by-user/00000000-0000-4000-8000-000000000000',
    );
    const noKey = await axios.get(
      `http://localhost:${PORTS.eligibility}/donors/internal/by-user/${donorUserId}`,
      { validateStatus: () => true },
    );

    expect(found.status).toBe(200);
    expect(found.data).toEqual({ id: donorId });
    expect(missing.status).toBe(404);
    expect(noKey.status).toBe(401);
  });

  it('[admin] cadastra uma unidade de coleta', async () => {
    const res = await http.post(
      '/collection-units',
      {
        name: 'Hemocentro E2E',
        address: 'Rua dos Testes, 123',
        neighborhood: 'Centro',
        city: 'São Paulo',
        uf: 'SP',
        phone: '1122223333',
        simultaneousCapacity: 2,
      },
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(res.status).toBe(201);
    unitId = res.data.id;
  });

  it('doador agenda uma doação e tem a elegibilidade confirmada de forma síncrona', async () => {
    const slotMs = 30 * 60_000;
    const dateTime = new Date(
      Math.ceil((Date.now() + 2 * 3_600_000) / slotMs) * slotMs,
    ).toISOString();
    const res = await http.post(
      '/appointments',
      { donorId, collectionUnitId: unitId, dateTime },
      { headers: { Authorization: `Bearer ${donorToken}` } },
    );
    expect(res.status).toBe(201);
    expect(res.data.status).toBe(AppointmentStatus.ELIGIBILITY_CONFIRMED);
    expect(res.data.eligibilityAssessment.result).toBe(EligibilityResult.ELIGIBLE);
    appointmentId = res.data.id;
    appointmentDateTime = res.data.dateTime;
  });

  it('o lembrete de 24h é processado de forma assíncrona pelo notification-service', async () => {
    const line = await poll(async () => {
      const { rows } = await db.query(
        `SELECT * FROM notification.sent_notifications WHERE "jobId" = $1`,
        [`reminder-${appointmentId}`],
      );
      return rows[0] ?? null;
    });
    expect(line.type).toBe(NotificationJobType.REMINDER_24H);
    expect(decryptStored(line.recipient)).toBe(donorEmail);
    expect(line.status).toBe(NotificationStatus.SENT);
  });

  it('o doador confirma a presença pelo link do e-mail, sem login, e o agendamento fica CONFIRMED', async () => {
    const { rows } = await db.query(
      `SELECT message FROM notification.sent_notifications WHERE "jobId" = $1`,
      [`reminder-${appointmentId}`],
    );
    expect(decryptStored(rows[0].message)).toContain('confirm-attendance?token=[omitido]');
    const token = signLink('attendance-confirmation:v1', {
      a: appointmentId,
      e: new Date(appointmentDateTime).getTime(),
      v: 1,
    });

    const tampered = await http.post('/appointments/confirm-attendance', {
      token: `${token}x`,
    });
    expect(tampered.status).toBe(400);

    const confirmed = await http.post('/appointments/confirm-attendance', { token });
    expect(confirmed.status).toBe(200);
    expect(confirmed.data.status).toBe(AppointmentStatus.CONFIRMED);
    expect(confirmed.data.confirmedAt).toBeTruthy();
    expect(confirmed.data).not.toHaveProperty('donorId');

    const again = await http.post('/appointments/confirm-attendance', { token });
    expect(again.status).toBe(200);
    expect(again.data.status).toBe(AppointmentStatus.CONFIRMED);

    const detail = await http.get(`/appointments/${appointmentId}`, {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    expect(detail.data.status).toBe(AppointmentStatus.CONFIRMED);
  });

  it('[admin] faz check-in e conclui o agendamento', async () => {
    await moveAppointmentToNow(appointmentId);
    const checkin = await http.post(
      `/appointments/${appointmentId}/checkin`,
      {},
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(checkin.status).toBe(201);
    expect(checkin.data.status).toBe(AppointmentStatus.CHECKIN_PERFORMED);

    const complete = await http.post(
      `/appointments/${appointmentId}/complete`,
      {},
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(complete.status).toBe(201);
    expect(complete.data.status).toBe(AppointmentStatus.COMPLETED);
  });

  it('a conclusão atualiza lastDonationAt no eligibility-service e enfileira o aviso de intervalo', async () => {
    const donor = await poll(async () => {
      const res = await http.get(`/donors/${donorId}`, {
        headers: { Authorization: `Bearer ${donorToken}` },
      });
      return res.data?.lastDonationAt ? res.data : null;
    });
    expect(donor.lastDonationAt).toBeTruthy();

    const line = await poll(async () => {
      const { rows } = await db.query(
        `SELECT * FROM notification.sent_notifications
         WHERE "donorId" = $1 AND type = $2
         ORDER BY "sentAt" DESC LIMIT 1`,
        [donorId, NotificationJobType.INTERVAL_COMPLETED],
      );
      return rows[0] ?? null;
    });
    expect(decryptStored(line.recipient)).toBe(donorEmail);
    expect(line.status).toBe(NotificationStatus.SENT);
  });

  describe('segurança', () => {
    it('envia cabeçalhos de segurança (helmet) e não expõe x-powered-by', async () => {
      const res = await http.get('/health');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('rotas internas (serviço a serviço) não são alcançáveis pelo gateway, nem com a chave', async () => {
      const headers = { 'x-internal-api-key': process.env.INTERNAL_API_KEY ?? 'qualquer' };
      const contacts = await http.get('/donors/internal/contacts', { headers });
      const create = await http.post('/donors', {}, { headers });
      const assess = await http.post('/eligibility/internal/assess', {}, { headers });
      expect([contacts.status, create.status, assess.status]).toEqual([404, 404, 404]);
    });

    it('CORS: só a origem do front recebe permissão', async () => {
      const allowed = await http.options('/auth/login', {
        headers: { Origin: FRONT_ORIGIN, 'Access-Control-Request-Method': 'POST' },
      });
      expect(allowed.headers['access-control-allow-origin']).toBe(FRONT_ORIGIN);
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const denied = await http.options('/auth/login', {
        headers: {
          Origin: 'http://site-malicioso.example',
          'Access-Control-Request-Method': 'POST',
        },
      });
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('refresh token fica só no cookie httpOnly e a sessão renova por ele', async () => {
      const login = await http.post('/auth/login', {
        email: donorEmail,
        password: 'donorPassword123',
      });
      expect(login.status).toBe(200);
      expect(login.data).not.toHaveProperty('refreshToken');

      const setCookie = (login.headers['set-cookie'] ?? []) as string[];
      const cookie = setCookie.find((c) => c.startsWith('doesangue_rt='));
      expect(cookie).toBeTruthy();
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/Path=\/auth/i);
      const value = (cookie as string).split(';')[0];

      const withoutCookie = await http.post('/auth/refresh');
      expect(withoutCookie.status).toBe(401);

      const badOrigin = await http.post('/auth/refresh', undefined, {
        headers: { Cookie: value, Origin: 'http://site-malicioso.example' },
      });
      expect(badOrigin.status).toBe(403);

      const renewed = await http.post('/auth/refresh', undefined, {
        headers: { Cookie: value, Origin: FRONT_ORIGIN },
      });
      expect(renewed.status).toBe(200);
      expect(renewed.data.accessToken).toBeTruthy();
      expect(renewed.headers['set-cookie']).toBeDefined();

      const reuse = await http.post('/auth/refresh', undefined, {
        headers: { Cookie: value, Origin: FRONT_ORIGIN },
      });
      expect(reuse.status).toBe(401);
      const renewedSession = await http.get('/auth/me', {
        headers: { Authorization: `Bearer ${renewed.data.accessToken}` },
      });
      expect(renewedSession.status).toBe(401);
      const previousSession = await http.get('/auth/me', {
        headers: { Authorization: `Bearer ${donorToken}` },
      });
      expect(previousSession.status).toBe(401);

      await new Promise((r) => setTimeout(r, 1_100));
      const again = await http.post('/auth/login', {
        email: donorEmail,
        password: 'donorPassword123',
      });
      expect(again.status).toBe(200);
      donorToken = again.data.accessToken;
      const newSession = await http.get('/auth/me', {
        headers: { Authorization: `Bearer ${donorToken}` },
      });
      expect(newSession.status).toBe(200);
    });

    it('bloqueia a conta após 5 senhas erradas seguidas (429), mesmo com a senha certa', async () => {
      const email = `block.${suffix}@example.com`;
      await http.post(
        '/auth/admin',
        { email, password: 'passwordAdmin123', name: 'Alvo' },
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        },
      );

      for (let i = 0; i < 5; i += 1) {
        const failure = await http.post('/auth/login', { email, password: 'errada' });
        expect(failure.status).toBe(401);
      }
      const blocked = await http.post('/auth/login', { email, password: 'passwordAdmin123' });
      expect(blocked.status).toBe(429);
    });
  });

  describe('confiabilidade do outbox', () => {
    const admin = () => ({ headers: { Authorization: `Bearer ${adminToken}` } });
    const appointmentEvent = async () => {
      const { rows } = await dbScheduling.query(
        `SELECT * FROM scheduling.outbox_events WHERE payload->>'appointmentId' = $1 AND type = 'DONATION_COMPLETED' ORDER BY "createdAt"`,
        [appointmentId],
      );
      return rows;
    };
    const insertFailure = async (nextAttempt: string, reprocessings = 0) => {
      const { rows } = await dbScheduling.query(
        `INSERT INTO scheduling.outbox_events
           (type, payload, status, attempts, reprocessings, "nextAttemptAt", "createdAt", "lastError")
         VALUES ('DONATION_COMPLETED', $1, 'FAILURE', 8, $2, ${nextAttempt}, now(), 'simulado')
         RETURNING id`,
        [JSON.stringify({ appointmentId, donorId, donationDate: '2020-01-01' }), reprocessings],
      );
      return rows[0].id as string;
    };
    const warningLines = async () =>
      (
        await db.query(
          `SELECT 1 FROM notification.sent_notifications WHERE "donorId" = $1 AND type = $2`,
          [donorId, NotificationJobType.INTERVAL_COMPLETED],
        )
      ).rowCount;

    it('a conclusão gerou exatamente um evento, já processado', async () => {
      const events = await poll(async () => {
        const e = await appointmentEvent();
        return e.length && e.every((x) => x.status === 'PROCESSED') ? e : null;
      });
      expect(events).toHaveLength(1);
      expect(events[0].payload.donationDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('só admin enxerga as falhas do outbox', async () => {
      const asAdmin = await http.get('/outbox/failures', admin());
      expect(asAdmin.status).toBe(200);
      expect(asAdmin.data).toEqual([]);

      const asDonor = await http.get('/outbox/failures', {
        headers: { Authorization: `Bearer ${donorToken}` },
      });
      expect(asDonor.status).toBe(403);
    });

    it('um admin reprocessa um evento em FAILURE; repetir não recua a data nem duplica o aviso', async () => {
      const before = (await http.get(`/donors/${donorId}`, admin())).data.lastDonationAt;
      const notices = await warningLines();
      const id = await insertFailure("now() + interval '1 day'");

      const list = await http.get('/outbox/failures', admin());
      expect(list.data.map((e: { id: string }) => e.id)).toContain(id);

      const res = await http.post(`/outbox/${id}/reprocess`, {}, admin());
      expect(res.status).toBe(200);

      await poll(async () => {
        const { rows } = await dbScheduling.query(
          'SELECT status FROM scheduling.outbox_events WHERE id = $1',
          [id],
        );
        return rows[0].status === 'PROCESSED' ? rows[0] : null;
      });

      const after = (await http.get(`/donors/${donorId}`, admin())).data.lastDonationAt;
      expect(after).toBe(before);
      expect(await warningLines()).toBe(notices);
    });

    it('a reconciliação recria o evento de uma conclusão que ficou sem evento', async () => {
      await dbScheduling.query(
        `INSERT INTO scheduling.outbox_events (type, payload, status, attempts, reprocessings, "nextAttemptAt", "createdAt")
         VALUES ('DONATION_COMPLETED', '{}', 'PROCESSED', 0, 0, now(), now() - interval '1 day')`,
      );
      await dbScheduling.query(
        `DELETE FROM scheduling.outbox_events WHERE payload->>'appointmentId' = $1`,
        [appointmentId],
      );

      const res = await http.post('/outbox/reconcile', {}, admin());
      expect(res.status).toBe(200);
      expect(res.data.eventsCreated).toBe(1);

      const events = await poll(async () => {
        const e = await appointmentEvent();
        return e.length === 1 && e[0].status === 'PROCESSED' ? e : null;
      });
      expect(events[0].payload.donationDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(await warningLines()).toBe(1);
    });

    it('a reconciliação reativa sozinha um evento em FAILURE depois do período de espera', async () => {
      const id = await insertFailure("now() - interval '1 minute'");

      const res = await http.post('/outbox/reconcile', {}, admin());
      expect(res.data.eventsReactivated).toBeGreaterThanOrEqual(1);

      const event = await poll(async () => {
        const { rows } = await dbScheduling.query(
          'SELECT status, reprocessings FROM scheduling.outbox_events WHERE id = $1',
          [id],
        );
        return rows[0].status === 'PROCESSED' ? rows[0] : null;
      });
      expect(event.reprocessings).toBe(1);
    });
  });

  describe('[LGPD] exclusão da conta pelo titular (fluxo completo)', () => {
    const titularEmail = `titular.e2e.${suffix}@example.com`;
    const titularPassword = 'titularPassword123';
    const titularCpf = validCpf(suffix + 7);
    let titularToken: string;
    let titularDonorId: string;
    let titularUserId: string;
    let titularAppointmentId: string;

    it('o titular tem cadastro, um agendamento em aberto e um e-mail enviado', async () => {
      const reg = await http.post('/auth/register', {
        email: titularEmail,
        password: titularPassword,
        name: 'Titular Exclusao',
        cpf: titularCpf,
        birthDate: '1990-03-15',
        sex: 'M',
        weightKg: 80,
        healthDataConsent: true,
        consentTermVersion: '2026-11-18',
      });
      expect(reg.status).toBe(201);
      titularToken = reg.data.accessToken;
      titularDonorId = reg.data.user.donorId;
      titularUserId = reg.data.user.id;

      const slotMs = 30 * 60_000;
      const dateTime = new Date(
        Math.ceil((Date.now() + 26 * 3_600_000) / slotMs) * slotMs,
      ).toISOString();
      const booked = await http.post(
        '/appointments',
        { donorId: titularDonorId, collectionUnitId: unitId, dateTime },
        { headers: { Authorization: `Bearer ${adminToken}` } },
      );
      expect(booked.status).toBe(201);
      expect(booked.data.status).toBe(AppointmentStatus.ELIGIBILITY_CONFIRMED);
      titularAppointmentId = booked.data.id;

      const sent = await poll(async () => {
        const { rows } = await db.query(
          `SELECT * FROM notification.sent_notifications WHERE "donorId" = $1 AND type = $2`,
          [titularDonorId, NotificationJobType.APPOINTMENT_BOOKED],
        );
        return rows[0]?.status === NotificationStatus.SENT ? rows[0] : null;
      });
      expect(decryptStored(sent.recipient)).toBe(titularEmail);
    });

    it('o motivo do cancelamento fica cifrado, e null é recusado na edição do perfil', async () => {
      const auth = { headers: { Authorization: `Bearer ${titularToken}` } };
      const current = await http.get(`/appointments/${titularAppointmentId}`, auth);
      const canceled = await http.post(
        `/appointments/${titularAppointmentId}/cancel`,
        { cancellationReason: 'Motivo de saúde do titular' },
        auth,
      );
      expect(canceled.status).toBe(201);
      expect(canceled.data.cancellationReason).toBe('Motivo de saúde do titular');
      const stored = await dbScheduling.query(
        'SELECT "cancellationReason" FROM scheduling.appointments WHERE id = $1',
        [titularAppointmentId],
      );
      expect(decryptStored(stored.rows[0].cancellationReason)).toBe('Motivo de saúde do titular');
      const mail = await poll(async () => {
        const { rows } = await db.query(
          `SELECT message FROM notification.sent_notifications WHERE "donorId" = $1 AND type = 'appointment-canceled'`,
          [titularDonorId],
        );
        return rows[0];
      });
      expect(decryptStored(mail.message)).toContain('Motivo de saúde do titular');

      const rebooked = await http.post(
        '/appointments',
        {
          donorId: titularDonorId,
          collectionUnitId: unitId,
          dateTime: current.data.dateTime,
        },
        { headers: { Authorization: `Bearer ${adminToken}` } },
      );
      expect(rebooked.status).toBe(201);
      titularAppointmentId = rebooked.data.id;

      for (const field of [
        'birthDate',
        'sex',
        'guardianName',
        'receiveAlerts',
        'lastDonationDate',
      ]) {
        const nulled = await http.patch(`/donors/${titularDonorId}`, { [field]: null }, auth);
        expect([field, nulled.status]).toEqual([field, 400]);
      }
      expect((await http.patch('/auth/me', { email: null }, auth)).status).toBe(400);

      await db.query(
        `INSERT INTO notification.suppressed_recipients ("emailIndex", email, reason) VALUES ($1, 'x', 'spam')`,
        [emailIndexOf(titularEmail)],
      );
    });

    it('a exclusão exige a senha atual', async () => {
      const res = await http.post(
        '/auth/me/delete-data',
        { currentPassword: 'senha-errada-123' },
        { headers: { Authorization: `Bearer ${titularToken}` } },
      );
      expect(res.status).toBe(400);
      const { rows } = await dbEligibility.query(
        'SELECT active FROM eligibility.donors WHERE id = $1',
        [titularDonorId],
      );
      expect(rows[0].active).toBe(true);
    });

    it('com a senha, cancela o agendamento, anonimiza doador e usuário, apaga os e-mails e encerra as sessões', async () => {
      const hashBefore = (
        await dbAuth.query('SELECT "passwordHash" FROM auth.users WHERE id = $1', [titularUserId])
      ).rows[0].passwordHash;
      const res = await http.post(
        '/auth/me/delete-data',
        { currentPassword: titularPassword },
        { headers: { Authorization: `Bearer ${titularToken}` } },
      );
      expect(res.status).toBe(204);

      const appointment = (
        await dbScheduling.query('SELECT status FROM scheduling.appointments WHERE id = $1', [
          titularAppointmentId,
        ])
      ).rows[0];
      expect(appointment.status).toBe('CANCELED');

      const donorRow = (
        await dbEligibility.query('SELECT * FROM eligibility.donors WHERE id = $1', [
          titularDonorId,
        ])
      ).rows[0];
      expect(donorRow.active).toBe(false);
      expect(decryptStored(donorRow.completeName)).toBe('Doador anonimizado');
      expect(decryptStored(donorRow.cpf)).not.toBe(titularCpf);
      expect(decryptStored(donorRow.email)).not.toBe(titularEmail);

      const userRow = (
        await dbAuth.query('SELECT * FROM auth.users WHERE id = $1', [titularUserId])
      ).rows[0];
      expect(userRow.active).toBe(false);
      expect(decryptStored(userRow.email)).toBe(`anon-${titularUserId}@anonymized.local`);
      expect(userRow.passwordHash).not.toBe(hashBefore);

      expect(donorRow.birthDate).toBeNull();

      const reasons = (
        await dbScheduling.query(
          'SELECT "cancellationReason" FROM scheduling.appointments WHERE "donorId" = $1',
          [titularDonorId],
        )
      ).rows.map((r) => r.cancellationReason && decryptStored(r.cancellationReason));
      expect(reasons).toHaveLength(2);
      expect(reasons).toEqual(
        expect.arrayContaining([null, 'Conta excluída a pedido do titular.']),
      );
      const { rows: withReason } = await dbScheduling.query(
        `SELECT id FROM scheduling.outbox_events WHERE payload::text LIKE '%saúde%'`,
      );
      expect(withReason).toHaveLength(0);

      const adminAuth = { headers: { Authorization: `Bearer ${adminToken}` } };
      const edited = await http.patch(
        `/donors/${titularDonorId}`,
        { phone: '55999990000' },
        adminAuth,
      );
      expect(edited.status).toBe(409);
      const bookedAfter = await http.post(
        '/appointments',
        {
          donorId: titularDonorId,
          collectionUnitId: unitId,
          dateTime: new Date(
            Math.ceil((Date.now() + 50 * 3_600_000) / 1_800_000) * 1_800_000,
          ).toISOString(),
        },
        adminAuth,
      );
      expect(bookedAfter.status).toBe(409);
      expect(bookedAfter.data.message).toContain('excluiu a conta');

      await poll(async () => {
        const { rows } = await db.query(
          'SELECT 1 FROM notification.suppressed_recipients WHERE "emailIndex" = $1',
          [emailIndexOf(titularEmail)],
        );
        return rows.length === 0;
      });

      const erased = await poll(async () => {
        const { rows } = await db.query(
          `SELECT recipient FROM notification.sent_notifications WHERE "donorId" = $1`,
          [titularDonorId],
        );
        return rows.length > 0 &&
          rows.every((r) => decryptStored(r.recipient) === '[removido a pedido do titular]')
          ? rows
          : null;
      });
      expect(erased.length).toBeGreaterThanOrEqual(1);

      const me = await http.get('/auth/me', {
        headers: { Authorization: `Bearer ${titularToken}` },
      });
      expect(me.status).toBe(401);
    });
  });

  describe('menor de 18 anos: termo do responsável conferido no check-in', () => {
    const admin = () => ({ headers: { Authorization: `Bearer ${adminToken}` } });
    const minorEmail = `menor.e2e.${suffix}@example.com`;
    const registration = {
      email: minorEmail,
      password: 'menorPassword123',
      name: 'Menor Teste',
      cpf: validCpf(suffix + 11),
      birthDate: `${new Date().getFullYear() - 17}-01-01`,
      sex: 'F',
      weightKg: 60,
      healthDataConsent: true,
      consentTermVersion: '2026-11-18',
    };
    let minorToken: string;
    let minorAppointmentId: string;

    it('o cadastro exige o responsável, e o agendamento sai com o aviso do termo', async () => {
      const refused = await http.post('/auth/register', registration);
      expect(refused.status).toBe(400);

      const reg = await http.post('/auth/register', {
        ...registration,
        guardianName: 'Maria Responsável',
        guardianConsent: true,
      });
      expect(reg.status).toBe(201);
      minorToken = reg.data.accessToken;

      const slotMs = 30 * 60_000;
      const dateTime = new Date(
        Math.ceil((Date.now() + 28 * 3_600_000) / slotMs) * slotMs,
      ).toISOString();
      const booked = await http.post(
        '/appointments',
        { donorId: reg.data.user.donorId, collectionUnitId: unitId, dateTime },
        admin(),
      );
      expect(booked.status).toBe(201);
      expect(booked.data.eligibilityNotices).toEqual(['BRING_GUARDIAN_CONSENT']);
      minorAppointmentId = booked.data.id;
    });

    it('sem a conferência o check-in é recusado; com ela, grava quem conferiu e quando', async () => {
      await moveAppointmentToNow(minorAppointmentId);
      const url = `/appointments/${minorAppointmentId}/checkin`;

      const withoutBody = await http.post(url, undefined, admin());
      expect(withoutBody.status).toBe(409);
      const notChecked = await http.post(url, { guardianConsentChecked: false }, admin());
      expect(notChecked.status).toBe(409);
      expect(JSON.stringify(notChecked.data)).toContain('termo de consentimento');
      const invalid = await http.post(url, { guardianConsentChecked: 'sim' }, admin());
      expect(invalid.status).toBe(400);

      const checked = await http.post(url, { guardianConsentChecked: true }, admin());
      expect(checked.status).toBe(201);
      expect(checked.data.status).toBe(AppointmentStatus.CHECKIN_PERFORMED);
      expect(checked.data.guardianConsentCheckedAt).toBeTruthy();

      const { rows } = await dbAuth.query('SELECT id FROM auth.users WHERE id = $1', [
        checked.data.guardianConsentCheckedBy,
      ]);
      expect(rows).toHaveLength(1);

      const mine = await http.get('/appointments/me', {
        headers: { Authorization: `Bearer ${minorToken}` },
      });
      expect(mine.data[0].guardianConsentCheckedAt).toBeTruthy();
      expect(mine.data[0]).not.toHaveProperty('guardianConsentCheckedBy');
    });
  });
});

/** CPF com os dígitos verificadores calculados a partir de 9 dígitos derivados de `seed`. */
function validCpf(seed: number): string {
  const base = String(100_000_000 + (seed % 899_999_999))
    .split('')
    .map(Number);
  const digit = (digits: number[]) => {
    const sum = digits.reduce((acc, d, i) => acc + d * (digits.length + 1 - i), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const first = digit(base);
  const second = digit([...base, first]);
  return [...base, first, second].join('');
}
