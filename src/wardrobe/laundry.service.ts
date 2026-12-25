import { EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable } from '@nestjs/common';
import { Garment } from '../dal/entity/garment.entity';
import type { LaundryRules } from '../dal/entity/wardrobe-settings.entity';
import { GarmentStatus } from './garment-status.enum';
import { changeStatus, isDueForWash } from './laundry';
import { SettingsService } from './settings.service';

/** Counts wears and moves garments to the laundry once they are due. */
@Injectable()
export class LaundryService {
  constructor(
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    private readonly settingsService: SettingsService,
  ) {}

  async getRules(userId?: number): Promise<LaundryRules> {
    return (await this.settingsService.find(userId))?.laundryRules ?? {};
  }

  async saveRules(rules: LaundryRules, userId?: number): Promise<void> {
    await this.settingsService.save({ laundryRules: rules }, userId);
  }

  findInLaundry(userId?: number): Promise<Garment[]> {
    return this.garmentRepository.find(
      {
        owner: userId != null ? { id: userId } : null,
        status: GarmentStatus.LAUNDRY,
        wishlist: false,
      },
      { populate: ['photo'], orderBy: { category: 'ASC', id: 'ASC' } },
    );
  }

  /** Count one wear each. Only available garments move: a packed or lent one
   *  stays put and is checked again when it is unpacked. */
  async wearAdded(garments: Garment[], userId?: number): Promise<void> {
    if (!garments.length) return;
    const rules = await this.getRules(userId);
    for (const garment of garments) {
      garment.wearsSinceWash += 1;
      if (
        garment.status === GarmentStatus.AVAILABLE &&
        isDueForWash(garment, rules)
      ) {
        changeStatus(garment, GarmentStatus.LAUNDRY);
      }
    }
    await this.garmentRepository.getEntityManager().flush();
  }

  /** Take back a wear that was marked by mistake, along with the laundry move
   *  it caused. */
  async wearRemoved(garments: Garment[], userId?: number): Promise<void> {
    if (!garments.length) return;
    const rules = await this.getRules(userId);
    for (const garment of garments) {
      if (garment.wearsSinceWash === 0) continue;
      const wasDue = isDueForWash(garment, rules);
      garment.wearsSinceWash -= 1;
      if (
        garment.status === GarmentStatus.LAUNDRY &&
        wasDue &&
        !isDueForWash(garment, rules)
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
