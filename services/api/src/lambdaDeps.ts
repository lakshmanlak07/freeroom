import { awsRouter } from './directions/router';
/** Production wiring from environment (set by CDK in P4). */
import type { AppDeps, Surface } from './app';
import { cognitoVerifier, secretsManagerPepper } from './auth';
import { AwsKmsKeyProvider, ContactService } from './contact';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { withWeeklyCap } from '@freeroom/domain';
import { makeDb } from './data/db';
import { ConnectorNotConfigured } from './connectors';
import { loadInjected } from './sync/syncSchedule';
import { fallbackTenant } from './tenantContext';
import { createScheduleSource } from './twentyfive/source';

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
};

export async function lambdaDeps(surface: Surface): Promise<AppDeps> {
  const db = makeDb({ table: env('TABLE_NAME') });
  const demo = process.env.DEMO_MODE === 'true';
  const source = await createScheduleSource({
    secretArn: process.env.TWENTYFIVE_LIVE_SECRET_ARN,
    loadInjected: () => loadInjected(db),
  });
  return {
    db,
    surface,
    source,
    // ponytail: BR-14 keeps connector credentials with the sync Lambda only, so the API can refresh
    // on demand for the single-campus tenant alone. Other campuses rely on the 10-minute sync and
    // fail closed when the cache is too old. Upgrade: invoke the sync Lambda for one room.
    sourceFor: async (tenantId) => {
      if (tenantId === fallbackTenant()) return source;
      throw new ConnectorNotConfigured(tenantId, 'the API holds no connector credentials');
    },
    verifyIdToken: cognitoVerifier({
      userPoolId: env('COGNITO_USER_POOL_ID'),
      clientId: env('COGNITO_CLIENT_ID'),
    }),
    uidPepper: secretsManagerPepper(env('UID_PEPPER_SECRET_ARN')),
    ...(process.env.ORIGIN_VERIFY_SECRET_ARN && {
      originSecret: secretsManagerPepper(process.env.ORIGIN_VERIFY_SECRET_ARN),
    }),
    // IAM decides what this can do: main role → GenerateDataKey only; privileged role → Decrypt.
    contacts: new ContactService(new AwsKmsKeyProvider(env('CONTACT_KMS_KEY_ID'))),
    ...(process.env.NL_MODEL_ID && {
      nlBedrock: { client: new BedrockRuntimeClient({}), modelId: process.env.NL_MODEL_ID },
    }),
    devAuth: process.env.NODE_ENV === 'development',
    mock25live: demo,
    demo,
    // Feature flags (CDK sets these from config: on in dev, off in prod until approved).
    features: {
      directions: process.env.FEATURE_DIRECTIONS === 'true',
      invites: process.env.FEATURE_INVITES === 'true',
      checkIn: process.env.FEATURE_CHECKIN === 'true',
      reports: process.env.FEATURE_REPORTS === 'true',
      alerts: process.env.FEATURE_ALERTS === 'true',
    },
    ...(Number(process.env.LAST_MINUTE_MINUTES) > 0 && {
      lastMinuteMinutes: Number(process.env.LAST_MINUTE_MINUTES),
    }),
    ...(Number(process.env.WEEKLY_CAP_MINUTES) > 0 && {
      limits: withWeeklyCap(Number(process.env.WEEKLY_CAP_MINUTES)),
    }),
    ...(process.env.FEATURE_DIRECTIONS === 'true' && { router: awsRouter() }),
  };
}
