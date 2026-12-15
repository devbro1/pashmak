import { HttpBadRequestError, HttpError } from '@devbro/neko-http';
import { RouteParamDecodeError } from '@devbro/neko-router';
import { logger } from './facades.mjs';

export * from '@devbro/neko-http';

export async function handleHttpErrors(err: Error, req: any, res: any): Promise<void> {
  if (err instanceof RouteParamDecodeError) {
    err = new HttpBadRequestError(err.message, 'INVALID_ROUTE_PARAMETER');
  }
  if (err instanceof HttpError) {
    res.writeHead(err.statusCode, { 'Content-Type': 'application/json' });
    res.write(JSON.stringify({ message: err.message, error: err.code }));
    logger().warn({ msg: 'HttpError: ' + err.message, err });
    return;
  } else {
    logger().error({ msg: 'Error: ' + err.message, err });
  }
  res.writeHead(500, { 'Content-Type': 'application/json' });
  res.write(JSON.stringify({ error: 'Internal Server Error' }));
}
