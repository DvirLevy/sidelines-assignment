CREATE TABLE p2_contenders (
  contender_id VARCHAR(32) NOT NULL,
  first_name VARCHAR(128) NOT NULL,
  last_name VARCHAR(128) NOT NULL,
  normalized_name VARCHAR(255) NOT NULL,
  PRIMARY KEY (contender_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE p2_events (
  event_id VARCHAR(32) NOT NULL,
  start_time_utc DATETIME NOT NULL,
  home_contender_id VARCHAR(32) NOT NULL,
  away_contender_id VARCHAR(32) NOT NULL,
  PRIMARY KEY (event_id),
  INDEX idx_p2_events_start_time (start_time_utc),
  CONSTRAINT fk_p2_events_home FOREIGN KEY (home_contender_id) REFERENCES p2_contenders (contender_id) ON DELETE RESTRICT,
  CONSTRAINT fk_p2_events_away FOREIGN KEY (away_contender_id) REFERENCES p2_contenders (contender_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE provider_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider VARCHAR(32) NOT NULL,
  external_id VARCHAR(64) NOT NULL,
  participant1_name VARCHAR(255) NOT NULL,
  participant2_name VARCHAR(255) NOT NULL,
  participant1_contender_id VARCHAR(32) NULL,
  participant2_contender_id VARCHAR(32) NULL,
  start_time_utc DATETIME NOT NULL,
  match_status ENUM('matched', 'unmatched', 'manual_review') NOT NULL,
  p2_event_id VARCHAR(32) NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_provider_events_provider_external (provider, external_id),
  CONSTRAINT fk_provider_events_participant1 FOREIGN KEY (participant1_contender_id) REFERENCES p2_contenders (contender_id) ON DELETE RESTRICT,
  CONSTRAINT fk_provider_events_participant2 FOREIGN KEY (participant2_contender_id) REFERENCES p2_contenders (contender_id) ON DELETE RESTRICT,
  CONSTRAINT fk_provider_events_p2_event FOREIGN KEY (p2_event_id) REFERENCES p2_events (event_id) ON DELETE RESTRICT,
  CONSTRAINT chk_provider_events_matched CHECK ((match_status = 'matched') = (p2_event_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE manual_matching (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  normalized_name VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
  raw_name VARCHAR(255) NOT NULL,
  first_seen_provider VARCHAR(32) NOT NULL,
  suggested_contender_id VARCHAR(32) NULL,
  suggested_score DECIMAL(5, 2) NULL,
  status ENUM('pending', 'resolved') NOT NULL DEFAULT 'pending',
  p2_contender_id VARCHAR(32) NULL,
  created_at DATETIME NOT NULL,
  resolved_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_manual_matching_normalized_name (normalized_name),
  CONSTRAINT fk_manual_matching_suggested FOREIGN KEY (suggested_contender_id) REFERENCES p2_contenders (contender_id) ON DELETE RESTRICT,
  CONSTRAINT fk_manual_matching_resolved FOREIGN KEY (p2_contender_id) REFERENCES p2_contenders (contender_id) ON DELETE RESTRICT,
  CONSTRAINT chk_manual_matching_resolved CHECK ((status = 'resolved') = (p2_contender_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE pipeline_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider VARCHAR(32) NOT NULL,
  file VARCHAR(255) NOT NULL,
  status ENUM('running', 'succeeded', 'failed') NOT NULL,
  total INT UNSIGNED NOT NULL DEFAULT 0,
  matched INT UNSIGNED NOT NULL DEFAULT 0,
  unmatched INT UNSIGNED NOT NULL DEFAULT 0,
  manual_review INT UNSIGNED NOT NULL DEFAULT 0,
  invalid INT UNSIGNED NOT NULL DEFAULT 0,
  new_manual_names INT UNSIGNED NOT NULL DEFAULT 0,
  error_message VARCHAR(500) NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
