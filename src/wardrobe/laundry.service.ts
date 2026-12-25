import { EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable } from '@nestjs/common';
import { Garment } from '../dal/entity/garment.entity';
import type { LaundryRules } from '../dal/entity/wardrobe-settings.entity';
import { ProfileService } from '../profile/profile.service';
import { GarmentStatus } from './garment-status.enum';
import { withVisibility } from './garment-visibility';
import { changeStatus, isDueForWash } from './laundry';
import { SettingsService } from './settings.service';

/** Counts wears and moves garments to the laundry once they are due. */
@Injectable()
export class LaundryService {
  constructor(
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    private readonly settingsService: SettingsService,
    private readonly profileService: ProfileService,
  ) {}

  async getRules(userId?: number): Promise<LaundryRules> {
    return (await this.settingsService.find(userId))?.laundryRules ?? {};
  }

  /**
   * Each garment follows its owner's rules, so a shared one moves at the same
   * point whoever wears it. Returns whether a garment is due.
   */
  async dueCheck(garments: Garment[]): Promise<(garment: Garment) => boolean> {
    const rules = new Map<number | undefined, LaundryRules>();
    for (const ownerId of new Set(garments.map((g) => g.owner?.id))) {
      rules.set(ownerId, await this.getRules(ownerId));
    }
    return (garment) => isDueForWash(garment, rules.get(garment.owner?.id));
  }

  async saveRules(rules: LaundryRules, userId?: number): Promise<void> {
    await this.settingsService.save({ laundryRules: rules }, userId);
  }

  findInLaundry(userId?: number): Promise<Garment[]> {
    return this.garmentRepository.find(
      withVisibility(
        { status: GarmentStatus.LAUNDRY, wishlist: false },
        this.profileService.isEnabled(),
        userId,
      ),
      { populate: ['photo'], orderBy: { category: 'ASC', id: 'ASC' } },
    );
  }

  /** Count one wear each. Only available garments move: a packed or lent one
   *  stays put and is checked again when it is unpacked. */
  async wearAdded(garments: Garment[]): Promise<void> {
    if (!garments.length) return;
    const isDue = await this.dueCheck(garments);
    for (const garment of garments) {
      garment.wearsSinceWash += 1;
      if (garment.status === GarmentStatus.AVAILABLE && isDue(garment)) {
        changeStatus(garment, GarmentStatus.LAUNDRY);
      }
    }
    await this.garmentRepository.getEntityManager().flush();
  }

  /** Take back a wear that was marked by mistake, along with the laundry move
   *  it caused. */
  async wearRemoved(garments: Garment[]): Promise<void> {
    if (!garments.length) return;
    const isDue = await this.dueCheck(garments);
    for (const garment of garments) {
      if (garment.wearsSinceWash === 0) continue;
      const wasDue = isDue(garment);
      garment.wearsSinceWash -= 1;
      if (
        garment.status === GarmentStatus.LAUNDRY &&
        wasDue &&
        !isDue(garment)
      ) {
        // Not washed, so keep the remaining wears.
        garment.status = GarmentStatus.AVAILABLE;
      }
    }
    await this.garmentRepository.getEntityManager().flush();
  }

  /** Mark everything in the laundry as clean. Returns how many there were. */
  async markAllClean(userId?: number): Promise<number> {
    const garments = await this.findInLaundry(userId);
    for (const garment of garments) {
      changeStatus(garment, GarmentStatus.AVAILABLE);
    }
    await this.garmentRepository.getEntityManager().flush();
    return garments.length;
  }
}
