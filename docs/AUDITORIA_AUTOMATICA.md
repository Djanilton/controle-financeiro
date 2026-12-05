# Auditoria independente automatizada — fonte versionada

## Objetivo

O workflow [Gerar fonte para auditoria independente](../.github/workflows/artefatos-auditoria.yml)
gera um pacote recuperável pelo GitHub Actions para executar auditoria independente
da versão exata do **Controle Financeiro**, sem pedir ZIP manual ao usuário.

Esta infraestrutura **não** executa sincronização Microsoft Graph/OneDrive, integração
MCP real, leitura ou escrita de bases financeiras. A aplicação permanece inalterada.

## Disparadores e artefato

- **Pull request para main (mesmo repositório):** valida a implementação
  do empacotamento antes de mesclar.
- **Push na main:** produz automaticamente novo pacote para cada publicação de código.
- **Workflow dispatch:** permite iniciar manualmente, após entrar na main.
- **Permissões:** somente leitura de conteúdo; checkout sem persistir credenciais.
- **Retenção:** 30 dias no GitHub Actions.

Em **Actions > Gerar fonte para auditoria independente > execução > Artifacts**,
obter o artefato denominado auditoria-fonte-SHA. O artefato contém:

1. Um ZIP auditoria-fonte-SHA.zip, com a estrutura de arquivos do aplicativo e testes.
2. Um arquivo auditoria-fonte-SHA.sha256, checksum do ZIP.

Dentro do ZIP, audit-manifest.json contém o SHA do commit, SHA da árvore e SHA-256
de cada arquivo, além de seus tamanhos. O empacotador confere CRC, nomes,
lista permitida e hashes, e testa uma extração isolada. Em seguida executa
node --test --test-isolation=none tests/*.test.cjs sobre a cópia extraída,
independentemente do diretório de checkout.

O SHA de um evento **pull_request** pode representar o commit de merge temporário
criado pelo GitHub, não o HEAD da branch. Na **main**, corresponde ao commit
publicado. Usar o campo commit do manifesto para identificar exatamente a fonte.

## Arquivos incluídos e segurança

O empacotador [tools/package_audit.py](../tools/package_audit.py) seleciona
**somente arquivos rastreados pelo Git** e pertencentes a uma lista positiva:

- HTML, JS, CSS, SVG e manifest da aplicação.
- Código e testes em construction/, tests/, scripts/ e tools/.
- Bibliotecas já públicas em vendor/.
- Documentação .md e workflows .yml públicos.
- Metadados controlados como README.md, AGENTS.md e .gitignore.

Nunca inclui .git/, node_modules/, .env, private/, backups/,
planilhas, CSV, PDFs, JSON financeiros ou diretórios não autorizados.
O ZIP **não é** backup de dados. Não contém base IndexedDB, localStorage,
contas ou sessão Microsoft nem extratos privados.

Como o repositório é público, o artefato também deve ser tratado como
**código público**: não adicionar segredos ou documentos financeiros ao GitHub.
Não incluir dados privados sequer como fixture ou captura.

## Como retomar a auditoria aqui no ChatGPT

1. Consultar a main mais recente e a última execução bem-sucedida do workflow.
2. Baixar o artefato correspondente àquele SHA pelo conector GitHub.
3. Verificar checksum, manifesto, hashes e extração isolada.
4. Executar regressões e testes visuais/controles com **dados sintéticos**,
   sem OAuth real, sem APIs financeiras e sem alterar o aplicativo publicado.
5. Registrar, separadamente: **aprovado localmente**, **aprovado no CI**,
   **implementado não testado**, **bloqueado por fonte externa** e
   **pendente de homologação real**.

Os testes Chromium já existentes no CI principal verificam diversos fluxos
sintéticos. Este ZIP permite uma segunda auditoria no executor independente,
incluindo inspeção visual de novas telas e botões. Ele **não prova**
saldos bancários atuais, dados financeiros reais, capacidade de escrita remota,
paridade com planilhas privadas ou funcionamento em dispositivos físicos.

## Falha e recuperação

Se o arquivo de auditoria não puder ser construído ou a regressão falhar,
o job é marcado como falho. Quando o empacotamento tiver passado, o ZIP ainda
será anexado para diagnóstico. Corrigir na branch e PR, sem publicar na main
automaticamente e sem modificar bases locais ou OneDrive.


## Capturas e inventário de interface sem dados privados

O roteiro `tests/browser-ui-inventory.cjs` usa um contexto novo, sem login, com todas as solicitações externas bloqueadas. Abre as áreas do menu principal em resoluções desktop e mobile, fotografa cada tela, inventaria os botões (ID, nome acessível, desabilitado/visível), registra transbordamento horizontal e confere erros JavaScript. Abre a conciliação em outro contexto isolado. O inventário **não aciona** botões de envio, importação, exclusão, sincronização, pagamento, autorização ou migração; portanto não deve ser descrito como teste funcional exaustivo de todos os botões.

O workflow `Validar Pull Request` executa o novo roteiro após os 30 existentes e envia os arquivos sintéticos no artefato `auditoria-visual-<SHA>`, com retenção de 14 dias. A conferência individual de cada ação perigosa deve usar mocks de rede, estado e cenários próprios; nenhum teste pode acessar dados reais ou introduzir um atalho de escrita.
