-- How an expense was paid (cash / bank) and which bank, for the PKO statement check.
-- Existing expenses keep method NULL ("unknown").
ALTER TABLE `Expense`
    ADD COLUMN `method` ENUM('CASH', 'BANK') NULL,
    ADD COLUMN `bank` ENUM('NONE', 'PKO', 'CA') NOT NULL DEFAULT 'NONE';
