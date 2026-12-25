import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

function errorMessage(response: string | object): string {
  if (typeof response === 'string') return response;
  const message = (response as Record<string, unknown>)['message'];
  if (Array.isArray(message)) return message.join(', ');
  return typeof message === 'string' ? message : 'Request failed';
}

/** Status for an exception, including body-parser errors such as 413. */
function errorStatus(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  const status = (exception as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : HttpStatus.INTERNAL_SERVER_ERROR;
}

@Catch()
export class ErrorViewFilter implements ExceptionFilter {
  private logger = new Logger(ErrorViewFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    this.logger.warn(exception);

    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (response.headersSent) {
      this.logger.warn('Response already sent, skipping error filter');
      return;
    }

    const status = errorStatus(exception);
    const message =
      exception instanceof HttpException
        ? errorMessage(exception.getResponse())
        : status < 500 && exception instanceof Error
          ? exception.message
          : 'Internal server error';

    response.status(status);
    // Headers set for the successful response (image type, year-long caching)
    // must not carry over to the error.
    response.setHeader('Cache-Control', 'no-store');

    if (request.accepts(['html', 'json']) === 'json') {
      response.json({ statusCode: status, message });
      return;
    }
    response.type('html');

    // Render with layout
    response.render('error', {
      layout: 'layout',
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
      path: request.originalUrl,
    });
  }
}
