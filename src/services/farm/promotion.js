// Divine's temporary 20% promotion. Expires exactly 14 days after launch.
export const PROMOTION_END_AT = Date.parse('2027-01-12T02:08:00-05:00');
export const isPromotionActive = (now = Date.now()) => now < PROMOTION_END_AT;
export const promotionalPrice = (amount, now = Date.now()) =>
  Math.round(amount * (isPromotionActive(now) ? 0.8 : 1) * 100) / 100;
export const promotionLabel = (now = Date.now()) =>
  isPromotionActive(now) ? '💗 **Limited-time promotion: 20% OFF — ends January 12, 2027 at 2:08 AM EST.**\n' : '';
