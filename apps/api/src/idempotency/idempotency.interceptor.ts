import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { lastValueFrom, of } from 'rxjs';
import type { ClerkRequest } from '../auth/clerk-auth.guard.js';
import { IdempotencyService } from './idempotency.service.js';
import { idempotencyRouteKey, resolveRoutePolicy } from './route-policy.js';

type RequestWithClerk = Request & ClerkRequest;

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly idempotency: IdempotencyService) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithClerk>();
    const response = http.getResponse<Response>();
    const route = idempotencyRouteKey(request.method, request.originalUrl ?? request.url);
    const policy = resolveRoutePolicy(route);
    if (!policy) return next.handle();

    const workspaceId = request.params.workspaceId;
    const actorSubject = request.clerk?.userId;
    const keyHeader = request.headers['idempotency-key'];
    const key = Array.isArray(keyHeader) ? keyHeader[0] : keyHeader;
    if (!workspaceId || !actorSubject) throw new ConflictException('IDEMPOTENCY_CONTEXT_REQUIRED');
    if (!key) throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED');

    let responseCode = response.statusCode;
    const result = await this.idempotency.execute({
      actorSubject,
      workspaceId,
      route,
      key,
      body: { path: request.originalUrl ?? request.url, body: request.body ?? null },
      policy,
      run: () => lastValueFrom(next.handle()),
    }, () => responseCode || 200, (status) => { response.statusCode = status; });
    return of(result);
  }
}
