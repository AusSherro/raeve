import type { Found } from './read-product';

interface Variant {
  id: number;
  price?: number;
  options?: string[];
  featured_image?: { src?: string } | null;
}

/** What Shopify shops publish about a product, prices in cents. */
interface ShopifyProduct {
  title?: string;
  vendor?: string;
  type?: string;
  description?: string;
  price?: number;
  price_varies?: boolean;
  images?: string[];
  options?: (string | { name?: string })[];
  variants?: Variant[];
}

/**
 * Where a Shopify shop publishes a product's data, or undefined for other
 * shops. https://shopify.dev/docs/api/ajax/reference/product
 */
export function shopifyDataUrl(html: string, pageUrl: URL): URL | undefined {
  if (!/cdn\.shopify\.com|\/cdn\/shop\/|Shopify\.shop\b/.test(html)) {
    return undefined;
  }
  // Shops with several languages or countries put them first: /en-au/products
  const [, locale = '', handle] =
    /^(\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:collections\/[^/]+\/)?products\/([^/]+)/i.exec(
      pageUrl.pathname,
    ) ?? [];
  if (!handle) return undefined;
  return new URL(`${locale}/products/${handle}.js`, pageUrl.origin);
}

export function readShopify(
  data: unknown,
  html: string,
  pageUrl: URL,
): Found | null {
  if (typeof data !== 'object' || data === null || !('variants' in data)) {
    return null;
  }
  const product = data as ShopifyProduct;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const linked = pageUrl.searchParams.get('variant');
  const chosen = variants.find(({ id }) => String(id) === linked);

  /** An option's value, if the link or the shop leaves only one. */
  const option = (name: RegExp, from: Variant[]) => {
    const index = (product.options ?? []).findIndex((entry) =>
      name.test((typeof entry === 'string' ? entry : entry.name) ?? ''),
    );
    const values = new Set(from.map(({ options }) => options?.[index]));
    return index >= 0 && values.size === 1 ? [...values][0] : undefined;
  };

  const cents =
    chosen?.price ?? (product.price_varies ? undefined : product.price);
  return {
    name: product.title,
    brand: product.vendor,
    category: product.type,
    color: option(/^colou?r|^farbe|^couleur/i, chosen ? [chosen] : variants),
    // The variant in a link often has a size nobody chose, so it isn't read.
    size: option(/^size|^gr[öo][ßs]e|^taille/i, variants),
    description: product.description,
    offer:
      typeof cents === 'number' && cents > 0
        ? { price: cents / 100, currency: activeCurrency(html) }
        : undefined,
    images: [chosen?.featured_image?.src, ...(product.images ?? [])].filter(
      (src): src is string => typeof src === 'string',
    ),
  };
}

const activeCurrency = (html: string) =>
  /Shopify\.currency\s*=\s*\{\s*"active"\s*:\s*"([A-Z]{3})"/.exec(html)?.[1];
