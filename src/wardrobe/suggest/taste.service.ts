import { EntityManager } from '@mikro-orm/core';
import { Injectable } from '@nestjs/common';
import { OutfitRating } from '../../dal/entity/outfit-rating.entity';
import { User } from '../../dal/entity/user.entity';
import { isSameOutfit, type RatedPiece } from './taste';

/** Taste changes, so only the latest ratings count. */
const MAX_RATINGS = 500;

/** Each person's thumbs up and down for suggested outfits. */
@Injectable()
export class TasteService {
  constructor(private readonly em: EntityManager) {}

  /** The latest ratings, newest first. */
  findRatings(userId: number | undefined): Promise<OutfitRating[]> {
    return this.em.find(
      OutfitRating,
      { owner: userId ?? null },
      { orderBy: { ratedAt: 'DESC', id: 'DESC' }, limit: MAX_RATINGS },
    );
  }

  count(userId: number | undefined): Promise<number> {
    return this.em.count(OutfitRating, { owner: userId ?? null });
  }

  /** Replace this person's opinion of an outfit. Undefined takes it back. */
  async rate(
    userId: number | undefined,
    pieces: RatedPiece[],
    liked: boolean | undefined,
  ): Promise<void> {
    await this.em.transactional(async (em) => {
      const ratings = await em.find(OutfitRating, { owner: userId ?? null });
      em.remove(ratings.filter((one) => isSameOutfit(one.pieces, pieces)));
      if (liked == null) return;
      em.persist(
        em.create(OutfitRating, {
          owner: userId != null ? em.getReference(User, userId) : undefined,
          liked,
          ratedAt: new Date(),
          pieces,
        }),
      );
    });
  }

  async forget(userId: number | undefined): Promise<void> {
    await this.em.nativeDelete(OutfitRating, { owner: userId ?? null });
  }
}
