CREATE TABLE IF NOT EXISTS `activity_events` (
	`id` varchar(24) NOT NULL,
	`projectId` varchar(24),
	`sessionId` varchar(24),
	`commandId` varchar(24),
	`kind` varchar(64) NOT NULL,
	`title` varchar(180) NOT NULL,
	`detail` text,
	`actorId` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `activity_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `approval_requests` (
	`id` varchar(24) NOT NULL,
	`projectId` varchar(24) NOT NULL,
	`commandId` varchar(24),
	`type` varchar(80) NOT NULL,
	`summary` text NOT NULL,
	`status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`requestedBy` int NOT NULL,
	`decidedBy` int,
	`reason` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`decidedAt` timestamp,
	CONSTRAINT `approval_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `evidence` (
	`id` varchar(24) NOT NULL,
	`projectId` varchar(24) NOT NULL,
	`kind` varchar(64) NOT NULL,
	`label` varchar(180) NOT NULL,
	`uri` text,
	`metadata` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `evidence_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `projects` (
	`id` varchar(24) NOT NULL,
	`slug` varchar(64) NOT NULL,
	`name` varchar(120) NOT NULL,
	`rootPath` varchar(512),
	`repoUrl` varchar(512),
	`branch` varchar(160) NOT NULL DEFAULT 'main',
	`status` enum('active','blocked','archived') NOT NULL DEFAULT 'active',
	`createdBy` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `projects_slug_unique` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `terminal_commands` (
	`id` varchar(24) NOT NULL,
	`sessionId` varchar(24),
	`projectId` varchar(24) NOT NULL,
	`command` text NOT NULL,
	`cwd` varchar(512) NOT NULL DEFAULT '.',
	`status` enum('queued','awaiting_approval','running','completed','stopped','failed','rejected') NOT NULL DEFAULT 'queued',
	`output` text NOT NULL,
	`exitCode` int,
	`requestedBy` int NOT NULL,
	`approvedBy` int,
	`startedAt` timestamp,
	`finishedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `terminal_commands_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `workspace_sessions` (
	`id` varchar(24) NOT NULL,
	`projectId` varchar(24) NOT NULL,
	`status` enum('idle','observing','running','manual','stopped') NOT NULL DEFAULT 'idle',
	`createdBy` int NOT NULL,
	`connectedAt` timestamp NOT NULL DEFAULT (now()),
	`lastSeenAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `workspace_sessions_id` PRIMARY KEY(`id`)
);
