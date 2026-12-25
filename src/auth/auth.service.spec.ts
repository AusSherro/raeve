import { EntityManager } from '@mikro-orm/core';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { ConfigService } from '@nestjs/config';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { User } from '../dal/entity/user.entity';
import { EmailService } from '../email/email.service';
import { AuthService } from './auth.service';
import { ResetPasswordDto } from './dto/resetPassword.dto';

describe('AuthService', () => {
  let service: AuthService;
  let userRepository: {
    findOne: jest.Mock;
    findOneOrFail: jest.Mock;
  };
  let passwordResetRepository: {
    create: jest.Mock;
  };
  let entityManager: {
    persistAndFlush: jest.Mock;
  };

  const resetDetails: ResetPasswordDto = {
    email: 'user@example.com',
    resetCode: '123456',
    password: 'NewPassword1',
    confirmPassword: 'NewPassword1',
  };

  beforeEach(async () => {
    userRepository = {
      findOne: jest.fn(),
      findOneOrFail: jest.fn(),
    };
    passwordResetRepository = {
      create: jest.fn(),
    };
    entityManager = {
      persistAndFlush: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'dummyaccesstoken',
        }),
      ],
      providers: [
        AuthService,
        ConfigService,
        {
          provide: EmailService,
          useValue: {
            sendEmailFromPrimaryAddress: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(User),
          useValue: userRepository,
        },
        {
          provide: getRepositoryToken(PasswordReset),
          useValue: passwordResetRepository,
        },
        {
          provide: EntityManager,
          useValue: entityManager,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('resetPassword', () => {
    it('rejects a reset for an unknown user', async () => {
      userRepository.findOne.mockResolvedValue(null);

      await expect(service.resetPassword(resetDetails)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rejects an incorrect reset code', async () => {
      const passwordReset = {
        pin: '654321',
        expiresAt: new Date(Date.now() + 60_000),
        used: false,
      };
      userRepository.findOne.mockResolvedValue({
        password: 'old-password-hash',
        passwordReset: { load: jest.fn().mockResolvedValue(passwordReset) },
      });

      await expect(service.resetPassword(resetDetails)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(entityManager.persistAndFlush).not.toHaveBeenCalled();
    });

    it('rejects an expired reset code', async () => {
      const passwordReset = {
        pin: resetDetails.resetCode,
        expiresAt: new Date(Date.now() - 1),
        used: false,
      };
      userRepository.findOne.mockResolvedValue({
        password: 'old-password-hash',
        passwordReset: { load: jest.fn().mockResolvedValue(passwordReset) },
      });

      await expect(service.resetPassword(resetDetails)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(entityManager.persistAndFlush).not.toHaveBeenCalled();
    });

    it('changes the password and consumes a valid reset code', async () => {
      const passwordReset = {
        pin: resetDetails.resetCode,
        expiresAt: new Date(Date.now() + 60_000),
        used: false,
      };
      const user = {
        password: 'old-password-hash',
        passwordReset: { load: jest.fn().mockResolvedValue(passwordReset) },
      };
      userRepository.findOne.mockResolvedValue(user);

      await service.resetPassword(resetDetails);

      expect(user.password).not.toBe('old-password-hash');
      expect(passwordReset.used).toBe(true);
      expect(entityManager.persistAndFlush).toHaveBeenCalledWith([
        user,
        passwordReset,
      ]);
    });
  });

  it('only accepts credentials belonging to the signed-in user', async () => {
    userRepository.findOne.mockResolvedValue(null);
    await expect(
      service.verifyCredentials(2, 'user@example.com', 'Password1'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(userRepository.findOne).toHaveBeenCalledWith({
      id: 2,
      email: 'user@example.com',
    });
  });

  it('refuses to change to an email address already in use', async () => {
    userRepository.findOne.mockResolvedValue({ id: 1 });
    await expect(
      service.changeEmail(2, 'user@example.com'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
