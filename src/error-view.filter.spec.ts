import { ArgumentsHost, NotFoundException } from '@nestjs/common';
import { ErrorViewFilter } from './error-view.filter';

describe('ErrorViewFilter', () => {
  const run = (exception: unknown, accepts = 'html') => {
    const response = {
      headersSent: false,
      status: jest.fn(),
      setHeader: jest.fn(),
      type: jest.fn(),
      json: jest.fn(),
      render: jest.fn(),
    };
    const request = { originalUrl: '/x', accepts: () => accepts };
    new ErrorViewFilter().catch(exception, {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => request,
      }),
    } as unknown as ArgumentsHost);
    return response;
  };

  it('sends the exception status and prevents caching', () => {
    const response = run(new NotFoundException('Garment not found'));
    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-store',
    );
    expect(response.render).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ message: 'Garment not found' }),
    );
  });

  it('keeps body-parser statuses and hides unexpected errors', () => {
    const tooLarge = Object.assign(new Error('too large'), { status: 413 });
    expect(run(tooLarge).status).toHaveBeenCalledWith(413);

    const response = run(new Error('secret detail'), 'json');
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});
