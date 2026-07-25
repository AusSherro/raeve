export enum GarmentStatus {
  AVAILABLE = 'available',
  LAUNDRY = 'laundry',
  PACKED = 'packed',
  LENT = 'lent',
}

export const GARMENT_STATUSES: GarmentStatus[] = Object.values(GarmentStatus);
