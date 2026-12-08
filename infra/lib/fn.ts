import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import type { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement, type IGrantable } from 'aws-cdk-lib/aws-iam';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export type Stage = 'dev' | 'prod';

/** Local Vite dev server origins — trusted ONLY in the dev stage (never prod CORS/OAuth/map key). */
export const devOrigins = (stage: Stage, suffix = '') =>
  stage === 'dev' ? [`http://localhost:5173${suffix}`] : [];

/**
 * The native apps (Capacitor, server.hostname in apps/web/capacitor.config.ts) serve the bundled
 * SPA from these origins and call the API cross-origin. Deliberately NOT Capacitor's default
 * `https://localhost`: prod never trusts a localhost origin. Auth is a bearer token (no cookies),
 * so allowing these adds no ambient authority. `app` is a reserved subdomain, never a campus.
 */
export const NATIVE_APP_HOSTNAME = 'app.freeroom.app';
export const NATIVE_APP_ORIGINS = [
  `capacitor://${NATIVE_APP_HOSTNAME}`, // iOS
  `https://${NATIVE_APP_HOSTNAME}`, // Android
];

export interface FnProps {
  stage: Stage;
  /** File under services/api/src exporting `handler`. */
  entry: string;
  environment?: Record<string, string>;
  timeoutSec?: number;
  memoryMb?: number;
  reservedConcurrency?: number;
}

/** Node 24 (20 is deprecated in Lambda) / ARM64 / esbuild (ESM, so top-level await works) with a 1-month log group. */
export function apiFn(scope: Construct, id: string, p: FnProps): NodejsFunction {
  const logGroup = new LogGroup(scope, `${id}Logs`, {
    retention: RetentionDays.ONE_MONTH,
    removalPolicy: p.stage === 'prod' ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
  });
  return new NodejsFunction(scope, id, {
    entry: join(ROOT, 'services/api/src', p.entry),
    handler: 'handler',
    runtime: Runtime.NODEJS_24_X,
    architecture: Architecture.ARM_64,
    memorySize: p.memoryMb ?? 512,
    timeout: Duration.seconds(p.timeoutSec ?? 15),
    reservedConcurrentExecutions: p.reservedConcurrency,
    projectRoot: ROOT,
    depsLockFilePath: join(ROOT, 'pnpm-lock.yaml'),
    logGroup,
    environment: {
      NODE_OPTIONS: '--enable-source-maps',
      // FreeRoom Global: single-campus mode until the tenant claim + directory go live.
      TENANT_FALLBACK: 'umass',
      ...p.environment,
    },
    bundling: {
      format: OutputFormat.ESM,
      target: 'node24',
      minify: true,
      sourceMap: true,
      mainFields: ['module', 'main'],
      // CJS deps that call require() need it defined inside an ESM bundle.
      banner:
        "import{createRequire}from'node:module';const require=createRequire(import.meta.url);",
    },
  });
}

export const READ = ['GetItem', 'BatchGetItem', 'Query', 'ConditionCheckItem'];
export const WRITE = ['PutItem', 'UpdateItem', 'DeleteItem', 'BatchWriteItem'];

/**
 * FreeRoom Global BR-11: keys.ts prefixes every tenant partition with `T#{tenant}#`, so a grant on
 * `ROOM#*` must also match `T#umass#ROOM#*`. The unprefixed form stays for global partitions and
 * for v1 items until the UMass migration is verified.
 */
const tenantScoped = (key: string) => [key, `T#*#${key}`];

/**
 * Least-privilege table access: only the listed actions, only on items/index partitions whose
 * partition key matches one of `leadingKeys` (dynamodb:LeadingKeys).
 */
export function grantTable(
  grantee: IGrantable,
  table: ITable,
  actions: string[],
  leadingKeys: string[],
) {
  grantee.grantPrincipal.addToPrincipalPolicy(
    new PolicyStatement({
      actions: actions.map((a) => `dynamodb:${a}`),
      resources: [table.tableArn, `${table.tableArn}/index/*`],
      conditions: {
        'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': leadingKeys.flatMap(tenantScoped) },
      },
    }),
  );
}

/**
 * CDK bootstrap qualifier per stage. Prod has its own bootstrap (roles + assets bucket), so the
 * dev deploy role (any push to main) can't assume prod's deploy roles.
 */
export const bootstrapQualifier = (stage: Stage) => (stage === 'prod' ? 'frprod' : 'hnb659fds');
