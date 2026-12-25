import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Request } from 'express';
import { FileUrlService } from '../file/file-url/file-url.service';
import { FileService } from '../file/file-service.abstract';
import { InjectRepository } from '@mikro-orm/nestjs';
import { File } from '../dal/entity/file.entity';
import { Garment } from '../dal/entity/garment.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { EntityManager, EntityRepository } from '@mikro-orm/core';

export interface OpenGraphTagValues {
  ogUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
}

@Injectable()
export class OpenGraphService {
  constructor(
    private readonly fileUrlService: FileUrlService,
    private readonly fileService: FileService,
    @InjectRepository(File)
    private readonly fileRepository: EntityRepository<File>,
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    @InjectRepository(Outfit)
    private readonly outfitRepository: EntityRepository<Outfit>,
    private readonly em: EntityManager,
  ) {}

  /**
   * Build a shareable poster image (PNG buffer) for the given entity so the
   * Share action can hand a real image to the native share sheet.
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
    const image = await this.fileService.getBufferPreferNobg(file.fileName);
    return this.fileService.composeShareCard({
      title: file.fileName,
      images: image ? [image] : [],
    });
  }

  private async garmentShareCard(shareableId: string): Promise<Buffer> {
    const garment = await this.garmentRepository.findOne(
      { shareableId },
      { populate: ['photo'] },
    );
    if (!garment) throw new NotFoundException('Garment not found');
    const images: Buffer[] = [];
    if (garment.photo) {
      const image = await this.fileService.getBufferPreferNobg(
        garment.photo.fileName,
      );
      if (image) images.push(image);
    }
    return this.fileService.composeShareCard({
      title: garment.name || garment.category,
      eyebrow: garment.category,
      subtitle: garment.brand,
      images,
    });
  }

  private async outfitShareCard(shareableId: string): Promise<Buffer> {
    const outfit = await this.outfitRepository.findOne(
      { shareableId },
      { populate: ['garments', 'garments.photo'] },
    );
    if (!outfit) throw new NotFoundException('Outfit not found');
    const images: Buffer[] = [];
    for (const garment of outfit.garments.getItems()) {
      if (!garment.photo) continue;
      const image = await this.fileService.getBufferPreferNobg(
        garment.photo.fileName,
      );
      if (image) images.push(image);
      if (images.length >= 4) break;
    }
    return this.fileService.composeShareCard({
      title: outfit.name || 'Outfit',
      eyebrow: 'Outfit',
      images,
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
      ogImage: this.fileUrlService.getWatermarkedFileUrl(shareableId, req),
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
    const ogImage = garment.photo
      ? this.fileUrlService.getWatermarkedFileUrl(
          garment.photo.shareableId!,
          req,
        )
      : undefined;
    return {
      ogUrl: `${req.protocol}://${req.get('host')}/share?shareableId=${shareableId}&type=garment`,
      ogTitle: garment.name || garment.category,
      ...(createdBy && {
        ogDescription: `From ${createdBy.email ?? createdBy.firstName}`,
      }),
      ...(ogImage && { ogImage }),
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
    const firstPhotoGarment = outfit.garments.getItems().find((g) => g.photo);
    const ogImage = firstPhotoGarment?.photo
      ? this.fileUrlService.getWatermarkedFileUrl(
          firstPhotoGarment.photo.shareableId!,
          req,
        )
      : undefined;
    return {
      ogUrl: `${req.protocol}://${req.get('host')}/share?shareableId=${shareableId}&type=outfit`,
      ogTitle: outfit.name || 'Outfit',
      ...(createdBy && {
        ogDescription: `From ${createdBy.email ?? createdBy.firstName}`,
      }),
      ...(ogImage && { ogImage }),
      outfit,
      createdBy,
    };
  }
}
