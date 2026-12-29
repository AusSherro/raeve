import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import type { Response } from 'express';
import { I18nContext } from 'nestjs-i18n';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('index', () => {
    const visit = (locals: object) => {
      const res = {
        locals,
        setHeader: jest.fn(),
        redirect: jest.fn(),
        render: jest.fn(),
      };
      const i18n = { t: (key: string) => key } as unknown as I18nContext;
      appController.index(i18n, res as unknown as Response);
      return res;
    };

    it('shows the start page while there is nobody yet', () => {
      const res = visit({ profiles: [] });
      expect(res.render).toHaveBeenCalledWith('index', {
        pageTitle: 'lang.PAGE_TITLE_HOME',
      });
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('opens the wardrobe of the profile this device uses', () => {
      const res = visit({ profiles: [{}, {}], currentProfile: { id: 2 } });
      expect(res.redirect).toHaveBeenCalledWith('/wardrobe');
    });

    it('opens the wardrobe of whoever is signed in', () => {
      expect(visit({ user: {} }).redirect).toHaveBeenCalledWith('/wardrobe');
    });

    it('asks who is dressing on a device that has not chosen', () => {
      const res = visit({ profiles: [{}, {}] });
      expect(res.redirect).toHaveBeenCalledWith('/profiles');
    });
  });
});
