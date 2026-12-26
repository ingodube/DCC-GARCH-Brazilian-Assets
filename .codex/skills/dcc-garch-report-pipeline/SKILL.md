---
name: dcc-garch-report-pipeline
description: Executa, audita e publica o backtest walk-forward de máximo Sharpe do repositório DCC-GARCH-Brazilian-Assets. Use ao alterar universo, dados, modelos, restrições, custos, benchmarks, tabelas de resultados ou o relatório LaTeX.
---

# Pipeline DCC-GARCH e relatório

## Visão geral

Use o pipeline existente como fonte única dos números do relatório. Preserve resultados anteriores, valide a análise antes de redigir conclusões e mantenha o título, os metadados da capa e `research-pipeline/Relatorio_LaTeX/revisao_literatura_preservada.tex` inalterados.

## Fluxo obrigatório

1. Inspecione `research-pipeline/DCC-GARCH-WALK-FORWARD-SHARPE.R` e a configuração padrão. Confirme datas, universo, frequências, custos, restrições e diretório de saída.
2. Antes de substituir resultados ou `Relatorio.zip`, crie uma cópia datada. Nunca apague os resultados anteriores.
3. Para alterações de dados, execute primeiro o modo `--smoke --no-solver-sensitivity`. Exija todos os estados `OK` em `validacao_geral.csv`.
4. Execute o pipeline completo com `Rscript research-pipeline/DCC-GARCH-WALK-FORWARD-SHARPE.R`. Não transcreva resultados manualmente: gere tabelas e narrativa a partir dos CSVs finais.
5. Audite, no mínimo: ausência de look-ahead; 1, 4 e 12 alocações; cobertura e finitude; pesos e limites; covariâncias positivas; turnover e custos; retorno líquido; benchmarks; avisos identificados.
6. Quando Bitcoin estiver incluído, reconcilie `BTC_BRL = BTC_USD * PTAX`, o corte diário das 17h, o carregamento de fim de semana, os custos da classe Cripto e os fatores anuais de IPCA/IPCA+6%.
7. Atualize os geradores LaTeX e copie apenas artefatos produzidos pelo resultado validado. Conclusões de superioridade exigem desempenho líquido, diagnósticos e inferência compatíveis.
8. Compile em `research-pipeline/Relatorio_LaTeX` com MiKTeX: `pdflatex`, `bibtex` e passagens adicionais de `pdflatex` até estabilizar referências. Trate avisos de referência ou citação indefinida como falha.
9. Renderize todas as páginas do PDF e faça inspeção visual de margens, tabelas, figuras, legendas e paginação.
10. Verifique por SHA-256 que o arquivo da revisão de literatura não mudou. Recrie `Relatorio.zip` com fontes, referências, tabelas, figuras, PDF e instruções suficientes para reprodução; extraia e confira o conteúdo antes da entrega.

## Dashboard bilíngue

1. Trate `dashboard/portfolio_lab/data.py` como adaptador somente leitura dos CSVs oficiais. Não reajuste DCC-GARCH em callbacks nem altere artefatos oficiais durante a interação.
2. Ao mudar dados, modelos, custos ou restrições, execute o teste de paridade R/Python. O cenário padrão deve permanecer dentro das tolerâncias registradas em `docs/dashboard-data-contract.md`.
3. Na comparação executiva, reotimize atomicamente Markowitz, DCC-GARCH, aDCC-GJR-GARCH e aDCC-EGARCH com a mesma configuração. Publique o novo `ScenarioFamilyResult` somente quando os quatro resultados estiverem válidos; se algum falhar, preserve a família anterior.
4. Preserve o contrato da curva principal: exatamente quatro métodos em linhas contínuas e apenas CDI e IPCA+6% em linhas tracejadas, todos iniciados em 0% de rentabilidade acumulada. Não inclua BOVA11 nem cenário oficial/original nessa curva.
5. Nas páginas públicas, consuma a família completa e não renderize cenário oficial, baseline ou resultado selecionado. Mantenha configurações apenas na página Configurações; apresente métricas, alocação e risco para os quatro métodos, com rosquinhas por classe e volatilidade prevista versus realizada em pequenos múltiplos responsivos. Em grids de pequenos múltiplos, use uma única legenda compartilhada após todo o grid, nunca dentro de um painel individual. A legenda de alocação deve usar composição determinística 3×2 em desktop/tablet e 2×3 até 480 px; a de risco deve manter dois itens centralizados. Renderize cada item como bloco independente e preserve marcador inline de 10×10 px para que a legenda continue legível se o CSS externo estiver temporariamente desatualizado em cache.
6. Valide `dashboard/locales/en.json` e `dashboard/locales/pt-BR.json` com `dashboard/scripts/validate_locales.py`. Toda chave, variável de template e narrativa deve existir nos dois idiomas; inglês é a fonte editorial canônica.
7. Preserve o contrato de estado: `?lang=en` ou `?lang=pt-BR` controla apenas a apresentação; idioma não entra no hash analítico e a troca não reinicia filtros, navegação ou cenário.
8. Para qualquer alteração visual, execute o dashboard, capture inglês e português e inspecione a matriz de viewports em `docs/dashboard-design-system.md`. Cubra configurações-base, alteração viável e inviabilidade; procure clipping, overflow, expansão do português, foco e chaves expostas.
9. Abra os tooltips de filtros, classes e definições de risco por hover e foco de teclado em pelo menos um viewport desktop e um mobile por idioma. Confirme texto integral, contraste e reposicionamento sem clipping.
10. Não atualize baselines visuais sem inspeção manual. Mantenha screenshots, caches do Dash e demais artefatos de revisão fora dos resultados oficiais.
11. Para publicação, execute validação de catálogos, lint e testes antes do processo de hospedagem; registre a versão dos CSVs e o identificador da família na entrega.
12. Na publicação estática, gere `web/public/data/` somente com `dashboard/scripts/export_web_data.py`, valide o manifesto e execute `dashboard/scripts/verify_web_parity.py`. O site deve carregar JavaScript, dados, Plotly e SCS/WASM apenas da própria origem do GitHub Pages; não introduza CDN, API em tempo de uso, backend ou serviço sujeito a cobrança.
13. Trate `web/src/scs-problem.ts` como a formulação cônica compartilhada. O worker deve preservar a família anterior até que os quatro métodos resolvam e validem; idioma permanece fora da chave do cache.
14. Para liberar o GitHub Pages, execute `npm run lint`, `npm test`, `npm run typecheck` e `npm run build` em `web/`, além dos gates Python. Inspecione a URL de produção, o console, downloads, persistência de idioma e requisições de rede.
15. Em touchscreen, preserve rolagem vertical de página com um dedo e habilite a pinça de dois dedos exclusivamente na curva de rentabilidade acumulada, alterando os dois eixos apenas quando ambos os dedos iniciarem dentro da área cartesiana. Outros gráficos cartesianos preservam o zoom por mouse, mas não interceptam pinça; rosquinhas permanecem sem zoom. Use Touch Events como fonte exclusiva da pinça, inclusive quando Pointer Events existirem, e reserve Pointer Events para consulta por toque e, depois do zoom, arraste horizontal de um dedo somente no tempo; isso impede que `touch-action: pan-y` e `pointercancel` interrompam o multitoque em navegadores reais. Capture os intervalos da primeira renderização como visualização inicial imutável: comprimir os dedos deve retornar exatamente a ela. O núcleo TypeScript compartilhado deve gerar o adaptador em `dashboard/assets/touch-zoom.js`; execute `npm run verify:dash-touch` para impedir divergência. Preserve zoom e a data consultada ao trocar idioma; redefina ambos ao trocar de página ou família analítica.
16. Para alterações de gestos, teste toque versus arraste, trava direcional, rolagem vertical, expansão, compressão, translação com dois dedos, navegação horizontal, consulta persistente, restauração e limites de escala. Faça inspeção real em Android Chrome e iOS Safari, além da regressão visual bilíngue mobile, porque emulação de viewport isolada não comprova multitoque.

## Narrativa executiva e análises derivadas

- Reserve as três conclusões para o PDF e gere-as da família efetivamente aplicada; destaque líderes na precisão exibida, incluindo empates, e não converta rankings descritivos em superioridade estatística.
- Restrinja afirmações empíricas ao teste de 2025. Dados anteriores usados na estimação não são evidência de proteção em crises anteriores.
- Reproduza entrada simulada com pesos vigentes antes do retorno do dia, uma compra inicial e rebalanceamentos futuros. Inclua o capital inicial no drawdown, sem dupla cobrança do custo de rebalanceamento no dia da entrada.
- Derive correlações das covariâncias salvas para o horizonte de manutenção; nunca invente datas ou interpole uma trajetória diária. Use deriva diária para pesos efetivos e reconcilie as classes com 100%.
- Execute `python -m scripts.verify_insights_parity` em `dashboard/` para validar Python/TypeScript. O notebook `notebooks/portfolio_insights.ipynb` deve delegar aos mesmos módulos testados.
- Links `v=1` compartilham apenas configurações aplicadas e estado de visualização validado. Entradas de simulação, idioma, zoom e seleção do mapa não pertencem ao hash da otimização.
- Gere PNG e PDF localmente; mantenha bibliotecas, fonte licenciada e assets na própria origem. O build do adaptador de relatório é `npm run build:report`.

## Pôster SINAPE

- Use `Pôster_SINAPE.zip` apenas como modelo visual e preserve título, autores, instituições, evento e logotipos quando a solicitação assim determinar.
- Gere tabelas e curvas com `Rscript research-pipeline/GERAR-POSTER-SINAPE.R`; os filtros do pôster ficam registrados em `auditoria_poster.csv`.
- A especificação compacta usa os quatro modelos principais, sem Markowitz-Ledoit-Wolf. A tabela e a figura estáticas filtram a alocação de 02/01/2025 e usam apenas os benchmarks explicitamente selecionados.
- Na Figura 1 do pôster, apresente rentabilidade acumulada líquida em percentual, com base inicial em 0%; preserve a série patrimonial base 100 apenas para reconciliação e compatibilidade dos CSVs.
- Para preencher o pôster com informação útil, gere também risco previsto versus realizado, concentração e composição estática por classe diretamente dos CSVs oficiais; reconcilie as seis classes com os 41 ativos.
- Na Tabela 1 do pôster, preserve a classe de cada ticker no artefato auditável e, quando solicitado, agrupe ações individuais e ETF de ações sob o rótulo "Ações" sem modificar as classes usadas nas restrições do backtest.
- Nas equações do pôster, represente vetores por letras minúsculas em negrito, componentes por escalares sem negrito e matrizes por letras maiúsculas em negrito.
- Na revisão editorial do pôster, aplique itálico a estrangeirismos correntes, mas preserve nomes próprios, siglas, códigos, símbolos matemáticos e títulos bibliográficos no estilo acadêmico correspondente.
- Compile o fonte em `research-pipeline/Poster_SINAPE_final`, renderize a página A0 inteira e recortes em alta resolução do cabeçalho, gráfico, legenda e tabela de pesos.
- Na revisão visual, preserve fontes principais em `\small` ou maiores, tabelas em `\footnotesize` ou maiores e mantenha 3--5 cm de respiro inferior, sem áreas vazias desproporcionais entre as colunas.
- Entregue o PDF com nome estável em `output/pdf/` e um ZIP separado, sem substituir o arquivo-base.

## Regras de interpretação

- A função objetivo usa máximo Sharpe esperado sobre CDI; IPCA e IPCA+6% são benchmarks ex post e não entram no Sharpe, MAR ou bootstrap.
- A anualização permanece em 252 pregões, inclusive para Bitcoin, porque a carteira é avaliada no calendário brasileiro alinhado.
- Matriz DCC prevista, retorno esperado e retorno realizado são objetos distintos. Compare cada carteira pela matriz correspondente e pelo risco realizado no período seguinte.
- Interpolação diária do IPCA serve apenas para construir a curva patrimonial. Não reporte sua volatilidade ou seu Sharpe como se fossem observáveis diários.
- Registre limitações de preço sintético, horário de corte, exposição cambial e disponibilidade dos produtos negociáveis.

## Entrega

Informe os arquivos alterados, a pasta de resultados, as verificações executadas, o hash preservado da revisão, o número de páginas e eventuais limitações. Mantenha logs e caches fora da narrativa e não os trate como resultados finais.


## Fluxo inicial e matemática do dashboard

- Abra em Início com contexto breve e o card Comece a simulação. Mostre formulário aberto em Configurações, incluindo aporte, antes de liberar Resultados, Alocação e Risco. Metodologia permanece acessível desde a entrada.
- Use todo o ano de 2025, sem data de entrada selecionável. Guarde separadamente configurações em edição e aporte aplicado. Mudar apenas aporte não executa solver nem muda o hash analítico.
- Links v2 omitem data de entrada; v1/v2 sempre passam pela revisão das configurações. Não resolva automaticamente uma configuração compartilhada.
- Renderize `dashboard/math-equations.json` com KaTeX local e MathML. Confira as fórmulas com os métodos vigentes e o R, sem copiar erros de transcrição de documentos históricos. Use `data-portfolio-formula`; `data-math` pertence ao Plotly e nunca deve ser capturado pelo renderizador do dashboard.
- Formate aporte ao sair do campo, preservando a digitação e os separadores do idioma. Confirme percentuais, tooltips e rótulos Plotly em capturas reais após cada etapa visual.


## Ajuda contextual e limites interativos

- Use `dashboard/ui-defaults.json` para os sete tetos iniciais de 50%, separados dos limites históricos de paridade. Cadastre cada família pré-calculada no cache pela configuração real da própria família.
- Compartilhe o controlador de ajuda do navegador e as funções de capacidade entre React e Dash. Abra ajuda junto ao cursor, por foco ou toque; mantenha uma única camada fora das tabelas com clipping. O glossário independente não integra a interface.
- Mantenha a escala física das barras fixa em 0–100%; nunca use o mínimo viável como atributo `min`, pois isso reescala a barra. Aplique a trava ao valor durante arraste e teclado, inclusive em tentativas repetidas abaixo do piso.
- Trave apenas a barra movimentada no mínimo inteiro que mantém soma(min(teto_classe,quantidade_ativos*teto_ativo)) >= 100%. Não ajuste outras classes silenciosamente. Preserve a validação no solver e recuse links inviáveis.
- Confira as etapas visuais separadamente nos dois idiomas: card e remoções, tooltips por mouse/foco/toque, mínimos dinâmicos e execução com sete limites de 50%. Acrescente esse caso à paridade Python/WebAssembly.

## Inspeção do layout responsivo

- Confira React e Dash com os estilos compartilhados em `dashboard/assets/`. Compare as capturas em inglês e português após cada etapa visual. Registre evidências em `dashboard/artifacts/`.
- Em telas a partir de 1024 px, confira a navegação lateral e a curva acima dos indicadores. No celular, confirme seis abas em duas linhas e dois pares de modelos antes da curva. Conte 20 células de dados visíveis na matriz em qualquer largura.
- Meça a área interna `.nsewdrag` e confira se os gráficos do Dash mantêm altura suficiente no grid. Verifique o posicionamento da legenda, o botão de redefinição, a ajuda por toque e as imagens exportadas em ambos os idiomas.
- Rode os testes de interface com a versão compilada em 4173. Para incluir a versão de referência, inicie o Dash em 8050 e defina `TEST_DASH_TOUCH=1` antes de executar o Playwright.
