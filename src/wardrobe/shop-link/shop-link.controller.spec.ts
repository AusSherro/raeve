import type { Response } from 'express';
import type { I18nContext } from 'nestjs-i18n';
import { ShopLinkController } from './shop-link.controller';
import { ShopLinkError, type ShopLinkService } from './shop-link.service';

describe('ShopLinkController', () => {
  const read = jest.fn();
  const controller = new ShopLinkController({
    read,
  } as unknown as ShopLinkService);
  const i18n = {
    t: (key: string, options?: { args: object }) =>
      [key, ...Object.values(options?.args ?? {})].join(' '),
  } as unknown as I18nContext;
  const response = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
  };

  it('says which shop and currency the details are from', async () => {
    read.mockResolvedValue({ shop: 'shop.com', currency: 'AUD', images: [] });
    const res = response();
    await controller.read({ link: 'x' }, res as unknown as Response, i18n);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'lang.SHOP_LINK_DONE shop.com lang.SHOP_LINK_CURRENCY AUD',
      }),
    );
  });

  it('explains what went wrong', async () => {
    read.mockRejectedValue(new ShopLinkError('blocked'));
    const res = response();
    await controller.read({}, res as unknown as Response, i18n);
    expect(read).toHaveBeenLastCalledWith('');
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      problem: 'blocked',
      message: 'lang.SHOP_LINK_BLOCKED',
    });
  });
});
