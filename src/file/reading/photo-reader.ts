import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type ChildProcess, fork } from 'node:child_process';
import { join } from 'node:path';
import { seenPeople, type SeenPerson } from '../cleanup/seen-people';

export interface ReadingRequest {
  id: number;
  photo: Uint8Array;
  /** The photo already shows one garment and nothing else. */
  piece?: boolean;
}

export type ReadingMessage =
  | { busy: true }
  | { id: number; seen: number[]; person?: SeenPerson }
  | { id: number; problem: string };

interface Job {
  photo: Uint8Array;
  resolve: (seen: number[]) => void;
  reject: (err: Error) => void;
}

/** It reports in every 20 seconds while it has work. */
const SILENCE_MS = 2 * 60_000;

/**
 * Looks at photos on this computer. The answer is a list of numbers that says
 * what is in the photo; photo-details.ts turns it into words.
 */
@Injectable()
export class PhotoReader implements OnModuleDestroy {
  private readonly logger = new Logger(PhotoReader.name);
  private readonly jobs = new Map<number, Job>();
  private child?: ChildProcess;
  private timer?: NodeJS.Timeout;
  private nextId = 1;
  private closed = false;

  constructor(private readonly configService: ConfigService) {}

  get enabled(): boolean {
    return this.configService.get<boolean>('PHOTO_SUGGESTIONS_ENABLED', true);
  }

  read(photo: Uint8Array, piece = false): Promise<number[]> {
    if (this.closed || !this.enabled) {
      return Promise.reject(new Error('Photos are not read here'));
    }
    const answer = new Promise<number[]>((resolve, reject) => {
      const id = this.nextId++;
      const child = this.child ?? this.startChild();
      this.jobs.set(id, { photo, resolve, reject });
      this.restartTimer(child);
      child.send({ id, photo, piece } satisfies ReadingRequest, (err) => {
        // The exit handler rejects the job.
        if (err) child.kill('SIGKILL');
      });
    });
    seenPeople.busyWith(answer);
    return answer;
  }

  onModuleDestroy(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.child?.kill();
  }

  private startChild(): ChildProcess {
    const child = fork(join(__dirname, 'reading.worker.js'), [], {
      // Without this, a debugger on the app would also claim this process.
      execArgv: [],
      serialization: 'advanced',
      env: {
        ...process.env,
        MODEL_FOLDER: join(
          this.configService.get<string>('DATA_PATH', 'data'),
          'models',
        ),
      },
    });
    this.child = child;
    child.on('message', (message: ReadingMessage) => {
      if ('id' in message) {
        const job = this.jobs.get(message.id);
        this.jobs.delete(message.id);
        if ('seen' in message) void this.finish(job, message);
        else job?.reject(new Error(message.problem));
      }
      this.restartTimer(child);
    });
    child.on('error', (err) => this.logger.error(err));
    child.once('close', () => this.lost(child));
    return child;
  }

  private async finish(
    job: Job | undefined,
    { seen, person }: { seen: number[]; person?: SeenPerson },
  ): Promise<void> {
    if (job && person) {
      await seenPeople
        .remember(job.photo, person)
        .catch((err) => this.logger.warn(err));
    }
    job?.resolve(seen);
  }

  private restartTimer(child: ChildProcess): void {
    clearTimeout(this.timer);
    if (this.closed || this.child !== child) return;
    // The process is closed when idle, which gives its memory back.
    const idle = this.configService.get<number>('MODEL_KEEP_MINUTES', 1);
    this.timer = setTimeout(
      () => {
        // Forgotten first, so that a new photo starts a new process.
        this.lost(child);
        child.kill('SIGKILL');
      },
      this.jobs.size ? SILENCE_MS : idle * 60_000,
    );
    this.timer.unref();
  }

  private lost(child: ChildProcess): void {
    if (this.child !== child) return;
    this.child = undefined;
    clearTimeout(this.timer);
    const left = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of left) {
      job.reject(new Error('The photo reading process stopped'));
    }
  }
}
