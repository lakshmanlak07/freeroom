import { ArnFormat, Duration, Stack } from 'aws-cdk-lib';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { FilterCriteria, FilterRule, StartingPosition } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource, SqsDlq, SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import type { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { CfnSchedule } from 'aws-cdk-lib/aws-scheduler';
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
import { API_KEYS } from './api';
import type { Data } from './data';
import { READ, WRITE, apiFn, grantTable, type Stage } from './fn';

/** Sweeper (1 min), 25Live sync (10 min daytime / hourly overnight), stream → notifications. */
export class Async extends Construct {
  readonly sweeperFn: NodejsFunction;
  readonly syncFn: NodejsFunction;
  readonly onChangeFn: NodejsFunction;
  readonly dlq: Queue;
  /** Campuses whose sync failed 3 times in a row (FreeRoom Global fan-out). */
  readonly syncDlq: Queue;
  /** Dev/demo only: resets + re-seeds the demo every 2 hours. */
  readonly demoResetFn?: NodejsFunction;

  constructor(
    scope: Construct,
    id: string,
    props: { stage: Stage; data: Data; demoReset?: boolean; checkIn?: boolean },
  ) {
    super(scope, id);
    const { data, stage } = props;
    const env = { TABLE_NAME: data.table.tableName, STAGE: stage, NODE_ENV: 'production' };

    this.sweeperFn = apiFn(this, 'SweeperFn', {
      stage,
      entry: 'sweeperLambda.ts',
      timeoutSec: 60,
      // features.checkIn: the sweeper also releases no-shows (start + 15 min, nobody checked in).
      environment: { ...env, FEATURE_CHECKIN: String(!!props.checkIn) },
    });
    grantTable(
      this.sweeperFn,
      data.table,
      [...READ, ...WRITE],
      ['SWEEP#*', 'RES#*', 'ROOM#*', 'USER#*'],
    );
    // ScheduleStalenessMinutes: read the latest sync runs.
    grantTable(this.sweeperFn, data.table, ['Query'], ['SYNC#*', 'TENANTS']);

    this.syncFn = apiFn(this, 'SyncFn', {
      stage,
      entry: 'syncLambda.ts',
      timeoutSec: 300,
      memoryMb: 1024,
      // ponytail: no reservedConcurrency=1 — new/free-plan accounts have a 10-execution account limit
      // and AWS refuses reservations that leave < 10 unreserved. A run takes ~15s vs a 10-min
      // schedule and every write is idempotent, so overlaps are harmless. Re-add when limit ≥ 100.
      environment: { ...env, TWENTYFIVE_LIVE_SECRET_ARN: data.twentyFiveLive.secretArn },
    });
    grantTable(
      this.syncFn,
      data.table,
      [...READ, ...WRITE],
      ['ROOM#*', 'BLDG#*', 'CATALOG', 'SYNC#*', 'RES#*', 'USER#*', 'MOCK25LIVE'],
    );
    grantTable(this.syncFn, data.table, ['GetItem', 'Query'], ['TENANTS']); // which campuses to sync
    data.twentyFiveLive.grantRead(this.syncFn);

    // FreeRoom Global fan-out (PRD-GLOBAL §5.4): the 10-minute tick queues one message per campus;
    // the FIFO group is the campus, so a campus never syncs twice at once.
    this.syncDlq = new Queue(this, 'SyncDlq', {
      fifo: true,
      retentionPeriod: Duration.days(14),
      encryption: QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    });
    const syncQueue = new Queue(this, 'SyncQueue', {
      fifo: true,
      visibilityTimeout: Duration.seconds(6 * 300), // 6 × the function timeout (AWS guidance)
      encryption: QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
      deadLetterQueue: { queue: this.syncDlq, maxReceiveCount: 3 },
    });
    syncQueue.grantSendMessages(this.syncFn);
    this.syncFn.addEnvironment('SYNC_QUEUE_URL', syncQueue.queueUrl);
    this.syncFn.addEventSource(
      new SqsEventSource(syncQueue, { batchSize: 1, reportBatchItemFailures: true }),
    );
    // BR-14: connector credentials are one secret per campus; only the sync role reads them.
    this.syncFn.addToRolePolicy(
      new PolicyStatement({
        actions: ['secretsmanager:GetSecretValue'],
        resources: [
          Stack.of(this).formatArn({
            service: 'secretsmanager',
            resource: 'secret',
            resourceName: `freeroom/${stage}/connector/*`,
            arnFormat: ArnFormat.COLON_RESOURCE_NAME,
          }),
        ],
      }),
    );

    // No kms:Decrypt here (RevealFn is the only decrypter), so SES email stays off in AWS for v1.
    this.onChangeFn = apiFn(this, 'OnChangeFn', {
      stage,
      entry: 'onChangeLambda.ts',
      timeoutSec: 30,
      environment: env,
    });
    grantTable(this.onChangeFn, data.table, ['GetItem', 'PutItem'], ['USER#*']);
    this.dlq = new Queue(this, 'OnChangeDlq', {
      retentionPeriod: Duration.days(14),
      encryption: QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    });
    this.onChangeFn.addEventSource(
      new DynamoEventSource(data.table, {
        startingPosition: StartingPosition.LATEST,
        batchSize: 10,
        retryAttempts: 2,
        bisectBatchOnError: true,
        onFailure: new SqsDlq(this.dlq),
        // Only audit-event INSERTs are domain events; skip every other write (cost + noise).
        filters: [
          FilterCriteria.filter({
            eventName: FilterRule.isEqual('INSERT'),
            dynamodb: { NewImage: { SK: { S: FilterRule.beginsWith('EVT#') } } },
          }),
        ],
      }),
    );

    const role = new Role(this, 'SchedulerRole', {
      assumedBy: new ServicePrincipal('scheduler.amazonaws.com'),
    });
    this.sweeperFn.grantInvoke(role);
    this.syncFn.grantInvoke(role);
    const schedule = (sid: string, fn: NodejsFunction, expression: string, timezone?: string) =>
      new CfnSchedule(this, sid, {
        flexibleTimeWindow: { mode: 'OFF' },
        scheduleExpression: expression,
        scheduleExpressionTimezone: timezone,
        target: {
          arn: fn.functionArn,
          roleArn: role.roleArn,
          retryPolicy: { maximumRetryAttempts: 0 },
        },
        state: 'ENABLED',
      });
    schedule('SweepEveryMinute', this.sweeperFn, 'rate(1 minute)');
    // One tick for every campus; dueForSync() applies day/overnight cadence in each campus's zone.
    schedule('SyncTick', this.syncFn, 'cron(0/10 * * * ? *)');

    // Demo mode only (never prod): judges can break things; the demo heals itself every 2 h.
    if (props.demoReset && stage !== 'prod') {
      this.demoResetFn = apiFn(this, 'DemoResetFn', {
        stage,
        entry: 'demoResetLambda.ts',
        timeoutSec: 120,
        memoryMb: 1024,
        environment: {
          ...env,
          DEMO_MODE: 'true',
          TWENTYFIVE_LIVE_SECRET_ARN: data.twentyFiveLive.secretArn,
        },
      });
      grantTable(this.demoResetFn, data.table, [...READ, ...WRITE, 'Scan'], [...API_KEYS, 'DEMO']);
      data.twentyFiveLive.grantRead(this.demoResetFn);
      this.demoResetFn.grantInvoke(role);
      schedule('DemoResetEvery2h', this.demoResetFn, 'rate(2 hours)');
    }
  }
}
