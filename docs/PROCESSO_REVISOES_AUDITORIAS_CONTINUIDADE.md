# Processo de revisões, auditoria e continuidade — Controle Financeiro

**Revisão:** CF-GOV-REV001 — 05/12/2026.
**Natureza:** procedimento público, sem conteúdo financeiro privado nem autorização de migração ou escrita.
**Referências:** AGENTS.md, README.md, docs/REQUISITOS_E_PENDENCIAS.md, docs/AUDITORIA_AUTOMATICA.md e docs/PLANO_MIGRACAO_JSONS.md.

## 1. Fontes de verdade

| Fonte | Função |
| --- | --- |
| Decisão expressa e vigente do usuário | intenção, requisitos aprovados, autorização e itens protegidos |
| HEAD remoto, diff, código, consumidores e testes | estado implementado, integrado e testado |
| AGENTS.md | limites permanentes para agentes/Codex |
| docs/REQUISITOS_E_PENDENCIAS.md | matriz pública central de requisitos, riscos, provas e pendências |
| Continuidade única e privada no Projeto ChatGPT | histórico operacional, prompts, pendências e decisões recentes |
| README e documentação temática | especificação pretendida; conferir com código e evidências |

Não escolher silenciosamente entre fontes contraditórias. Pedido não prova implementação; commit não prova integração; CI aprovado não prova homologação real; merge não prova deploy. Diferenciar fato, hipótese, recomendação, decisão, código, validação e publicação.

## 2. Controle de revisões e IDs

Preservar os IDs que já existem na matriz (FIN-*, MIG-*, CF-*, MF-*, D-* etc.). Não renumerar nem duplicar itens. Adotar identificadores complementares:
- CF-GOV-REVnnn: alterações neste procedimento;
- CF-REL-REVnnn: lote de integração/publicação (vinculado ao SHA e PR);
- CF-AUD-REVnnn: auditoria com escopo, evidências, data e limitações;
- CF-CONT-REVnnn: revisão da continuidade privada, sempre no mesmo arquivo;
- CF-DEC-xxx: decisão arquitetural ou contratual relevante, com alternativas e aprovação.

Revisão só muda quando houver alteração material de decisão, implementação, validação ou contexto; não a cada conversa.

Modelo da matriz por requisito:

| ID | Regra/decisão vigente | Implementação | Integração | Validação | Evidência (SHA/CI/teste) | Risco/bloqueio | Próximo passo |
| --- | --- | --- | --- | --- | --- | --- | --- |

Status devem ser independentes: não verificado, pendente, implementado não testado, teste sintético aprovado, integrado à main, validado com fonte real autorizada, homologado pelo usuário, bloqueado externamente, superado. Exemplo: integrado à main + CI sintético aprovado + validação real pendente.

Cada revisão material registra data, SHA completo, branch, PR/issue, IDs alterados, teste executado, critérios, decisão, resultado real de merge e deploy e pendências. Não confundir número da revisão com SHA, release do aplicativo ou versão de planilha.

## 3. Início de chat e retomada

1. Recuperar a continuidade privada vigente da fonte disponível; se inacessível, informar e reconstruir pela evidência, sem inventar o conteúdo.
2. Consultar HEAD, AGENTS, README, matriz central, código e testes envolvidos e, quando relevantes, PRs, issues e Actions.
3. Comparar o último prompt e os commits/CI executados; delegar apenas delta comprovado.
4. Preservar rascunhos e histórico; após interrupção, conferir branch/status/diff antes de retomar a etapa restante.
5. Não repetir varreduras, downloads, testes invariantes ou homologações aprovadas, a menos que SHA, dependência, fonte ou risco tenha mudado.

### Continuidade única PRIVADA

Manter **somente um arquivo canônico** denominado CONTINUIDADE_CONTROLE_FINANCEIRO_ATUAL.md em fonte privada do Projeto ChatGPT ou OneDrive privado autorizado. Este arquivo **NÃO** pertence ao GitHub público.

Cabeçalho obrigatório: CF-CONT-REVnnn, data, HEAD remoto, branch, origem da verificação e estado da publicação. Incluir matriz por ID, decisões aprovadas/superadas, último prompt e prova de envio/execução, deltas restantes, itens protegidos, fontes e arquivos necessários, ambiente, testes, bloqueios, pendências externas e próximas ações. Substituir a versão anterior no local privado, sem criar várias continuidades paralelas. Não presumir atualização automática desse arquivo a partir de mensagens da conversa.

A matriz pública é a referência de requisitos. A continuidade privada não deve ser copiada para README, docs públicos ou PRs.

## 4. Download autônomo e auditorias

Priorizar artefato GitHub Actions auditoria-fonte-SHA da branch/commit corretos, como em docs/AUDITORIA_AUTOMATICA.md. Verificar checksum SHA-256 do pacote, manifesto audit-manifest.json, commit/árvore, CRC, paths e hashes por arquivo. Extrair somente em diretório isolado. Registrar diferenças entre SHA de PR temporário e HEAD publicado. Se o artefato expirou, procurar outro run ou execução autorizada; pedir ZIP manual só por último.

Reaproveitar Node/Python, testes de construção/SAC, Chromium/Playwright e artefatos de UI já existentes. Testes adicionais devem reproduzir lacunas com dados sintéticos, cópias isoladas e redes simuladas. Registre versão, ambiente, arquivos/fixtures, comandos e evidências. Botão inventariado não significa botão acionado; tela que abre não significa integração operacional. CI não substitui teste independente nem comprovação com fontes reais autorizadas.

Níveis de prova: estática; unidade; integração sintética; Chromium visual e interação; fonte real somente leitura autorizada; operação real; homologação do usuário. Bloqueio do navegador local não autoriza inventar resultados; aproveitar Actions e declarar a limitação.

## 5. Matriz funcional — examinar ponta a ponta

Verificar origem, leitor/importador, normalizador, identidade, armazenamento, regra de cálculo, consumidores, tela, exportação, backup e recuperação.

- Finanças: contas, despesas, receitas, transferências, categorias, multicategorias, conciliação, cartões e parcelas.
- Construção: migração Minha Obra, premissas, cronograma, obrigações, documentos, SAC Caixa, juros de obra, amortização, FGTS, saldo devedor e reserva.
- Investimentos e patrimônio: CDI, dias e taxa, impostos, rendimentos, saldos, projeções e dupla contagem.
- INSS, NEOS e contracheques: rubricas, CNIS apurada/consolidada, bases, períodos e 13º independente.
- Integrações: Microsoft Graph/OneDrive (OAuth, ETag, snapshots, conflito, backups, rotas antigas), Minhas Finanças/MCP (contrato, identidade, read-only vs escrita), Excel/PDF/CSV.
- Interface/PWA: desktop, mobile, formulário, botão, foco, filtros, offline, acessibilidade, desempenho.

Valores históricos ou planilhas antigas não substituem parâmetros atuais. Se o dado de referência estiver indisponível, marcar a paridade como não verificada.

## 6. Economia de Codex

ChatGPT faz primeiro, quando autorizado: leitura GitHub/SharePoint, auditoria, pesquisa, comparação, planilhas, cálculos, simulações, validação de dados, testes reversíveis, documentação e continuidade. Também pode **implementar correções pequenas e delimitadas diretamente em branch/PR pelo conector GitHub**, quando houver autorização, teste dirigido e rollback simples; não limitar ChatGPT artificialmente apenas a leitura. Reservar Codex para implementação/refatoração integrada de maior porte e testes impossíveis ou pouco econômicos aqui.

Antes de delegar: verificar HEAD, histórico do prompt anterior, código e consumidores, itens protegidos, causa reproduzida, alternativas e menor delta. Quando houver ambiguidade material em arquitetura, modelo, identidade monetária, contrato ou regras, apresentar opções e aguardar decisão. Caso contrário, executar autonomamente etapas seguras e não bloquear trabalhos independentes.

Um prompt curto deve conter SHA, ID, causa, reprodução, comportamento esperado, arquivos, restrições, fases independentes, testes dirigidos, suíte final aplicável, critérios de aceite, PR e evidências. Não reenviar prompts já executados nem pedir nova auditoria genérica quando a diferença é pontual.

## 7. Segurança, permissões e deploy

Este GitHub é público. Não incluir JSONs operacionais, extratos, contracheques, bases financeiras, planilhas, PDFs privados, tokens, credenciais, ETags reais, dados de clientes ou capturas sensíveis. Dados ficam somente no navegador/OneDrive privado autorizado. Nunca substituir versões locais divergentes, alterar transações reais, migrar JSON, excluir, ativar gravador ou conceder novas permissões sem aprovação específica e backup/rollback testados.

Não interpretar autorização para análise como autorização de push, merge ou deploy; publicar somente quando expressamente autorizado. Reconferir SHA/diff/checks antes de integração. Confirmar CI, merge e Pages separadamente; dois workflows de publicação exigem identificar o pipeline canônico. PR documental é reversível, mas permanece sem merge até aceite quando não houver autorização expressa de integração.

## 8. Resposta padrão e conclusão

Informar em PT-BR: situação/branch/SHA; evidências realmente verificadas; IDs e deltas priorizados; riscos e bloqueios; próximas ações divididas entre ChatGPT, Codex e usuário. Perguntar somente decisões necessárias, sem solicitar novamente dados já documentados. Atualizar matriz pública quando autorizado e continuidade privada ao fim de revisão material; não afirmar que qualquer arquivo privado foi substituído sem prova da operação.
