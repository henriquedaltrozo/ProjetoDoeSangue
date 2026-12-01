import { execFileSync } from 'node:child_process'

/**
 * Banco da stack descartável (docker-compose.e2e.yml). O nome é fixo de propósito: este apoio altera
 * dados e nunca pode alcançar o banco do dia a dia.
 */
const POSTGRES_CONTAINER = 'doesangue-e2e-postgres-1'

/**
 * Traz para agora os agendamentos em aberto. O check-in só vale no dia do agendamento, e perto do fim
 * do dia não há mais horário para marcar hoje: assim o fluxo passa a qualquer hora.
 */
export function moveOpenAppointmentsToNow(): void {
  const sql = `UPDATE scheduling.appointments SET "dateTime" = '${new Date().toISOString()}'
    WHERE status IN ('ELIGIBILITY_CONFIRMED', 'CONFIRMED') RETURNING id`
  const output = execFileSync(
    'docker',
    [
      'exec',
      POSTGRES_CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      'scheduling_db',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      sql,
    ],
    { encoding: 'utf8' },
  )
  if (!/^[0-9a-f-]{36}/.test(output)) {
    throw new Error('Nenhum agendamento em aberto na stack do e2e (docker-compose.e2e.yml).')
  }
}
