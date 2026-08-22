# Validacao dos codigos R existentes

Data da validacao: 11 de agosto de 2026  
R utilizado: 4.6.1  
Procedimento: cada arquivo foi analisado com `parse()` e depois executado com
`Rscript --vanilla` em um diretorio temporario. Nenhum codigo existente foi
editado.

## Resultado geral

- Os 17 arquivos passaram na validacao sintatica.
- Nenhum dos 17 concluiu a execucao no ambiente validado.
- A tabela registra o primeiro bloqueio reproduzivel de cada arquivo. Corrigir
  apenas esse bloqueio nao garante que o restante do script funcionara.

| Arquivo | Sintaxe | Execucao | Primeiro bloqueio |
|---|---:|---:|---|
| `research-pipeline/Dados/Estima.R` | OK | Falha | Pacote `rumidas` ausente |
| `research-pipeline/Dados/TCC II Portfolios_V3.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/Dados/TCC II Portfolios_V4.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/Dados/TCC II Portfolios.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC II GARCH.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC II.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC.descritiva.aprimorada.R` | OK | Falha | Pacote `GetBCBData` ausente |
| `research-pipeline/TCC.descritiva.R` | OK | Falha | Pacote `GetBCBData` ausente |
| `research-pipeline/Teste.R` | OK | Falha | `install.packages()` sem repositorio CRAN definido |
| `research-pipeline/TCC/Dados/Estima.R` | OK | Falha | Pacote `rumidas` ausente |
| `research-pipeline/TCC/Dados/TCC II Portfolios_V2.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC/Dados/TCC II Portfolios.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC/TCC II GARCH.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC/TCC II.R` | OK | Falha | Pacote `tidyverse` ausente |
| `research-pipeline/TCC/TCC.descritiva.aprimorada.R` | OK | Falha | Pacote `GetBCBData` ausente |
| `research-pipeline/TCC/TCC.descritiva.R` | OK | Falha | Pacote `GetBCBData` ausente |
| `research-pipeline/TCC/Teste.R` | OK | Falha | `install.packages()` sem repositorio CRAN definido |

## Problemas adicionais identificados por inspecao

- Existem arvores duplicadas em `research-pipeline/` e `research-pipeline/TCC/`, com versoes que nao sao
  todas identicas. Isso dificulta determinar qual arquivo e a fonte principal.
- `Dados/TCC II Portfolios_V4.R` contem os codigos incorretos
  `BTGLG11.SA` e `ABEV.SA` em um dos vetores, embora outro vetor do mesmo arquivo
  use `BTLG11.SA` e `ABEV3.SA`.
- Os codigos antigos `JBSS3.SA`, `BRFS3.SA` e `ELET3.SA` retornam erro 404 no
  Yahoo atualmente. As series historicas foram preservadas sob `JBSS32.SA`,
  `MBRF3.SA` e `AXIA3.SA`, respectivamente.
- A serie cambial `BRL=X` do Yahoo possui rotulos de datas que nao coincidem com
  os pregoes da B3. O novo `DCC-GARCH.R` usa a PTAX de venda, serie SGS 1 do
  Banco Central, para evitar perda de observacoes ou imputacao.
- Varios scripts antigos usam datas de termino anteriores ao periodo de teste
  solicitado ou fazem download sem um limite final efetivo.

## Nova implementacao validada

O arquivo `DCC-GARCH.R` substitui a cadeia operacional dos scripts antigos sem
altera-los. Ele valida cobertura, alinha datas, ajusta as 63 marginais GARCH, as
tres estruturas DCC/aDCC, otimiza os quatro portfolios e grava diagnosticos,
pesos, metricas e graficos em `resultados_DCC-GARCH/`.
