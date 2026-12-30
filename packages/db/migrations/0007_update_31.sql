ALTER TABLE `lessons` ADD `name` varchar(60) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `takes` ADD `wordlessMs` int;--> statement-breakpoint
ALTER TABLE `takes` ADD `wordlessAtMs` int;--> statement-breakpoint
ALTER TABLE `users` ADD `tourSeenAt` timestamp;