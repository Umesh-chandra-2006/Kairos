CREATE TABLE `deleted_accounts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`cohortGroup` enum('A','B'),
	`timezone` varchar(64) NOT NULL,
	`signupAt` timestamp NOT NULL,
	`deletedAt` timestamp NOT NULL DEFAULT (now()),
	`repDates` json NOT NULL,
	`excludeFromMetrics` boolean NOT NULL DEFAULT false,
	CONSTRAINT `deleted_accounts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `llm_usage` (
	`day` varchar(10) NOT NULL,
	`quotaKey` varchar(191) NOT NULL,
	`requests` int NOT NULL DEFAULT 0,
	`failures` int NOT NULL DEFAULT 0,
	CONSTRAINT `llm_usage_day_quotaKey_pk` PRIMARY KEY(`day`,`quotaKey`)
);
--> statement-breakpoint
ALTER TABLE `events` MODIFY COLUMN `type` enum('app_open','record','grade','retry','replay','survey_answer','grade_held','stt_failed') NOT NULL;--> statement-breakpoint
ALTER TABLE `takes` MODIFY COLUMN `status` enum('graded','pending','retry') NOT NULL;--> statement-breakpoint
ALTER TABLE `refresh_tokens` ADD `rotatedAt` timestamp;--> statement-breakpoint
ALTER TABLE `takes` ADD `clientKey` varchar(64);--> statement-breakpoint
ALTER TABLE `takes` ADD `gradeAttempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `takes` ADD `gradedAt` timestamp;--> statement-breakpoint
ALTER TABLE `takes` ADD `heldAt` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `excludeFromMetrics` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `takes` ADD CONSTRAINT `takes_user_client_key_idx` UNIQUE(`userId`,`clientKey`);--> statement-breakpoint
CREATE INDEX `takes_status_idx` ON `takes` (`status`,`createdAt`);--> statement-breakpoint
UPDATE `takes` SET `gradedAt` = `createdAt` WHERE `status` = 'graded' AND `gradedAt` IS NULL;
