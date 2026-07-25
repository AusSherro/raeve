import { GarmentColor } from '../garment-color.enum';
import { GarmentStatus } from '../garment-status.enum';

export type GarmentSort =
  | 'newest'
  | 'oldest'
  | 'name'
  | 'price_high'
  | 'price_low'
  | 'most_worn'
  | 'least_worn'
  | 'never_worn';

export interface SearchGarmentDto {
  keyword?: string;
  category?: string;
  color?: GarmentColor;
  brand?: string;
  size?: string;
  tag?: string;
  status?: GarmentStatus;
  wishlist?: string;
  sort?: GarmentSort;
}
