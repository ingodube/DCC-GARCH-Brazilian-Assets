#!/usr/bin/env Rscript

# Gera os artefatos numericos e graficos do poster SINAPE diretamente dos
# resultados oficiais do backtest. O script falha quando algum filtro deixa de
# identificar exatamente as quatro estrategias ou quando os pesos nao fecham.

suppressPackageStartupMessages({
  library(ggplot2)
  library(scales)
})

if (.Platform$OS.type == "windows") {
  locale_set <- suppressWarnings(Sys.setlocale("LC_CTYPE", "Portuguese_Brazil.UTF-8"))
  if (is.na(locale_set)) stop("Nao foi possivel ativar locale UTF-8 para os rotulos do poster")
}

args <- commandArgs(trailingOnly = TRUE)
repo_dir <- normalizePath(if (length(args) >= 1L) args[[1L]] else ".", mustWork = TRUE)
results_dir <- normalizePath(
  if (length(args) >= 2L) args[[2L]] else file.path(repo_dir, "research-pipeline", "resultados_DCC-GARCH-walk-forward-sharpe-btc"),
  mustWork = TRUE
)
output_dir <- if (length(args) >= 3L) args[[3L]] else file.path(repo_dir, "research-pipeline", "Poster_SINAPE_final", "gerados")
dir.create(output_dir, recursive = TRUE, showWarnings = FALSE)

models <- c("Markowitz", "DCC-GARCH", "aDCC-GJR-GARCH", "aDCC-EGARCH")
model_labels <- c(
  "Markowitz" = "Markowitz",
  "DCC-GARCH" = "DCC-GARCH",
  "aDCC-GJR-GARCH" = "aDCC-GJR",
  "aDCC-EGARCH" = "aDCC-EGARCH"
)
main_mean <- "BL_moderado_liquidez"
main_constraint <- "cap25_classes"
main_cost <- "base"
allocation_date <- as.Date("2025-01-02")

read_official <- function(name) {
  path <- file.path(results_dir, name)
  if (!file.exists(path)) stop("Arquivo oficial ausente: ", path)
  read.csv(path, stringsAsFactors = FALSE, check.names = FALSE)
}

weights_all <- read_official("pesos_alvo.csv")
metrics_all <- read_official("metricas_carteiras.csv")
returns_all <- read_official("retornos_diarios_carteiras.csv")
risk_all <- read_official("risco_previsto_realizado.csv")
dcc_diagnostics_all <- read_official("diagnostico_ajustes_dcc.csv")
validation <- read_official("validacao_geral.csv")

if (nrow(validation) == 0L || any(validation$status != "OK")) {
  stop("validacao_geral.csv contem verificacoes ausentes ou diferentes de OK")
}

weights_all$rebalance_date <- as.Date(weights_all$rebalance_date)
returns_all$date <- as.Date(returns_all$date)
risk_all$rebalance_date <- as.Date(risk_all$rebalance_date)
dcc_diagnostics_all$rebalance_date <- as.Date(dcc_diagnostics_all$rebalance_date)

is_main <- function(x, frequency) {
  x$frequency == frequency &
    x$covariance_model %in% models &
    x$mean_id == main_mean &
    x$constraint == main_constraint &
    x$optimization_cost == main_cost
}

weights <- weights_all[
  is_main(weights_all, "Estatico") & weights_all$rebalance_date == allocation_date,
  , drop = FALSE
]
if (nrow(weights) != 41L * length(models)) stop("Filtro de pesos nao retornou 41 ativos para cada modelo")
if (!setequal(unique(weights$covariance_model), models)) stop("Conjunto inesperado de modelos nos pesos")

weight_sums <- aggregate(target_weight ~ covariance_model, weights, sum)
if (any(abs(weight_sums$target_weight - 1) > 1e-8)) stop("Pesos nao somam um em algum modelo")
if (any(!is.finite(weights$target_weight)) || any(weights$target_weight < -1e-10)) stop("Pesos invalidos")

weight_matrix <- reshape(
  weights[, c("ticker", "covariance_model", "target_weight")],
  idvar = "ticker", timevar = "covariance_model", direction = "wide"
)
asset_classes <- unique(weights[, c("ticker", "class")])
if (anyDuplicated(asset_classes$ticker)) stop("Um ticker possui mais de uma classe na especificacao principal")
weight_matrix$class <- asset_classes$class[match(weight_matrix$ticker, asset_classes$ticker)]
if (any(is.na(weight_matrix$class))) stop("Classe ausente para algum ticker da tabela de pesos")
names(weight_matrix) <- sub("^target_weight\\.", "", names(weight_matrix))
for (model in models) if (!model %in% names(weight_matrix)) weight_matrix[[model]] <- 0
weight_matrix[models] <- lapply(weight_matrix[models], function(x) ifelse(abs(x) < 1e-10, 0, x))
weight_matrix$max_weight <- apply(weight_matrix[models], 1, max)
weight_matrix$display_positive <- apply(round(100 * weight_matrix[models], 2), 1, max) > 0

omitted <- sort(weight_matrix$ticker[!weight_matrix$display_positive])
expected_omitted <- sort(c("ITUB3.SA", "BRCO11.SA", "IRFM11.SA", "ABCB4.SA", "KNRI11.SA"))
if (!identical(omitted, expected_omitted)) {
  stop("Ativos omitidos divergentes do esperado: ", paste(omitted, collapse = ", "))
}

weight_table <- weight_matrix[weight_matrix$display_positive, c("ticker", "class", models, "max_weight")]
weight_table <- weight_table[order(-weight_table$max_weight, weight_table$ticker), ]
if (nrow(weight_table) != 36L) stop("A tabela deveria conter exatamente 36 ativos")

asset_label <- function(x) {
  x <- sub("\\.SA$", "", x)
  x[x == "BRL=X"] <- "PTAX (USD/BRL)"
  x[x == "BTC-USD"] <- "Bitcoin (BTC-USD)"
  x
}
weight_table$Ativo <- asset_label(weight_table$ticker)

table_class_labels <- c(
  "Acao" = "A\u00e7\u00f5es",
  "ETF bolsa" = "A\u00e7\u00f5es",
  "FII" = "FII",
  "ETF renda fixa" = "ETF de Renda Fixa",
  "Cambio" = "C\u00e2mbio",
  "Cripto" = "Criptomoeda"
)
unexpected_weight_classes <- setdiff(unique(weight_table$class), names(table_class_labels))
if (length(unexpected_weight_classes) > 0L) {
  stop("Classes sem rotulo na tabela de pesos: ", paste(unexpected_weight_classes, collapse = ", "))
}
weight_table$Classe <- unname(table_class_labels[weight_table$class])
expected_table_class_counts <- c(
  "A\u00e7\u00f5es" = 27L, "FII" = 5L, "ETF de Renda Fixa" = 2L,
  "C\u00e2mbio" = 1L, "Criptomoeda" = 1L
)
observed_table_class_counts <- table(factor(weight_table$Classe, levels = names(expected_table_class_counts)))
if (!identical(as.integer(observed_table_class_counts), as.integer(expected_table_class_counts))) {
  stop("Contagens de classes na tabela de pesos divergentes do esperado")
}
if (weight_table$Classe[weight_table$ticker == "BOVA11.SA"] != "A\u00e7\u00f5es") {
  stop("BOVA11 deveria ser exibido na classe Acoes")
}
if (weight_table$Classe[weight_table$ticker == "BTC-USD"] != "Criptomoeda") {
  stop("Bitcoin deveria ser exibido na classe Criptomoeda")
}

escape_tex <- function(x) {
  x <- gsub("\\\\", "\\\\textbackslash{}", x)
  x <- gsub("([%&_#])", "\\\\\\1", x, perl = TRUE)
  x
}

fmt_pct <- function(x, digits = 2L) sprintf(paste0("%.", digits, "f\\%%"), 100 * x)
model_headers <- c("Markowitz", "DCC", "aDCC-GJR", "aDCC-EGARCH")

write_weight_block <- function(tab) {
  lines <- c(
    "\\begin{tabular}{@{}llrrrr@{}}",
    "\\toprule",
    paste(c("Ativo", "Classe", model_headers), collapse = " & "),
    "\\\\",
    "\\midrule"
  )
  for (i in seq_len(nrow(tab))) {
    row <- c(
      escape_tex(tab$Ativo[[i]]), escape_tex(tab$Classe[[i]]),
      vapply(models, function(m) fmt_pct(tab[[m]][[i]]), character(1))
    )
    lines <- c(lines, paste0(paste(row, collapse = " & "), " \\\\"))
  }
  c(lines, "\\bottomrule", "\\end{tabular}")
}

weight_tex <- c(
  "\\begin{center}",
  "\\setlength{\\tabcolsep}{0.14cm}",
  "\\renewcommand{\\arraystretch}{1.30}",
  "\\footnotesize",
  write_weight_block(weight_table),
  "\\end{center}"
)
writeLines(weight_tex, file.path(output_dir, "tabela_pesos_estaticos.tex"), useBytes = TRUE)

metrics <- metrics_all[
  is_main(metrics_all, "Estatico"),
  c("strategy_id", "covariance_model", "annualized_return_net", "annualized_volatility", "sharpe_cdi",
    "sortino_cdi", "max_drawdown", "total_cost_fraction", "average_hhi",
    "minimum_effective_assets", "maximum_weight", "observations"),
  drop = FALSE
]
metrics <- metrics[match(models, metrics$covariance_model), ]
if (nrow(metrics) != length(models) || any(is.na(metrics$covariance_model))) stop("Filtro das metricas estaticas nao e unico")
if (any(metrics$observations != 249L)) stop("Numero inesperado de retornos no teste estatico")

metrics_tex <- c(
  "\\begin{center}",
  "\\small",
  "\\setlength{\\tabcolsep}{0.32cm}",
  "\\renewcommand{\\arraystretch}{1.16}",
  "\\begin{tabular}{@{}lrrrrrr@{}}",
  "\\toprule",
  "Modelo & Ret. líq. & Vol. & Sharpe & Sortino & \\textit{Drawdown} & Custo \\\\",
  "\\midrule"
)
for (i in seq_len(nrow(metrics))) {
  row <- c(
    model_labels[[metrics$covariance_model[[i]]]],
    fmt_pct(metrics$annualized_return_net[[i]]),
    fmt_pct(metrics$annualized_volatility[[i]]),
    sprintf("%.2f", metrics$sharpe_cdi[[i]]),
    sprintf("%.2f", metrics$sortino_cdi[[i]]),
    fmt_pct(metrics$max_drawdown[[i]]),
    fmt_pct(metrics$total_cost_fraction[[i]], 3L)
  )
  metrics_tex <- c(metrics_tex, paste0(paste(row, collapse = " & "), " \\\\"))
}
metrics_tex <- c(metrics_tex, "\\bottomrule", "\\end{tabular}", "\\end{center}")
writeLines(metrics_tex, file.path(output_dir, "tabela_metricas_estaticas.tex"), useBytes = TRUE)

risk <- risk_all[
  risk_all$frequency == "Estatico" &
    risk_all$rebalance_date == allocation_date &
    risk_all$covariance_model %in% models,
  , drop = FALSE
]
risk <- risk[match(models, risk$covariance_model), ]
if (nrow(risk) != length(models) || any(is.na(risk$covariance_model))) {
  stop("Filtro de risco previsto e realizado nao retornou os quatro modelos")
}
normalized_risk_id <- sub("__principal_cap25__", "__cap25_classes__", risk$strategy_id, fixed = TRUE)
if (!identical(normalized_risk_id, metrics$strategy_id)) {
  stop("Estrategias de risco previsto/realizado nao reconciliam com as metricas")
}
if (any(abs(risk$forecast_error -
            (risk$realized_annualized_volatility - risk$predicted_annualized_volatility)) > 1e-12)) {
  stop("Erro de previsao nao reconcilia com volatilidades prevista e realizada")
}

risk_concentration <- data.frame(
  covariance_model = models,
  predicted_annualized_volatility = risk$predicted_annualized_volatility,
  realized_annualized_volatility = risk$realized_annualized_volatility,
  forecast_error = risk$forecast_error,
  average_hhi = metrics$average_hhi,
  effective_assets = metrics$minimum_effective_assets,
  maximum_weight = metrics$maximum_weight,
  stringsAsFactors = FALSE
)
if (any(risk_concentration$forecast_error >= 0)) {
  stop("A volatilidade prevista deveria superar a realizada nos quatro modelos")
}

risk_tex <- c(
  "\\begin{center}",
  "\\footnotesize",
  "\\setlength{\\tabcolsep}{0.20cm}",
  "\\renewcommand{\\arraystretch}{1.22}",
  "\\begin{tabular}{@{}lrrrrrr@{}}",
  "\\toprule",
  "Modelo & Vol. prev. & Vol. real & Erro & HHI & $N_{ef}$ & Maior peso \\\\",
  "\\midrule"
)
for (i in seq_len(nrow(risk_concentration))) {
  row <- c(
    model_labels[[risk_concentration$covariance_model[[i]]]],
    fmt_pct(risk_concentration$predicted_annualized_volatility[[i]]),
    fmt_pct(risk_concentration$realized_annualized_volatility[[i]]),
    fmt_pct(risk_concentration$forecast_error[[i]]),
    sprintf("%.3f", risk_concentration$average_hhi[[i]]),
    sprintf("%.2f", risk_concentration$effective_assets[[i]]),
    fmt_pct(risk_concentration$maximum_weight[[i]])
  )
  risk_tex <- c(risk_tex, paste0(paste(row, collapse = " & "), " \\\\"))
}
risk_tex <- c(risk_tex, "\\bottomrule", "\\end{tabular}", "\\end{center}")
writeLines(risk_tex, file.path(output_dir, "tabela_risco_concentracao.tex"), useBytes = TRUE)

dcc_static <- dcc_diagnostics_all[
  dcc_diagnostics_all$rebalance_date == allocation_date &
    dcc_diagnostics_all$model %in% models[-1L],
  , drop = FALSE
]
dcc_static <- dcc_static[match(models[-1L], dcc_static$model), ]
if (nrow(dcc_static) != 3L || any(is.na(dcc_static$model)) || any(dcc_static$fit_status != "SUCCESS")) {
  stop("Diagnosticos DCC estaticos ausentes ou sem sucesso")
}
expected_solvers <- c("solnp", "solnp", "nlminb_composite_ridge_fallback")
if (!identical(dcc_static$selected_solver, expected_solvers)) {
  stop("Solvers estaticos divergentes do esperado: ", paste(dcc_static$selected_solver, collapse = "; "))
}

risk_highlight <- paste0(
  "\\noindent As volatilidades previstas variaram de ",
  fmt_pct(min(risk_concentration$predicted_annualized_volatility)), " a ",
  fmt_pct(max(risk_concentration$predicted_annualized_volatility)),
  ", acima das realizadas (", fmt_pct(min(risk_concentration$realized_annualized_volatility)),
  "--", fmt_pct(max(risk_concentration$realized_annualized_volatility)),
  "). A concentração permaneceu moderada: $N_{ef}$ entre ",
  sprintf("%.2f", min(risk_concentration$effective_assets)), " e ",
  sprintf("%.2f", max(risk_concentration$effective_assets)),
  " e maior peso entre ", fmt_pct(min(risk_concentration$maximum_weight)), " e ",
  fmt_pct(max(risk_concentration$maximum_weight)), "."
)
writeLines(risk_highlight, file.path(output_dir, "destaques_risco_concentracao.tex"), useBytes = TRUE)

solver_note <- paste0(
  "{\\scriptsize\\textit{Nota:} DCC-GARCH e aDCC-GJR-GARCH selecionaram \\texttt{solnp}; ",
  "aDCC-EGARCH exigiu o procedimento alternativo \\texttt{nlminb\\_composite\\_ridge}.}"
)
writeLines(solver_note, file.path(output_dir, "nota_solvers_estaticos.tex"), useBytes = TRUE)

expected_classes <- c("Acao", "FII", "ETF renda fixa", "ETF bolsa", "Cambio", "Cripto")
class_labels <- c(
  "Acao" = "A\u00e7\u00f5es", "FII" = "FIIs", "ETF renda fixa" = "ETF renda fixa",
  "ETF bolsa" = "ETF de a\u00e7\u00f5es", "Cambio" = "C\u00e2mbio", "Cripto" = "Cripto"
)
class_composition <- aggregate(target_weight ~ covariance_model + class, weights, sum)
if (!setequal(unique(class_composition$class), expected_classes)) {
  stop("Classes inesperadas na composicao: ", paste(sort(unique(class_composition$class)), collapse = ", "))
}
class_grid <- expand.grid(covariance_model = models, class = expected_classes, stringsAsFactors = FALSE)
class_composition <- merge(class_grid, class_composition, by = c("covariance_model", "class"), all.x = TRUE)
class_composition$target_weight[is.na(class_composition$target_weight)] <- 0
class_sums <- aggregate(target_weight ~ covariance_model, class_composition, sum)
class_sums <- class_sums[match(models, class_sums$covariance_model), ]
if (any(abs(class_sums$target_weight - 1) > 1e-10)) stop("Pesos por classe nao somam um")
if (max(abs(class_sums$target_weight - weight_sums$target_weight[match(models, weight_sums$covariance_model)])) > 1e-12) {
  stop("Agregacao por classe nao reconcilia com os 41 ativos")
}
class_composition$class_label <- unname(class_labels[class_composition$class])
class_composition$class_label <- factor(class_composition$class_label, levels = unname(class_labels[expected_classes]))
class_composition$model_label <- unname(model_labels[class_composition$covariance_model])
class_composition$model_label <- factor(class_composition$model_label, levels = rev(unname(model_labels[models])))

class_palette <- c(
  "A\u00e7\u00f5es" = "#0072B2", "FIIs" = "#D55E00", "ETF renda fixa" = "#009E73",
  "ETF de a\u00e7\u00f5es" = "#7A3E9D", "C\u00e2mbio" = "#A6761D", "Cripto" = "#CC79A7"
)
class_plot <- ggplot(class_composition, aes(x = model_label, y = target_weight, fill = class_label)) +
  geom_col(width = 0.72, colour = "white", linewidth = 0.25) +
  geom_text(
    aes(label = ifelse(target_weight >= 0.04,
                       percent(target_weight, accuracy = 0.1, decimal.mark = ","), "")),
    position = position_stack(vjust = 0.5), colour = "white", fontface = "bold", size = 4.8
  ) +
  coord_flip() +
  scale_fill_manual(values = class_palette, drop = FALSE) +
  scale_y_continuous(labels = percent_format(accuracy = 1, decimal.mark = ","),
                     limits = c(0, 1), expand = expansion(mult = c(0, 0.015))) +
  labs(x = NULL, y = "Peso da carteira", fill = NULL) +
  guides(fill = guide_legend(nrow = 2, byrow = TRUE)) +
  theme_minimal(base_size = 20) +
  theme(
    axis.title.x = element_text(face = "bold", size = 17),
    axis.text = element_text(colour = "#222222", size = 16),
    panel.grid.major.y = element_blank(), panel.grid.minor = element_blank(),
    legend.position = "bottom", legend.text = element_text(size = 16),
    legend.key.width = grid::unit(1.1, "cm"),
    plot.margin = margin(5, 24, 3, 5)
  )

grDevices::cairo_pdf(
  file = file.path(output_dir, "composicao_classes_estatica.pdf"),
  width = 14.0, height = 5.6, family = "sans"
)
print(class_plot)
grDevices::dev.off()

static <- returns_all[is_main(returns_all, "Estatico"), , drop = FALSE]
if (nrow(static) != 249L * length(models)) stop("As series estaticas deveriam conter 249 retornos por modelo")
static$serie <- unname(model_labels[static$covariance_model])

bench <- returns_all[
  returns_all$frequency == "BuyHold" & returns_all$strategy_id %in% c("CDI", "IPCA_mais_6"),
  , drop = FALSE
]
if (nrow(bench) != 249L * 2L) stop("CDI e IPCA+6 deveriam conter 249 retornos cada")
bench$serie <- ifelse(bench$strategy_id == "CDI", "CDI", "IPCA+6% a.a.")

curves <- rbind(
  static[, c("date", "serie", "net_return")],
  bench[, c("date", "serie", "net_return")]
)
curves <- curves[order(curves$serie, curves$date), ]
curves$wealth <- ave(curves$net_return, curves$serie, FUN = function(x) 100 * cumprod(1 + x))
curves$cumulative_return_pct <- curves$wealth - 100
cumulative_reconciliation <- max(abs(curves$cumulative_return_pct - (curves$wealth - 100)))
if (cumulative_reconciliation > 1e-12) {
  stop("Rentabilidade acumulada nao reconcilia com a serie patrimonial")
}
baseline <- data.frame(
  date = rep(min(curves$date) - 1, length(unique(curves$serie))),
  serie = unique(curves$serie), net_return = 0, wealth = 100,
  cumulative_return_pct = 0
)
curves_plot <- rbind(baseline, curves)

series_order <- c("Markowitz", "DCC-GARCH", "aDCC-GJR", "aDCC-EGARCH", "CDI", "IPCA+6% a.a.")
curves_plot$serie <- factor(curves_plot$serie, levels = series_order)
if (any(is.na(curves_plot$serie))) stop("Serie inesperada no grafico")

palette <- c(
  "Markowitz" = "#000000",
  "DCC-GARCH" = "#0072B2",
  "aDCC-GJR" = "#009E73",
  "aDCC-EGARCH" = "#D55E00",
  "CDI" = "#7A7A7A",
  "IPCA+6% a.a." = "#CC79A7"
)
linetypes <- c(
  "Markowitz" = "solid", "DCC-GARCH" = "solid", "aDCC-GJR" = "longdash",
  "aDCC-EGARCH" = "dotdash", "CDI" = "dashed", "IPCA+6% a.a." = "twodash"
)

month_labels_pt <- function(x) {
  labs <- c("jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez")
  labs[as.integer(format(x, "%m"))]
}

p <- ggplot(curves_plot, aes(x = date, y = cumulative_return_pct, colour = serie, linetype = serie)) +
  geom_hline(yintercept = 0, colour = "#666666", linewidth = 0.45) +
  geom_line(linewidth = 1.25, lineend = "round") +
  scale_colour_manual(values = palette, drop = FALSE) +
  scale_linetype_manual(values = linetypes, drop = FALSE) +
  scale_x_date(date_breaks = "2 months", labels = month_labels_pt, expand = expansion(mult = c(0.005, 0.01))) +
  scale_y_continuous(
    labels = label_number(accuracy = 1, suffix = "%", decimal.mark = ","),
    breaks = pretty_breaks(n = 6), expand = expansion(mult = c(0.05, 0.06))
  ) +
  labs(
    title = NULL, subtitle = NULL,
    x = NULL, y = "Rentabilidade acumulada l\u00edquida (%)", colour = NULL, linetype = NULL
  ) +
  guides(colour = guide_legend(nrow = 2, byrow = TRUE), linetype = guide_legend(nrow = 2, byrow = TRUE)) +
  theme_minimal(base_size = 21) +
  theme(
    axis.title.y = element_text(face = "bold", size = 18),
    axis.text = element_text(colour = "#222222", size = 17),
    panel.grid.minor = element_blank(),
    panel.grid.major.x = element_blank(),
    legend.position = "bottom",
    legend.text = element_text(size = 17),
    legend.key.width = grid::unit(1.8, "cm"),
    legend.spacing.x = grid::unit(0.25, "cm"),
    plot.margin = margin(8, 12, 5, 8)
  )

grDevices::cairo_pdf(
  file = file.path(output_dir, "curvas_patrimoniais_estaticas.pdf"),
  width = 14.0, height = 8.2, family = "sans"
)
print(p)
grDevices::dev.off()

write.csv(
  weight_table[, c("ticker", "Ativo", "class", "Classe", models, "max_weight")],
  file.path(output_dir, "dados_pesos_poster.csv"), row.names = FALSE, fileEncoding = "UTF-8"
)
write.csv(metrics, file.path(output_dir, "dados_metricas_poster.csv"), row.names = FALSE, fileEncoding = "UTF-8")
write.csv(curves, file.path(output_dir, "dados_curvas_poster.csv"), row.names = FALSE, fileEncoding = "UTF-8")
write.csv(risk_concentration, file.path(output_dir, "dados_risco_concentracao.csv"), row.names = FALSE, fileEncoding = "UTF-8")
write.csv(class_composition, file.path(output_dir, "dados_composicao_classes.csv"), row.names = FALSE, fileEncoding = "UTF-8")

best_return <- metrics[which.max(metrics$annualized_return_net), ]
best_sharpe <- metrics[which.max(metrics$sharpe_cdi), ]
lowest_vol <- metrics[which.min(metrics$annualized_volatility), ]
lowest_drawdown <- metrics[which.max(metrics$max_drawdown), ]
end_wealth <- aggregate(wealth ~ serie, curves, function(x) tail(x, 1))
end_wealth <- end_wealth[order(-end_wealth$wealth), ]
expected_wealth <- c(
  "Markowitz" = 122.3460, "DCC-GARCH" = 123.2737,
  "aDCC-GJR" = 122.7397, "aDCC-EGARCH" = 123.4962,
  "CDI" = 114.1354, "IPCA+6% a.a." = 110.5202
)
observed_wealth <- setNames(end_wealth$wealth, as.character(end_wealth$serie))[names(expected_wealth)]
if (any(is.na(observed_wealth)) || any(abs(observed_wealth - expected_wealth) > 5e-4)) {
  stop("Patrimonios finais estaticos divergentes do esperado")
}
expected_cumulative_return <- expected_wealth - 100
observed_cumulative_return <- observed_wealth - 100
if (any(abs(observed_cumulative_return - expected_cumulative_return) > 5e-4)) {
  stop("Rentabilidades acumuladas finais divergentes do esperado")
}

highlights <- c(
  paste0(
    "Na alocação estática, o maior retorno líquido anualizado foi do ",
    model_labels[[best_return$covariance_model]], " (", fmt_pct(best_return$annualized_return_net),
    "), enquanto o maior Sharpe sobre o CDI foi do ", model_labels[[best_sharpe$covariance_model]],
    " (", sprintf("%.2f", best_sharpe$sharpe_cdi), ")."
  ),
  paste0(
    "O ", model_labels[[lowest_vol$covariance_model]], " apresentou a menor volatilidade (",
    fmt_pct(lowest_vol$annualized_volatility), ") e o menor \\textit{drawdown} em módulo (",
    fmt_pct(lowest_drawdown$max_drawdown), ")."
  ),
  "As diferenças entre os quatro modelos foram pequenas no único ano de teste; por isso, os resultados não sustentam uma superioridade geral fora dessa amostra."
)
writeLines(paste0("\\noindent ", highlights), file.path(output_dir, "destaques_resultados.tex"), useBytes = TRUE)

audit <- data.frame(
  check = c(
    "validacoes_pipeline_ok", "filtro_media", "filtro_restricao", "filtro_custo",
    "data_alocacao", "modelos_incluidos", "ativos_universo", "ativos_exibidos",
    "ativos_omitidos", "somas_pesos", "frequencia_grafico", "observacoes_por_serie",
    "benchmarks_grafico", "patrimonios_finais", "primeira_data_retorno", "ultima_data_retorno",
    "linhas_tabela_risco", "somas_pesos_classes", "reconciliacao_classes_ativos",
    "solvers_ajustes_estaticos", "eixo_figura_1", "reconciliacao_rentabilidade_acumulada",
    "rentabilidades_acumuladas_finais", "classes_tabela_pesos", "contagens_classes_tabela",
    "rotulos_especiais_tabela"
  ),
  status = "OK",
  observed = c(
    nrow(validation), main_mean, main_constraint, main_cost,
    as.character(allocation_date), paste(models, collapse = "; "), "41", nrow(weight_table),
    paste(asset_label(omitted), collapse = "; "),
    paste(sprintf("%s=%.12f", weight_sums$covariance_model, weight_sums$target_weight), collapse = "; "),
    "Estatico", "249", "CDI; IPCA+6% a.a.",
    paste(sprintf("%s=%.4f", names(observed_wealth), observed_wealth), collapse = "; "),
    as.character(min(curves$date)), as.character(max(curves$date)), nrow(risk_concentration),
    paste(sprintf("%s=%.12f", class_sums$covariance_model, class_sums$target_weight), collapse = "; "),
    sprintf("max_abs_diff=%.3e", max(abs(class_sums$target_weight - 1))),
    paste(sprintf("%s=%s", dcc_static$model, dcc_static$selected_solver), collapse = "; "),
    "Rentabilidade acumulada liquida (%)", sprintf("max_abs_diff=%.3e", cumulative_reconciliation),
    paste(sprintf("%s=%.4f%%", names(observed_cumulative_return), observed_cumulative_return), collapse = "; "),
    paste(names(expected_table_class_counts), collapse = "; "),
    paste(sprintf("%s=%d", names(expected_table_class_counts), as.integer(observed_table_class_counts)), collapse = "; "),
    "BOVA11=Acoes; Bitcoin=Criptomoeda"
  ),
  stringsAsFactors = FALSE
)
write.csv(audit, file.path(output_dir, "auditoria_poster.csv"), row.names = FALSE, fileEncoding = "UTF-8")

cat("Artefatos do poster gerados em:", normalizePath(output_dir), "\n")
cat("Ativos exibidos:", nrow(weight_table), "| omitidos:", paste(asset_label(omitted), collapse = ", "), "\n")
cat("Metricas estaticas:\n")
print(metrics)
cat("Patrimonio final estatico e benchmarks:\n")
print(end_wealth)
cat("Risco previsto, realizado e concentracao:\n")
print(risk_concentration)
cat("Pesos por classe:\n")
print(class_composition[order(class_composition$covariance_model, class_composition$class), ])
