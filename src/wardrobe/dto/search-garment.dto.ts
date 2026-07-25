import { GarmentColor } from '../garment-color.enum';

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
  sort?: GarmentSort;
}
