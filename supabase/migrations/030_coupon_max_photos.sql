-- 030_coupon_max_photos.sql — Add photo limit to coupons (tracked across purchases)
-- max_photos: maximum photos the coupon covers (null = unlimited)
-- used_photos: how many photos have been covered so far (incremented each purchase)

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS max_photos INT DEFAULT NULL;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS used_photos INT NOT NULL DEFAULT 0;
