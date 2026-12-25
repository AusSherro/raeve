import { EntityManager, EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User } from '../dal/entity/user.entity';
import * as bcrypt from 'bcryptjs';
import { ChangePasswordDto } from './dto/changePassword.dto';
import { Payload } from './dto/payload.dto';
import { EmailService } from '../email/email.service';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { randomInt } from 'crypto';
import { ResetPasswordDto } from './dto/resetPassword.dto';

const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  private logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: EntityRepository<User>,
    private jwtService: JwtService,
    private readonly em: EntityManager,
    private emailService: EmailService,
    @InjectRepository(PasswordReset)
    private passwordResetRepository: EntityRepository<PasswordReset>,
  ) {}

  async register(email: string, password: string): Promise<string> {
    this.logger.debug(this.register.name);
    const existingUser = await this.userRepository.findOne({ email });
    if (existingUser) {
      this.logger.debug(`User already exists with email address: ${email}`);
      throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = this.userRepository.create({
      email,
      password: hashedPassword,
    } as User);
    await this.em.persistAndFlush(user);

    return this.jwtService.signAsync({
      userId: user.id,
      email: user.email,
      pwf: hashedPassword.slice(-8),
    } as Payload);
  }

  async signIn(email: string, password: string): Promise<string> {
    const user = await this.userRepository.findOneOrFail({ email });
    const valid = await bcrypt.compare(password, user?.password);
    if (!valid) {
      throw new UnauthorizedException();
    }
    return this.jwtService.signAsync({
      userId: user.id,
      email: user.email,
      pwf: user.password.slice(-8),
    } as Payload);
  }

  /** Confirm that the credentials belong to this user, not just to any user. */
  async verifyCredentials(
    userId: number,
    email: string,
    password: string,
  ): Promise<void> {
    const user = await this.userRepository.findOne({ id: userId, email });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new UnauthorizedException();
    }
  }

  public async verifyPwf(payload: Payload) {
    // Verify password fingerprint, tokens invalidate on password change or if missing
    const user = await this.userRepository.findOneOrFail({
      id: payload.userId,
    });
    if (user.password.slice(-8) !== payload.pwf) {
      throw new UnauthorizedException();
    }
  }

  public async changePassword(userId: number, details: ChangePasswordDto) {
    this.logger.debug(this.changePassword.name);
    const user = await this.userRepository.findOneOrFail({ id: userId });

    if (await bcrypt.compare(details.oldPassword, user.password)) {
      const newHashedPassword = await bcrypt.hash(details.newPassword, 12);
      user.password = newHashedPassword;
      return await this.em.persistAndFlush(user);
    }
  }

  public async changeEmail(userId: number, newEmail: string) {
    const existing = await this.userRepository.findOne({ email: newEmail });
    if (existing && existing.id !== userId) {
      throw new ConflictException('That email address is already in use');
    }
    const user = await this.userRepository.findOneOrFail({ id: userId });
    user.email = newEmail;
    await this.em.persistAndFlush(user);
  }

  async deleteUser(userId: number) {
    const user = await this.userRepository.findOneOrFail({ id: userId });
    await this.em.removeAndFlush(user);
  }

  public async resetPassword(details: ResetPasswordDto) {
    this.logger.debug(this.resetPassword.name);
    const user = await this.userRepository.findOne({
      email: details.email,
    });
    if (!user) {
      throw new UnauthorizedException('Invalid or expired reset code');
    }

    const passwordReset = await user.passwordReset.load();
    const isInvalid =
      !passwordReset ||
      passwordReset.pin !== details.resetCode ||
      passwordReset.used ||
      !passwordReset.expiresAt ||
      passwordReset.expiresAt.getTime() <= Date.now();
    if (isInvalid) {
      throw new UnauthorizedException('Invalid or expired reset code');
    }

    user.password = await bcrypt.hash(details.password, 12);
    passwordReset.used = true;
    await this.em.persistAndFlush([user, passwordReset]);
  }

  async sendPasswordResetEmail(email: string) {
    this.logger.debug(this.sendPasswordResetEmail.name);
    const user = await this.userRepository.findOneOrFail({ email });
    const pin = randomInt(100000, 999999).toString();
    await this.emailService.sendEmailFromPrimaryAddress({
      to: user.email!,
      subject: `Password reset for ${user.email}`,
      text: `Hello, ${user.email}. Use this code to reset your password: ${pin}`,
      html: `<p>Hello, <strong>${user.email}</strong>. Use this code to reset your password: <strong>${pin}</strong></p>`,
    });

    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
    const existingPasswordReset = await user.passwordReset.load();
    if (existingPasswordReset) {
      existingPasswordReset.pin = pin;
      existingPasswordReset.expiresAt = expiresAt;
      existingPasswordReset.used = false;
      await this.em.persistAndFlush(existingPasswordReset);
      return;
    }

    const passwordReset = this.passwordResetRepository.create({
      pin,
      expiresAt,
      used: false,
      user,
    });
    await this.em.persistAndFlush(passwordReset);
  }
}
