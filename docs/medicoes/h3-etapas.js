const { ler, gravar } = require('./lib-norma');

function main() {
  const processo = ler('processo-h3.json');
  const rastreabilidade = ler('rastreabilidade.json');
  const manuaisAtual = processo.etapas.filter((e) => e.atual === 'manual').length;
  const manuaisSistema = processo.etapas.filter((e) => e.sistema === 'manual').length;

  const implementados = rastreabilidade.requisitos.filter((r) => r.situacao === 'implementado').map((r) => r.id);
  const noAgendamento = new Set(processo.etapas.flatMap((e) => e.h1 ?? []));
  const semEtapa = implementados.filter((id) => !noAgendamento.has(id));
  const desconhecidos = [...noAgendamento].filter((id) => !rastreabilidade.requisitos.some((r) => r.id === id));
  const automatizadas = processo.etapas.filter((e) => e.atual === 'manual' && e.sistema === 'automatica').map((e) => e.id);

  const reduz = manuaisSistema < manuaisAtual;
  const antesDaIda = semEtapa.length === 0 && desconhecidos.length === 0;
  const resultado = {
    hipotese: 'H3',
    executadoEm: new Date().toISOString(),
    etapas: processo.etapas.length,
    manuaisProcessoAtual: manuaisAtual,
    manuaisComSistema: manuaisSistema,
    etapasAutomatizadas: automatizadas,
    requisitosH1AntesDaIda: implementados.filter((id) => noAgendamento.has(id)),
    requisitosH1SemEtapa: semEtapa,
    referenciasInvalidas: desconhecidos,
    menosEtapasManuais: reduz,
    verificacoesH1AntesDaIda: antesDaIda,
    sustentada: reduz && antesDaIda,
    natureza: 'inferência a partir de um documento público (sem entrevista nem visita)',
  };
  gravar('resultados-h3.json', resultado);

  console.log('Id    Atual    Com o sistema');
  for (const e of processo.etapas) console.log(`${e.id.padEnd(5)} ${e.atual.padEnd(8)} ${e.sistema}`);
  console.log(`\nEtapas manuais: ${manuaisAtual} (atual) -> ${manuaisSistema} (com o sistema); automatizadas: ${automatizadas.join(', ')}`);
  console.log(`Verificações de H1 antes da ida ao hemocentro: ${antesDaIda ? 'todas' : `faltam ${semEtapa.join(', ')}`}`);
  console.log(`H3: ${resultado.sustentada ? 'SUSTENTADA' : 'NÃO SUSTENTADA'}`);
  process.exit(resultado.sustentada ? 0 : 1);
}

main();
