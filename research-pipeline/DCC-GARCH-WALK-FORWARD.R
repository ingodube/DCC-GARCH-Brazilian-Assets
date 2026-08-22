# ==============================================================================
# DCC-GARCH-WALK-FORWARD.R
# Backtest walk-forward de carteiras brasileiras em 2025.
#
# O arquivo preserva DCC-GARCH.R e grava artefatos exclusivamente em
# resultados_DCC-GARCH-walk-forward/. A funcao publica e run_walk_forward().
# ==============================================================================

options(stringsAsFactors = FALSE, warn = 1)

required_packages <- c(
  "quantmod", "xts", "zoo", "rugarch", "rmgarch", "quadprog", "ggplot2",
  "jsonlite"
)
missing_packages <- required_packages[
  !vapply(required_packages, requireNamespace, logical(1), quietly = TRUE)
]
if (length(missing_packages) > 0L) {
  stop("Pacotes ausentes: ", paste(missing_packages, collapse = ", "), call. = FALSE)
}

suppressPackageStartupMessages({
  library(quantmod)
  library(xts)
  library(zoo)
  library(rugarch)
  library(rmgarch)
  library(quadprog)
  library(ggplot2)
})

`%||%` <- function(x, y) if (is.null(x)) y else x

script_arg <- grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)
script_dir <- if (length(script_arg) == 1L) {
  dirname(normalizePath(sub("^--file=", "", script_arg), winslash = "/"))
} else {
  normalizePath(getwd(), winslash = "/")
}

asset_universe <- function() {
  data.frame(
    asset = c(
      "Dolar", "Vale", "Itau", "BTG Logistica", "Kinea", "CEMIG", "Bresco",
      "Renner", "Magalu", "ETF IPCA", "ETF Prefixado", "JBS", "Ambev", "BRF",
      "Localiza", "Ibovespa", "Banco do Brasil", "Bradesco", "Petrobras",
      "Eletrobras", "Banco ABC", "WEG", "Suzano", "Gerdau", "Raia Drogasil",
      "Telefonica Brasil", "Equatorial", "CSHG Logistica", "Kinea Renda",
      "CSHG Renda Urbana", "Maxi Renda"
    ),
    original_ticker = c(
      "BRL=X", "VALE3.SA", "ITUB3.SA", "BTLG11.SA", "KNCR11.SA", "CMIG4.SA",
      "BRCO11.SA", "LREN3.SA", "MGLU3.SA", "IMAB11.SA", "IRFM11.SA",
      "JBSS3.SA", "ABEV3.SA", "BRFS3.SA", "RENT3.SA", "BOVA11.SA",
      "BBAS3.SA", "BBDC3.SA", "PETR3.SA", "ELET3.SA", "ABCB4.SA",
      "WEGE3.SA", "SUZB3.SA", "GGBR4.SA", "RADL3.SA", "VIVT3.SA",
      "EQTL3.SA", "HGLG11.SA", "KNRI11.SA", "HGRU11.SA", "MXRF11.SA"
    ),
    yahoo_ticker = c(
      "BRL=X", "VALE3.SA", "ITUB3.SA", "BTLG11.SA", "KNCR11.SA", "CMIG4.SA",
      "BRCO11.SA", "LREN3.SA", "MGLU3.SA", "IMAB11.SA", "IRFM11.SA",
      "JBSS32.SA", "ABEV3.SA", "MBRF3.SA", "RENT3.SA", "BOVA11.SA",
      "BBAS3.SA", "BBDC3.SA", "PETR3.SA", "AXIA3.SA", "ABCB4.SA",
      "WEGE3.SA", "SUZB3.SA", "GGBR4.SA", "RADL3.SA", "VIVT3.SA",
      "EQTL3.SA", "HGLG11.SA", "KNRI11.SA", "HGRU11.SA", "MXRF11.SA"
    ),
    class = c(
      "Cambio", "Acao", "Acao", "FII", "FII", "Acao", "FII", "Acao",
      "Acao", "ETF renda fixa", "ETF renda fixa", "Acao", "Acao", "Acao",
      "Acao", "ETF bolsa", "Acao", "Acao", "Acao", "Acao", "Acao",
      "Acao", "Acao", "Acao", "Acao", "Acao", "Acao", "FII", "FII",
      "FII", "FII"
    ),
    source = c("BCB SGS 1", rep("Yahoo Finance", 30L)),
    stringsAsFactors = FALSE
  )
}

default_walk_forward_config <- function() {
  list(
    estimation_start = as.Date("2020-01-02"),
    test_start = as.Date("2025-01-02"),
    test_end = as.Date("2025-12-31"),
    annualization_factor = 252,
    risk_aversion = 3,
    shrinkage_intensity = 0.50,
    assets = asset_universe(),
    output_dir = file.path(script_dir, "resultados_DCC-GARCH-walk-forward"),
    frequencies = c("Estatico", "Trimestral", "Mensal"),
    class_limits = c(
      Acao = 0.60, FII = 0.25, `ETF renda fixa` = 0.25,
      Cambio = 0.20, `ETF bolsa` = 0.30
    ),
    constraints = data.frame(
      constraint = c(
        "long_only", "cap25", "cap25_classes", "principal_cap25_reg",
        "principal_cap20_reg", "principal_cap30_reg"
      ),
      asset_cap = c(1.00, 0.25, 0.25, 0.25, 0.20, 0.30),
      class_limits = c(FALSE, FALSE, TRUE, TRUE, TRUE, TRUE),
      regularized_mu = c(FALSE, FALSE, FALSE, TRUE, TRUE, TRUE),
      stringsAsFactors = FALSE
    ),
    cost_bps = data.frame(
      class = c("Acao", "ETF bolsa", "ETF renda fixa", "FII", "Cambio"),
      baixo = c(5, 5, 5, 10, 2),
      base = c(10, 10, 10, 25, 5),
      alto = c(20, 20, 20, 50, 10),
      stringsAsFactors = FALSE
    ),
    bootstrap_reps = 5000L,
    bootstrap_block = 5L,
    seed = 1234L,
    cores = max(1L, min(4L, parallel::detectCores(logical = FALSE) - 1L)),
    solver_sensitivity = TRUE,
    use_cache = TRUE,
    cache_version = "v4",
    run_legacy_validation = TRUE,
    make_frontiers = TRUE,
    smoke = FALSE
  )
}

model_definitions <- list(
  `DCC-GARCH` = list(
    variance_model = "sGARCH", marginal_distribution = "norm",
    dcc_model = "DCC", multivariate_distribution = "mvnorm"
  ),
  `aDCC-GJR-GARCH` = list(
    variance_model = "gjrGARCH", marginal_distribution = "sstd",
    dcc_model = "aDCC", multivariate_distribution = "mvt"
  ),
  `aDCC-EGARCH` = list(
    variance_model = "eGARCH", marginal_distribution = "std",
    dcc_model = "aDCC", multivariate_distribution = "mvt"
  )
)

empty_warning_log <- function() {
  data.frame(
    rebalance_date = as.Date(character()), model = character(), asset = character(),
    stage = character(), solver = character(), message = character(),
    call = character(), stringsAsFactors = FALSE
  )
}

append_rows <- function(x, y) {
  if (is.null(y) || NROW(y) == 0L) return(x)
  if (is.null(x) || NROW(x) == 0L) return(y)
  rbind(x, y)
}

write_csv <- function(x, path) {
  utils::write.csv(x, path, row.names = FALSE, fileEncoding = "UTF-8", na = "")
}

write_xts_csv <- function(x, path) {
  out <- data.frame(date = as.Date(index(x)), coredata(x), check.names = FALSE)
  write_csv(out, path)
}

fetch_sgs <- function(code, start_date, end_date, name, attempts = 4L) {
  url <- paste0(
    "https://api.bcb.gov.br/dados/serie/bcdata.sgs.", code,
    "/dados?formato=json&dataInicial=", format(start_date, "%d/%m/%Y"),
    "&dataFinal=", format(end_date, "%d/%m/%Y")
  )
  raw <- NULL
  last_error <- NULL
  for (attempt in seq_len(attempts)) {
    raw <- tryCatch(
      jsonlite::fromJSON(url),
      error = function(e) { last_error <<- e; NULL }
    )
    if (!is.null(raw)) break
    Sys.sleep(min(attempt, 3L))
  }
  if (is.null(raw)) {
    stop("Falha no BCB SGS ", code, ": ", conditionMessage(last_error), call. = FALSE)
  }
  if (!all(c("data", "valor") %in% names(raw)) || NROW(raw) == 0L) {
    stop("BCB SGS ", code, " retornou dados vazios ou invalidos.", call. = FALSE)
  }
  values <- as.numeric(gsub(",", ".", raw$valor, fixed = TRUE))
  dates <- as.Date(raw$data, "%d/%m/%Y")
  if (anyNA(values) || anyNA(dates)) stop("Valores invalidos no BCB SGS ", code)
  ans <- xts::xts(values, order.by = dates)
  colnames(ans) <- name
  ans[!duplicated(index(ans))]
}

fetch_yahoo_asset <- function(ticker, asset, start_date, end_date, attempts = 3L) {
  last_error <- NULL
  for (attempt in seq_len(attempts)) {
    x <- tryCatch(
      quantmod::getSymbols(
        ticker, src = "yahoo", from = start_date, to = end_date + 1L,
        auto.assign = FALSE, warnings = FALSE
      ),
      error = function(e) { last_error <<- e; NULL }
    )
    if (!is.null(x) && NROW(x) > 0L) break
  }
  if (is.null(x) || NROW(x) == 0L) {
    stop("Falha no Yahoo para ", asset, " (", ticker, "): ",
         conditionMessage(last_error), call. = FALSE)
  }
  adjusted <- quantmod::Ad(x)
  close <- quantmod::Cl(x)
  volume <- quantmod::Vo(x)
  original_missing_adjusted <- sum(is.na(adjusted))
  ratio_xts <- adjusted / close
  ratio_filled <- zoo::na.locf(ratio_xts, na.rm = FALSE)
  ratio_filled <- zoo::na.locf(ratio_filled, fromLast = TRUE, na.rm = FALSE)
  fill_idx <- is.na(adjusted) & is.finite(close) & is.finite(ratio_filled)
  adjusted[fill_idx] <- close[fill_idx] * ratio_filled[fill_idx]
  colnames(adjusted) <- asset
  ratio <- as.numeric(adjusted / close)
  ratio_changes <- sum(abs(diff(log(ratio))) > 1e-8, na.rm = TRUE)
  traded_value <- as.numeric(close * volume)
  year_2024 <- format(as.Date(index(x)), "%Y") == "2024"
  list(
    price = adjusted[index(adjusted) >= start_date & index(adjusted) <= end_date],
    raw = x,
    diagnostics = list(
      median_daily_value_2024 = stats::median(traded_value[year_2024], na.rm = TRUE),
      zero_volume_days = sum(as.numeric(volume) == 0, na.rm = TRUE),
      adjustment_ratio_changes = ratio_changes,
      original_missing_adjusted = original_missing_adjusted,
      filled_adjusted_prices = sum(fill_idx)
    )
  )
}

download_data <- function(config) {
  assets <- config$assets
  prices <- vector("list", NROW(assets))
  availability <- vector("list", NROW(assets))
  raw_yahoo <- vector("list", NROW(assets))

  for (i in seq_len(NROW(assets))) {
    message(sprintf("Dados %02d/%02d: %s", i, NROW(assets), assets$asset[i]))
    if (assets$class[i] == "Cambio") {
      p <- fetch_sgs(1, config$estimation_start, config$test_end, assets$asset[i])
      diag <- list(
        median_daily_value_2024 = NA_real_, zero_volume_days = NA_integer_,
        adjustment_ratio_changes = NA_integer_, original_missing_adjusted = 0L,
        filled_adjusted_prices = 0L
      )
    } else {
      y <- fetch_yahoo_asset(
        assets$yahoo_ticker[i], assets$asset[i], config$estimation_start,
        config$test_end
      )
      p <- y$price
      diag <- y$diagnostics
      raw_yahoo[[i]] <- y$raw
    }
    prices[[i]] <- p
    availability[[i]] <- data.frame(
      asset = assets$asset[i], class = assets$class[i],
      original_ticker = assets$original_ticker[i],
      effective_ticker = assets$yahoo_ticker[i], source = assets$source[i],
      ticker_substituted = assets$original_ticker[i] != assets$yahoo_ticker[i],
      first_date = as.Date(min(index(p))), last_date = as.Date(max(index(p))),
      observations = NROW(p), missing_adjusted_prices = sum(is.na(p)),
      median_daily_value_2024 = diag$median_daily_value_2024,
      zero_volume_days = diag$zero_volume_days,
      adjustment_ratio_changes = diag$adjustment_ratio_changes,
      original_missing_adjusted = diag$original_missing_adjusted,
      filled_adjusted_prices = diag$filled_adjusted_prices,
      stringsAsFactors = FALSE
    )
  }

  aligned_prices_raw <- do.call(merge, c(prices, all = FALSE))
  colnames(aligned_prices_raw) <- assets$asset
  incomplete <- !stats::complete.cases(aligned_prices_raw)
  dropped_panel_dates <- data.frame(
    date = as.Date(index(aligned_prices_raw)[incomplete]),
    missing_assets = vapply(which(incomplete), function(i) {
      paste(colnames(aligned_prices_raw)[is.na(aligned_prices_raw[i, ])], collapse = ";")
    }, character(1L)), stringsAsFactors = FALSE
  )
  aligned_prices <- aligned_prices_raw[!incomplete]
  if (NROW(aligned_prices) < 1000L || anyNA(aligned_prices) ||
      any(!is.finite(coredata(aligned_prices))) || any(aligned_prices <= 0)) {
    invalid <- which(
      !is.finite(coredata(aligned_prices)) | coredata(aligned_prices) <= 0,
      arr.ind = TRUE
    )
    details <- if (NROW(invalid)) {
      paste0(
        colnames(aligned_prices)[invalid[1, 2]], " em ",
        as.Date(index(aligned_prices)[invalid[1, 1]]), "=",
        coredata(aligned_prices)[invalid[1, 1], invalid[1, 2]]
      )
    } else "nenhum valor pontual invalido"
    stop(
      "Painel de precos alinhado invalido: linhas=", NROW(aligned_prices),
      ", ausentes=", sum(is.na(aligned_prices)), ", detalhe=", details,
      call. = FALSE
    )
  }
  log_returns <- diff(log(aligned_prices))
  simple_returns <- aligned_prices / lag(aligned_prices) - 1
  log_returns <- na.omit(log_returns)
  simple_returns <- na.omit(simple_returns)
  cdi <- fetch_sgs(12, config$estimation_start, config$test_end, "CDI") / 100

  test_dates <- as.Date(index(simple_returns))
  test_dates <- test_dates[test_dates >= config$test_start & test_dates <= config$test_end]
  cdi_aligned <- merge(xts::xts(rep(NA_real_, length(test_dates)), test_dates), cdi, all.x = TRUE)[, 2]
    cdi_aligned <- zoo::na.locf(cdi_aligned, na.rm = FALSE)
  cdi_aligned <- zoo::na.locf(cdi_aligned, fromLast = TRUE, na.rm = FALSE)
  colnames(cdi_aligned) <- "CDI"
  if (anyNA(cdi_aligned)) stop("CDI nao pode ser alinhado aos pregoes de teste.")

  list(
    prices = aligned_prices, log_returns = log_returns,
    simple_returns = simple_returns, cdi = cdi, cdi_test = cdi_aligned,
    availability = do.call(rbind, availability), raw_yahoo = raw_yahoo,
    dropped_panel_dates = dropped_panel_dates
  )
}

make_positive_definite <- function(sigma, ridge = 1e-10) {
  sigma <- (sigma + t(sigma)) / 2
  eig <- eigen(sigma, symmetric = TRUE, only.values = TRUE)$values
  added <- 0
  if (min(eig) <= ridge) {
    added <- abs(min(eig)) + ridge
    sigma <- sigma + diag(added, nrow(sigma))
  }
  list(matrix = sigma, ridge = added, min_eigenvalue = min(eig))
}

constraint_system <- function(assets, asset_cap, use_class_limits, class_limits) {
  n <- NROW(assets)
  cap <- rep(asset_cap, n)
  A <- cbind(rep(1, n), diag(n), -diag(n))
  b <- c(1, rep(0, n), -cap)
  if (use_class_limits) {
    for (class_name in names(class_limits)) {
      indicator <- as.numeric(assets$class == class_name)
      if (sum(indicator) > 0L) {
        A <- cbind(A, -indicator)
        b <- c(b, -unname(class_limits[class_name]))
      }
    }
  }
  list(A = A, b = b, meq = 1L, cap = cap)
}

solve_utility <- function(mu, sigma, assets, spec, config) {
  pd <- make_positive_definite(sigma)
  cs <- constraint_system(
    assets, spec$asset_cap, spec$class_limits, config$class_limits
  )
  fit <- quadprog::solve.QP(
    Dmat = config$risk_aversion * pd$matrix,
    dvec = mu, Amat = cs$A, bvec = cs$b, meq = cs$meq
  )
  w <- pmax(fit$solution, 0)
  w / sum(w)
}

solve_min_variance <- function(sigma, assets, spec, config, mu = NULL, target = NULL) {
  pd <- make_positive_definite(sigma)
  cs <- constraint_system(
    assets, spec$asset_cap, spec$class_limits, config$class_limits
  )
  if (!is.null(target)) {
    cs$A <- cbind(cs$A[, 1, drop = FALSE], mu, cs$A[, -1, drop = FALSE])
    cs$b <- c(1, target, cs$b[-1])
    cs$meq <- 2L
  }
  fit <- quadprog::solve.QP(
    Dmat = 2 * pd$matrix, dvec = rep(0, length(mu %||% assets$asset)),
    Amat = cs$A, bvec = cs$b, meq = cs$meq
  )
  w <- pmax(fit$solution, 0)
  w / sum(w)
}

max_feasible_return <- function(mu, assets, spec, config) {
  remaining_total <- 1
  remaining_class <- config$class_limits
  w <- numeric(length(mu))
  for (i in order(mu, decreasing = TRUE)) {
    class_room <- if (spec$class_limits) remaining_class[assets$class[i]] else 1
    allocation <- min(spec$asset_cap, remaining_total, class_room)
    if (allocation > 0) {
      w[i] <- allocation
      remaining_total <- remaining_total - allocation
      if (spec$class_limits) {
        remaining_class[assets$class[i]] <- remaining_class[assets$class[i]] - allocation
      }
    }
    if (remaining_total <= 1e-10) break
  }
  if (remaining_total > 1e-8) stop("Restricoes inviaveis: capacidade menor que 100%.")
  sum(w * mu)
}

efficient_frontier <- function(mu, sigma, assets, spec, config, points = 50L) {
  gmv <- solve_min_variance(sigma, assets, spec, config)
  low <- sum(gmv * mu)
  high <- max_feasible_return(mu, assets, spec, config)
  targets <- seq(low, low + (high - low) * (1 - 1e-7), length.out = points)
  rows <- lapply(seq_along(targets), function(i) {
    tryCatch({
      w <- solve_min_variance(sigma, assets, spec, config, mu, targets[i])
      data.frame(
        point = i, target_return = targets[i], annual_return = sum(w * mu),
        annual_volatility = sqrt(drop(t(w) %*% sigma %*% w)),
        stringsAsFactors = FALSE
      )
    }, error = function(e) NULL)
  })
  do.call(rbind, rows)
}

rebalance_schedule <- function(test_dates) {
  test_dates <- sort(unique(as.Date(test_dates)))
  month_key <- format(test_dates, "%Y-%m")
  monthly <- test_dates[!duplicated(month_key)]
  quarterly <- monthly[as.integer(format(monthly, "%m")) %in% c(1, 4, 7, 10)]
  build <- function(dates, frequency) {
    end_dates <- c(dates[-1] - 1L, max(test_dates))
    data.frame(
      frequency = frequency, rebalance_date = dates,
      application_end = end_dates,
      horizon = vapply(seq_along(dates), function(i) {
        sum(test_dates >= dates[i] & test_dates <= end_dates[i])
      }, integer(1L)), stringsAsFactors = FALSE
    )
  }
  rbind(
    build(min(test_dates), "Estatico"),
    build(quarterly, "Trimestral"),
    build(monthly, "Mensal")
  )
}

warning_row <- function(date, model, asset, stage, solver, w) {
  data.frame(
    rebalance_date = as.Date(date), model = model, asset = asset, stage = stage,
    solver = solver, message = conditionMessage(w),
    call = paste(deparse(conditionCall(w)), collapse = " "),
    stringsAsFactors = FALSE
  )
}

fit_one_marginal <- function(spec, data, solver, date, model, asset) {
  warnings <- empty_warning_log()
  fit <- tryCatch(
    withCallingHandlers(
      rugarch::ugarchfit(
        spec = spec, data = data, solver = solver,
        fit.control = list(stationarity = 1L, scale = 0L)
      ),
      warning = function(w) {
        warnings <<- append_rows(
          warnings, warning_row(date, model, asset, "marginal", solver, w)
        )
        invokeRestart("muffleWarning")
      }
    ),
    error = function(e) e
  )
  list(fit = fit, warnings = warnings)
}

fit_marginals <- function(
    multi_spec, returns_pct, solver, date, model, cluster = NULL,
    fallback_solver = NULL) {
  n <- NCOL(returns_pct)
  worker <- function(i) {
    fit_one_marginal(
      multi_spec@spec[[i]], returns_pct[, i, drop = FALSE], solver,
      date, model, colnames(returns_pct)[i]
    )
  }
  results <- if (!is.null(cluster)) {
    parallel::clusterEvalQ(cluster, suppressPackageStartupMessages(library(rugarch)))
    parallel::clusterExport(
      cluster,
      c("fit_one_marginal", "warning_row", "empty_warning_log", "append_rows"),
      envir = environment()
    )
    parallel::parLapply(cluster, seq_len(n), worker)
  } else {
    lapply(seq_len(n), worker)
  }
  convergence_from <- function(fits) vapply(seq_len(n), function(i) {
    if (inherits(fits[[i]], "error")) return(NA_integer_)
    as.integer(fits[[i]]@fit$convergence %||% NA_integer_)
  }, integer(1L))
  fits <- lapply(results, `[[`, "fit")
  convergence <- convergence_from(fits)
  asset_solvers <- rep(solver, n)
  bad <- is.na(convergence) | convergence != 0L
  if (any(bad) && !is.null(fallback_solver)) {
    fallback_results <- lapply(which(bad), function(i) {
      fit_one_marginal(
        multi_spec@spec[[i]], returns_pct[, i, drop = FALSE], fallback_solver,
        date, model, colnames(returns_pct)[i]
      )
    })
    for (j in seq_along(fallback_results)) {
      i <- which(bad)[j]
      results[[i]]$warnings <- append_rows(results[[i]]$warnings, fallback_results[[j]]$warnings)
      results[[i]]$fit <- fallback_results[[j]]$fit
      fits[[i]] <- fallback_results[[j]]$fit
      asset_solvers[i] <- fallback_solver
    }
    convergence <- convergence_from(fits)
  }
  errors <- vapply(fits, inherits, logical(1), "error")
  convergence <- vapply(seq_len(n), function(i) {
    if (errors[i]) return(NA_integer_)
    as.integer(fits[[i]]@fit$convergence %||% NA_integer_)
  }, integer(1L))
  names(convergence) <- colnames(returns_pct)
  persistence_values <- vapply(seq_len(n), function(i) {
    if (errors[i]) return(NA_real_)
    as.numeric(tryCatch(
      suppressWarnings(rugarch::persistence(fits[[i]])),
      error = function(e) NA_real_
    ))
  }, numeric(1L))
  names(persistence_values) <- colnames(returns_pct)
  warnings <- do.call(rbind, lapply(results, `[[`, "warnings"))
  valid <- !any(errors) && all(convergence == 0L) &&
    all(is.finite(persistence_values)) && all(persistence_values < 1)
  multifit <- if (valid) {
    methods::new(
      "uGARCHmultifit", fit = fits,
      desc = list(type = multi_spec@type, asset.names = colnames(returns_pct))
    )
  } else NULL
  list(
    fit = multifit, fits = fits, convergence = convergence,
    errors = errors, warnings = warnings, valid = valid,
    asset_solvers = setNames(asset_solvers, colnames(returns_pct)),
    persistence = persistence_values
  )
}

fit_dcc_stage <- function(dcc_spec, returns_pct, marginal_fit, solver, date, model) {
  warnings <- empty_warning_log()
  fit <- tryCatch(
    withCallingHandlers(
      rmgarch::dccfit(
        spec = dcc_spec, data = returns_pct, solver = solver,
        fit = marginal_fit,
        fit.control = list(eval.se = FALSE, stationarity = TRUE, scale = FALSE)
      ),
      warning = function(w) {
        warnings <<- append_rows(
          warnings,
          warning_row(date, model, "MULTIVARIATE", "dcc", solver, w)
        )
        invokeRestart("muffleWarning")
      }
    ),
    error = function(e) e
  )
  convergence <- if (inherits(fit, "error")) NA_integer_ else {
    as.integer(fit@mfit$convergence %||% NA_integer_)
  }
  list(
    fit = fit, warnings = warnings, convergence = convergence,
    valid = !inherits(fit, "error") && !is.na(convergence) && convergence == 0L
  )
}

extract_forecast_covariances <- function(fit, horizon, marginal_fit = NULL) {
  # rmgarch bloqueia n.ahead > 1 para aDCC. A extensao abaixo replica a
  # expectativa multi-step usada internamente pelo pacote: R(1) vem do ajuste
  # DCC/aDCC e os passos seguintes revertem para Rbar a taxa (a+b), enquanto
  # as volatilidades marginais sao previstas pelos respectivos GARCH.
  fc1 <- rmgarch::dccforecast(fit, n.ahead = 1L, n.roll = 0L)
  r_list <- rmgarch::rcor(fc1)
  if (!is.list(r_list) || length(r_list) < 1L) stop("Forecast de correlacao DCC invalido.")
  r1 <- r_list[[1L]][, , 1L, drop = TRUE]
  if (is.null(marginal_fit)) {
    cov_list <- rmgarch::rcov(fc1)
    arr <- cov_list[[1L]] / (100^2)
    if (horizon != 1L) stop("marginal_fit e obrigatorio para forecast multi-step.")
    return(arr)
  }
  z <- standardized_residuals(marginal_fit)
  rbar_pd <- make_positive_definite(stats::cor(z), ridge = 1e-8)$matrix
  scale_diag <- 1 / sqrt(diag(rbar_pd))
  rbar <- diag(scale_diag) %*% rbar_pd %*% diag(scale_diag)
  dcc_coef <- coef(fit, type = "dcc")
  persistence_ab <- sum(dcc_coef[grepl("dcca|dccb", names(dcc_coef))])
  persistence_ab <- min(max(persistence_ab, 0), 0.999999)
  sigmas <- sapply(marginal_fit@fit, function(x) {
    as.numeric(sigma(rugarch::ugarchforecast(x, n.ahead = horizon))) / 100
  })
  if (horizon == 1L) sigmas <- matrix(sigmas, nrow = 1L)
  arr <- array(NA_real_, dim = c(NCOL(sigmas), NCOL(sigmas), horizon))
  for (h in seq_len(horizon)) {
    rh <- if (h == 1L) r1 else {
      (1 - persistence_ab^(h - 1L)) * rbar + persistence_ab^(h - 1L) * r1
    }
    d <- diag(sigmas[h, ], nrow = NCOL(sigmas))
    arr[, , h] <- d %*% rh %*% d
  }
  if (any(!is.finite(arr))) stop("Array de covariancias DCC invalido.")
  arr
}

standardized_residuals <- function(multifit) {
  ans <- sapply(multifit@fit, function(x) as.numeric(residuals(x, standardize = TRUE)))
  colnames(ans) <- multifit@desc$asset.names
  ans[stats::complete.cases(ans), , drop = FALSE]
}

arch_lm_pvalue <- function(z, lag = 10L) {
  y <- z^2
  if (length(y) <= 3L * lag) return(NA_real_)
  emb <- embed(y, lag + 1L)
  fit <- lm.fit(cbind(1, emb[, -1, drop = FALSE]), emb[, 1])
  rss <- sum(fit$residuals^2)
  tss <- sum((emb[, 1] - mean(emb[, 1]))^2)
  r2 <- max(0, 1 - rss / tss)
  stats::pchisq(NROW(emb) * r2, df = lag, lower.tail = FALSE)
}

sign_bias_pvalue <- function(z) {
  if (length(z) < 50L) return(NA_real_)
  y <- z[-1]^2
  lagged <- z[-length(z)]
  neg <- as.numeric(lagged < 0)
  X0 <- matrix(1, nrow = length(y), ncol = 1)
  X1 <- cbind(1, neg, neg * lagged, (1 - neg) * lagged)
  f0 <- lm.fit(X0, y)
  f1 <- lm.fit(X1, y)
  rss0 <- sum(f0$residuals^2)
  rss1 <- sum(f1$residuals^2)
  df1 <- 3L
  df2 <- length(y) - NCOL(X1)
  statistic <- ((rss0 - rss1) / df1) / (rss1 / df2)
  stats::pf(max(0, statistic), df1, df2, lower.tail = FALSE)
}

multivariate_portmanteau <- function(z, lag = 10L) {
  z <- scale(z, center = TRUE, scale = FALSE)
  n <- NROW(z)
  p <- NCOL(z)
  c0 <- crossprod(z) / n
  inv0 <- tryCatch(solve(c0), error = function(e) solve(c0 + diag(1e-8, p)))
  q <- 0
  for (k in seq_len(lag)) {
    ck <- crossprod(z[(k + 1):n, , drop = FALSE], z[1:(n - k), , drop = FALSE]) / n
    q <- q + sum(diag(t(ck) %*% inv0 %*% ck %*% inv0)) / (n - k)
  }
  statistic <- n^2 * q
  df <- p^2 * lag
  c(statistic = statistic, df = df, p_value = stats::pchisq(statistic, df, lower.tail = FALSE))
}

marginal_diagnostics <- function(multifit, date, model, solver) {
  z <- standardized_residuals(multifit)
  rows <- lapply(seq_len(NCOL(z)), function(j) {
    x <- z[, j]
    data.frame(
      rebalance_date = as.Date(date), model = model, asset = colnames(z)[j],
      solver = solver,
      ljung_box_10_p = Box.test(x, lag = 10, type = "Ljung-Box")$p.value,
      ljung_box_20_p = Box.test(x, lag = 20, type = "Ljung-Box")$p.value,
      ljung_box_sq_10_p = Box.test(x^2, lag = 10, type = "Ljung-Box")$p.value,
      ljung_box_sq_20_p = Box.test(x^2, lag = 20, type = "Ljung-Box")$p.value,
      arch_lm_10_p = arch_lm_pvalue(x, 10L),
      sign_bias_p = sign_bias_pvalue(x), stringsAsFactors = FALSE
    )
  })
  port <- multivariate_portmanteau(z, 10L)
  list(
    marginal = do.call(rbind, rows),
    multivariate = data.frame(
      rebalance_date = as.Date(date), model = model, solver = solver,
      lag = 10L, statistic = port["statistic"], df = port["df"],
      p_value = port["p_value"], stringsAsFactors = FALSE
    )
  )
}

fit_dcc_model <- function(model, definition, returns, date, config, cluster = NULL) {
  returns_pct <- returns * 100
  spec_list <- lapply(seq_len(NCOL(returns_pct)), function(j) {
    low_variation_fixed_income <-
      colnames(returns_pct)[j] %in% c("ETF IPCA", "ETF Prefixado", "IMAB11", "IRFM11", "IB5M11")
    use_variance_targeting <- low_variation_fixed_income
    marginal_distribution <- if (low_variation_fixed_income) {
      "norm"
    } else definition$marginal_distribution
    rugarch::ugarchspec(
      variance.model = list(
        model = definition$variance_model, garchOrder = c(1L, 1L),
        variance.targeting = use_variance_targeting
      ),
      mean.model = list(armaOrder = c(0L, 0L), include.mean = TRUE),
      distribution.model = marginal_distribution
    )
  })
  multi_spec <- rugarch::multispec(spec_list)
  dcc_spec <- rmgarch::dccspec(
    uspec = multi_spec, dccOrder = c(1L, 1L), model = definition$dcc_model,
    distribution = definition$multivariate_distribution
  )

  primary_m <- fit_marginals(
    multi_spec, returns_pct, "solnp", date, model, cluster,
    fallback_solver = "hybrid"
  )
  alternate_m <- if (config$solver_sensitivity || !primary_m$valid) {
    fit_marginals(multi_spec, returns_pct, "nlminb", date, model, cluster)
  } else NULL

  primary_d <- if (primary_m$valid) {
    fit_dcc_stage(dcc_spec, returns_pct, primary_m$fit, "solnp", date, model)
  } else list(valid = FALSE, warnings = empty_warning_log(), fit = NULL, convergence = NA)
  alternate_basis_m <- if (!is.null(alternate_m) && alternate_m$valid) {
    alternate_m
  } else if (primary_m$valid) {
    primary_m
  } else NULL
  alternate_d <- if (!is.null(alternate_basis_m)) {
    fit_dcc_stage(dcc_spec, returns_pct, alternate_basis_m$fit, "nlminb", date, model)
  } else list(valid = FALSE, warnings = empty_warning_log(), fit = NULL, convergence = NA)
  fallback_d <- if (!primary_d$valid && !alternate_d$valid && primary_m$valid) {
    fit_dcc_stage(dcc_spec, returns_pct, primary_m$fit, "lbfgs", date, model)
  } else list(valid = FALSE, warnings = empty_warning_log(), fit = NULL, convergence = NA)
  global_fallback_d <- if (
      !primary_d$valid && !alternate_d$valid && !fallback_d$valid && primary_m$valid) {
    set.seed(config$seed + as.integer(as.Date(date) - as.Date("1970-01-01")))
    fit_dcc_stage(dcc_spec, returns_pct, primary_m$fit, "gosolnp", date, model)
  } else list(valid = FALSE, warnings = empty_warning_log(), fit = NULL, convergence = NA)

  if (!primary_d$valid && !alternate_d$valid && !fallback_d$valid && !global_fallback_d$valid) {
    describe_marginals <- function(x) {
      if (is.null(x)) return("nao executado")
      bad <- names(x$convergence)[is.na(x$convergence) | x$convergence != 0L]
      if (!length(bad)) "marginais OK" else paste("marginais:", paste(bad, collapse = ","))
    }
    describe_dcc <- function(x) {
      if (inherits(x$fit, "error")) conditionMessage(x$fit) else paste("convergencia", x$convergence)
    }
    stop(
      model, " falhou em ", date,
      "; solnp [", describe_marginals(primary_m), "; ", describe_dcc(primary_d), "]",
      "; nlminb [", describe_marginals(alternate_m), "; ", describe_dcc(alternate_d), "]",
      "; lbfgs [", describe_dcc(fallback_d), "]",
      "; gosolnp [", describe_dcc(global_fallback_d), "]",
      call. = FALSE
    )
  }
  selected <- if (primary_d$valid) {
    "solnp"
  } else if (alternate_d$valid) {
    "nlminb_fallback"
  } else if (fallback_d$valid) "lbfgs_fallback" else "gosolnp_fallback"
  selected_d <- if (primary_d$valid) primary_d else if (alternate_d$valid) {
    alternate_d
  } else if (fallback_d$valid) fallback_d else global_fallback_d
  selected_m <- if (primary_d$valid) primary_m else if (alternate_d$valid) alternate_basis_m else primary_m
  warnings <- Reduce(
    append_rows,
    list(primary_m$warnings, alternate_m$warnings %||% empty_warning_log(),
         primary_d$warnings, alternate_d$warnings, fallback_d$warnings,
         global_fallback_d$warnings)
  )

  sensitivity <- NA_real_
  if (primary_d$valid && alternate_d$valid) {
    a <- extract_forecast_covariances(primary_d$fit, 1L)[, , 1]
    b <- extract_forecast_covariances(alternate_d$fit, 1L)[, , 1]
    sensitivity <- sqrt(sum((a - b)^2)) / max(sqrt(sum(a^2)), 1e-12)
  }
  coef_dcc <- coef(selected_d$fit, type = "dcc")
  persistence <- sum(coef_dcc[grepl("dcca|dccb|dccg", names(coef_dcc))])
  diag <- marginal_diagnostics(selected_m$fit, date, model, selected)
  diag$marginal$marginal_solver <- unname(
    selected_m$asset_solvers[match(diag$marginal$asset, names(selected_m$asset_solvers))]
  )
  diag$marginal$persistence <- unname(
    selected_m$persistence[match(diag$marginal$asset, names(selected_m$persistence))]
  )
  list(
    fit = selected_d$fit, marginal_fit = selected_m$fit, selected_solver = selected,
    warnings = warnings, marginal_diagnostics = diag$marginal,
    multivariate_diagnostics = diag$multivariate,
    convergence = selected_d$convergence,
    primary_valid = primary_d$valid, alternate_valid = alternate_d$valid,
    solver_forecast_relative_difference = sensitivity,
    dcc_coefficients = paste(names(coef_dcc), signif(coef_dcc, 8), sep = "=", collapse = ";"),
    marginal_solver_map = paste(
      names(selected_m$asset_solvers), selected_m$asset_solvers,
      sep = "=", collapse = ";"
    ),
    persistence = persistence,
    log_likelihood = as.numeric(likelihood(selected_d$fit))
  )
}

annual_cdi_at <- function(cdi, end_date, annualization = 252) {
  x <- as.numeric(cdi[index(cdi) <= end_date])
  x <- x[is.finite(x)]
  tail_n <- tail(x, min(length(x), annualization))
  prod(1 + tail_n)^(annualization / length(tail_n)) - 1
}

target_weight_rows <- function(
    date, schedule_row, model, constraint_row, weights, mu, sigma, assets) {
  data.frame(
    frequency = schedule_row$frequency, rebalance_date = as.Date(date), model = model,
    constraint = constraint_row$constraint, asset = assets$asset, class = assets$class,
    target_weight = as.numeric(weights), expected_return = sum(weights * mu),
    predicted_volatility = sqrt(drop(t(weights) %*% sigma %*% weights)),
    hhi = sum(weights^2), effective_assets = 1 / sum(weights^2),
    max_weight = max(weights), stringsAsFactors = FALSE
  )
}

fit_and_optimize <- function(data, schedule, config, cluster = NULL) {
  assets <- config$assets
  constraints <- config$constraints
  target_rows <- list()
  frontier_rows <- list()
  forecast_rows <- list()
  fit_rows <- list()
  warning_rows <- empty_warning_log()
  marginal_rows <- list()
  multivariate_rows <- list()
  row_id <- frontier_id <- forecast_id <- fit_id <- diagnostic_id <- 0L
  unique_dates <- sort(unique(schedule$rebalance_date))
  last_successful <- list()
  cache_dir <- file.path(config$output_dir, ".cache")
  dir.create(cache_dir, recursive = TRUE, showWarnings = FALSE)

  for (date in unique_dates) {
    date <- as.Date(date, origin = "1970-01-01")
    estimation <- data$log_returns[index(data$log_returns) < date]
    estimation_end <- as.Date(max(index(estimation)))
    if (estimation_end >= date) stop("Look-ahead detectado em ", date)
    mu_raw <- colMeans(estimation) * config$annualization_factor
    cdi_ann <- annual_cdi_at(data$cdi, estimation_end, config$annualization_factor)
    mu_reg <- cdi_ann + config$shrinkage_intensity * (mu_raw - cdi_ann)
    sample_pd <- make_positive_definite(cov(estimation) * config$annualization_factor)
    schedules_here <- schedule[schedule$rebalance_date == date, , drop = FALSE]

    fitted <- list()
    for (model in names(model_definitions)) {
      cache_path <- file.path(
        cache_dir,
        paste0(
          config$cache_version, "_", format(date, "%Y%m%d"), "_",
          gsub("[^A-Za-z0-9]", "_", model), ".rds"
        )
      )
      if (config$use_cache && file.exists(cache_path)) {
        message("Checkpoint: ", basename(cache_path))
        fitted[[model]] <- readRDS(cache_path)
        fitted[[model]]$fit_status <- fitted[[model]]$fit_status %||% "SUCCESS"
        fitted[[model]]$failure_message <- fitted[[model]]$failure_message %||% ""
        if (fitted[[model]]$fit_status == "SUCCESS") {
          last_successful[[model]] <- fitted[[model]]
        }
      } else {
        message("Ajuste ", model, " em ", date, " (", NROW(estimation), " retornos)")
        attempt <- tryCatch(
          fit_dcc_model(
            model, model_definitions[[model]], estimation, date, config, cluster
          ),
          error = function(e) e
        )
        if (inherits(attempt, "error")) {
          if (is.null(last_successful[[model]])) stop(attempt)
          carried <- last_successful[[model]]
          carried$fit_status <- "CARRIED_FORWARD"
          carried$failure_message <- conditionMessage(attempt)
          carried$selected_solver <- paste0(carried$selected_solver, "_carried_forward")
          carried$convergence <- NA_integer_
          carried$primary_valid <- FALSE
          carried$alternate_valid <- FALSE
          carried$solver_forecast_relative_difference <- NA_real_
          carried$warnings <- data.frame(
            rebalance_date = date, model = model, asset = "MULTIVARIATE",
            stage = "fit_failure_carry_forward", solver = "all_supported",
            message = conditionMessage(attempt), call = "fit_dcc_model",
            stringsAsFactors = FALSE
          )
          carried$marginal_diagnostics$rebalance_date <- date
          carried$marginal_diagnostics$solver <- "carried_forward"
          carried$multivariate_diagnostics$rebalance_date <- date
          carried$multivariate_diagnostics$solver <- "carried_forward"
          fitted[[model]] <- carried
          if (config$use_cache) saveRDS(carried, cache_path, compress = "gzip")
        } else {
          attempt$fit_status <- "SUCCESS"
          attempt$failure_message <- ""
          fitted[[model]] <- attempt
          last_successful[[model]] <- attempt
          if (config$use_cache) saveRDS(attempt, cache_path, compress = "gzip")
        }
      }
      fit <- fitted[[model]]
      warning_rows <- append_rows(warning_rows, fit$warnings)
      diagnostic_id <- diagnostic_id + 1L
      marginal_rows[[diagnostic_id]] <- fit$marginal_diagnostics
      multivariate_rows[[diagnostic_id]] <- fit$multivariate_diagnostics
      fit_id <- fit_id + 1L
      fit_rows[[fit_id]] <- data.frame(
        rebalance_date = date, estimation_end = estimation_end, model = model,
        selected_solver = fit$selected_solver, convergence = fit$convergence,
        fit_status = fit$fit_status, failure_message = fit$failure_message,
        primary_valid = fit$primary_valid, alternate_valid = fit$alternate_valid,
        solver_forecast_relative_difference = fit$solver_forecast_relative_difference,
        log_likelihood = fit$log_likelihood, persistence = fit$persistence,
        dcc_coefficients = fit$dcc_coefficients,
        marginal_solver_map = fit$marginal_solver_map,
        warning_count = NROW(fit$warnings), stringsAsFactors = FALSE
      )
    }

    for (s in seq_len(NROW(schedules_here))) {
      sch <- schedules_here[s, , drop = FALSE]
      matrices <- list(Markowitz = sample_pd$matrix)
      matrix_ridges <- c(Markowitz = sample_pd$ridge)
      for (model in names(fitted)) {
        arr <- extract_forecast_covariances(
          fitted[[model]]$fit, sch$horizon, fitted[[model]]$marginal_fit
        )
        avg <- apply(arr, c(1, 2), mean) * config$annualization_factor
        pd <- make_positive_definite(avg)
        matrices[[model]] <- pd$matrix
        matrix_ridges[model] <- pd$ridge
      }

      for (model in names(matrices)) {
        sigma <- matrices[[model]]
        forecast_id <- forecast_id + 1L
        forecast_rows[[forecast_id]] <- data.frame(
          frequency = sch$frequency, rebalance_date = date,
          application_end = sch$application_end, estimation_end = estimation_end,
          horizon = sch$horizon, model = model,
          min_eigenvalue = min(eigen(sigma, symmetric = TRUE, only.values = TRUE)$values),
          ridge_added = matrix_ridges[model], trace = sum(diag(sigma)),
          cdi_annual = cdi_ann,
          forecast_method = if (model == "Markowitz") "sample_covariance" else "dcc_one_step_plus_analytic_mean_reversion",
          stringsAsFactors = FALSE
        )
        for (cidx in seq_len(NROW(constraints))) {
          spec <- constraints[cidx, , drop = FALSE]
          mu <- if (spec$regularized_mu) mu_reg else mu_raw
          w <- tryCatch(
            solve_utility(mu, sigma, assets, spec, config),
            error = function(e) stop(
              "Otimizacao falhou: data=", date, ", frequencia=", sch$frequency,
              ", modelo=", model, ", restricao=", spec$constraint,
              ": ", conditionMessage(e), call. = FALSE
            )
          )
          row_id <- row_id + 1L
          target_rows[[row_id]] <- target_weight_rows(
            date, sch, model, spec, w, mu, sigma, assets
          )
          if (config$make_frontiers) {
            f <- efficient_frontier(mu, sigma, assets, spec, config, 50L)
            f$frequency <- sch$frequency
            f$rebalance_date <- date
            f$model <- model
            f$constraint <- spec$constraint
            frontier_id <- frontier_id + 1L
            frontier_rows[[frontier_id]] <- f
          }
        }
      }
    }
  }

  list(
    targets = do.call(rbind, target_rows),
    frontiers = if (length(frontier_rows)) do.call(rbind, frontier_rows) else data.frame(),
    forecasts = do.call(rbind, forecast_rows), fits = do.call(rbind, fit_rows),
    warnings = warning_rows,
    marginal_diagnostics = do.call(rbind, marginal_rows),
    multivariate_diagnostics = do.call(rbind, multivariate_rows)
  )
}

cost_rate_vector <- function(assets, cost_table, scenario) {
  rates <- cost_table[[scenario]][match(assets$class, cost_table$class)] / 10000
  if (anyNA(rates)) stop("Classe sem custo configurado: ", paste(unique(assets$class[is.na(rates)]), collapse = ", "))
  rates
}

simulate_strategy <- function(targets, returns, assets, config, model, frequency, constraint) {
  dates <- as.Date(index(returns))
  rmat <- coredata(returns)
  rebal_dates <- sort(unique(as.Date(targets$rebalance_date)))
  target_matrices <- lapply(rebal_dates, function(d) {
    z <- targets[as.Date(targets$rebalance_date) == d, ]
    setNames(z$target_weight, z$asset)[assets$asset]
  })
  names(target_matrices) <- as.character(rebal_dates)
  scenarios <- c("baixo", "base", "alto")
  all_returns <- list()
  all_trades <- list()
  rr <- tr <- 0L

  for (scenario in scenarios) {
    rates <- cost_rate_vector(assets, config$cost_bps, scenario)
    current <- rep(0, NROW(assets))
    wealth <- 1
    for (i in seq_along(dates)) {
      date_key <- as.character(dates[i])
      cost_fraction <- 0
      turnover <- 0
      if (date_key %in% names(target_matrices)) {
        target <- as.numeric(target_matrices[[date_key]])
        trade <- target - current
        turnover <- 0.5 * sum(abs(trade))
        per_asset_cost <- abs(trade) * rates
        cost_fraction <- sum(per_asset_cost)
        tr <- tr + 1L
        all_trades[[tr]] <- data.frame(
          date = dates[i], model = model, frequency = frequency,
          constraint = constraint, cost_scenario = scenario,
          asset = assets$asset, class = assets$class,
          pretrade_weight = current, target_weight = target, trade = trade,
          absolute_trade = abs(trade), turnover = turnover,
          cost_bps = rates * 10000, cost_fraction = per_asset_cost,
          stringsAsFactors = FALSE
        )
        current <- target
      }
      gross_return <- sum(current * rmat[i, ])
      net_return <- (1 - cost_fraction) * (1 + gross_return) - 1
      wealth <- wealth * (1 + net_return)
      rr <- rr + 1L
      all_returns[[rr]] <- data.frame(
        date = dates[i], model = model, frequency = frequency,
        constraint = constraint, cost_scenario = scenario,
        gross_return = gross_return, net_return = net_return,
        transaction_cost = cost_fraction, turnover = turnover,
        wealth = wealth, stringsAsFactors = FALSE
      )
      denom <- 1 + gross_return
      current <- if (denom > 0) current * (1 + rmat[i, ]) / denom else current
    }
  }
  list(returns = do.call(rbind, all_returns), trades = do.call(rbind, all_trades))
}

equal_weight_targets <- function(schedule, assets) {
  rows <- lapply(seq_len(NROW(schedule)), function(i) {
    data.frame(
      frequency = schedule$frequency[i], rebalance_date = schedule$rebalance_date[i],
      model = "1/N", constraint = "benchmark", asset = assets$asset,
      class = assets$class, target_weight = rep(1 / NROW(assets), NROW(assets)),
      stringsAsFactors = FALSE
    )
  })
  do.call(rbind, rows)
}

benchmark_returns <- function(test_returns, cdi_test) {
  dates <- as.Date(index(test_returns))
  bova <- as.numeric(test_returns[, "Ibovespa"])
  cdi <- as.numeric(cdi_test[dates])
  rbind(
    data.frame(
      date = dates, model = "BOVA11", frequency = "BuyHold",
      constraint = "benchmark", cost_scenario = "none",
      gross_return = bova, net_return = bova, transaction_cost = 0,
      turnover = 0, wealth = cumprod(1 + bova), stringsAsFactors = FALSE
    ),
    data.frame(
      date = dates, model = "CDI", frequency = "BuyHold",
      constraint = "benchmark", cost_scenario = "none",
      gross_return = cdi, net_return = cdi, transaction_cost = 0,
      turnover = 0, wealth = cumprod(1 + cdi), stringsAsFactors = FALSE
    )
  )
}

max_drawdown <- function(r) {
  wealth <- cumprod(1 + r)
  min(wealth / cummax(c(1, wealth))[-1] - 1)
}

performance_vector <- function(r, rf, annualization = 252) {
  n <- length(r)
  cumulative <- prod(1 + r) - 1
  annualized <- (1 + cumulative)^(annualization / n) - 1
  excess <- r - rf
  vol <- sd(r) * sqrt(annualization)
  sharpe <- if (sd(excess) > 0) mean(excess) / sd(excess) * sqrt(annualization) else NA_real_
  downside <- sqrt(mean(pmin(excess, 0)^2)) * sqrt(annualization)
  sortino <- if (downside > 0) mean(excess) * annualization / downside else NA_real_
  mdd <- max_drawdown(r)
  q95 <- unname(quantile(r, 0.05, type = 7))
  q99 <- unname(quantile(r, 0.01, type = 7))
  c(
    cumulative_return = cumulative, annualized_return = annualized,
    annualized_volatility = vol, sharpe_cdi = sharpe, sortino_cdi = sortino,
    max_drawdown = mdd, calmar = if (mdd < 0) annualized / abs(mdd) else NA_real_,
    var_95 = -q95, es_95 = -mean(r[r <= q95]),
    var_99 = -q99, es_99 = -mean(r[r <= q99])
  )
}

calculate_metrics <- function(returns_long, trades, targets, cdi_test, config) {
  keys <- unique(returns_long[c("model", "frequency", "constraint", "cost_scenario")])
  rows <- lapply(seq_len(NROW(keys)), function(i) {
    key <- keys[i, ]
    z <- returns_long[
      returns_long$model == key$model & returns_long$frequency == key$frequency &
        returns_long$constraint == key$constraint &
        returns_long$cost_scenario == key$cost_scenario, , drop = FALSE
    ]
    z <- z[order(z$date), ]
    rf <- as.numeric(cdi_test[as.Date(z$date)])
    perf <- performance_vector(z$net_return, rf, config$annualization_factor)
    trade_subset <- trades[
      trades$model == key$model & trades$frequency == key$frequency &
        trades$constraint == key$constraint &
        trades$cost_scenario == key$cost_scenario, , drop = FALSE
    ]
    target_subset <- targets[
      targets$model == key$model & targets$frequency == key$frequency &
        targets$constraint == key$constraint, , drop = FALSE
    ]
    data.frame(
      key, as.list(perf), observations = NROW(z),
      annual_turnover = if (NROW(trade_subset)) sum(trade_subset$turnover) / NROW(config$assets) else 0,
      total_cost_fraction = sum(z$transaction_cost),
      average_hhi = if (NROW(target_subset) && "hhi" %in% names(target_subset)) mean(unique(target_subset[c("rebalance_date", "hhi")])$hhi) else NA_real_,
      minimum_effective_assets = if (NROW(target_subset) && "effective_assets" %in% names(target_subset)) min(target_subset$effective_assets) else NA_real_,
      maximum_weight = if (NROW(target_subset) && "max_weight" %in% names(target_subset)) max(target_subset$max_weight) else NA_real_,
      stringsAsFactors = FALSE
    )
  })
  do.call(rbind, rows)
}

metric_triplet <- function(r, rf, annualization = 252) {
  p <- performance_vector(r, rf, annualization)
  p[c("annualized_return", "sharpe_cdi", "sortino_cdi")]
}

moving_block_indices <- function(n, block, reps) {
  blocks_needed <- ceiling(n / block)
  replicate(reps, {
    starts <- sample.int(n - block + 1L, blocks_needed, replace = TRUE)
    unlist(lapply(starts, function(s) s:(s + block - 1L)))[seq_len(n)]
  })
}

bootstrap_significance <- function(returns_long, cdi_test, config) {
  z <- returns_long[
    returns_long$constraint %in% c("principal_cap25_reg", "benchmark") &
      returns_long$cost_scenario %in% c("base", "none"),
  ]
  frequencies <- intersect(
    c("Estatico", "Trimestral", "Mensal"), unique(as.character(z$frequency))
  )
  results <- list()
  id <- 0L
  set.seed(config$seed)
  for (frequency in frequencies) {
    candidates <- c("Markowitz", names(model_definitions), "1/N", "BOVA11", "CDI")
    series <- list()
    for (model in candidates) {
      zz <- if (model %in% c("BOVA11", "CDI")) {
        z[z$model == model, ]
      } else {
        z[z$model == model & z$frequency == frequency, ]
      }
      if (NROW(zz)) series[[model]] <- zz[order(zz$date), c("date", "net_return")]
    }
    model_pairs <- combn(c("Markowitz", names(model_definitions)), 2, simplify = FALSE)
    benchmark_pairs <- unlist(
      lapply(c("Markowitz", names(model_definitions)), function(m) {
        lapply(c("1/N", "BOVA11", "CDI"), function(b) c(m, b))
      }), recursive = FALSE
    )
    for (pair in c(model_pairs, benchmark_pairs)) {
      a <- series[[pair[1]]]
      b <- series[[pair[2]]]
      merged <- merge(a, b, by = "date", suffixes = c("_a", "_b"))
      rf <- as.numeric(cdi_test[as.Date(merged$date)])
      observed <- metric_triplet(merged$net_return_a, rf) -
        metric_triplet(merged$net_return_b, rf)
      idx <- moving_block_indices(NROW(merged), config$bootstrap_block, config$bootstrap_reps)
      boot <- apply(idx, 2, function(ii) {
        metric_triplet(merged$net_return_a[ii], rf[ii]) -
          metric_triplet(merged$net_return_b[ii], rf[ii])
      })
      for (metric in rownames(boot)) {
        id <- id + 1L
        values <- boot[metric, ]
        finite_values <- values[is.finite(values)]
        ci <- if (length(finite_values)) {
          unname(quantile(finite_values, c(0.025, 0.975), na.rm = TRUE))
        } else c(NA_real_, NA_real_)
        p_value <- if (length(finite_values)) {
          min(1, 2 * min(mean(finite_values <= 0), mean(finite_values >= 0)))
        } else NA_real_
        results[[id]] <- data.frame(
          frequency = frequency, model_a = pair[1], model_b = pair[2],
          metric = metric, observed_difference = observed[metric],
          ci_low = ci[1], ci_high = ci[2], p_value = p_value,
          bootstrap_reps = config$bootstrap_reps,
          block_length = config$bootstrap_block, stringsAsFactors = FALSE
        )
      }
    }
  }
  out <- do.call(rbind, results)
  out$p_value_bh <- p.adjust(out$p_value, method = "BH")
  out
}

validate_constraints <- function(targets, config, tolerance = 1e-7) {
  groups <- split(targets, interaction(
    targets$frequency, targets$rebalance_date, targets$model, targets$constraint,
    drop = TRUE
  ))
  rows <- lapply(groups, function(z) {
    spec <- config$constraints[config$constraints$constraint == z$constraint[1], ]
    class_sums <- tapply(z$target_weight, z$class, sum)
    class_ok <- TRUE
    if (spec$class_limits) {
      present <- intersect(names(config$class_limits), names(class_sums))
      class_ok <- all(class_sums[present] <= config$class_limits[present] + tolerance)
    }
    data.frame(
      frequency = z$frequency[1], rebalance_date = z$rebalance_date[1],
      model = z$model[1], constraint = z$constraint[1],
      weight_sum = sum(z$target_weight), minimum_weight = min(z$target_weight),
      maximum_weight = max(z$target_weight), class_limits_ok = class_ok,
      status = if (
        abs(sum(z$target_weight) - 1) <= tolerance && min(z$target_weight) >= -tolerance &&
          max(z$target_weight) <= spec$asset_cap + tolerance && class_ok
      ) "OK" else "FALHA", stringsAsFactors = FALSE
    )
  })
  do.call(rbind, rows)
}

validate_legacy_outputs <- function(data, config) {
  old_dir <- file.path(script_dir, "resultados_DCC-GARCH")
  required <- file.path(old_dir, c("pesos_modelos.csv", "retornos_portfolios_teste.csv", "metricas_teste.csv"))
  if (!all(file.exists(required))) {
    return(data.frame(check = "legacy_files", status = "NAO_EXECUTADO", difference = NA_real_))
  }
  old_weights <- read.csv(required[1], check.names = FALSE)
  old_returns <- read.csv(required[2], check.names = FALSE)
  old_metrics <- read.csv(required[3], check.names = FALSE)
  jan <- data$simple_returns[
    index(data$simple_returns) >= as.Date("2025-01-02") &
      index(data$simple_returns) <= as.Date("2025-01-31"), old_weights$asset
  ]
  reproduced <- sapply(names(old_weights)[-1], function(model) {
    drop(coredata(jan) %*% old_weights[[model]])
  })
  return_diff <- max(abs(reproduced - as.matrix(old_returns[, -1])))
  metrics <- do.call(rbind, lapply(seq_len(NCOL(reproduced)), function(j) {
    r <- reproduced[, j]
    data.frame(
      model = colnames(reproduced)[j],
      cumulative_return = prod(1 + r) - 1,
      annualized_return = prod(1 + r)^(252 / length(r)) - 1,
      annualized_volatility = sd(r) * sqrt(252),
      max_drawdown = max_drawdown(r)
    )
  }))
  metric_diff <- max(abs(
    as.matrix(metrics[, -1]) - as.matrix(old_metrics[match(metrics$model, old_metrics$model), -1])
  ))
  tolerance <- 1e-5
  data.frame(
    check = c("legacy_daily_returns", "legacy_metrics"),
    status = ifelse(c(return_diff, metric_diff) <= tolerance, "OK", "FALHA"),
    difference = c(return_diff, metric_diff), stringsAsFactors = FALSE
  )
}

make_plots <- function(returns_long, metrics, targets, frontiers, output_dir) {
  main <- returns_long[
    returns_long$constraint == "principal_cap25_reg" &
      returns_long$cost_scenario == "base" &
      returns_long$frequency == "Mensal",
  ]
  benchmarks <- returns_long[returns_long$model %in% c("BOVA11", "CDI"), ]
  plot_data <- rbind(main, benchmarks)
  p1 <- ggplot(plot_data, aes(as.Date(date), wealth - 1, colour = model)) +
    geom_hline(yintercept = 0, colour = "grey70") + geom_line(linewidth = 0.8) +
    scale_y_continuous(labels = function(x) paste0(round(100 * x, 1), "%")) +
    labs(x = NULL, y = "Retorno acumulado", colour = "Carteira") +
    theme_minimal(base_size = 11) + theme(legend.position = "bottom")
  ggsave(file.path(output_dir, "curvas_principais.png"), p1, width = 10, height = 6, dpi = 180)

  heat <- targets[
    targets$constraint == "principal_cap25_reg" & targets$frequency == "Mensal",
  ]
  if (NROW(heat)) {
    heat_dates <- sort(unique(as.Date(heat$rebalance_date)))
    labelled_dates <- heat_dates[unique(pmin(c(1L, 4L, 7L, 10L, 12L), length(heat_dates)))]
    p2 <- ggplot(heat, aes(as.Date(rebalance_date), asset, fill = target_weight)) +
      geom_tile() + facet_wrap(~model, ncol = 1) +
      scale_x_date(
        breaks = labelled_dates,
        labels = function(x) format(x, "%b %Y"),
        expand = expansion(add = c(15, 15))
      ) +
      scale_fill_gradient(low = "white", high = "#0072B2", labels = function(x) paste0(round(100 * x), "%")) +
      labs(x = NULL, y = NULL, fill = "Peso") + theme_minimal(base_size = 9) +
      theme(legend.position = "bottom", panel.grid = element_blank(), plot.margin = margin(5.5, 12, 5.5, 5.5))
    ggsave(file.path(output_dir, "heatmap_pesos_mensais.png"), p2, width = 11, height = 14, dpi = 180)
  }

  if (NROW(frontiers)) {
    first_date <- min(as.Date(frontiers$rebalance_date))
    f <- frontiers[
      as.Date(frontiers$rebalance_date) == first_date &
        frontiers$frequency == "Mensal" &
        frontiers$constraint == "principal_cap25_reg",
    ]
    if (NROW(f)) {
      p3 <- ggplot(f, aes(annual_volatility, annual_return, colour = model)) +
        geom_line(linewidth = 1) +
        scale_x_continuous(labels = function(x) paste0(round(100 * x), "%")) +
        scale_y_continuous(labels = function(x) paste0(round(100 * x), "%")) +
        labs(x = "Volatilidade anual prevista", y = "Retorno anual esperado", colour = "Matriz") +
        theme_minimal(base_size = 11) + theme(legend.position = "bottom")
      ggsave(file.path(output_dir, "fronteiras_por_modelo.png"), p3, width = 10, height = 7, dpi = 180)
    }
  }
}

run_walk_forward <- function(config = default_walk_forward_config()) {
  dir.create(config$output_dir, recursive = TRUE, showWarnings = FALSE)
  if (config$smoke) {
    config$assets <- config$assets[c(1, 2, 6, 16, 19, 22, 28), ]
    config$test_end <- as.Date("2025-01-31")
    config$frequencies <- "Estatico"
    config$bootstrap_reps <- 100L
    config$solver_sensitivity <- FALSE
    config$run_legacy_validation <- FALSE
    config$make_frontiers <- TRUE
  }
  message("Saida: ", normalizePath(config$output_dir, winslash = "/", mustWork = FALSE))
  data_cache_path <- file.path(config$output_dir, ".cache", paste0(config$cache_version, "_data.rds"))
  dir.create(dirname(data_cache_path), recursive = TRUE, showWarnings = FALSE)
  data <- if (config$use_cache && file.exists(data_cache_path)) {
    message("Checkpoint de dados: ", basename(data_cache_path))
    readRDS(data_cache_path)
  } else {
    downloaded <- download_data(config)
    if (config$use_cache) saveRDS(downloaded, data_cache_path, compress = "gzip")
    downloaded
  }
  test_returns <- data$simple_returns[
    index(data$simple_returns) >= config$test_start & index(data$simple_returns) <= config$test_end
  ]
  schedule <- rebalance_schedule(as.Date(index(test_returns)))
  schedule <- schedule[schedule$frequency %in% config$frequencies, ]
  if (sum(schedule$frequency == "Estatico") != 1L ||
      (!config$smoke && (sum(schedule$frequency == "Trimestral") != 4L ||
       sum(schedule$frequency == "Mensal") != 12L))) {
    stop("Calendario de rebalanceamento inesperado.")
  }

  write_csv(config$assets, file.path(config$output_dir, "universo_ativos.csv"))
  write_csv(data$availability, file.path(config$output_dir, "disponibilidade_ativos.csv"))
  write_csv(data$dropped_panel_dates, file.path(config$output_dir, "datas_excluidas_painel.csv"))
  write_csv(schedule, file.path(config$output_dir, "calendario_rebalanceamentos.csv"))
  write_xts_csv(data$prices, file.path(config$output_dir, "precos_ajustados_alinhados.csv"))
  write_xts_csv(data$log_returns, file.path(config$output_dir, "retornos_log_alinhados.csv"))
  write_xts_csv(data$cdi_test, file.path(config$output_dir, "cdi_teste.csv"))

  cluster <- NULL
  if (config$cores > 1L) {
    cluster <- parallel::makeCluster(config$cores)
    on.exit(parallel::stopCluster(cluster), add = TRUE)
  }
  optimized <- fit_and_optimize(data, schedule, config, cluster)
  write_csv(optimized$targets, file.path(config$output_dir, "pesos_alvo.csv"))
  write_csv(optimized$frontiers, file.path(config$output_dir, "fronteiras_eficientes.csv"))
  write_csv(optimized$forecasts, file.path(config$output_dir, "diagnostico_forecasts.csv"))
  write_csv(optimized$fits, file.path(config$output_dir, "diagnostico_ajustes_dcc.csv"))
  write_csv(optimized$warnings, file.path(config$output_dir, "avisos_numericos.csv"))
  write_csv(optimized$marginal_diagnostics, file.path(config$output_dir, "diagnosticos_marginais.csv"))
  write_csv(optimized$multivariate_diagnostics, file.path(config$output_dir, "diagnosticos_multivariados.csv"))

  return_rows <- list()
  trade_rows <- list()
  id <- 0L
  strategy_keys <- unique(optimized$targets[c("model", "frequency", "constraint")])
  for (i in seq_len(NROW(strategy_keys))) {
    key <- strategy_keys[i, ]
    message("Simulacao: ", paste(key, collapse = " / "))
    subset_targets <- optimized$targets[
      optimized$targets$model == key$model &
        optimized$targets$frequency == key$frequency &
        optimized$targets$constraint == key$constraint, ]
    sim <- simulate_strategy(
      subset_targets, test_returns, config$assets, config,
      key$model, key$frequency, key$constraint
    )
    id <- id + 1L
    return_rows[[id]] <- sim$returns
    trade_rows[[id]] <- sim$trades
  }

  eq_targets <- equal_weight_targets(schedule, config$assets)
  for (frequency in unique(schedule$frequency)) {
    sim <- simulate_strategy(
      eq_targets[eq_targets$frequency == frequency, ], test_returns,
      config$assets, config, "1/N", frequency, "benchmark"
    )
    id <- id + 1L
    return_rows[[id]] <- sim$returns
    trade_rows[[id]] <- sim$trades
  }
  returns_long <- do.call(rbind, return_rows)
  trades <- do.call(rbind, trade_rows)
  benchmarks <- benchmark_returns(test_returns, data$cdi_test)
  returns_long <- rbind(returns_long, benchmarks)
  all_targets <- rbind(
    optimized$targets,
    transform(
      eq_targets, expected_return = NA_real_, predicted_volatility = NA_real_,
      hhi = 1 / NROW(config$assets), effective_assets = NROW(config$assets),
      max_weight = 1 / NROW(config$assets)
    )
  )
  write_csv(returns_long, file.path(config$output_dir, "retornos_diarios_carteiras.csv"))
  write_csv(trades, file.path(config$output_dir, "operacoes_turnover_custos.csv"))

  metrics <- calculate_metrics(returns_long, trades, all_targets, data$cdi_test, config)
  write_csv(metrics, file.path(config$output_dir, "metricas_carteiras.csv"))
  significance <- bootstrap_significance(returns_long, data$cdi_test, config)
  write_csv(significance, file.path(config$output_dir, "testes_significancia_bootstrap.csv"))

  constraint_checks <- validate_constraints(optimized$targets, config)
  legacy_checks <- if (config$run_legacy_validation) validate_legacy_outputs(data, config) else {
    data.frame(check = "legacy", status = "NAO_EXECUTADO", difference = NA_real_)
  }
  general_checks <- data.frame(
    check = c(
      "no_lookahead", "rebalance_counts", "finite_returns", "nonnegative_costs",
      "positive_definite_forecasts", "constraints", "dcc_recalibrations"
    ),
    status = c(
      ifelse(all(optimized$forecasts$estimation_end < optimized$forecasts$rebalance_date), "OK", "FALHA"),
      ifelse(config$smoke || all(table(schedule$frequency) == c(Estatico = 1, Mensal = 12, Trimestral = 4)[names(table(schedule$frequency))]), "OK", "FALHA"),
      ifelse(all(is.finite(returns_long$net_return)), "OK", "FALHA"),
      ifelse(all(returns_long$transaction_cost >= 0), "OK", "FALHA"),
      ifelse(all(optimized$forecasts$min_eigenvalue > 0), "OK", "FALHA"),
      ifelse(all(constraint_checks$status == "OK"), "OK", "FALHA"),
      ifelse(all(optimized$fits$fit_status == "SUCCESS"), "OK", "ATENCAO")
    ),
    difference = NA_real_, stringsAsFactors = FALSE
  )
  validation <- rbind(general_checks, legacy_checks)
  write_csv(constraint_checks, file.path(config$output_dir, "validacao_restricoes.csv"))
  write_csv(validation, file.path(config$output_dir, "validacao_geral.csv"))
  make_plots(returns_long, metrics, all_targets, optimized$frontiers, config$output_dir)

  if (any(validation$status == "FALHA") || any(constraint_checks$status == "FALHA")) {
    stop("Uma ou mais validacoes falharam. Consulte validacao_geral.csv.")
  }
  message("Backtest walk-forward concluido.")
  invisible(list(
    config = config, data = data, schedule = schedule, optimized = optimized,
    returns = returns_long, trades = trades, metrics = metrics,
    significance = significance, validation = validation
  ))
}

parse_cli_config <- function() {
  config <- default_walk_forward_config()
  args <- commandArgs(trailingOnly = TRUE)
  if ("--smoke" %in% args) config$smoke <- TRUE
  if ("--no-solver-sensitivity" %in% args) config$solver_sensitivity <- FALSE
  if ("--no-cache" %in% args) config$use_cache <- FALSE
  if ("--skip-legacy" %in% args) config$run_legacy_validation <- FALSE
  out_arg <- grep("^--output=", args, value = TRUE)
  if (length(out_arg)) config$output_dir <- sub("^--output=", "", out_arg[1])
  config
}

if (sys.nframe() == 0L && Sys.getenv("DCC_WF_SOURCE_ONLY") != "1") {
  run_walk_forward(parse_cli_config())
}
