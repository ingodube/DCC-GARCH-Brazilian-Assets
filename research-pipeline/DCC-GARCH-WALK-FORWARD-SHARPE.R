# ==============================================================================
# DCC-GARCH-WALK-FORWARD-SHARPE.R
# Backtest walk-forward de 2025 com maximizacao da razao de Sharpe.
#
# Este arquivo e independente do estudo de utilidade com lambda = 3. Ele reutiliza
# apenas as rotinas validadas de coleta, ajuste DCC, diagnosticos e metricas do
# arquivo DCC-GARCH-WALK-FORWARD.R. A interface publica e
# run_sharpe_walk_forward(config).
# ==============================================================================

options(stringsAsFactors = FALSE, warn = 1)

sharpe_script_arg <- grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)
sharpe_script_dir <- if (length(sharpe_script_arg) == 1L) {
  dirname(normalizePath(sub("^--file=", "", sharpe_script_arg), winslash = "/"))
} else {
  normalizePath(file.path(getwd(), "research-pipeline"), winslash = "/", mustWork = FALSE)
}
Sys.setenv(DCC_WF_SOURCE_ONLY = "1")
source(file.path(sharpe_script_dir, "DCC-GARCH-WALK-FORWARD.R"), local = FALSE)
Sys.unsetenv("DCC_WF_SOURCE_ONLY")

base_download_data <- download_data

sharpe_packages <- c("CVXR", "clarabel", "nloptr", "corpcor")
missing_sharpe_packages <- sharpe_packages[
  !vapply(sharpe_packages, requireNamespace, logical(1), quietly = TRUE)
]
if (length(missing_sharpe_packages)) {
  stop("Pacotes ausentes para a rotina Sharpe: ", paste(missing_sharpe_packages, collapse = ", "))
}

# O rmgarch pode falhar ao inverter a matriz de 40 residuos padronizados. A
# tentativa original continua sendo o estimador principal. Quando ela falha,
# estima-se a mesma recursao DCC/aDCC por verossimilhanca composta de todos os
# pares, com a matriz de longo prazo regularizada. Esse fallback e identificado
# em todas as tabelas e nunca e silencioso.
rmgarch_fit_dcc_model <- fit_dcc_model
rmgarch_extract_forecast_covariances <- extract_forecast_covariances

custom_dcc_correlations <- function(z, asymmetric, parameters, keep_last = FALSE) {
  n <- NCOL(z)
  qbar <- make_positive_definite(corpcor::cov.shrink(z, verbose = FALSE), ridge = 1e-6)$matrix
  scale <- 1 / sqrt(diag(qbar))
  qbar <- diag(scale) %*% qbar %*% diag(scale)
  negative <- pmin(z, 0)
  nbar <- crossprod(negative) / NROW(negative)
  a <- parameters[1]
  b <- parameters[2]
  g <- if (asymmetric) parameters[3] else 0
  pair <- which(upper.tri(qbar), arr.ind = TRUE)
  q_diagonal <- diag(qbar)
  q_pair <- qbar[pair]
  qbar_diagonal <- diag(qbar)
  qbar_pair <- qbar[pair]
  nbar_diagonal <- diag(nbar)
  nbar_pair <- nbar[pair]
  likelihood <- 0
  for (t in 2:NROW(z)) {
    previous <- z[t - 1, ]
    previous_negative <- negative[t - 1, ]
    q_diagonal <- (1 - a - b) * qbar_diagonal - g * nbar_diagonal +
      a * previous^2 + b * q_diagonal + g * previous_negative^2
    q_pair <- (1 - a - b) * qbar_pair - g * nbar_pair +
      a * previous[pair[, 1]] * previous[pair[, 2]] + b * q_pair +
      g * previous_negative[pair[, 1]] * previous_negative[pair[, 2]]
    rho <- q_pair / sqrt(q_diagonal[pair[, 1]] * q_diagonal[pair[, 2]])
    rho <- pmin(pmax(rho, -0.999), 0.999)
    zi <- z[t, pair[, 1]]
    zj <- z[t, pair[, 2]]
    one_minus <- 1 - rho^2
    likelihood <- likelihood + 0.5 * sum(
      log(one_minus) + (zi^2 - 2 * rho * zi * zj + zj^2) / one_minus - zi^2 - zj^2
    )
  }
  if (keep_last) {
    q <- matrix(0, n, n)
    diag(q) <- q_diagonal
    q[pair] <- q_pair
    q <- q + t(q)
    diag(q) <- q_diagonal
    q <- make_positive_definite(q, ridge = 1e-8)$matrix
    list(objective = likelihood, q_last = q, qbar = qbar, nbar = nbar)
  } else likelihood
}

fit_custom_dcc_model <- function(model, definition, returns, date, config, cluster = NULL) {
  returns_pct <- returns * 100
  spec_list <- lapply(seq_len(NCOL(returns_pct)), function(j) {
    low_variation <- colnames(returns_pct)[j] %in% c("IMAB11", "IRFM11", "IB5M11")
    rugarch::ugarchspec(
      variance.model = list(
        model = definition$variance_model, garchOrder = c(1L, 1L),
        variance.targeting = low_variation
      ),
      mean.model = list(armaOrder = c(0L, 0L), include.mean = TRUE),
      distribution.model = if (low_variation) "norm" else definition$marginal_distribution
    )
  })
  multi_spec <- rugarch::multispec(spec_list)
  marginals <- fit_marginals(
    multi_spec, returns_pct, "solnp", date, model, cluster,
    fallback_solver = "hybrid"
  )
  if (!marginals$valid) stop("Fallback DCC: marginais invalidas para ", model, " em ", date)
  z <- standardized_residuals(marginals$fit)
  asymmetric <- identical(definition$dcc_model, "aDCC")
  lower <- if (asymmetric) c(1e-6, 1e-6, 0) else c(1e-6, 1e-6)
  upper <- if (asymmetric) c(0.35, 0.999, 0.35) else c(0.35, 0.999)
  start <- if (asymmetric) c(0.02, 0.94, 0.01) else c(0.02, 0.95)
  invalid_parameter_proposals <- 0L
  objective <- function(par) {
    if (sum(par[1:2]) >= 0.999 || (asymmetric && sum(par) >= 0.999)) return(1e15)
    value <- tryCatch(
      suppressWarnings(custom_dcc_correlations(z, asymmetric, par)),
      error = function(e) 1e15
    )
    if (!is.finite(value)) {
      invalid_parameter_proposals <<- invalid_parameter_proposals + 1L
      return(1e15)
    }
    value
  }
  fit <- stats::nlminb(start, objective, lower = lower, upper = upper,
    control = list(iter.max = 35L, eval.max = 70L, rel.tol = 1e-6, abs.tol = 1e-5))
  if (fit$convergence != 0L || !is.finite(fit$objective)) {
    stop("Fallback DCC composto nao convergiu: ", fit$message)
  }
  state <- custom_dcc_correlations(z, asymmetric, fit$par, keep_last = TRUE)
  diagnostics <- marginal_diagnostics(marginals$fit, date, model, "nlminb_composite_ridge")
  diagnostics$marginal$marginal_solver <- unname(
    marginals$asset_solvers[match(diagnostics$marginal$asset, names(marginals$asset_solvers))]
  )
  diagnostics$marginal$persistence <- unname(
    marginals$persistence[match(diagnostics$marginal$asset, names(marginals$persistence))]
  )
  custom <- list(
    custom_dcc = TRUE, asymmetric = asymmetric, parameters = fit$par,
    q_last = state$q_last, qbar = state$qbar, nbar = state$nbar,
    last_z = z[NROW(z), ], marginal_fit = marginals$fit,
    objective = fit$objective
  )
  parameter_names <- if (asymmetric) c("dcca1", "dccb1", "dccg1") else c("dcca1", "dccb1")
  names(custom$parameters) <- parameter_names
  warning <- data.frame(
    rebalance_date = as.Date(date), model = model, asset = "MULTIVARIATE",
    stage = "composite_likelihood_ridge_fallback", solver = "nlminb",
    message = "rmgarch singular/invalido; DCC/aDCC estimado por verossimilhanca composta com ridge 1e-6",
    call = "fit_custom_dcc_model", stringsAsFactors = FALSE
  )
  if (invalid_parameter_proposals > 0L) {
    warning <- append_rows(warning, data.frame(
      rebalance_date = as.Date(date), model = model, asset = "MULTIVARIATE",
      stage = "composite_optimizer_parameter_search", solver = "nlminb",
      message = paste(invalid_parameter_proposals,
                      "propostas produziram diagonais invalidas e receberam penalidade deterministica"),
      call = "custom_dcc_correlations", stringsAsFactors = FALSE
    ))
  }
  list(
    fit = custom, marginal_fit = marginals$fit,
    selected_solver = "nlminb_composite_ridge_fallback",
    warnings = append_rows(marginals$warnings, warning),
    marginal_diagnostics = diagnostics$marginal,
    multivariate_diagnostics = diagnostics$multivariate,
    convergence = fit$convergence, primary_valid = FALSE, alternate_valid = TRUE,
    solver_forecast_relative_difference = NA_real_,
    dcc_coefficients = paste(parameter_names, signif(fit$par, 8), sep = "=", collapse = ";"),
    marginal_solver_map = paste(names(marginals$asset_solvers), marginals$asset_solvers, sep = "=", collapse = ";"),
    persistence = sum(fit$par), log_likelihood = -fit$objective
  )
}

fit_dcc_model <- function(model, definition, returns, date, config, cluster = NULL) {
  if (NCOL(returns) >= 35L && identical(model, "aDCC-EGARCH")) {
    direct <- fit_custom_dcc_model(model, definition, returns, date, config, cluster)
    direct$warnings <- append_rows(data.frame(
      rebalance_date = as.Date(date), model = model, asset = "MULTIVARIATE",
      stage = "high_dimension_regularization", solver = "nlminb",
      message = "Estimador composto com ridge adotado apos singularidade estrutural confirmada no ajuste inicial de 40 ativos",
      call = "fit_dcc_model", stringsAsFactors = FALSE
    ), direct$warnings)
    return(direct)
  }
  primary <- tryCatch(
    rmgarch_fit_dcc_model(model, definition, returns, date, config, cluster),
    error = function(e) e
  )
  if (!inherits(primary, "error")) return(primary)
  fallback <- fit_custom_dcc_model(model, definition, returns, date, config, cluster)
  fallback$warnings <- append_rows(data.frame(
    rebalance_date = as.Date(date), model = model, asset = "MULTIVARIATE",
    stage = "rmgarch_failure", solver = "all_supported",
    message = conditionMessage(primary), call = "rmgarch_fit_dcc_model",
    stringsAsFactors = FALSE
  ), fallback$warnings)
  fallback
}

extract_forecast_covariances <- function(fit, horizon, marginal_fit = NULL) {
  if (!is.list(fit) || !isTRUE(fit$custom_dcc)) {
    return(rmgarch_extract_forecast_covariances(fit, horizon, marginal_fit))
  }
  marginal_fit <- marginal_fit %||% fit$marginal_fit
  sigmas <- sapply(marginal_fit@fit, function(x) {
    as.numeric(sigma(rugarch::ugarchforecast(x, n.ahead = horizon))) / 100
  })
  if (horizon == 1L) sigmas <- matrix(sigmas, nrow = 1L)
  a <- fit$parameters[1]
  b <- fit$parameters[2]
  g <- if (fit$asymmetric) fit$parameters[3] else 0
  negative <- pmin(fit$last_z, 0)
  q1 <- (1 - a - b) * fit$qbar - g * fit$nbar +
    a * tcrossprod(fit$last_z) + b * fit$q_last + g * tcrossprod(negative)
  q1 <- make_positive_definite(q1, ridge = 1e-8)$matrix
  persistence <- min(sum(fit$parameters), 0.999999)
  array_out <- array(NA_real_, c(NCOL(sigmas), NCOL(sigmas), horizon))
  for (h in seq_len(horizon)) {
    qh <- if (h == 1L) q1 else (1 - persistence^(h - 1L)) * fit$qbar + persistence^(h - 1L) * q1
    scale <- 1 / sqrt(diag(qh))
    correlation <- diag(scale) %*% qh %*% diag(scale)
    diagonal <- diag(sigmas[h, ], nrow = NCOL(sigmas))
    array_out[, , h] <- diagonal %*% correlation %*% diagonal
  }
  array_out
}

asset_universe_sharpe <- function(include_bitcoin = TRUE) {
  old <- asset_universe()
  old$asset[old$original_ticker == "IMAB11.SA"] <- "IMAB11"
  old$asset[old$original_ticker == "IRFM11.SA"] <- "IRFM11"
  added <- data.frame(
    asset = c(
      "B3", "BTG Pactual", "BB Seguridade", "PRIO", "TOTVS", "Sabesp",
      "Embraer", "Vibra", "IB5M11"
    ),
    original_ticker = c(
      "B3SA3.SA", "BPAC11.SA", "BBSE3.SA", "PRIO3.SA", "TOTS3.SA",
      "SBSP3.SA", "EMBJ3.SA", "VBBR3.SA", "IB5M11.SA"
    ),
    yahoo_ticker = c(
      "B3SA3.SA", "BPAC11.SA", "BBSE3.SA", "PRIO3.SA", "TOTS3.SA",
      "SBSP3.SA", "EMBJ3.SA", "VBBR3.SA", "IB5M11.SA"
    ),
    class = c(rep("Acao", 8L), "ETF renda fixa"),
    source = rep("Yahoo Finance", 9L), stringsAsFactors = FALSE
  )
  out <- rbind(old, added)
  out$data_source <- ifelse(out$class == "Cambio", "BCB_SGS", "YAHOO")
  out$quote_currency <- "BRL"
  out$timezone <- "America/Sao_Paulo"
  out$cutoff_time <- "fechamento da fonte"
  if (isTRUE(include_bitcoin)) {
    bitcoin <- data.frame(
      asset = "Bitcoin", original_ticker = "BTC-USD", yahoo_ticker = "BTC-USD",
      class = "Cripto", source = "Coinbase Exchange x BCB SGS 1",
      data_source = "COINBASE_X_PTAX", quote_currency = "BRL",
      timezone = "America/Sao_Paulo", cutoff_time = "17:00:00",
      stringsAsFactors = FALSE
    )
    out <- rbind(out, bitcoin)
  }
  out
}

fetch_coinbase_hourly <- function(config) {
  specification <- config$bitcoin_data
  start_utc <- as.POSIXct(paste0(config$estimation_start, " 00:00:00"), tz = "UTC")
  end_utc <- as.POSIXct(paste0(config$test_end + 1L, " 00:00:00"), tz = "UTC")
  cache_file <- file.path(
    config$output_dir, ".cache",
    paste0("coinbase_", gsub("-", "_", specification$product_id), "_",
           format(config$estimation_start, "%Y%m%d"), "_",
           format(config$test_end, "%Y%m%d"), "_hourly.rds")
  )
  if (isTRUE(config$use_cache) && file.exists(cache_file)) return(readRDS(cache_file))
  dir.create(dirname(cache_file), recursive = TRUE, showWarnings = FALSE)
  cursor <- start_utc
  batches <- list()
  batch_id <- 0L
  while (cursor < end_utc) {
    batch_id <- batch_id + 1L
    chunk_end <- min(cursor + specification$page_candles * specification$granularity, end_utc)
    start_text <- format(cursor, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")
    end_text <- format(chunk_end, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")
    url <- paste0(
      "https://api.exchange.coinbase.com/products/", specification$product_id,
      "/candles?granularity=", specification$granularity,
      "&start=", utils::URLencode(start_text, reserved = TRUE),
      "&end=", utils::URLencode(end_text, reserved = TRUE)
    )
    raw <- NULL
    last_error <- NULL
    for (attempt in seq_len(specification$attempts)) {
      raw <- tryCatch(jsonlite::fromJSON(url), error = function(e) {
        last_error <<- e
        NULL
      })
      if (!is.null(raw) && length(raw)) break
      Sys.sleep(min(8, 2^(attempt - 1L)))
    }
    if (is.null(raw) || !length(raw)) {
      stop("Falha na Coinbase em ", start_text, "--", end_text, ": ",
           conditionMessage(last_error), call. = FALSE)
    }
    raw <- as.matrix(raw)
    if (NCOL(raw) != 6L) stop("Esquema inesperado da Coinbase.", call. = FALSE)
    batch <- data.frame(
      timestamp = as.numeric(raw[, 1]), low = as.numeric(raw[, 2]),
      high = as.numeric(raw[, 3]), open = as.numeric(raw[, 4]),
      close = as.numeric(raw[, 5]), volume_btc = as.numeric(raw[, 6]),
      stringsAsFactors = FALSE
    )
    batches[[batch_id]] <- batch
    if (batch_id %% 20L == 0L) {
      message("Coinbase BTC-USD: ", format(chunk_end, "%Y-%m-%d"),
              " (", batch_id, " lotes)")
    }
    cursor <- chunk_end
    Sys.sleep(specification$request_pause)
  }
  hourly <- do.call(rbind, batches)
  hourly <- hourly[!duplicated(hourly$timestamp), ]
  hourly <- hourly[hourly$timestamp >= as.numeric(start_utc) &
                     hourly$timestamp < as.numeric(end_utc), ]
  hourly <- hourly[order(hourly$timestamp), ]
  if (any(!is.finite(hourly$close)) || any(hourly$close <= 0)) {
    stop("Precos horarios invalidos na Coinbase.", call. = FALSE)
  }
  if (isTRUE(config$use_cache)) saveRDS(hourly, cache_file, compress = "gzip")
  hourly
}

coinbase_daily_at_cutoff <- function(hourly, config) {
  specification <- config$bitcoin_data
  candle_end <- as.POSIXct(hourly$timestamp + specification$granularity,
                           origin = "1970-01-01", tz = "UTC")
  local_date <- as.Date(format(candle_end, "%Y-%m-%d", tz = specification$timezone))
  local_clock <- format(candle_end, "%H:%M:%S", tz = specification$timezone)
  local_volume <- stats::aggregate(
    hourly$volume_btc, list(date = as.Date(format(
      as.POSIXct(hourly$timestamp, origin = "1970-01-01", tz = "UTC"),
      "%Y-%m-%d", tz = specification$timezone
    ))), sum, na.rm = TRUE
  )
  names(local_volume)[2] <- "daily_volume_btc"
  dates <- sort(unique(local_date))
  selected <- lapply(dates, function(date) {
    target <- as.POSIXct(paste(date, specification$cutoff_time),
                         tz = specification$timezone)
    idx <- which(local_date == date & as.numeric(candle_end) <= as.numeric(target))
    if (!length(idx)) return(NULL)
    lag_seconds <- as.numeric(target) - as.numeric(candle_end[idx])
    best <- idx[which.min(lag_seconds)]
    lag_hours <- min(lag_seconds) / 3600
    if (lag_hours > specification$maximum_fallback_hours) return(NULL)
    data.frame(
      date = date, candle_end_utc = format(candle_end[best], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
      close_btc_usd = hourly$close[best], cutoff_lag_minutes = lag_hours * 60,
      exact_cutoff = local_clock[best] == specification$cutoff_time,
      stringsAsFactors = FALSE
    )
  })
  selected <- do.call(rbind, selected)
  selected <- merge(selected, local_volume, by = "date", all.x = TRUE, sort = TRUE)
  selected
}

make_inflation_benchmarks <- function(test_dates, ipca_monthly) {
  test_dates <- as.Date(test_dates)
  month_key <- format(test_dates, "%Y-%m")
  ipca_key <- format(as.Date(index(ipca_monthly)), "%Y-%m")
  monthly_rate <- as.numeric(ipca_monthly)
  names(monthly_rate) <- ipca_key
  if (any(!unique(month_key) %in% names(monthly_rate))) {
    stop("IPCA mensal incompleto para o periodo de teste.", call. = FALSE)
  }
  daily_ipca <- daily_plus <- numeric(length(test_dates))
  for (month in unique(month_key)) {
    idx <- which(month_key == month)
    count <- length(idx)
    factor_ipca <- 1 + monthly_rate[month]
    factor_plus <- factor_ipca * 1.06^(1 / 12)
    daily_ipca[idx] <- factor_ipca^(1 / count) - 1
    daily_plus[idx] <- factor_plus^(1 / count) - 1
  }
  data.frame(
    date = test_dates, ipca_return = daily_ipca,
    ipca_plus_6_return = daily_plus,
    ipca_wealth = cumprod(1 + daily_ipca),
    ipca_plus_6_wealth = cumprod(1 + daily_plus),
    stringsAsFactors = FALSE
  )
}

download_data <- function(config) {
  bitcoin_idx <- which(config$assets$asset == "Bitcoin")
  if (!length(bitcoin_idx)) return(base_download_data(config))
  if (length(bitcoin_idx) != 1L) stop("O universo deve conter um unico Bitcoin.")
  base_config <- config
  base_config$assets <- config$assets[-bitcoin_idx, , drop = FALSE]
  base <- base_download_data(base_config)
  hourly <- fetch_coinbase_hourly(config)
  daily <- coinbase_daily_at_cutoff(hourly, config)
  base_dates <- as.Date(index(base$prices))
  bitcoin_values <- daily$close_btc_usd[match(base_dates, as.Date(daily$date))]
  components_xts <- xts::xts(
    cbind(
      PTAX = as.numeric(base$prices[, "Dolar"]),
      BTC_USD = as.numeric(bitcoin_values)
    ),
    order.by = base_dates
  )
  missing_dates <- as.Date(index(components_xts)[is.na(components_xts$BTC_USD)])
  if (length(missing_dates)) {
    stop("Bitcoin ausente no corte de 17h para: ",
         paste(head(missing_dates, 10L), collapse = ", "), call. = FALSE)
  }
  bitcoin_brl <- components_xts$BTC_USD * components_xts$PTAX
  colnames(bitcoin_brl) <- "Bitcoin"
  prices <- merge(base$prices, bitcoin_brl, all = FALSE)
  log_returns <- na.omit(diff(log(prices)))
  simple_returns <- na.omit(prices / lag(prices) - 1)
  component_returns <- diff(log(components_xts))
  component_frame <- data.frame(
    date = as.Date(index(components_xts)),
    btc_usd = as.numeric(components_xts$BTC_USD),
    ptax_brl_usd = as.numeric(components_xts$PTAX),
    btc_brl = as.numeric(bitcoin_brl),
    log_return_btc_usd = as.numeric(component_returns[, "BTC_USD"]),
    log_return_fx = as.numeric(component_returns[, "PTAX"]),
    log_return_btc_brl = as.numeric(diff(log(bitcoin_brl))),
    stringsAsFactors = FALSE
  )
  component_frame$reconciliation_error <- component_frame$log_return_btc_brl -
    component_frame$log_return_btc_usd - component_frame$log_return_fx
  component_frame$days_since_previous <- c(NA_integer_, diff(component_frame$date))
  component_frame$weekend_or_holiday_carry <- component_frame$days_since_previous > 1L
  selected_diagnostics <- daily[match(component_frame$date, daily$date), ]
  selected_diagnostics$within_cutoff <- selected_diagnostics$cutoff_lag_minutes >= 0 &
    selected_diagnostics$cutoff_lag_minutes <= config$bitcoin_data$maximum_fallback_hours * 60
  test_dates <- as.Date(index(simple_returns))
  test_dates <- test_dates[test_dates >= config$test_start & test_dates <= config$test_end]
  cdi_aligned <- merge(xts::xts(rep(NA_real_, length(test_dates)), test_dates),
                       base$cdi, all.x = TRUE)[, 2]
  cdi_aligned <- zoo::na.locf(cdi_aligned, na.rm = FALSE)
  cdi_aligned <- zoo::na.locf(cdi_aligned, fromLast = TRUE, na.rm = FALSE)
  colnames(cdi_aligned) <- "CDI"
  ipca_monthly <- fetch_sgs(433, config$estimation_start, config$test_end, "IPCA") / 100
  inflation <- make_inflation_benchmarks(test_dates, ipca_monthly)
  volume_frame <- merge(
    daily[c("date", "daily_volume_btc")],
    component_frame[c("date", "btc_brl")], by = "date", all = FALSE
  )
  median_value_2024 <- stats::median(
    volume_frame$daily_volume_btc[format(volume_frame$date, "%Y") == "2024"] *
      volume_frame$btc_brl[format(volume_frame$date, "%Y") == "2024"],
    na.rm = TRUE
  )
  bitcoin_availability <- data.frame(
    asset = "Bitcoin", class = "Cripto", original_ticker = "BTC-USD",
    effective_ticker = "BTC-USD x PTAX", source = "Coinbase Exchange x BCB SGS 1",
    ticker_substituted = TRUE, first_date = min(component_frame$date),
    last_date = max(component_frame$date), observations = NROW(component_frame),
    missing_adjusted_prices = 0L, median_daily_value_2024 = median_value_2024,
    zero_volume_days = sum(daily$daily_volume_btc <= 0, na.rm = TRUE),
    adjustment_ratio_changes = 0L, original_missing_adjusted = 0L,
    filled_adjusted_prices = sum(!daily$exact_cutoff), stringsAsFactors = FALSE
  )
  base$prices <- prices
  base$log_returns <- log_returns
  base$simple_returns <- simple_returns
  base$cdi_test <- cdi_aligned
  base$availability <- rbind(base$availability, bitcoin_availability)
  base$bitcoin_components <- component_frame
  base$bitcoin_candle_diagnostics <- selected_diagnostics
  base$ipca_monthly <- ipca_monthly
  base$inflation_benchmarks <- inflation
  base
}

default_sharpe_walk_forward_config <- function() {
  config <- default_walk_forward_config()
  config$assets <- asset_universe_sharpe(include_bitcoin = TRUE)
  config$output_dir <- file.path(script_dir, "resultados_DCC-GARCH-walk-forward-sharpe-btc")
  config$equilibrium_risk_aversion <- 3
  config$risk_aversion <- NULL
  config$cache_version <- "sharpe41_btc_v1"
  config$size_data_path <- file.path(script_dir, "dados_tamanho_2024.csv")
  config$main_mean_id <- "BL_moderado_liquidez"
  config$frontier_points <- 50L
  config$optimizer_tolerance <- 1e-7
  config$nloptr_sensitivity <- TRUE
  config$run_legacy_validation <- FALSE
  config$resume_optimization <- TRUE
  config$bitcoin_data <- list(
    product_id = "BTC-USD", granularity = 3600L, page_candles = 280L,
    timezone = "America/Sao_Paulo", cutoff_time = "17:00:00",
    maximum_fallback_hours = 2L, attempts = 4L, request_pause = 0.13
  )
  config$cost_bps <- rbind(
    config$cost_bps,
    data.frame(class = "Cripto", baixo = 20, base = 50, alto = 100,
               stringsAsFactors = FALSE)
  )
  config$constraints$regularized_mu <- NULL
  config$constraints$constraint[config$constraints$constraint == "principal_cap25_reg"] <- "principal_cap25"
  config$constraints$constraint[config$constraints$constraint == "principal_cap20_reg"] <- "principal_cap20"
  config$constraints$constraint[config$constraints$constraint == "principal_cap30_reg"] <- "principal_cap30"
  config$bl_profiles <- list(
    moderado = c(Acao = 0.45, FII = 0.15, `ETF renda fixa` = 0.20, Cambio = 0.10, `ETF bolsa` = 0.05, Cripto = 0.05),
    defensivo = c(Acao = 0.375, FII = 0.15, `ETF renda fixa` = 0.25, Cambio = 0.15, `ETF bolsa` = 0.05, Cripto = 0.025),
    agressivo = c(Acao = 0.50, FII = 0.10, `ETF renda fixa` = 0.15, Cambio = 0.10, `ETF bolsa` = 0.05, Cripto = 0.10)
  )
  config$within_class_methods <- c("igual", "tamanho", "liquidez")
  config
}

mean_specifications <- function(config) {
  rows <- list(
    data.frame(mean_id = "historica_regularizada", method = "historical_regularized", profile = "nao_aplicavel", within_class = "nao_aplicavel"),
    data.frame(mean_id = "bayes_stein", method = "bayes_stein", profile = "nao_aplicavel", within_class = "nao_aplicavel")
  )
  for (profile in names(config$bl_profiles)) {
    for (within in config$within_class_methods) {
      rows[[length(rows) + 1L]] <- data.frame(
        mean_id = paste("BL", profile, within, sep = "_"),
        method = "black_litterman", profile = profile, within_class = within
      )
    }
  }
  do.call(rbind, rows)
}

build_experiment_grid <- function(config, covariance_models) {
  means <- mean_specifications(config)
  principal <- "principal_cap25"
  grids <- list(
    expand.grid(
      covariance_model = covariance_models, mean_id = config$main_mean_id,
      frequency = config$frequencies, constraint = config$constraints$constraint,
      optimization_cost = c("baixo", "base", "alto"), stringsAsFactors = FALSE
    ),
    expand.grid(
      covariance_model = covariance_models, mean_id = means$mean_id,
      frequency = config$frequencies, constraint = principal,
      optimization_cost = "base", stringsAsFactors = FALSE
    ),
    expand.grid(
      covariance_model = covariance_models, mean_id = config$main_mean_id,
      frequency = config$frequencies, constraint = principal,
      optimization_cost = "bruto", stringsAsFactors = FALSE
    )
  )
  out <- unique(do.call(rbind, grids))
  out$strategy_id <- apply(out, 1L, paste, collapse = "__")
  out
}

bayes_stein_estimate <- function(estimation, annualization = 252) {
  x <- coredata(estimation)
  n <- NCOL(x)
  t_obs <- NROW(x)
  mu_daily <- colMeans(x)
  sigma_daily <- make_positive_definite(stats::cov(x))$matrix
  inv_sigma <- solve(sigma_daily)
  ones <- rep(1, n)
  w_gmv <- drop(inv_sigma %*% ones) / drop(t(ones) %*% inv_sigma %*% ones)
  target <- sum(w_gmv * mu_daily)
  centered <- mu_daily - target
  distance <- max(0, drop(t(centered) %*% inv_sigma %*% centered))
  shrinkage <- (n + 2) / (n + 2 + t_obs * distance)
  mu_bs_daily <- target + (1 - shrinkage) * centered
  list(
    mean = mu_bs_daily * annualization,
    variance = pmax(diag(sigma_daily) / t_obs * annualization^2, 1e-10),
    target = target * annualization,
    shrinkage = shrinkage
  )
}

read_size_data <- function(config) {
  if (!file.exists(config$size_data_path)) stop("Arquivo de tamanho ausente: ", config$size_data_path)
  size <- utils::read.csv(config$size_data_path, check.names = FALSE)
  size$market_cap_brl <- as.numeric(size$market_cap_brl)
  size
}

prior_weights <- function(assets, profile, within_class, availability, size_data, config) {
  class_total <- config$bl_profiles[[profile]]
  present_classes <- intersect(names(class_total), unique(assets$class))
  class_total <- class_total[present_classes] / sum(class_total[present_classes])
  measure <- rep(1, NROW(assets))
  imputed <- rep(FALSE, NROW(assets))
  if (within_class == "liquidez") {
    measure <- availability$median_daily_value_2024[match(assets$asset, availability$asset)]
  } else if (within_class == "tamanho") {
    measure <- size_data$market_cap_brl[match(assets$yahoo_ticker, size_data$effective_ticker)]
  }
  measure[!is.finite(measure) | measure <= 0] <- NA_real_
  weights <- numeric(NROW(assets))
  for (class_name in names(class_total)) {
    idx <- which(assets$class == class_name)
    if (!length(idx)) next
    values <- measure[idx]
    if (all(is.na(values))) {
      values[] <- 1
      imputed[idx] <- TRUE
    } else if (anyNA(values)) {
      values[is.na(values)] <- stats::median(values, na.rm = TRUE)
      imputed[idx[is.na(measure[idx])]] <- TRUE
    }
    weights[idx] <- unname(class_total[class_name]) * values / sum(values)
  }
  if (abs(sum(weights) - 1) > 1e-8) stop("Perfil Black-Litterman nao soma 1.")
  list(weights = weights, imputed = imputed, measure = measure)
}

black_litterman_mean <- function(
    sigma, rf_annual, bs, market_weights, observations,
    delta = 3) {
  n <- length(market_weights)
  tau <- 1 / observations
  tau_sigma <- make_positive_definite(tau * sigma)$matrix
  prior_excess <- drop(delta * sigma %*% market_weights)
  view_excess <- bs$mean - rf_annual
  omega <- diag(pmax(bs$variance, 1e-10), n)
  precision_prior <- solve(tau_sigma)
  precision_views <- solve(omega)
  posterior_excess <- solve(
    precision_prior + precision_views,
    precision_prior %*% prior_excess + precision_views %*% view_excess
  )
  list(
    mean = rf_annual + drop(posterior_excess),
    prior_excess = prior_excess, tau = tau,
    posterior_covariance = solve(precision_prior + precision_views)
  )
}

fit_forecast_bundle <- function(data, schedule, config, cluster = NULL) {
  assets <- config$assets
  unique_dates <- sort(unique(schedule$rebalance_date))
  cache_dir <- file.path(config$output_dir, ".cache")
  dir.create(cache_dir, recursive = TRUE, showWarnings = FALSE)
  bundles <- list()
  covariance_rows <- list()
  forecast_rows <- list()
  fit_rows <- list()
  marginal_rows <- list()
  multivariate_rows <- list()
  warning_rows <- empty_warning_log()
  mean_rows <- list()
  last_successful <- list()
  ids <- c(covariance = 0L, forecast = 0L, fit = 0L, diagnostic = 0L, mean = 0L)

  for (date in unique_dates) {
    date <- as.Date(date, origin = "1970-01-01")
    estimation <- data$log_returns[index(data$log_returns) < date]
    estimation_end <- as.Date(max(index(estimation)))
    if (estimation_end >= date) stop("Look-ahead detectado em ", date)
    mu_raw <- colMeans(estimation) * config$annualization_factor
    cdi_ann <- annual_cdi_at(data$cdi, estimation_end, config$annualization_factor)
    mu_reg <- cdi_ann + config$shrinkage_intensity * (mu_raw - cdi_ann)
    bs <- bayes_stein_estimate(estimation, config$annualization_factor)
    mean_key <- as.character(date)
    bundles[[mean_key]] <- list(
      estimation = estimation, estimation_end = estimation_end,
      cdi_annual = cdi_ann, mu_raw = mu_raw, mu_reg = mu_reg, bs = bs
    )
    ids["mean"] <- ids["mean"] + 1L
    mean_rows[[ids["mean"]]] <- data.frame(
      rebalance_date = date, estimation_end = estimation_end,
      observations = NROW(estimation), cdi_annual = cdi_ann,
      bayes_stein_target = bs$target, bayes_stein_shrinkage = bs$shrinkage
    )

    fitted <- list()
    for (model in names(model_definitions)) {
      cache_path <- file.path(
        cache_dir, paste0(config$cache_version, "_", format(date, "%Y%m%d"), "_", gsub("[^A-Za-z0-9]", "_", model), ".rds")
      )
      if (config$use_cache && file.exists(cache_path)) {
        message("Checkpoint Sharpe: ", basename(cache_path))
        fitted[[model]] <- readRDS(cache_path)
        if ((fitted[[model]]$fit_status %||% "SUCCESS") == "SUCCESS") last_successful[[model]] <- fitted[[model]]
      } else {
        message("Ajuste Sharpe ", model, " em ", date, " (", NROW(estimation), " retornos)")
        attempt <- tryCatch(
          fit_dcc_model(model, model_definitions[[model]], estimation, date, config, cluster),
          error = function(e) e
        )
        if (inherits(attempt, "error")) {
          if (is.null(last_successful[[model]])) stop(attempt)
          attempt_message <- conditionMessage(attempt)
          attempt <- last_successful[[model]]
          attempt$fit_status <- "CARRIED_FORWARD"
          attempt$failure_message <- attempt_message
          attempt$warnings <- append_rows(attempt$warnings, data.frame(
            rebalance_date = date, model = model, asset = "MULTIVARIATE",
            stage = "fit_failure_carry_forward", solver = "all_supported",
            message = attempt_message, call = "fit_dcc_model", stringsAsFactors = FALSE
          ))
        } else {
          attempt$fit_status <- "SUCCESS"
          attempt$failure_message <- ""
          last_successful[[model]] <- attempt
        }
        fitted[[model]] <- attempt
        if (config$use_cache) saveRDS(attempt, cache_path, compress = "gzip")
      }
      fit <- fitted[[model]]
      warning_rows <- append_rows(warning_rows, fit$warnings)
      ids["diagnostic"] <- ids["diagnostic"] + 1L
      marginal_rows[[ids["diagnostic"]]] <- transform(fit$marginal_diagnostics, rebalance_date = date)
      multivariate_rows[[ids["diagnostic"]]] <- transform(fit$multivariate_diagnostics, rebalance_date = date)
      ids["fit"] <- ids["fit"] + 1L
      fit_rows[[ids["fit"]]] <- data.frame(
        rebalance_date = date, estimation_end = estimation_end, model = model,
        selected_solver = fit$selected_solver, convergence = fit$convergence,
        fit_status = fit$fit_status %||% "SUCCESS",
        failure_message = fit$failure_message %||% "",
        primary_valid = fit$primary_valid, alternate_valid = fit$alternate_valid,
        solver_forecast_relative_difference = fit$solver_forecast_relative_difference,
        log_likelihood = fit$log_likelihood, persistence = fit$persistence,
        dcc_coefficients = fit$dcc_coefficients, warning_count = NROW(fit$warnings)
      )
    }

    sample_cov <- make_positive_definite(stats::cov(estimation) * config$annualization_factor)
    lw_cov <- make_positive_definite(corpcor::cov.shrink(coredata(estimation), verbose = FALSE) * config$annualization_factor)
    schedules_here <- schedule[schedule$rebalance_date == date, , drop = FALSE]
    for (s in seq_len(NROW(schedules_here))) {
      sch <- schedules_here[s, ]
      matrices <- list(
        Markowitz = sample_cov$matrix,
        `Markowitz-Ledoit-Wolf` = lw_cov$matrix
      )
      ridges <- c(Markowitz = sample_cov$ridge, `Markowitz-Ledoit-Wolf` = lw_cov$ridge)
      for (model in names(fitted)) {
        arr <- extract_forecast_covariances(fitted[[model]]$fit, sch$horizon, fitted[[model]]$marginal_fit)
        pd <- make_positive_definite(apply(arr, c(1, 2), mean) * config$annualization_factor)
        matrices[[model]] <- pd$matrix
        ridges[model] <- pd$ridge
      }
      for (model in names(matrices)) {
        key <- paste(sch$frequency, as.character(date), model, sep = "||")
        bundles[[key]] <- list(
          sigma = matrices[[model]], ridge = ridges[model], schedule = sch,
          estimation_end = estimation_end
        )
        ids["forecast"] <- ids["forecast"] + 1L
        forecast_rows[[ids["forecast"]]] <- data.frame(
          frequency = sch$frequency, rebalance_date = date,
          application_end = sch$application_end, estimation_end = estimation_end,
          horizon = sch$horizon, covariance_model = model,
          min_eigenvalue = min(eigen(matrices[[model]], symmetric = TRUE, only.values = TRUE)$values),
          ridge_added = ridges[model], trace = sum(diag(matrices[[model]])),
          cdi_annual = cdi_ann,
          forecast_method = if (model == "Markowitz") "sample_covariance" else if (model == "Markowitz-Ledoit-Wolf") "ledoit_wolf" else "dcc_forecast"
        )
        sigma <- matrices[[model]]
        idx <- which(upper.tri(sigma, diag = TRUE), arr.ind = TRUE)
        ids["covariance"] <- ids["covariance"] + 1L
        covariance_rows[[ids["covariance"]]] <- data.frame(
          frequency = sch$frequency, rebalance_date = date, covariance_model = model,
          asset_i = assets$asset[idx[, 1]], asset_j = assets$asset[idx[, 2]],
          covariance_annual = sigma[idx]
        )
      }
    }
  }
  list(
    bundles = bundles, covariances = do.call(rbind, covariance_rows),
    forecasts = do.call(rbind, forecast_rows), fits = do.call(rbind, fit_rows),
    warnings = warning_rows, marginals = do.call(rbind, marginal_rows),
    multivariate = do.call(rbind, multivariate_rows), means = do.call(rbind, mean_rows)
  )
}

transformed_cost_rates <- function(config, scenario) {
  if (scenario == "bruto") return(rep(0, NROW(config$assets)))
  cost_rate_vector(config$assets, config$cost_bps, scenario)
}

# Classes sem limite agregado explicito (como Cripto) continuam limitadas pelo
# teto individual. A rotina-base pressupunha que toda classe estava nomeada em
# class_limits e, nesse caso, propagava NA ao construir a fronteira factivel.
max_feasible_return <- function(mu, assets, spec, config) {
  remaining_total <- 1
  remaining_class <- config$class_limits
  w <- numeric(length(mu))
  for (i in order(mu, decreasing = TRUE)) {
    class_name <- assets$class[i]
    class_room <- 1
    if (spec$class_limits && class_name %in% names(remaining_class)) {
      class_room <- remaining_class[[class_name]]
    }
    allocation <- min(spec$asset_cap, remaining_total, class_room)
    if (is.finite(allocation) && allocation > 0) {
      w[i] <- allocation
      remaining_total <- remaining_total - allocation
      if (spec$class_limits && class_name %in% names(remaining_class)) {
        remaining_class[[class_name]] <- remaining_class[[class_name]] - allocation
      }
    }
    if (remaining_total <= 1e-10) break
  }
  if (remaining_total > 1e-8) stop("Restricoes inviaveis: capacidade menor que 100%.")
  sum(w * mu)
}

solve_max_sharpe_conic <- function(mu, sigma, rf, pretrade, rates, spec, config) {
  n <- length(mu)
  pd <- make_positive_definite(sigma)
  root <- chol(pd$matrix)
  y <- CVXR::Variable(n)
  scale <- CVXR::Variable(1)
  abs_trade <- CVXR::Variable(n, nonneg = TRUE)
  constraints <- list(
    sum(y) == scale, y >= 0, y <= spec$asset_cap * scale,
    scale >= 1e-8,
    abs_trade >= y - scale * pretrade,
    abs_trade >= -(y - scale * pretrade),
    t(mu - rf) %*% y - t(rates) %*% abs_trade >= 1
  )
  if (spec$class_limits) {
    for (class_name in names(config$class_limits)) {
      idx <- which(config$assets$class == class_name)
      if (length(idx)) constraints[[length(constraints) + 1L]] <- sum(y[idx]) <= config$class_limits[class_name] * scale
    }
  }
  problem <- CVXR::Problem(CVXR::Minimize(CVXR::p_norm(root %*% y, 2)), constraints)
  solution <- tryCatch(solve(problem, solver = "CLARABEL", verbose = FALSE), error = function(e) e)
  if (inherits(solution, "error") || !solution$status %in% c("optimal", "optimal_inaccurate")) {
    return(list(ok = FALSE, status = if (inherits(solution, "error")) conditionMessage(solution) else solution$status))
  }
  scale_value <- as.numeric(CVXR::value(scale))
  weights <- as.numeric(CVXR::value(y)) / scale_value
  weights[abs(weights) < 1e-10] <- 0
  weights <- pmax(weights, 0)
  weights <- weights / sum(weights)
  list(ok = TRUE, weights = weights, status = solution$status, ridge = pd$ridge)
}

frontier_max_sharpe <- function(mu, sigma, rf, pretrade, rates, spec, config, points = 100L) {
  gmv <- solve_min_variance(sigma, config$assets, spec, config)
  excess <- mu - rf
  low <- sum(gmv * excess)
  high <- max_feasible_return(excess, config$assets, spec, config)
  targets <- unique(c(low, seq(low, low + (high - low) * (1 - 1e-7), length.out = points)))
  candidates <- lapply(targets, function(target) {
    tryCatch(solve_min_variance(sigma, config$assets, spec, config, excess, target), error = function(e) NULL)
  })
  candidates <- candidates[!vapply(candidates, is.null, logical(1))]
  if (!length(candidates)) stop("Fronteira factivel vazia.")
  scores <- vapply(candidates, function(w) {
    numerator <- sum(w * excess) - sum(rates * abs(w - pretrade))
    denominator <- sqrt(drop(t(w) %*% sigma %*% w))
    numerator / denominator
  }, numeric(1))
  list(weights = candidates[[which.max(scores)]], sharpe = max(scores), status = "frontier_fallback")
}

nloptr_sharpe_sensitivity <- function(start, mu, sigma, rf, pretrade, rates, spec, config) {
  objective <- function(w) {
    num <- sum(w * (mu - rf)) - sum(rates * abs(w - pretrade))
    den <- sqrt(max(drop(t(w) %*% sigma %*% w), 1e-16))
    -num / den
  }
  eq <- function(w) sum(w) - 1
  ineq <- function(w) {
    out <- numeric()
    if (spec$class_limits) {
      out <- vapply(names(config$class_limits), function(class_name) {
        sum(w[config$assets$class == class_name]) - config$class_limits[class_name]
      }, numeric(1))
    }
    out
  }
  result <- tryCatch(nloptr::nloptr(
    x0 = start, eval_f = objective, eval_g_eq = eq,
    eval_g_ineq = if (spec$class_limits) ineq else NULL,
    lb = rep(0, length(start)), ub = rep(spec$asset_cap, length(start)),
    opts = list(algorithm = "NLOPT_LD_SLSQP", xtol_rel = 1e-8, maxeval = 1000, print_level = 0)
  ), error = function(e) e)
  if (inherits(result, "error")) return(list(ok = FALSE, status = conditionMessage(result), weights = rep(NA_real_, length(start))))
  list(ok = result$status > 0, status = as.character(result$message), weights = result$solution)
}

mean_for_spec <- function(mean_id, covariance_model, date, sigma, forecast, data, size_data, config) {
  mean_specs <- mean_specifications(config)
  spec <- mean_specs[mean_specs$mean_id == mean_id, ]
  date_bundle <- forecast$bundles[[as.character(date)]]
  if (spec$method == "historical_regularized") return(list(mean = date_bundle$mu_reg, metadata = NULL))
  if (spec$method == "bayes_stein") return(list(mean = date_bundle$bs$mean, metadata = NULL))
  prior <- prior_weights(
    config$assets, spec$profile, spec$within_class,
    data$availability, size_data, config
  )
  bl <- black_litterman_mean(
    sigma, date_bundle$cdi_annual, date_bundle$bs, prior$weights,
    NROW(date_bundle$estimation), config$equilibrium_risk_aversion
  )
  list(mean = bl$mean, metadata = list(prior = prior, bl = bl))
}

drift_weights <- function(weights, returns) {
  if (!NROW(returns)) return(weights)
  growth <- apply(1 + coredata(returns), 2, prod)
  value <- weights * growth
  if (sum(value) <= 0) weights else value / sum(value)
}

optimize_strategies <- function(forecast, data, schedule, config) {
  covariance_models <- unique(forecast$forecasts$covariance_model)
  grid <- build_experiment_grid(config, covariance_models)
  size_data <- read_size_data(config)
  targets <- list()
  diagnostics <- list()
  priors <- list()
  row_id <- diag_id <- prior_id <- 0L
  test_returns <- data$simple_returns[index(data$simple_returns) >= config$test_start & index(data$simple_returns) <= config$test_end]

  for (g in seq_len(NROW(grid))) {
    experiment <- grid[g, ]
    message("Otimizacao Sharpe ", g, "/", NROW(grid), ": ", experiment$strategy_id)
    sch <- schedule[schedule$frequency == experiment$frequency, ]
    sch <- sch[order(sch$rebalance_date), ]
    pretrade <- rep(0, NROW(config$assets))
    previous_target <- NULL
    previous_date <- NULL
    spec <- config$constraints[config$constraints$constraint == experiment$constraint, ]
    rates <- transformed_cost_rates(config, experiment$optimization_cost)
    for (s in seq_len(NROW(sch))) {
      date <- as.Date(sch$rebalance_date[s])
      if (!is.null(previous_target)) {
        interval <- test_returns[index(test_returns) >= previous_date & index(test_returns) < date]
        pretrade <- drift_weights(previous_target, interval)
      }
      bundle_key <- paste(experiment$frequency, as.character(date), experiment$covariance_model, sep = "||")
      sigma_ann <- forecast$bundles[[bundle_key]]$sigma
      mean_result <- mean_for_spec(experiment$mean_id, experiment$covariance_model, date, sigma_ann, forecast, data, size_data, config)
      horizon_fraction <- sch$horizon[s] / config$annualization_factor
      mu_period <- mean_result$mean * horizon_fraction
      rf_period <- forecast$bundles[[as.character(date)]]$cdi_annual * horizon_fraction
      sigma_period <- sigma_ann * horizon_fraction
      solution <- solve_max_sharpe_conic(mu_period, sigma_period, rf_period, pretrade, rates, spec, config)
      used_fallback <- !solution$ok
      if (used_fallback) solution <- frontier_max_sharpe(mu_period, sigma_period, rf_period, pretrade, rates, spec, config)
      weights <- solution$weights
      trade <- weights - pretrade
      expected_cost <- sum(rates * abs(trade))
      predicted_risk <- sqrt(drop(t(weights) %*% sigma_period %*% weights))
      expected_excess <- sum(weights * (mu_period - rf_period)) - expected_cost
      expected_sharpe <- expected_excess / predicted_risk

      gross_check <- list(sharpe = NA_real_)
      if (experiment$mean_id == config$main_mean_id &&
          experiment$constraint == "principal_cap25" &&
          experiment$optimization_cost == "bruto") {
        gross_check <- frontier_max_sharpe(
          mu_period, sigma_period, rf_period, pretrade,
          rep(0, length(rates)), spec, config, 50L
        )
      }
      nloptr_result <- list(ok = NA, status = "nao_executado", weights = rep(NA_real_, length(weights)))
      if (config$nloptr_sensitivity && experiment$mean_id == config$main_mean_id &&
          experiment$constraint == "principal_cap25" && experiment$optimization_cost == "base") {
        nloptr_result <- nloptr_sharpe_sensitivity(weights, mu_period, sigma_period, rf_period, pretrade, rates, spec, config)
      }
      diag_id <- diag_id + 1L
      diagnostics[[diag_id]] <- data.frame(
        strategy_id = experiment$strategy_id, frequency = experiment$frequency,
        rebalance_date = date, covariance_model = experiment$covariance_model,
        mean_id = experiment$mean_id, constraint = experiment$constraint,
        optimization_cost = experiment$optimization_cost,
        solver = if (used_fallback) "quadprog_frontier" else "CVXR_CLARABEL",
        solver_status = solution$status, fallback_used = used_fallback,
        expected_net_sharpe = expected_sharpe,
        gross_quadprog_sharpe = gross_check$sharpe,
        nloptr_status = nloptr_result$status,
        nloptr_max_weight_difference = if (isTRUE(nloptr_result$ok)) max(abs(weights - nloptr_result$weights)) else NA_real_,
        ridge_added = solution$ridge %||% 0
      )
      for (i in seq_len(NROW(config$assets))) {
        row_id <- row_id + 1L
        targets[[row_id]] <- data.frame(
          strategy_id = experiment$strategy_id, frequency = experiment$frequency,
          rebalance_date = date, application_end = sch$application_end[s],
          covariance_model = experiment$covariance_model, mean_id = experiment$mean_id,
          constraint = experiment$constraint, optimization_cost = experiment$optimization_cost,
          asset = config$assets$asset[i], ticker = config$assets$original_ticker[i],
          class = config$assets$class[i], pretrade_weight = pretrade[i],
          target_weight = weights[i], trade = trade[i], absolute_trade = abs(trade[i]),
          expected_period_return = sum(weights * mu_period), expected_period_excess_net = expected_excess,
          predicted_period_volatility = predicted_risk, expected_net_sharpe = expected_sharpe,
          turnover = 0.5 * sum(abs(trade)), expected_cost = expected_cost,
          hhi = sum(weights^2), effective_assets = 1 / sum(weights^2), max_weight = max(weights)
        )
      }
      if (!is.null(mean_result$metadata)) {
        prior_id <- prior_id + 1L
        priors[[prior_id]] <- data.frame(
          strategy_id = experiment$strategy_id, frequency = experiment$frequency,
          rebalance_date = date, covariance_model = experiment$covariance_model,
          mean_id = experiment$mean_id, asset = config$assets$asset,
          equilibrium_weight = mean_result$metadata$prior$weights,
          size_or_liquidity_measure = mean_result$metadata$prior$measure,
          measure_imputed = mean_result$metadata$prior$imputed,
          tau = mean_result$metadata$bl$tau,
          equilibrium_excess_return = mean_result$metadata$bl$prior_excess,
          posterior_expected_return = mean_result$mean
        )
      }
      previous_target <- weights
      previous_date <- date
    }
  }
  list(
    grid = grid, targets = do.call(rbind, targets),
    diagnostics = do.call(rbind, diagnostics), priors = do.call(rbind, priors)
  )
}

simulate_targets <- function(targets, returns, assets, config) {
  strategy_ids <- unique(targets$strategy_id)
  return_rows <- list()
  trade_rows <- list()
  rr <- tr <- 0L
  dates <- as.Date(index(returns))
  rmat <- coredata(returns)
  for (strategy_id in strategy_ids) {
    target_subset <- targets[targets$strategy_id == strategy_id, ]
    metadata <- target_subset[1, c("frequency", "covariance_model", "mean_id", "constraint", "optimization_cost")]
    rebalance_dates <- sort(unique(as.Date(target_subset$rebalance_date)))
    target_by_date <- lapply(rebalance_dates, function(date) {
      z <- target_subset[as.Date(target_subset$rebalance_date) == date, ]
      setNames(z$target_weight, z$asset)[assets$asset]
    })
    names(target_by_date) <- as.character(rebalance_dates)
    rates <- transformed_cost_rates(config, metadata$optimization_cost)
    current <- rep(0, NROW(assets))
    wealth <- 1
    for (i in seq_along(dates)) {
      date_key <- as.character(dates[i])
      cost_fraction <- turnover <- 0
      if (date_key %in% names(target_by_date)) {
        target <- as.numeric(target_by_date[[date_key]])
        trade <- target - current
        turnover <- 0.5 * sum(abs(trade))
        asset_cost <- abs(trade) * rates
        cost_fraction <- sum(asset_cost)
        for (j in seq_len(NROW(assets))) {
          tr <- tr + 1L
          trade_rows[[tr]] <- data.frame(
            strategy_id = strategy_id, date = dates[i], metadata,
            asset = assets$asset[j], class = assets$class[j],
            pretrade_weight = current[j], target_weight = target[j], trade = trade[j],
            absolute_trade = abs(trade[j]), turnover = turnover,
            cost_bps = rates[j] * 10000, cost_fraction = asset_cost[j]
          )
        }
        current <- target
      }
      gross_return <- sum(current * rmat[i, ])
      net_return <- (1 - cost_fraction) * (1 + gross_return) - 1
      wealth <- wealth * (1 + net_return)
      rr <- rr + 1L
      return_rows[[rr]] <- data.frame(
        strategy_id = strategy_id, date = dates[i], metadata,
        gross_return = gross_return, net_return = net_return,
        transaction_cost = cost_fraction, turnover = turnover, wealth = wealth
      )
      denominator <- 1 + gross_return
      if (denominator > 0) current <- current * (1 + rmat[i, ]) / denominator
    }
  }
  list(returns = do.call(rbind, return_rows), trades = do.call(rbind, trade_rows))
}

benchmark_results <- function(schedule, test_returns, cdi_test, inflation, config) {
  all_targets <- list()
  id <- 0L
  for (frequency in unique(schedule$frequency)) {
    dates <- schedule$rebalance_date[schedule$frequency == frequency]
    for (scenario in c("baixo", "base", "alto")) {
      strategy_id <- paste("1N", frequency, scenario, sep = "__")
      for (date in dates) {
        id <- id + 1L
        all_targets[[id]] <- data.frame(
          strategy_id = strategy_id, frequency = frequency, rebalance_date = date,
          covariance_model = "1/N", mean_id = "benchmark", constraint = "benchmark",
          optimization_cost = scenario, asset = config$assets$asset,
          class = config$assets$class, target_weight = rep(1 / NROW(config$assets), NROW(config$assets))
        )
      }
    }
  }
  targets <- do.call(rbind, all_targets)
  sim <- simulate_targets(targets, test_returns, config$assets, config)
  dates <- as.Date(index(test_returns))
  bova <- as.numeric(test_returns[, "Ibovespa"])
  cdi <- as.numeric(cdi_test[dates])
  inflation <- inflation[match(dates, inflation$date), ]
  if (anyNA(inflation$ipca_return) || anyNA(inflation$ipca_plus_6_return)) {
    stop("Benchmarks de inflacao nao alinham aos retornos de teste.")
  }
  bova_cost <- cost_rate_vector(config$assets, config$cost_bps, "base")[config$assets$asset == "Ibovespa"]
  bova_net <- bova
  bova_net[1] <- (1 - bova_cost) * (1 + bova[1]) - 1
  standalone <- rbind(
    data.frame(
      strategy_id = "BOVA11_buy_hold", date = dates, frequency = "BuyHold",
      covariance_model = "BOVA11", mean_id = "benchmark", constraint = "benchmark",
      optimization_cost = "base", gross_return = bova, net_return = bova_net,
      transaction_cost = c(bova_cost, rep(0, length(bova) - 1L)), turnover = c(0.5, rep(0, length(bova) - 1L)),
      wealth = cumprod(1 + bova_net)
    ),
    data.frame(
      strategy_id = "CDI", date = dates, frequency = "BuyHold",
      covariance_model = "CDI", mean_id = "benchmark", constraint = "benchmark",
      optimization_cost = "nenhum", gross_return = cdi, net_return = cdi,
      transaction_cost = 0, turnover = 0, wealth = cumprod(1 + cdi)
    ),
    data.frame(
      strategy_id = "IPCA", date = dates, frequency = "BuyHold",
      covariance_model = "IPCA", mean_id = "benchmark", constraint = "benchmark",
      optimization_cost = "nenhum", gross_return = inflation$ipca_return,
      net_return = inflation$ipca_return, transaction_cost = 0, turnover = 0,
      wealth = inflation$ipca_wealth
    ),
    data.frame(
      strategy_id = "IPCA_mais_6", date = dates, frequency = "BuyHold",
      covariance_model = "IPCA+6%", mean_id = "benchmark", constraint = "benchmark",
      optimization_cost = "nenhum", gross_return = inflation$ipca_plus_6_return,
      net_return = inflation$ipca_plus_6_return, transaction_cost = 0, turnover = 0,
      wealth = inflation$ipca_plus_6_wealth
    )
  )
  list(targets = targets, returns = rbind(sim$returns, standalone), trades = sim$trades)
}

metrics_sharpe <- function(returns, trades, targets, cdi_test, config) {
  inflation_returns <- returns[returns$strategy_id %in% c("IPCA", "IPCA_mais_6"), ]
  annual_inflation <- prod(1 + inflation_returns$net_return[inflation_returns$strategy_id == "IPCA"]) - 1
  annual_inflation_plus <- prod(1 + inflation_returns$net_return[inflation_returns$strategy_id == "IPCA_mais_6"]) - 1
  rows <- lapply(split(returns, returns$strategy_id), function(z) {
    z <- z[order(z$date), ]
    rf <- as.numeric(cdi_test[as.Date(z$date)])
    perf_net <- performance_vector(z$net_return, rf, config$annualization_factor)
    perf_gross <- performance_vector(z$gross_return, rf, config$annualization_factor)
    strategy_id <- z$strategy_id[1]
    tr <- trades[trades$strategy_id == strategy_id, , drop = FALSE]
    tg <- targets[targets$strategy_id == strategy_id, , drop = FALSE]
    target_summary <- if (NROW(tg) && "hhi" %in% names(tg)) unique(tg[c("rebalance_date", "hhi", "effective_assets", "max_weight")]) else NULL
    is_inflation <- strategy_id %in% c("IPCA", "IPCA_mais_6")
    data.frame(
      strategy_id = strategy_id, frequency = z$frequency[1],
      covariance_model = z$covariance_model[1], mean_id = z$mean_id[1],
      constraint = z$constraint[1], optimization_cost = z$optimization_cost[1],
      cumulative_return_gross = perf_gross["cumulative_return"],
      cumulative_return_net = perf_net["cumulative_return"],
      annualized_return_net = perf_net["annualized_return"],
      annualized_volatility = if (is_inflation) NA_real_ else perf_net["annualized_volatility"],
      sharpe_cdi = if (is_inflation) NA_real_ else perf_net["sharpe_cdi"],
      sortino_cdi = if (is_inflation) NA_real_ else perf_net["sortino_cdi"],
      max_drawdown = if (is_inflation) NA_real_ else perf_net["max_drawdown"],
      calmar = if (is_inflation) NA_real_ else perf_net["calmar"],
      var_95 = if (is_inflation) NA_real_ else perf_net["var_95"],
      es_95 = if (is_inflation) NA_real_ else perf_net["es_95"],
      var_99 = if (is_inflation) NA_real_ else perf_net["var_99"],
      es_99 = if (is_inflation) NA_real_ else perf_net["es_99"],
      real_return_over_ipca = (1 + perf_net["cumulative_return"]) / (1 + annual_inflation) - 1,
      excess_return_over_ipca_plus_6 = (1 + perf_net["cumulative_return"]) / (1 + annual_inflation_plus) - 1,
      annual_turnover = sum(z$turnover), total_cost_fraction = sum(z$transaction_cost),
      average_hhi = if (!is.null(target_summary)) mean(target_summary$hhi) else NA_real_,
      minimum_effective_assets = if (!is.null(target_summary)) min(target_summary$effective_assets) else NA_real_,
      maximum_weight = if (!is.null(target_summary)) max(target_summary$max_weight) else NA_real_,
      observations = NROW(z)
    )
  })
  do.call(rbind, rows)
}

frontiers_sharpe <- function(forecast, data, schedule, config) {
  rows <- list()
  id <- 0L
  principal <- config$constraints[config$constraints$constraint == "principal_cap25", ]
  size_data <- read_size_data(config)
  for (i in seq_len(NROW(forecast$forecasts))) {
    meta <- forecast$forecasts[i, ]
    date <- as.Date(meta$rebalance_date)
    key <- paste(meta$frequency, as.character(date), meta$covariance_model, sep = "||")
    sigma <- forecast$bundles[[key]]$sigma
    mu <- mean_for_spec(config$main_mean_id, meta$covariance_model, date, sigma, forecast, data, size_data, config)$mean
    f <- efficient_frontier(mu, sigma, config$assets, principal, config, config$frontier_points)
    f$frequency <- meta$frequency
    f$rebalance_date <- date
    f$covariance_model <- meta$covariance_model
    f$mean_id <- config$main_mean_id
    f$constraint <- "principal_cap25"
    f$sharpe_cdi <- (f$annual_return - meta$cdi_annual) / f$annual_volatility
    id <- id + 1L
    rows[[id]] <- f
  }
  do.call(rbind, rows)
}

bootstrap_primary <- function(returns, cdi_test, config) {
  primary <- returns[
    returns$mean_id == config$main_mean_id & returns$constraint == "principal_cap25" &
      returns$optimization_cost == "base", ]
  benchmark <- returns[returns$strategy_id %in% c("BOVA11_buy_hold", "CDI") |
    (returns$covariance_model == "1/N" & returns$optimization_cost == "base"), ]
  results <- list()
  id <- 0L
  set.seed(config$seed)
  for (frequency in config$frequencies) {
    candidates <- unique(primary$strategy_id[primary$frequency == frequency])
    one_n <- unique(benchmark$strategy_id[benchmark$frequency == frequency & benchmark$covariance_model == "1/N"])
    comparisons <- c(one_n, "BOVA11_buy_hold", "CDI")
    for (strategy in candidates) {
      a <- primary[primary$strategy_id == strategy, c("date", "net_return")]
      for (comparison in comparisons) {
        b <- benchmark[benchmark$strategy_id == comparison, c("date", "net_return")]
        merged <- merge(a, b, by = "date", suffixes = c("_a", "_b"))
        rf <- as.numeric(cdi_test[as.Date(merged$date)])
        observed <- metric_triplet(merged$net_return_a, rf) - metric_triplet(merged$net_return_b, rf)
        indices <- moving_block_indices(NROW(merged), config$bootstrap_block, config$bootstrap_reps)
        boot <- apply(indices, 2L, function(ii) {
          metric_triplet(merged$net_return_a[ii], rf[ii]) - metric_triplet(merged$net_return_b[ii], rf[ii])
        })
        for (metric in rownames(boot)) {
          values <- boot[metric, ]
          values <- values[is.finite(values)]
          interval <- if (length(values)) unname(stats::quantile(values, c(0.025, 0.975))) else c(NA, NA)
          p <- if (length(values)) min(1, 2 * min(mean(values <= 0), mean(values >= 0))) else NA_real_
          id <- id + 1L
          results[[id]] <- data.frame(
            frequency = frequency, strategy_id = strategy, comparison = comparison,
            metric = metric, observed_difference = observed[metric],
            ci_low = interval[1], ci_high = interval[2], p_value = p,
            bootstrap_reps = config$bootstrap_reps, block_length = config$bootstrap_block
          )
        }
      }
    }
  }
  out <- do.call(rbind, results)
  out$p_value_bh <- p.adjust(out$p_value, method = "BH")
  out
}

validate_sharpe_outputs <- function(schedule, forecast, optimization, returns, trades, data, config) {
  targets <- optimization$targets
  groups <- split(targets, interaction(targets$strategy_id, targets$rebalance_date, drop = TRUE))
  constraint_check <- do.call(rbind, lapply(groups, function(z) {
    spec <- config$constraints[config$constraints$constraint == z$constraint[1], ]
    class_sum <- tapply(z$target_weight, z$class, sum)
    class_ok <- !spec$class_limits || all(class_sum[intersect(names(class_sum), names(config$class_limits))] <= config$class_limits[intersect(names(class_sum), names(config$class_limits))] + 1e-6)
    data.frame(
      strategy_id = z$strategy_id[1], rebalance_date = z$rebalance_date[1],
      weight_sum = sum(z$target_weight), min_weight = min(z$target_weight),
      max_weight = max(z$target_weight), class_limits_ok = class_ok,
      status = if (abs(sum(z$target_weight) - 1) <= 1e-6 && min(z$target_weight) >= -1e-7 && max(z$target_weight) <= spec$asset_cap + 1e-6 && class_ok) "OK" else "FALHA"
    )
  }))
  counts <- table(schedule$frequency)
  bitcoin <- data$bitcoin_components
  candles <- data$bitcoin_candle_diagnostics
  inflation <- data$inflation_benchmarks
  bitcoin_targets <- targets[targets$asset == "Bitcoin", ]
  bitcoin_costs <- trades[trades$asset == "Bitcoin", ]
  expected_rates <- unlist(config$cost_bps[
    config$cost_bps$class == "Cripto", c("baixo", "base", "alto")
  ], use.names = FALSE)
  expected_rates <- as.numeric(expected_rates)
  names(expected_rates) <- c("baixo", "base", "alto")
  expected_rates <- c(expected_rates, bruto = 0)
  bitcoin_cost_ok <- !NROW(bitcoin_costs) || all(abs(
    bitcoin_costs$cost_bps - expected_rates[bitcoin_costs$optimization_cost]
  ) < 1e-10)
  ipca_factor <- prod(1 + inflation$ipca_return)
  ipca_plus_factor <- prod(1 + inflation$ipca_plus_6_return)
  general <- data.frame(
    check = c(
      "no_lookahead", "rebalance_counts", "finite_returns", "nonnegative_costs",
      "positive_definite_covariances", "constraints", "cost_reconciliation",
      "bitcoin_coverage", "bitcoin_cutoff", "bitcoin_brl_reconciliation",
      "bitcoin_caps", "bitcoin_cost_rates", "weekend_carry",
      "ipca_months", "ipca_2025", "ipca_plus_6_2025",
      "numerical_warnings_identified"
    ),
    status = c(
      ifelse(all(forecast$forecasts$estimation_end < forecast$forecasts$rebalance_date), "OK", "FALHA"),
      ifelse(
        (isTRUE(config$smoke) && counts["Estatico"] == 1) ||
          (!isTRUE(config$smoke) && all(counts[c("Estatico", "Trimestral", "Mensal")] == c(1, 4, 12))),
        "OK", "FALHA"
      ),
      ifelse(all(is.finite(returns$net_return)), "OK", "FALHA"),
      ifelse(all(returns$transaction_cost >= 0), "OK", "FALHA"),
      ifelse(all(forecast$forecasts$min_eigenvalue > 0), "OK", "FALHA"),
      ifelse(all(constraint_check$status == "OK"), "OK", "FALHA"),
      ifelse(all(abs(returns$net_return - ((1 - returns$transaction_cost) * (1 + returns$gross_return) - 1)) < 1e-10), "OK", "FALHA"),
      ifelse(NROW(bitcoin) == NROW(data$prices) && !anyNA(bitcoin$btc_brl), "OK", "FALHA"),
      ifelse(all(candles$within_cutoff), "OK", "FALHA"),
      ifelse(max(abs(bitcoin$reconciliation_error), na.rm = TRUE) < 1e-10, "OK", "FALHA"),
      ifelse(all(bitcoin_targets$target_weight <= config$constraints$asset_cap[
        match(bitcoin_targets$constraint, config$constraints$constraint)
      ] + 1e-6), "OK", "FALHA"),
      ifelse(bitcoin_cost_ok, "OK", "FALHA"),
      ifelse(any(bitcoin$weekend_or_holiday_carry, na.rm = TRUE), "OK", "FALHA"),
      ifelse(
        (isTRUE(config$smoke) && NROW(data$ipca_monthly) >= 1L) ||
          (!isTRUE(config$smoke) && length(unique(format(index(data$ipca_monthly)[format(index(data$ipca_monthly), "%Y") == "2025"], "%Y-%m"))) == 12L),
        "OK", "FALHA"
      ),
      ifelse(isTRUE(config$smoke) || abs(ipca_factor - 1 - 0.0426438490456895) < 1e-8, "OK", "FALHA"),
      ifelse(isTRUE(config$smoke) || abs(ipca_plus_factor - 1 - 0.105202479988431) < 1e-8, "OK", "FALHA"),
      ifelse(
        !NROW(forecast$warnings) || all(stats::complete.cases(
          forecast$warnings[c("rebalance_date", "model", "asset", "stage", "solver", "message", "call")]
        )), "OK", "FALHA"
      )
    )
  )
  list(general = general, constraints = constraint_check)
}

make_sharpe_plots <- function(returns, metrics, targets, frontiers, config) {
  output <- config$output_dir
  plot_frequency <- if ("Mensal" %in% unique(returns$frequency)) "Mensal" else config$frequencies[1]
  principal_ids <- unique(returns$strategy_id[
    returns$mean_id == config$main_mean_id & returns$constraint == "principal_cap25" &
      returns$optimization_cost == "base" & returns$frequency == plot_frequency
  ])
  curves <- returns[returns$strategy_id %in% c(principal_ids, "BOVA11_buy_hold", "CDI", "IPCA", "IPCA_mais_6"), ]
  curves$label <- curves$covariance_model
  p1 <- ggplot(curves, aes(date, wealth, colour = label)) + geom_line(linewidth = 0.8) +
    labs(x = NULL, y = "Patrimonio liquido (R$ 1 inicial)", colour = "Estrategia") +
    theme_minimal(base_size = 10) + theme(legend.position = "bottom")
  ggsave(file.path(output, "curvas_principais_sharpe.png"), p1, width = 10, height = 6.5, dpi = 220)

  targets$rebalance_date <- as.Date(targets$rebalance_date)
  heat <- targets[
    targets$mean_id == config$main_mean_id & targets$constraint == "principal_cap25" &
      targets$optimization_cost == "base" & targets$frequency == plot_frequency, ]
  heat <- heat[heat$covariance_model != "Markowitz-Ledoit-Wolf", ]
  heat$covariance_model <- factor(
    heat$covariance_model,
    levels = c("Markowitz", "DCC-GARCH", "aDCC-GJR-GARCH", "aDCC-EGARCH")
  )
  p2 <- ggplot(heat, aes(rebalance_date, asset, fill = target_weight)) + geom_tile() +
    facet_wrap(~covariance_model, ncol = 2) +
    scale_x_date(date_labels = "%b", date_breaks = "1 month") +
    scale_fill_gradient(low = "white", high = "#006D8F", labels = function(x) paste0(round(100 * x), "%")) +
    labs(x = NULL, y = NULL, fill = "Peso") + theme_minimal(base_size = 10) +
    theme(panel.grid = element_blank(), legend.position = "bottom")
  ggsave(file.path(output, "heatmap_pesos_sharpe.png"), p2, width = 11, height = 9.5, dpi = 220, limitsize = FALSE)

  frontiers <- frontiers[frontiers$covariance_model != "Markowitz-Ledoit-Wolf", ]
  first_date <- min(as.Date(frontiers$rebalance_date))
  f <- frontiers[as.Date(frontiers$rebalance_date) == first_date & frontiers$frequency == plot_frequency, ]
  p3 <- ggplot(f, aes(annual_volatility, annual_return, colour = covariance_model)) + geom_line(linewidth = 0.9) +
    scale_x_continuous(labels = function(x) paste0(round(100 * x), "%")) +
    scale_y_continuous(labels = function(x) paste0(round(100 * x), "%")) +
    labs(x = "Volatilidade anual prevista", y = "Retorno anual esperado", colour = "Covariancia") +
    theme_minimal(base_size = 10) + theme(legend.position = "bottom")
  ggsave(file.path(output, "fronteiras_sharpe.png"), p3, width = 10, height = 6.5, dpi = 220)

  costs <- metrics[
    metrics$mean_id == config$main_mean_id & metrics$constraint == "principal_cap25" &
      metrics$optimization_cost %in% c("baixo", "base", "alto"), ]
  p4 <- ggplot(costs, aes(covariance_model, total_cost_fraction, fill = optimization_cost)) +
    geom_col(position = "dodge") + facet_wrap(~frequency) + coord_flip() +
    labs(x = NULL, y = "Custo acumulado", fill = "Cenario") + theme_minimal(base_size = 9)
  ggsave(file.path(output, "custos_sharpe.png"), p4, width = 10, height = 7, dpi = 220)
}

make_bitcoin_plots <- function(data, targets, config) {
  output <- config$output_dir
  components <- data$bitcoin_components
  test <- components[components$date >= config$test_start & components$date <= config$test_end, ]
  price_long <- rbind(
    data.frame(date = test$date, series = "BTC-USD", value = test$btc_usd / test$btc_usd[1]),
    data.frame(date = test$date, series = "PTAX", value = test$ptax_brl_usd / test$ptax_brl_usd[1]),
    data.frame(date = test$date, series = "BTC-BRL sintético", value = test$btc_brl / test$btc_brl[1])
  )
  p1 <- ggplot(price_long, aes(date, value, colour = series)) + geom_line(linewidth = 0.9) +
    labs(x = NULL, y = "Indice (primeiro pregao = 1)", colour = "Componente") +
    theme_minimal(base_size = 10) + theme(legend.position = "bottom")
  ggsave(file.path(output, "bitcoin_precos_componentes.png"), p1, width = 10, height = 6.2, dpi = 220)

  decomposition <- test[!is.na(test$log_return_btc_brl), ]
  decomposition_long <- rbind(
    data.frame(date = decomposition$date, series = "Bitcoin em USD", value = cumsum(decomposition$log_return_btc_usd)),
    data.frame(date = decomposition$date, series = "Cambio USD/BRL", value = cumsum(decomposition$log_return_fx)),
    data.frame(date = decomposition$date, series = "Bitcoin em BRL", value = cumsum(decomposition$log_return_btc_brl))
  )
  p2 <- ggplot(decomposition_long, aes(date, value, colour = series)) + geom_line(linewidth = 0.9) +
    labs(x = NULL, y = "Retorno logaritmico acumulado", colour = "Contribuicao") +
    theme_minimal(base_size = 10) + theme(legend.position = "bottom")
  ggsave(file.path(output, "bitcoin_decomposicao_retorno.png"), p2, width = 10, height = 6.2, dpi = 220)

  bitcoin_weights <- targets[
    targets$asset == "Bitcoin" & targets$mean_id == config$main_mean_id &
      targets$constraint == "principal_cap25" & targets$optimization_cost == "base", ]
  bitcoin_weights$rebalance_date <- as.Date(bitcoin_weights$rebalance_date)
  p3 <- ggplot(bitcoin_weights, aes(rebalance_date, target_weight, colour = covariance_model,
                                    group = covariance_model)) +
    geom_line(data = bitcoin_weights[bitcoin_weights$frequency != "Estatico", ], linewidth = 0.8) +
    geom_point(size = 1.5) + facet_wrap(~frequency, scales = "free_x") +
    scale_y_continuous(labels = function(x) paste0(round(100 * x, 1), "%")) +
    labs(x = NULL, y = "Peso-alvo do Bitcoin", colour = "Modelo") +
    theme_minimal(base_size = 9) + theme(legend.position = "bottom")
  ggsave(file.path(output, "bitcoin_pesos.png"), p3, width = 10, height = 6.8, dpi = 220)
}

bitcoin_model_diagnostics <- function(data, marginal_diagnostics, config) {
  z <- as.numeric(data$log_returns[, "Bitcoin"])
  z <- z[is.finite(z)]
  robust_center <- stats::median(z)
  robust_scale <- stats::mad(z, center = robust_center, constant = 1.4826)
  robust_score <- abs(z - robust_center) / robust_scale
  components <- data$bitcoin_components
  test <- components[components$date >= config$test_start & components$date <= config$test_end, ]
  marginal <- marginal_diagnostics[marginal_diagnostics$asset == "Bitcoin", , drop = FALSE]
  distributions <- c(
    `DCC-GARCH` = "normal",
    `aDCC-GJR-GARCH` = "skewed Student-t",
    `aDCC-EGARCH` = "Student-t"
  )
  marginal$marginal_distribution <- unname(distributions[marginal$model])
  marginal$heavy_tailed_distribution <- marginal$model != "DCC-GARCH"
  marginal$observations_full_sample <- length(z)
  marginal$maximum_absolute_log_return <- max(abs(z))
  marginal$robust_outliers_6_mad <- sum(robust_score > 6)
  marginal$bitcoin_usd_log_return_2025 <- sum(test$log_return_btc_usd, na.rm = TRUE)
  marginal$fx_log_return_2025 <- sum(test$log_return_fx, na.rm = TRUE)
  marginal$bitcoin_brl_log_return_2025 <- sum(test$log_return_btc_brl, na.rm = TRUE)
  marginal$maximum_candle_lag_minutes <- max(data$bitcoin_candle_diagnostics$cutoff_lag_minutes, na.rm = TRUE)
  marginal
}

run_sharpe_walk_forward <- function(config = default_sharpe_walk_forward_config()) {
  dir.create(config$output_dir, recursive = TRUE, showWarnings = FALSE)
  if (config$smoke) {
    config$assets <- config$assets[c(1, 2, 6, 16, 19, 22, 28, which(config$assets$asset == "Bitcoin")), ]
    config$test_end <- as.Date("2025-01-31")
    config$frequencies <- "Estatico"
    config$bootstrap_reps <- 100L
    config$solver_sensitivity <- FALSE
    config$nloptr_sensitivity <- FALSE
    config$make_frontiers <- TRUE
  }
  data_cache <- file.path(config$output_dir, ".cache", paste0(config$cache_version, "_data.rds"))
  dir.create(dirname(data_cache), recursive = TRUE, showWarnings = FALSE)
  data <- if (config$use_cache && file.exists(data_cache)) readRDS(data_cache) else {
    value <- download_data(config)
    if (config$use_cache) saveRDS(value, data_cache, compress = "gzip")
    value
  }
  test_returns <- data$simple_returns[index(data$simple_returns) >= config$test_start & index(data$simple_returns) <= config$test_end]
  schedule <- rebalance_schedule(as.Date(index(test_returns)))
  schedule <- schedule[schedule$frequency %in% config$frequencies, ]
  write_csv(config$assets, file.path(config$output_dir, "universo_ativos.csv"))
  write_csv(data$availability, file.path(config$output_dir, "disponibilidade_ativos.csv"))
  write_csv(data$dropped_panel_dates, file.path(config$output_dir, "datas_excluidas_painel.csv"))
  write_csv(schedule, file.path(config$output_dir, "calendario_rebalanceamentos.csv"))
  write_xts_csv(data$prices, file.path(config$output_dir, "precos_ajustados_alinhados.csv"))
  write_xts_csv(data$log_returns, file.path(config$output_dir, "retornos_log_alinhados.csv"))
  write_xts_csv(data$cdi_test, file.path(config$output_dir, "cdi_teste.csv"))
  write_csv(data$bitcoin_components, file.path(config$output_dir, "bitcoin_preco_componentes.csv"))
  write_csv(data$bitcoin_candle_diagnostics, file.path(config$output_dir, "diagnostico_candles_bitcoin.csv"))
  write_xts_csv(data$ipca_monthly, file.path(config$output_dir, "ipca_mensal.csv"))
  write_csv(data$inflation_benchmarks, file.path(config$output_dir, "benchmarks_inflacao_diarios.csv"))

  cluster <- NULL
  if (config$cores > 1L) {
    cluster <- parallel::makeCluster(config$cores)
    on.exit(parallel::stopCluster(cluster), add = TRUE)
  }
  forecast <- fit_forecast_bundle(data, schedule, config, cluster)
  write_csv(forecast$covariances, file.path(config$output_dir, "covariancias_previstas.csv"))
  write_csv(forecast$forecasts, file.path(config$output_dir, "diagnostico_forecasts.csv"))
  write_csv(forecast$fits, file.path(config$output_dir, "diagnostico_ajustes_dcc.csv"))
  write_csv(forecast$warnings, file.path(config$output_dir, "avisos_numericos.csv"))
  write_csv(forecast$marginals, file.path(config$output_dir, "diagnosticos_marginais.csv"))
  write_csv(bitcoin_model_diagnostics(data, forecast$marginals, config),
            file.path(config$output_dir, "diagnostico_modelos_bitcoin.csv"))
  write_csv(forecast$multivariate, file.path(config$output_dir, "diagnosticos_multivariados.csv"))
  write_csv(forecast$means, file.path(config$output_dir, "diagnostico_retornos_esperados.csv"))
  saveRDS(forecast$bundles, file.path(config$output_dir, "forecast_bundle.rds"), compress = "gzip")

  optimization_paths <- file.path(config$output_dir, c(
    "desenho_experimental.csv", "pesos_alvo.csv",
    "diagnosticos_otimizacao.csv", "priors_black_litterman.csv"
  ))
  optimization <- if (isTRUE(config$resume_optimization) && all(file.exists(optimization_paths))) {
    message("Checkpoint de otimizacao Sharpe completo encontrado.")
    list(
      grid = utils::read.csv(optimization_paths[1], check.names = FALSE),
      targets = utils::read.csv(optimization_paths[2], check.names = FALSE),
      diagnostics = utils::read.csv(optimization_paths[3], check.names = FALSE),
      priors = utils::read.csv(optimization_paths[4], check.names = FALSE)
    )
  } else {
    value <- optimize_strategies(forecast, data, schedule, config)
    write_csv(value$grid, optimization_paths[1])
    write_csv(value$targets, optimization_paths[2])
    write_csv(value$diagnostics, optimization_paths[3])
    write_csv(value$priors, optimization_paths[4])
    value
  }

  simulation <- simulate_targets(optimization$targets, test_returns, config$assets, config)
  benchmarks <- benchmark_results(schedule, test_returns, data$cdi_test,
                                  data$inflation_benchmarks, config)
  all_returns <- rbind(simulation$returns, benchmarks$returns)
  all_trades <- rbind(simulation$trades, benchmarks$trades)
  all_targets <- optimization$targets
  write_csv(all_returns, file.path(config$output_dir, "retornos_diarios_carteiras.csv"))
  write_csv(all_trades, file.path(config$output_dir, "operacoes_turnover_custos.csv"))
  metrics <- metrics_sharpe(all_returns, all_trades, all_targets, data$cdi_test, config)
  write_csv(metrics, file.path(config$output_dir, "metricas_carteiras.csv"))
  frontiers <- frontiers_sharpe(forecast, data, schedule, config)
  write_csv(frontiers, file.path(config$output_dir, "fronteiras_eficientes.csv"))
  significance <- bootstrap_primary(all_returns, data$cdi_test, config)
  write_csv(significance, file.path(config$output_dir, "testes_significancia_bootstrap.csv"))
  validation <- validate_sharpe_outputs(schedule, forecast, optimization, all_returns,
                                        all_trades, data, config)
  write_csv(validation$general, file.path(config$output_dir, "validacao_geral.csv"))
  write_csv(validation$constraints, file.path(config$output_dir, "validacao_restricoes.csv"))
  make_sharpe_plots(all_returns, metrics, optimization$targets, frontiers, config)
  make_bitcoin_plots(data, optimization$targets, config)
  if (any(validation$general$status == "FALHA") || any(validation$constraints$status == "FALHA")) {
    stop("Validacao Sharpe falhou; consulte os arquivos de validacao.")
  }
  invisible(list(config = config, data = data, schedule = schedule, forecast = forecast,
    optimization = optimization, returns = all_returns, trades = all_trades,
    metrics = metrics, frontiers = frontiers, significance = significance,
    validation = validation))
}

parse_sharpe_cli_config <- function() {
  config <- default_sharpe_walk_forward_config()
  args <- commandArgs(trailingOnly = TRUE)
  if ("--smoke" %in% args) {
    config$smoke <- TRUE
    config$output_dir <- paste0(config$output_dir, "-smoke")
  }
  if ("--no-cache" %in% args) config$use_cache <- FALSE
  if ("--no-solver-sensitivity" %in% args) {
    config$solver_sensitivity <- FALSE
    config$nloptr_sensitivity <- FALSE
  }
  out <- grep("^--output=", args, value = TRUE)
  if (length(out)) config$output_dir <- sub("^--output=", "", out[1])
  config
}

if (sys.nframe() == 0L) run_sharpe_walk_forward(parse_sharpe_cli_config())
