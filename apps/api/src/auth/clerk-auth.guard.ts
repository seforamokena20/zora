import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { verifyToken } from '@clerk/backend';
import type { Request } from 'express';

export interface ClerkIdentity {
  userId: string;
  sessionId?: string;
}

export type ClerkRequest = Request & { clerk?: ClerkIdentity };

@Injectable()
export class ClerkAuthGuard implements CanActivate {
  private readonly secretKey = process.env.CLERK_SECRET_KEY;
  private readonly issuer = process.env.CLERK_ISSUER;
  private readonly audience = process.env.CLERK_AUDIENCE;
  private readonly apiUrl = process.env.NODE_ENV === 'production'
    ? undefined
    : process.env.CLERK_API_URL;
  private readonly authorizedParties = (process.env.CLERK_AUTHORIZED_PARTIES ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.secretKey || !this.issuer || !this.audience || this.authorizedParties.length === 0) {
      throw new ServiceUnavailableException('Authentication is not configured.');
    }

    const request = context.switchToHttp().getRequest<ClerkRequest>();
    const authorization = request.header('authorization');
    const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) throw new UnauthorizedException();

    try {
      const claims = await verifyToken(match[1], {
        secretKey: this.secretKey,
        ...(this.apiUrl ? { apiUrl: this.apiUrl } : {}),
        issuer: this.issuer,
        audience: this.audience,
        authorizedParties: this.authorizedParties,
      });
      if (!claims.sub) throw new UnauthorizedException();
      request.clerk = { userId: claims.sub, sessionId: claims.sid };
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
