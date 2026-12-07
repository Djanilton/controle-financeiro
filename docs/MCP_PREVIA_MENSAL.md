# CF-AUD-REV015 — Prévia mensal MCP isolada

O módulo experimental é exercitado por teste, sem entrada na interface ou escrita. Reutiliza o plano de run_report e a validação de identidades, detalhes e vínculos do modo observacional. O fluxo trabalha por competência a partir do corte vigente. Uma janela de 12 meses corresponde a doze revisões independentes, sujeitas a cancelamento e às cotas do componente local existente. A captura deve conter filtros efetivos de vencimento, solicitações sem refresh, páginas observadas e detalhes definitivos BRL/2. Comparações com Excel usam a data de vencimento documentada de cada fonte. Datas de criação, compra, referência, efetivação e original são evidências distintas; finais de semana ou feriados não justificam ajuste automático.

Páginas coerentes e totais mensais coincidentes são evidência de conferência. O serviço não garante snapshot. O relatório conserva ausências, expõe divergências diárias e conflitos e bloqueia rateios cujo valor individual não esteja comprovado. A aprovação de um grupo de ausências elegíveis apenas prepara um compromisso de revisão vinculado às duas fontes, intervalo, perfil, lista e ETag. Aplicação e retirada continuam bloqueadas, inclusive no compromisso exportável.

## Homologação antes de habilitar

1. Comparar linhas, identidades e valores por dia, tipo, conta e situação; conferir parcelas, categorias e transferências individualmente nos casos em que a evidência permite.
2. Verificar datas divergentes em dia útil, fim de semana, feriado, pagamento antecipado e virada de mês. Se a conta exigir uma regra de vencimento ajustado, confirmar a política antes de usá-la.
3. Conferir os valores e IDs de cada rateio; provar que a soma das divisões corresponde ao pai e contar a ocorrência uma vez. A inspeção atual conserva o bloqueio quando não há prova individual.
4. Em uma futura aplicação, reaproveitar backup, diário, ETag e Web Lock da aplicação local. A aprovação do impacto de uma retirada não afirma cancelamento no fornecedor. Exigir autorização para transporte, ativação ou agendamento.

Não houve consulta real nesta rodada. Os testes usam seis páginas sintéticas, identidades recorrentes, paginação truncada ou duplicada, troca de filtros, datas contraditórias, valores estimados, rateios inconclusivos, estado local protegido e decisão de retirada sem efeito financeiro.

## CF-AUD-REV016 — Campos efetivos e linhas compactas

Os metadados podem repetir valores documentados da apresentação ou de filtros vazios. A validação admite somente a lista explícita de padrões reconhecidos, com a mesma configuração entre páginas. Qualquer filtro novo, restritivo ou contraditório bloqueia. Os totais globais e a cobertura monetária BRL/2 precisam constar de todas as páginas. A soma dos valores equivalentes confirmados por tipo precisa reproduzir os totais sem contabilizar o pai de novo. Cobertura incompleta, estimativas e valores desconhecidos seguem bloqueados.

Uma linha sem `occurrenceMonth` fica em diagnóstico até um detalhe conciliável comprovar a competência. A competência da janela é exibida separadamente como hipótese para consulta manual futura, nunca como identidade. A data genérica só é evidência observacional. Quando há candidatos distintos e um vencimento explícito não permite distingui-los, a ambiguidade permanece. As páginas brutas são conservadas na captura original; o comparador recebe uma normalização transitória. Nenhuma chamada MCP é feita por esse protótipo.

Os layouts reconhecidos de `totals` e `monetaryCoverage` estão nos testes sintéticos. Outros envelopes e convenções de sinal precisam de inspeção privada antes de usar a prévia para cobertura. Rateios sem valor individual comprovado permanecem no relatório de revisão.

### REV017 — cobertura monetária devolvida por tipo

Quando `data.monetaryCoverage` contém `expenses`, `incomes` ou
`transfers`, exige-se cobertura para os três tipos. Cada bloco deve
declarar BRL na escala 2, cobertura completa, ausência de estimativas e de
montantes pendentes e informar `finalMinor` e `confirmedCount`. Os valores
e as contagens precisam coincidir com `totals` e com as ocorrências
efetivamente lidas. Tipos vazios devem comprovar valor zero e contagem zero.
A cobertura deve permanecer consistente em todas as páginas. O formato plano
documentado continua aceito pelas regras anteriores. Essas verificações
habilitam somente a prévia offline.
