Sys.setenv(DCC_WF_SOURCE_ONLY = "1")
source("research-pipeline/DCC-GARCH-WALK-FORWARD-SHARPE.R")

config <- default_sharpe_walk_forward_config()
output <- config$output_dir
read_csv <- function(name) utils::read.csv(file.path(output, name), check.names = FALSE)

returns <- read_csv("retornos_diarios_carteiras.csv")
returns$date <- as.Date(returns$date)
metrics <- read_csv("metricas_carteiras.csv")
targets <- read_csv("pesos_alvo.csv")
targets$rebalance_date <- as.Date(targets$rebalance_date)
frontiers <- read_csv("fronteiras_eficientes.csv")
frontiers$rebalance_date <- as.Date(frontiers$rebalance_date)

make_sharpe_plots(returns, metrics, targets, frontiers, config)

principal_targets <- targets[
  targets$mean_id == config$main_mean_id &
    targets$constraint == "principal_cap25" &
    targets$optimization_cost == "base" &
    targets$covariance_model %in% c("Markowitz", "DCC-GARCH", "aDCC-GJR-GARCH", "aDCC-EGARCH"),
]
risk_rows <- lapply(split(principal_targets, interaction(
  principal_targets$strategy_id, principal_targets$rebalance_date, drop = TRUE
)), function(z) {
  application_end <- as.Date(z$application_end[1])
  daily <- returns[
    returns$strategy_id == z$strategy_id[1] & returns$date >= z$rebalance_date[1] &
      returns$date <= application_end,
  ]
  horizon <- NROW(daily)
  data.frame(
    strategy_id = z$strategy_id[1], frequency = z$frequency[1],
    covariance_model = z$covariance_model[1], rebalance_date = z$rebalance_date[1],
    application_end = application_end, observations = horizon,
    predicted_annualized_volatility = unique(z$predicted_period_volatility)[1] * sqrt(config$annualization_factor / horizon),
    realized_annualized_volatility = stats::sd(daily$gross_return) * sqrt(config$annualization_factor),
    forecast_error = stats::sd(daily$gross_return) * sqrt(config$annualization_factor) -
      unique(z$predicted_period_volatility)[1] * sqrt(config$annualization_factor / horizon)
  )
})
utils::write.csv(do.call(rbind, risk_rows), file.path(output, "risco_previsto_realizado.csv"), row.names = FALSE)
cat("Figuras Sharpe regeneradas.\n")
