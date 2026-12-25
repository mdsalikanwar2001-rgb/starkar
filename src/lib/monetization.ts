import type { AppSettings } from './types';

export const DEFAULT_MONETIZATION = {
  enabled: true,
  minViews: 99,
  minReels: 16,
  minLikes: 50,
  viewsPerPayout: 1000,
  payoutAmount: 50,
};

export function resolveMonetizationConfig(settings?: Partial<AppSettings> | null) {
  const minViews =
    typeof settings?.monetizationMinViews === 'number' && settings.monetizationMinViews >= 0
      ? settings.monetizationMinViews
      : DEFAULT_MONETIZATION.minViews;
  const minReels =
    typeof settings?.monetizationMinReels === 'number' && settings.monetizationMinReels >= 0
      ? settings.monetizationMinReels
      : DEFAULT_MONETIZATION.minReels;
  const minLikes =
    typeof settings?.monetizationMinLikes === 'number' && settings.monetizationMinLikes >= 0
      ? settings.monetizationMinLikes
      : DEFAULT_MONETIZATION.minLikes;
  const viewsPerPayout =
    typeof settings?.monetizationViewsPerPayout === 'number' && settings.monetizationViewsPerPayout > 0
      ? settings.monetizationViewsPerPayout
      : DEFAULT_MONETIZATION.viewsPerPayout;
  const payoutAmount =
    typeof settings?.monetizationPayoutAmount === 'number' && settings.monetizationPayoutAmount >= 0
      ? settings.monetizationPayoutAmount
      : DEFAULT_MONETIZATION.payoutAmount;
  const enabled = settings?.monetizationEnabled !== false;

  const defaultAnnouncement = `Monetization shuru karne ke liye ye task poore karein: kam se kam ${minViews} unique views, ${minReels} reels upload, aur ${minLikes} total likes complete karein. Saath hi apna profile aur UPI QR / UPI ID add karein. Task poora hone ke baad aap monetization ke liye apply kar sakte hain — approval ke baad har ${viewsPerPayout} views par ₹${payoutAmount} milenge.`;

  const announcement = settings?.monetizationAnnouncement?.trim() || defaultAnnouncement;

  return {
    enabled,
    minViews,
    minReels,
    minLikes,
    viewsPerPayout,
    payoutAmount,
    announcement,
  };
}
