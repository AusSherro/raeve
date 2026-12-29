import { Logger } from '@nestjs/common';
import { type ChildProcess, fork } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { seenPeople, type SeenPerson } from './seen-people';
import type { Piece, WornPieces } from './worn-clothes';

export interface CleanupJob {
  photo: Uint8Array;
  /** Made earlier, for example by the phone that sent the photo. */
  cutout?: Uint8Array;
  /** The cut-out shows exactly the garment, however small it is. */
  chosen?: boolean;
  /** Whether someone is wearing the clothes. Left out, it is found out. */
  worn?: boolean;
  /** Masks from an earlier answer, and the piece to cut out with them. */
  masks?: Uint8Array;
  piece?: Piece;
}

export type CleanupRequest = CleanupJob & {
  id: number;
  /** Found while reading the photo, so there is no need to look again. */
  seen?: SeenPerson;
};

export interface CleanupResult {
  cutout: Uint8Array;
  /** Null when almost nothing was left after removing the background. */
  fresh: Uint8Array | null;
  /** Set when someone is wearing the clothes. A piece must then be chosen. */
  worn?: Omit<WornPieces, 'masks'> & { masks: Uint8Array };
  /** Someone is in the photo, but their clothes could not be told apart. */
  person?: boolean;
}

export type CleanupMessage =
  | { type: 'ready'; canCutOut: boolean }
  | { type: 'downloading'; id: number; what: string }
  | ({
      type: 'done';
      id: number;
      took: Record<string, number>;
    } & CleanupResult)
  | { type: 'failed'; id: number; reason: string };

interface Job {
  request: CleanupRequest;
  resolve: (result: CleanupResult) => void;
  reject: (err: Error) => void;
}

const JOB_TIMEOUT_MS = 5 * 60_000;
/** Models are large, and only downloaded once. */
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;

/** Cleans up photos one at a time in a separate low priority process. */
export class PhotoCleaner {
  private readonly logger = new Logger(PhotoCleaner.name);
  private readonly queue: Job[] = [];
  private current?: Job;
  private child?: ChildProcess;
  private timer?: NodeJS.Timeout;
  private nextId = 1;
  private closed = false;
  private readonly known: Promise<boolean>;
  private setKnown!: (canCutOut: boolean) => void;

  /** Whether this computer can cut photos out. False until that is known. */
  canCutOut = false;

  constructor(
    private readonly model: 'small' | 'medium' | 'large' | 'best' | 'off',
    private readonly modelFolder: string,
    /** The process is closed when idle, which gives its memory back. */
    private readonly idleMinutes = 1,
  ) {
    this.known = new Promise((resolve) => (this.setKnown = resolve));
  }

  /** Start the process once to learn whether cutting out works here. */
  start(): void {
    if (this.model === 'off') this.setKnown(false);
    else if (!this.child) this.startChild();
  }

  /** Like `canCutOut`, but waits for the answer. */
  whenKnown(): Promise<boolean> {
    return this.known;
  }

  clean(job: CleanupJob): Promise<CleanupResult> {
    if (this.closed) return Promise.reject(new Error('Shutting down'));
    return new Promise((resolve, reject) => {
      const request = { ...job, id: this.nextId++ };
      this.queue.push({ request, resolve, reject });
      this.next();
    });
  }

  close(): void {
    this.closed = true;
    this.setKnown(false);
    clearTimeout(this.timer);
    for (const job of this.queue.splice(0)) {
      job.reject(new Error('Shutting down'));
    }
    this.child?.kill();
  }

  private next(): void {
    if (this.current || this.closed) return;
    clearTimeout(this.timer);
    this.current = this.queue.shift();
    if (!this.current) {
      this.timer = setTimeout(
        () => this.child?.kill(),
        this.idleMinutes * 60_000,
      );
      this.timer.unref();
      return;
    }
    const child = this.child ?? this.startChild();
    void this.begin(this.current, child);
  }

  private async begin(job: Job, child: ChildProcess): Promise<void> {
    const { request } = job;
    // Only a photo that is new needs more than a moment.
    if (!request.masks && !request.cutout) {
      await seenPeople.whenRead();
      if (request.worn !== false) {
        request.seen = await seenPeople
          .recall(request.photo)
          .catch(() => undefined);
      }
      // The process may have stopped while waiting, which rejects the job.
      if (this.current !== job || this.child !== child || this.closed) return;
    }
    this.stopAfter(JOB_TIMEOUT_MS, child);
    child.send(request, (err) => {
      // The exit handler rejects the job.
      if (err) child.kill('SIGKILL');
    });
  }

  private stopAfter(ms: number, child: ChildProcess): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.logger.warn('Cleaning up a photo took too long');
      child.kill('SIGKILL');
    }, ms);
    this.timer.unref();
  }

  private startChild(): ChildProcess {
    const child = fork(join(__dirname, 'cleanup.worker.js'), [], {
      // Without this, a debugger on the app would also claim this process.
      execArgv: [],
      serialization: 'advanced',
      env: {
        ...process.env,
        CLEANUP_MODEL: this.model,
        MODEL_FOLDER: this.modelFolder,
      },
    });
    this.child = child;
    try {
      setPriority(child.pid!, constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // Not allowed everywhere, and only a courtesy to other programs.
    }
    child.on('message', (message: CleanupMessage) => this.receive(message));
    child.on('error', (err) => this.logger.error(err));
    child.once('close', () => this.lost(child));
    return child;
  }

  private receive(message: CleanupMessage): void {
    if (message.type === 'ready') {
      this.canCutOut = message.canCutOut;
      this.setKnown(message.canCutOut);
      if (!this.current) this.next();
      return;
    }
    const job = this.current;
    if (job?.request.id !== message.id) return;
    if (message.type === 'downloading') {
      this.logger.log(`Downloading the ${message.what}, only once`);
      if (this.child) this.stopAfter(DOWNLOAD_TIMEOUT_MS, this.child);
      return;
    }
    this.current = undefined;
    if (message.type === 'done') {
      const steps = Object.entries(message.took)
        .map(([step, ms]) => `${step} ${ms} ms`)
        .join(', ');
      this.logger.log(`Cleaned up a photo: ${steps}`);
      job.resolve(message);
    } else job.reject(new Error(message.reason));
    this.next();
  }

  private lost(child: ChildProcess): void {
    if (this.child !== child) return;
    this.child = undefined;
    // Only settles this if the process died before saying whether it works.
    this.setKnown(false);
    const job = this.current;
    this.current = undefined;
    job?.reject(new Error('The photo clean-up process stopped'));
    if (job) this.next();
  }
}
