import { EntityManager } from '@mikro-orm/core';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { File } from '../../dal/entity/file.entity';
import { User } from '../../dal/entity/user.entity';
import { FileService } from '../file-service.abstract';
import { FileController } from './file.controller';
import { AuthService } from '../../auth/auth.service';

describe('FileController', () => {
  let controller: FileController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FileController],
      providers: [
        JwtService,
        {
          provide: FileService,
          useValue: {
            storeImageFromFileUpload: jest.fn(),
            delete: jest.fn(),
            deleteById: jest.fn(),
            get: jest.fn(),
            getByShareableId: jest.fn(),
            getWatermark: jest.fn(),
            versionOf: jest.fn().mockResolvedValue('7'),
            thumbFileName: (name: string) => `thumb-${name}`,
            getOrCreateThumbnail: jest.fn(),
          },
        },
        ConfigService,
        {
          provide: AuthService,
          useValue: { verifyPwf: jest.fn() },
        },
        {
          provide: getRepositoryToken(File),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            persistAndFlush: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(User),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            persistAndFlush: jest.fn(),
          },
        },
        {
          provide: EntityManager,
          useValue: {
            query: jest.fn(),
            // you can mock other functions inside
            // the entity manager object, my case only needed query method
          },
        },
      ],
    }).compile();

    controller = module.get<FileController>(FileController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('does not send a picture that the browser already has', async () => {
    const service = controller['fileService'];
    const response = {
      req: { fresh: true },
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      end: jest.fn(),
    };
    await controller.thumb('a.webp', response as unknown as Response);
    expect(jest.spyOn(service, 'versionOf')).toHaveBeenCalledWith(
      'thumb-a.webp',
    );
    expect(response.setHeader).toHaveBeenCalledWith('ETag', '"7"');
    expect(response.status).toHaveBeenCalledWith(304);
    expect(jest.spyOn(service, 'getOrCreateThumbnail')).not.toHaveBeenCalled();
  });
});
