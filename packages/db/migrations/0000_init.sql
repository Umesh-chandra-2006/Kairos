CREATE TABLE `courses` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(160) NOT NULL,
	`order` int NOT NULL,
	CONSTRAINT `courses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`type` enum('app_open','record','grade','retry','replay','survey_answer') NOT NULL,
	`date` varchar(10) NOT NULL,
	`takeId` int,
	`meta` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `lessons` (
	`id` int AUTO_INCREMENT NOT NULL,
	`unitId` int NOT NULL,
	`order` int NOT NULL,
	`promptTemplate` text NOT NULL,
	CONSTRAINT `lessons_id` PRIMARY KEY(`id`),
	CONSTRAINT `lessons_unit_order_idx` UNIQUE(`unitId`,`order`)
);
--> statement-breakpoint
CREATE TABLE `progress` (
	`userId` int NOT NULL,
	`courseId` int NOT NULL,
	`currentUnitId` int,
	`xp` int NOT NULL DEFAULT 0,
	`streak` int NOT NULL DEFAULT 0,
	`longestStreak` int NOT NULL DEFAULT 0,
	`freezesRemaining` int NOT NULL DEFAULT 1,
	`lastActiveDate` varchar(10),
	`lastFreezeRefill` varchar(10),
	CONSTRAINT `progress_userId_courseId_pk` PRIMARY KEY(`userId`,`courseId`)
);
--> statement-breakpoint
CREATE TABLE `refresh_tokens` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`tokenHash` varchar(128) NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`revokedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `refresh_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `refresh_tokens_hash_idx` UNIQUE(`tokenHash`)
);
--> statement-breakpoint
CREATE TABLE `takes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`lessonId` int NOT NULL,
	`unitId` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`status` enum('graded','retry') NOT NULL,
	`retryReason` varchar(40),
	`transcript` text NOT NULL,
	`durationSec` real NOT NULL,
	`wpm` real,
	`fillers` int,
	`pauses` int,
	`contentBand` enum('needs_work','solid','strong'),
	`structureBand` enum('needs_work','solid','strong'),
	`deliveryBand` enum('needs_work','solid','strong'),
	`actionItem` varchar(400),
	`xpAwarded` int NOT NULL DEFAULT 0,
	`audioKey` varchar(255),
	`audioMime` varchar(80),
	`audioDeletedAt` timestamp,
	`asrModel` varchar(120),
	`llmModel` varchar(160),
	`llmPromptTokens` int,
	`llmCompletionTokens` int,
	`llmCostUsd` real,
	`gradeMs` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `takes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `units` (
	`id` int AUTO_INCREMENT NOT NULL,
	`courseId` int NOT NULL,
	`order` int NOT NULL,
	`skill` varchar(160) NOT NULL,
	`tip` text NOT NULL,
	`rubric` text NOT NULL,
	CONSTRAINT `units_id` PRIMARY KEY(`id`),
	CONSTRAINT `units_course_order_idx` UNIQUE(`courseId`,`order`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` int AUTO_INCREMENT NOT NULL,
	`email` varchar(320) NOT NULL,
	`passwordHash` varchar(255) NOT NULL,
	`name` varchar(120) NOT NULL,
	`cohortGroup` enum('A','B'),
	`reminderTime` varchar(5),
	`timezone` varchar(64) NOT NULL DEFAULT 'Asia/Kolkata',
	`consentAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_idx` UNIQUE(`email`)
);
--> statement-breakpoint
ALTER TABLE `events` ADD CONSTRAINT `events_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lessons` ADD CONSTRAINT `lessons_unitId_units_id_fk` FOREIGN KEY (`unitId`) REFERENCES `units`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `progress` ADD CONSTRAINT `progress_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `progress` ADD CONSTRAINT `progress_courseId_courses_id_fk` FOREIGN KEY (`courseId`) REFERENCES `courses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `progress` ADD CONSTRAINT `progress_currentUnitId_units_id_fk` FOREIGN KEY (`currentUnitId`) REFERENCES `units`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `takes` ADD CONSTRAINT `takes_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `takes` ADD CONSTRAINT `takes_lessonId_lessons_id_fk` FOREIGN KEY (`lessonId`) REFERENCES `lessons`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `takes` ADD CONSTRAINT `takes_unitId_units_id_fk` FOREIGN KEY (`unitId`) REFERENCES `units`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `units` ADD CONSTRAINT `units_courseId_courses_id_fk` FOREIGN KEY (`courseId`) REFERENCES `courses`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `events_user_type_idx` ON `events` (`userId`,`type`,`date`);--> statement-breakpoint
CREATE INDEX `events_type_date_idx` ON `events` (`type`,`date`);--> statement-breakpoint
CREATE INDEX `refresh_tokens_user_idx` ON `refresh_tokens` (`userId`);--> statement-breakpoint
CREATE INDEX `takes_user_date_idx` ON `takes` (`userId`,`date`);--> statement-breakpoint
CREATE INDEX `takes_user_unit_idx` ON `takes` (`userId`,`unitId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `takes_created_idx` ON `takes` (`createdAt`);