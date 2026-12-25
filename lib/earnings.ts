// What the platform keeps from each completed order, and the smallest payout a host can request.
// Used by the payout screen and the dashboard's Business Overview so both always agree.
// The fee is locked into each booking when it's made (orders.platform_fee_percent), so a future rate change never shrinks
// money a host already earned. Keep PLATFORM_FEE_PERCENT in step with public.current_platform_fee_percent() in the database.
export const PLATFORM_FEE_PERCENT = 20;
export const MIN_PAYOUT = 30;

// The rate a booking was made at.
export const feePercentOf = (order: { platform_fee_percent?: number | null }) =>
    order?.platform_fee_percent ?? PLATFORM_FEE_PERCENT;

// Promo discounts are platform-funded: the guest pays `total`, but the host is paid on the full price (total + the discount),
// so a promo never reduces what the host earns. `discount` is orders.discount_amount.
export const hostNetOf = (total: number, discount = 0, feePercent = PLATFORM_FEE_PERCENT) =>
    (total + (discount || 0)) * (1 - feePercent / 100);

// A booking's full price and the host's share of it, at the rate it was made at.
export const grossOfOrder = (o: any) => Number(o?.total || 0) + Number(o?.discount_amount || 0);
export const hostNetOfOrder = (o: any) => grossOfOrder(o) * (1 - feePercentOf(o) / 100);
