import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveInboxDeliveryStatus } from '../lib/inbox-delivery-status.ts';
test('delivered message overrides stale queued activity snapshot',()=>assert.equal(resolveInboxDeliveryStatus({messageStatus:'DELIVERED',metadataStatus:'QUEUED',providerStatus:'queued'}),'DELIVERED'));
test('failed message is not displayed as still queued',()=>assert.equal(resolveInboxDeliveryStatus({messageStatus:'FAILED',metadataStatus:'QUEUED'}),'FAILED'));
test('current provider status takes priority when no linked message exists',()=>assert.equal(resolveInboxDeliveryStatus({metadataStatus:'QUEUED',providerStatus:'delivered'}),'DELIVERED'));
test('legacy snapshots still display a status without a linked record',()=>assert.equal(resolveInboxDeliveryStatus({metadataStatus:'SENT'}),'SENT'));
test('missing status is never invented',()=>assert.equal(resolveInboxDeliveryStatus({}),undefined));

test('provider undelivered status displays as failed',()=>assert.equal(resolveInboxDeliveryStatus({providerStatus:'undelivered',metadataStatus:'QUEUED'}),'FAILED'));
