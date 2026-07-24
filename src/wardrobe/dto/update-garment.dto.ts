import { GarmentColor } from '../garment-color.enum';
import type { GarmentTags } from '../garment-tags';
import { Observable } from 'rxjs';
import { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';

export interface UpdateGarmentDto {
  name?: string;
  category?: string;
  brand?: string;
  color?: GarmentColor;
  size?: string;
  notes?: string;
  purchasePrice?: number;
  tags?: GarmentTags;
  photo$?: Observable<MultipartFileStream>;
  nobgPhoto$?: Observable<MultipartFileStream>;
}
