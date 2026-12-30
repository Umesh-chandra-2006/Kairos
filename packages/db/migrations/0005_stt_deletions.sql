CREATE TABLE `stt_deletions` (
	`transcriptId` varchar(64) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stt_deletions_transcriptId` PRIMARY KEY(`transcriptId`)
);
