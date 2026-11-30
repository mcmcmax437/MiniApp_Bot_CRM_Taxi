-- Other income not tied to car rent (insurance payouts, damage compensation, etc.).
ALTER TABLE `Payment`
    MODIFY `type` ENUM('RENT', 'DEPOSIT', 'REFUND', 'FINE', 'DISCOUNT', 'SALE', 'OTHER') NOT NULL DEFAULT 'RENT';
