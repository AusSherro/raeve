import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Request } from 'express';
import { LookBookService } from '../look-book/look-book.service';
import { InjectRepository } from '@mikro-orm/nestjs';
import { File } from '../dal/entity/file.entity';
import { Garment } from '../dal/entity/garment.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { EntityRepository } from '@mikro-orm/core';

export interface OpenGraphTagValues {
  ogUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
}

@Injectable()
export class OpenGraphService {
  constructor(
    private readonly lookBookService: LookBookService,
    @InjectRepository(File)
    private readonly fileRepository: EntityRepository<File>,
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    @InjectRepository(Outfit)
    private readonly outfitRepository: EntityRepository<Outfit>,
  ) {}

  /**
   * Draw a picture of the given entity, so that the Share
   * action can hand a real image to the native share sheet.
   */
  public async getShareCard(
    shareableId: string,
    type: string,
  ): Promise<Buffer> {
    switch (type) {
      case 'file':
        return this.fileShareCard(shareableId);
      case 'garment':
        return this.garmentShareCard(shareableId);
      case 'outfit':
        return this.outfitShareCard(shareableId);
      default:
        throw new BadRequestException('Invalid share type');
    }
  }

  private async fileShareCard(shareableId: string): Promise<Buffer> {
    const file = await this.fileRepository.findOne({ shareableId });
    if (!file) throw new NotFoundException('File not found');
    return this.lookBookService.drawPhoto(file.fileName);
  }

  private async garmentShareCard(shareableId: string): Promise<Buffer> {
    const garment = await this.garmentRepository.findOne(
      { shareableId },
      { populate: ['photo'] },
    );
    if (!garment) throw new NotFoundException('Garment not found');
    return this.lookBookService.drawGarment(garment);
  }

  private async outfitShareCard(shareableId: string): Promise<Buffer> {
    const outfit = await this.outfitRepository.findOne(
      { shareableId },
      { populate: ['garments', 'garments.photo'] },
    );
    if (!outfit) throw new NotFoundException('Outfit not found');
    return this.lookBookService.drawOutfit(outfit, {
      style: 'sunlight',
      title: outfit.name,
    });
  }

  public async getShareableTagValues(
    shareableId: string,
    type: string,
    req: Request,
  ) {
    switch (type) {
      case 'file':
        return this.fileTagValues(shareableId, req);
      case 'garment':
        return this.garmentTagValues(shareableId, req);
      case 'outfit':
        return this.outfitTagValues(shareableId, req);
      default:
        throw new BadRequestException('Invalid share type');
    }
  }

  /** The picture that messaging apps show beside a link. */
  private cardUrl(shareableId: string, type: string, req: Request): string {
    return `${req.protocol}://${req.get('host')}/share/card?shareableId=${shareableId}&type=${type}`;
  }

  private async fileTagValues(shareableId: string, req: Request) {
    const file = await this.fileRepository.findOne(
      { shareableId },
      {
        populate: ['createdBy'],
      },
    );
    if (!file) throw new NotFoundException('File not found');
    const createdBy = await file.createdBy?.load();
    return {
      ogUrl: `${req.protocol}://${req.get('host')}/share?shareableId=${shareableId}&type=file`,
      ogTitle: file.fileName,
      ...(createdBy && {
        ogDescription: `From ${createdBy.email ?? createdBy.firstName}`,
      }),
      ogImage: this.cardUrl(shareableId, 'file', req),
      file,
      createdBy,
    };
  }

  private async garmentTagValues(shareableId: string, req: Request) {
    const garment = await this.garmentRepository.findOne(
      { shareableId },
      { populate: ['owner', 'photo'] },
    );
    if (!garment) throw new NotFoundException('Garment not found');
    const createdBy = await garment.owner?.load();
    return {
      ogUrl: `${req.protocol}://${req.get('host')}/share?shareableId=${shareableId}&type=garment`,
      ogTitle: garment.name || garment.category,
      ...(createdBy && {
        ogDescription: `From ${createdBy.email ?? createdBy.firstName}`,
      }),
      ogImage: this.cardUrl(shareableId, 'garment', req),
      garment,
      createdBy,
    };
  }

  private async outfitTagValues(shareableId: string, req: Request) {
    const outfit = await this.outfitRepository.findOne(
      { shareableId },
      { populate: ['owner', 'garments', 'garments.photo'] },
    );
    if (!outfit) throw new NotFoundException('Outfit not found');
    const createdBy = await outfit.owner?.load();
    return {
      ogUrl: `${req.protocol}://${req.get('host')}/share?shareableId=${shareableId}&type=outfit`,
      ogTitle: outfit.name || 'Outfit',
      ...(createdBy && {
        ogDescription: `From ${createdBy.email ?? createdBy.firstName}`,
      }),
      ...(outfit.garments.length && {
        ogImage: this.cardUrl(shareableId, 'outfit', req),
      }),
      outfit,
      createdBy,
    };
  }
}
