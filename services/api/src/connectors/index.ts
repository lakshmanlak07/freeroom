/**
 * One ScheduleSource per tenant (PRD-GLOBAL §4). Credentials and connector config are one JSON
 * secret per tenant, `freeroom/{stage}/connector/{tenantId}` (BR-14): never logged, never returned.
 */
import {
  GetSecretValueCommand,
  ResourceNotFoundException,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import type { ConnectorType, TenantConfig } from '@freeroom/shared';
import { MockSource, type RawReservation } from '../twentyfive/mock';
import { RealTwentyFiveLiveSource, type TwentyFiveLiveCreds } from '../twentyfive/real';
import { missingCreds, type ScheduleSource } from '../twentyfive/source';
import { ICalConfigSchema, ICalSource } from './ical';

export class ConnectorNotConfigured extends Error {
  constructor(tenantId: string, why: string) {
    super(`Connector for ${tenantId} is not ready: ${why}`);
    this.name = 'ConnectorNotConfigured';
  }
}

export const connectorSecretName = (stage: string, tenantId: string) =>
  `freeroom/${stage}/connector/${tenantId}`;

/** The tenant's connector secret, parsed; null when none has been stored yet. */
export type LoadConnectorSecret = (tenantId: string) => Promise<unknown>;

export const secretsManagerConnectorSecret = (
  stage: string,
  client = new SecretsManagerClient({}),
): LoadConnectorSecret => {
  return async (tenantId) => {
    try {
      const r = await client.send(
        new GetSecretValueCommand({ SecretId: connectorSecretName(stage, tenantId) }),
      );
      return r.SecretString ? JSON.parse(r.SecretString) : null;
    } catch (e) {
      if (e instanceof ResourceNotFoundException) return null;
      throw e;
    }
  };
};

/** Connector types this build can run. The rest of ConnectorType is on the roadmap (§4.2). */
export const BUILT_CONNECTORS: readonly ConnectorType[] = ['25live', 'ical', 'timeedit', 'mock'];

/** Build a connector straight from a config object (also used to test one before storing it). */
export function buildConnector(
  tenant: Pick<TenantConfig, 'id' | 'connector' | 'timeZone'>,
  secret: unknown,
  opts: { fetch?: typeof fetch; loadInjected?: () => Promise<RawReservation[]> } = {},
): ScheduleSource {
  switch (tenant.connector) {
    case 'mock':
      return new MockSource({ loadInjected: opts.loadInjected });
    case '25live': {
      const creds = (secret ?? {}) as Partial<TwentyFiveLiveCreds>;
      const missing = missingCreds(creds);
      if (missing.length) {
        throw new ConnectorNotConfigured(tenant.id, `missing ${missing.join(', ')}`);
      }
      return new RealTwentyFiveLiveSource(creds as TwentyFiveLiveCreds, { fetch: opts.fetch });
    }
    // TimeEdit publishes per-room iCal exports; its REST API is a later, richer connector.
    case 'timeedit':
    case 'ical': {
      const cfg = ICalConfigSchema.safeParse(secret);
      if (!cfg.success) {
        throw new ConnectorNotConfigured(tenant.id, cfg.error.issues[0]?.message ?? 'bad config');
      }
      return new ICalSource(cfg.data, {
        name: tenant.connector,
        campusTz: tenant.timeZone,
        fetch: opts.fetch,
      });
    }
    default:
      throw new ConnectorNotConfigured(
        tenant.id,
        `the ${tenant.connector} connector is not built yet`,
      );
  }
}

export async function connectorFor(
  tenant: TenantConfig,
  deps: { loadSecret: LoadConnectorSecret; loadInjected?: () => Promise<RawReservation[]> },
): Promise<ScheduleSource> {
  const secret = tenant.connector === 'mock' ? null : await deps.loadSecret(tenant.id);
  return buildConnector(tenant, secret, { loadInjected: deps.loadInjected });
}
