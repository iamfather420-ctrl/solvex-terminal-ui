ALTER TABLE `customer_problems` ADD COLUMN `sourceSystem` varchar(16) NULL;
--> statement-breakpoint
ALTER TABLE `customer_problems` ADD COLUMN `sourceProblemId` varchar(64) NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_problems_source_identity_uq` ON `customer_problems` (`tenantId`, `sourceSystem`, `sourceProblemId`);