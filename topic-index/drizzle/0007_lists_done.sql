ALTER TABLE `threads` ADD `closed_at` text;--> statement-breakpoint
CREATE INDEX `threads_closed_idx` ON `threads` (`data_source_id`,`closed_at`);--> statement-breakpoint
-- 0059 の決定 5: 既存の行から完了した時刻を埋める（closedAt と同じ規則。何度流しても同じ）
UPDATE `threads` SET `closed_at` = CASE WHEN `is_open` = 1 THEN NULL ELSE coalesce(
  nullif(min(
    CASE WHEN json_extract(`data`, '$.dismissed') = 1 THEN coalesce(json_extract(`data`, '$.dismissedAt'), '9') ELSE '9' END,
    CASE WHEN json_extract(`data`, '$.closedAtSource') = 1 THEN coalesce(json_extract(`data`, '$.closedAtSourceAt'), '9') ELSE '9' END
  ), '9'),
  json_extract(`data`, '$.updatedAt')) END;
