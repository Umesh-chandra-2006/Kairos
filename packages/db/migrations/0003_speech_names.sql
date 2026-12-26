ALTER TABLE `users` ADD `consentVersion` int DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `speechNames` json;