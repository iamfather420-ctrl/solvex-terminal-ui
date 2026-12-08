ALTER TABLE `workspace_sessions` MODIFY COLUMN `status` enum('idle','observing','running','paused','manual','stopped') NOT NULL DEFAULT 'idle';
