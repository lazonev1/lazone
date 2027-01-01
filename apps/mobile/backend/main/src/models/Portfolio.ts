import type { Timestamp } from 'firebase/firestore';

export interface PortfolioImage {
  id: string;
  image: string;
  caption: string;
}

/** portfolios/{providerId}: one public record per provider. */
export interface Portfolio {
  userId: string;
  portfolioImages: PortfolioImage[];
  updatedAt: Timestamp;
}
