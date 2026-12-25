import { GarmentColor } from '../garment-color.enum';
import { GarmentStatus } from '../garment-status.enum';
import type { GarmentTags } from '../garment-tags';
import { Observable } from 'rxjs';
import { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';

export interface UpdateGarmentDto {
  name?: string;
  category?: string;
  brand?: string;
  color?: GarmentColor;
  size?: string;
  fabric?: string;
  notes?: string;
  purchasePrice?: number;
  /** YYYY-MM-DD */
  purchasedAt?: string;
  status?: GarmentStatus;
  wishlist?: boolean;
  shared?: boolean;
  tags?: GarmentTags;
  photo$?: Observable<MultipartFileStream>;
  nobgPhoto$?: Observable<MultipartFileStream>;
}
