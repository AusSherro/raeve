import { type CareTip, careTips, readFibres } from './fabric';
import { isCare } from './shop-link/read-fabric';
import { categorySlot } from './suggest/describe-piece';

const HAT = /(?<!\p{L})(?:hats?|caps?|fedora|beret)(?!\p{L})/iu;

/**
 * How to look after a garment, going by its fabric. Empty when its notes
 * already say how, such as those copied from a shop.
 */
export function garmentCare(garment: {
  name?: string | null;
  category: string;
  fabric?: string | null;
  notes?: string | null;
}): CareTip[] {
  if (garment.notes?.split('\n').some(isCare)) return [];
  const slot = categorySlot(garment.category);
  const carried =
    slot === 'footwear' ||
    slot === 'bag' ||
    (slot === 'accessory' && HAT.test(garment.name ?? ''));
  return careTips(
    readFibres(garment.fabric),
    carried
      ? 'carried'
      : slot === 'outerwear' || slot === 'bottom'
        ? 'tailored'
        : 'clothes',
  );
}
