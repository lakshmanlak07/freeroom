import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { Jwks } from 'aws-jwt-verify/jwk';
import { createHmac } from 'node:crypto';
import { scopedUniversityIdInput } from '@freeroom/domain';

/**
 * Verified identity from a Cognito ID token. `sub` identifies the user (role comes from our DB);
 * `tenant` is the FreeRoom Global tenant claim (`custom:tenant`, set at sign-up / by the
 * pre-token Lambda). Absent = single-campus mode (TENANT_FALLBACK).
 */
export type VerifyIdToken = (token: string) => Promise<{ sub: string; tenant?: string }>;

export function cognitoVerifier(
  cfg: { userPoolId: string; clientId: string },
  jwks?: Jwks,
): VerifyIdToken {
  const verifier = CognitoJwtVerifier.create({
    userPoolId: cfg.userPoolId,
    clientId: cfg.clientId,
    tokenUse: 'id',
  });
  if (jwks) verifier.cacheJwks(jwks);
  return async (token) => {
    const p = await verifier.verify(token);
    const tenant = p['custom:tenant'];
    return { sub: p.sub, ...(typeof tenant === 'string' && { tenant }) };
  };
}

/** UID pepper from Secrets Manager, fetched once per container. */
export function secretsManagerPepper(secretArn: string): () => Promise<string> {
  let cached: Promise<string> | undefined;
  return () => {
    cached ??= new SecretsManagerClient({})
      .send(new GetSecretValueCommand({ SecretId: secretArn }))
      .then((r) => {
        if (!r.SecretString) throw new Error(`Secret ${secretArn.split(':').pop()} is empty`);
        return r.SecretString;
      });
    cached.catch(() => (cached = undefined));
    return cached;
  };
}

/** Tenants whose UID hashes predate FreeRoom Global keep the v1 (unscoped) input: no re-hashing. */
const LEGACY_UID_TENANTS: ReadonlySet<string> = new Set(['umass']);

/**
 * HMAC-SHA256(pepper, normalized University ID). The raw ID is never stored, logged, or returned.
 * BR-5 amended (FreeRoom Global): the input is scoped by tenant (`tenant:ID`), so the same person
 * at two campuses has unlinkable hashes. `umass` keeps the v1 input so existing users still match.
 */
export const hashUniversityId = (pepper: string, universityId: string, tenantId = 'umass') => {
  const id = universityId.trim().toUpperCase();
  const input = LEGACY_UID_TENANTS.has(tenantId) ? id : scopedUniversityIdInput(tenantId, id);
  return createHmac('sha256', pepper).update(input).digest('hex');
};
