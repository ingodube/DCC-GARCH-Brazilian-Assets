POSTER SINAPE - REPRODUCAO

Fonte dos resultados:
  research-pipeline/resultados_DCC-GARCH-walk-forward-sharpe-btc/

Geracao das tabelas e da figura, a partir da raiz do repositorio:
  Rscript research-pipeline/GERAR-POSTER-SINAPE.R

Compilacao, dentro desta pasta:
  pdflatex --enable-installer -interaction=nonstopmode -file-line-error posterEbest.tex
  bibtex posterEbest
  pdflatex --disable-installer -interaction=nonstopmode -file-line-error posterEbest.tex
  pdflatex --disable-installer -interaction=nonstopmode -file-line-error posterEbest.tex

Filtros oficiais do poster:
  retorno esperado: BL_moderado_liquidez
  restricao: cap25_classes
  custo: base
  alocacao estatica: 2025-01-02
  grafico: rentabilidade acumulada liquida percentual da alocacao estatica,
           quatro modelos, CDI e IPCA+6% a.a.
  diagnostico: risco previsto/realizado, HHI, numero efetivo e maior peso
  composicao: pesos estaticos agregados nas seis classes de ativos
  tabela de pesos: 36 ativos, classe exibida e quatro modelos; BOVA11 e
                   acoes individuais sao agrupados como Acoes

Artefatos complementares:
  gerados/tabela_risco_concentracao.tex
  gerados/composicao_classes_estatica.pdf
  gerados/dados_risco_concentracao.csv
  gerados/dados_composicao_classes.csv

O arquivo dados_curvas_poster.csv preserva wealth e acrescenta cumulative_return_pct.
O arquivo dados_pesos_poster.csv preserva os pesos e inclui class e Classe para auditoria.
O arquivo auditoria_poster.csv registra os filtros, os solvers e as reconciliacoes principais.
Nas equacoes, vetores usam letras minusculas em negrito; componentes escalares permanecem sem negrito.
No texto do poster, estrangeirismos correntes usam italico; nomes proprios, siglas,
codigos, simbolos matematicos e titulos bibliograficos seguem o estilo academico original.
As figuras e tabelas nao repetem indicacoes de fonte, pois todos os resultados sao
gerados diretamente dos CSVs oficiais identificados neste arquivo.
