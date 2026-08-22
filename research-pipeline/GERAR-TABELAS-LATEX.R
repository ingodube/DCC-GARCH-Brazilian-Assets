options(stringsAsFactors = FALSE)

output <- "research-pipeline/resultados_DCC-GARCH-walk-forward-sharpe-btc"
latex_dir <- "research-pipeline/Relatorio_LaTeX"
read_csv <- function(name) utils::read.csv(file.path(output, name), check.names = FALSE)
write_tex <- function(name, lines) writeLines(lines, file.path(latex_dir, name), useBytes = TRUE)
pct <- function(x, digits = 2) sprintf(paste0("%.", digits, "f\\%%"), 100 * as.numeric(x))
num <- function(x, digits = 2) sprintf(paste0("%.", digits, "f"), as.numeric(x))
pct_or_dash <- function(x, digits = 2) ifelse(is.finite(as.numeric(x)), pct(x, digits), "--")
num_or_dash <- function(x, digits = 2) ifelse(is.finite(as.numeric(x)), num(x, digits), "--")
escape <- function(x) {
  x <- gsub("&", "\\\\&", x, fixed = TRUE)
  x <- gsub("_", "\\\\_", x, fixed = TRUE)
  x
}
model_label <- function(x) {
  out <- x
  out[x == "Markowitz"] <- "Markowitz"
  out[x == "DCC-GARCH"] <- "DCC--GARCH"
  out[x == "aDCC-GJR-GARCH"] <- "aDCC--GJR--GARCH"
  out[x == "aDCC-EGARCH"] <- "aDCC--EGARCH"
  out
}

metrics <- read_csv("metricas_carteiras.csv")
models <- c("Markowitz", "DCC-GARCH", "aDCC-GJR-GARCH", "aDCC-EGARCH")
frequencies <- c("Estatico", "Trimestral", "Mensal")
principal <- metrics[
  metrics$mean_id == "BL_moderado_liquidez" &
    metrics$constraint == "principal_cap25" &
    metrics$optimization_cost == "base" & metrics$covariance_model %in% models,
]
principal$frequency <- factor(principal$frequency, levels = frequencies)
principal$covariance_model <- factor(principal$covariance_model, levels = models)
principal <- principal[order(principal$frequency, principal$covariance_model), ]

lines <- c(
  "\\begin{table}[H]", "\\centering", "\\small",
  "\\caption{Desempenho líquido das quatro metodologias na especificação principal em 2025.}",
  "\\label{tab:metricas-principais}",
  "\\resizebox{\\linewidth}{!}{%", "\\begin{tabular}{llrrrrrr}", "\\toprule",
  "Frequência & Modelo & Retorno & Volatilidade & Sharpe & Sortino & Drawdown & Custo \\\\",
  "\\midrule"
)
for (i in seq_len(NROW(principal))) {
  z <- principal[i, ]
  lines <- c(lines, paste(
    z$frequency, "&", model_label(as.character(z$covariance_model)), "&",
    pct(z$cumulative_return_net), "&", pct(z$annualized_volatility), "&",
    num(z$sharpe_cdi), "&", num(z$sortino_cdi), "&",
    pct(z$max_drawdown), "&", pct(z$total_cost_fraction, 3), "\\\\"
  ))
  if (i %in% c(4, 8)) lines <- c(lines, "\\midrule")
}
lines <- c(lines, "\\bottomrule", "\\end{tabular}}", 
  "\\fonte{Elaboração própria com base no backtest walk-forward.}", "\\end{table}")
write_tex("tabela_metricas_principais.tex", lines)

benchmarks <- metrics[
  metrics$strategy_id %in% c("BOVA11_buy_hold", "CDI", "IPCA", "IPCA_mais_6") |
    (metrics$covariance_model == "1/N" & metrics$optimization_cost == "base"),
]
benchmarks <- benchmarks[order(match(benchmarks$frequency, c("Estatico", "Trimestral", "Mensal", "BuyHold")), benchmarks$covariance_model), ]
lines <- c(
  "\\begin{table}[H]", "\\centering", "\\small",
  "\\caption{Desempenho líquido dos benchmarks em 2025.}", "\\label{tab:benchmarks}",
  "\\begin{tabular}{llrrrr}", "\\toprule",
  "Estratégia & Frequência & Retorno & Volatilidade & Sharpe & Drawdown \\\\", "\\midrule"
)
for (i in seq_len(NROW(benchmarks))) {
  z <- benchmarks[i, ]
  label <- if (z$covariance_model == "1/N") "$1/N$" else if (z$strategy_id == "IPCA_mais_6") "IPCA+6\\%" else z$covariance_model
  lines <- c(lines, paste(label, "&", z$frequency, "&", pct(z$cumulative_return_net), "&",
    pct_or_dash(z$annualized_volatility), "&", num_or_dash(z$sharpe_cdi), "&", pct_or_dash(z$max_drawdown), "\\\\"))
}
lines <- c(lines, "\\bottomrule", "\\end{tabular}",
  "\\fonte{Elaboração própria. IPCA e IPCA+6\\% não recebem métricas de risco, pois sua interpolação diária é apenas contábil.}", "\\end{table}")
write_tex("tabela_benchmarks.tex", lines)

lines <- c(
  "\\begin{table}[H]", "\\centering", "\\small",
  "\\caption{Rentabilidade líquida real e excesso sobre IPCA+6\\% da especificação principal em 2025.}",
  "\\label{tab:inflacao-principal}", "\\begin{tabular}{llrr}", "\\toprule",
  "Frequência & Modelo & Retorno real & Excesso sobre IPCA+6\\% \\\\", "\\midrule"
)
for (i in seq_len(NROW(principal))) {
  z <- principal[i, ]
  lines <- c(lines, paste(z$frequency, "&", model_label(as.character(z$covariance_model)), "&",
    pct(z$real_return_over_ipca), "&", pct(z$excess_return_over_ipca_plus_6), "\\\\"))
  if (i %in% c(4, 8)) lines <- c(lines, "\\midrule")
}
lines <- c(lines, "\\bottomrule", "\\end{tabular}",
  "\\fonte{Elaboração própria com IPCA da série SGS 433.}", "\\end{table}")
write_tex("tabela_inflacao_principal.tex", lines)

fits <- read_csv("diagnostico_ajustes_dcc.csv")
marginal <- read_csv("diagnosticos_marginais.csv")
fit_summary <- do.call(rbind, lapply(unique(fits$model), function(model) {
  z <- fits[fits$model == model, ]
  data.frame(
    model = model, success = sum(z$fit_status == "SUCCESS"),
    carried = sum(z$fit_status == "CARRIED_FORWARD"),
    warning_count = sum(as.numeric(z$warning_count)),
    persistence_max = max(as.numeric(z$persistence), na.rm = TRUE)
  )
}))
lines <- c(
  "\\begin{table}[H]", "\\centering", "\\small",
  "\\caption{Síntese dos ajustes e dos diagnósticos econométricos.}", "\\label{tab:diagnosticos}",
  "\\resizebox{\\linewidth}{!}{%", "\\begin{tabular}{lrrrrrr}", "\\toprule",
  "Modelo & Sucessos & Carry-forward & Avisos & Persist. máx. & ARCH (5\\%) & Viés sinal (5\\%) \\\\", "\\midrule"
)
for (i in seq_len(NROW(fit_summary))) {
  z <- fit_summary[i, ]
  mg <- marginal[marginal$model == z$model, ]
  lines <- c(lines, paste(model_label(z$model), "&", z$success, "&", z$carried, "&",
    z$warning_count, "&", num(z$persistence_max, 3), "&",
    sum(as.numeric(mg$arch_lm_10_p) < 0.05, na.rm = TRUE), "&",
    sum(as.numeric(mg$sign_bias_p) < 0.05, na.rm = TRUE), "\\\\"))
}
lines <- c(lines, "\\bottomrule", "\\end{tabular}}", 
  "\\fonte{Elaboração própria. Contagens sobre 12 recalibrações mensais por modelo e 41 marginais por data.}", "\\end{table}")
write_tex("tabela_diagnosticos.tex", lines)

weights <- read_csv("pesos_alvo.csv")
universe <- read_csv("universo_ativos.csv")
ticker_label <- sub("\\.SA$", "", universe$original_ticker)
ticker_label[universe$asset == "Dolar"] <- "PTAX"
names(ticker_label) <- universe$asset
static <- weights[
  weights$frequency == "Estatico" & weights$mean_id == "BL_moderado_liquidez" &
    weights$constraint == "principal_cap25" & weights$optimization_cost == "base" &
    weights$covariance_model %in% models,
]
static$asset_label <- unname(ticker_label[static$asset])
static_wide <- reshape(static[c("asset_label", "covariance_model", "target_weight")],
  idvar = "asset_label", timevar = "covariance_model", direction = "wide")
static_wide <- static_wide[match(unique(static$asset_label), static_wide$asset_label), ]
lines <- c(
  "\\begingroup\\small",
  "\\setlength{\\tabcolsep}{6pt}",
  "\\begin{longtable}{l@{\\hspace{12pt}}r@{\\hspace{8pt}}r@{\\hspace{8pt}}r@{\\hspace{8pt}}r}",
  "\\caption{Pesos da alocação estática principal em 2 de janeiro de 2025.}\\label{tab:pesos-estaticos}\\\\",
  "\\toprule", "Ativo & Markowitz & DCC--GARCH & aDCC--GJR & aDCC--EGARCH \\\\", "\\midrule", "\\endfirsthead",
  "\\multicolumn{5}{c}{\\tablename\\ \\thetable{} -- continuação} \\\\", "\\toprule",
  "Ativo & Markowitz & DCC--GARCH & aDCC--GJR & aDCC--EGARCH \\\\", "\\midrule", "\\endhead"
)
for (i in seq_len(NROW(static_wide))) {
  z <- static_wide[i, ]
  value <- function(model) z[[paste0("target_weight.", model)]]
  lines <- c(lines, paste(escape(z$asset_label), "&", pct(value("Markowitz")), "&",
    pct(value("DCC-GARCH")), "&", pct(value("aDCC-GJR-GARCH")), "&",
    pct(value("aDCC-EGARCH")), "\\\\"))
}
lines <- c(lines, "\\bottomrule", "\\end{longtable}", "\\noindent\\footnotesize Fonte: Elaboração própria.\\normalsize", "\\endgroup")
write_tex("tabela_pesos_estaticos.tex", lines)

bitcoin_weights <- weights[
  weights$asset == "Bitcoin" & weights$mean_id == "BL_moderado_liquidez" &
    weights$constraint == "principal_cap25" & weights$optimization_cost == "base" &
    weights$covariance_model %in% models,
]
bitcoin_summary <- do.call(rbind, lapply(split(bitcoin_weights, interaction(
  bitcoin_weights$frequency, bitcoin_weights$covariance_model, drop = TRUE
)), function(z) data.frame(
  frequency = z$frequency[1], covariance_model = z$covariance_model[1],
  minimum = min(z$target_weight), average = mean(z$target_weight),
  maximum = max(z$target_weight)
)))
bitcoin_summary$frequency <- factor(bitcoin_summary$frequency, levels = frequencies)
bitcoin_summary$covariance_model <- factor(bitcoin_summary$covariance_model, levels = models)
bitcoin_summary <- bitcoin_summary[order(bitcoin_summary$frequency, bitcoin_summary$covariance_model), ]
lines <- c(
  "\\begin{table}[H]", "\\centering", "\\small",
  "\\caption{Pesos mínimo, médio e máximo do Bitcoin na especificação principal.}",
  "\\label{tab:pesos-bitcoin}", "\\begin{tabular}{llrrr}", "\\toprule",
  "Frequência & Modelo & Mínimo & Médio & Máximo \\\\", "\\midrule"
)
for (i in seq_len(NROW(bitcoin_summary))) {
  z <- bitcoin_summary[i, ]
  lines <- c(lines, paste(z$frequency, "&", model_label(as.character(z$covariance_model)), "&",
    pct(z$minimum), "&", pct(z$average), "&", pct(z$maximum), "\\\\"))
  if (i %in% c(4, 8)) lines <- c(lines, "\\midrule")
}
lines <- c(lines, "\\bottomrule", "\\end{tabular}",
  "\\fonte{Elaboração própria. O teto individual principal é 25\\%.}", "\\end{table}")
write_tex("tabela_pesos_bitcoin.tex", lines)

monthly <- weights[
  weights$frequency == "Mensal" & weights$mean_id == "BL_moderado_liquidez" &
    weights$constraint == "principal_cap25" & weights$optimization_cost == "base" &
    weights$covariance_model %in% models,
]
month_label <- c("Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez")
lines <- character()
for (model in models) {
  z <- monthly[monthly$covariance_model == model, ]
  z$month <- month_label[as.integer(format(as.Date(z$rebalance_date), "%m"))]
  wide <- reshape(z[c("asset", "month", "target_weight")], idvar = "asset", timevar = "month", direction = "wide")
  wide <- wide[match(unique(z$asset), wide$asset), ]
  lines <- c(lines,
    "\\begin{landscape}", "\\scriptsize", "\\setlength{\\tabcolsep}{3pt}",
    "\\begin{longtable}{lrrrrrrrrrrrr}",
    paste0("\\caption{Pesos mensais da carteira ", model_label(model), ".}\\label{tab:pesos-mensais-", gsub("[^A-Za-z]", "", model), "}\\\\"),
    "\\toprule", paste(c("Ativo", month_label), collapse = " & "), "\\\\", "\\midrule", "\\endfirsthead",
    paste0("\\multicolumn{13}{c}{", model_label(model), " -- continuação} \\\\"), "\\toprule",
    paste(c("Ativo", month_label), collapse = " & "), "\\\\", "\\midrule", "\\endhead"
  )
  for (i in seq_len(NROW(wide))) {
    values <- vapply(month_label, function(month) pct(wide[[paste0("target_weight.", month)]][i], 1), character(1))
    lines <- c(lines, paste(c(escape(wide$asset[i]), values), collapse = " & "), "\\\\")
  }
  lines <- c(lines, "\\bottomrule", "\\end{longtable}",
    "\\noindent\\footnotesize Fonte: Elaboração própria.\\normalsize", "\\end{landscape}", "")
}
write_tex("tabelas_pesos_mensais.tex", lines)

cat("Tabelas LaTeX geradas em", latex_dir, "\n")
