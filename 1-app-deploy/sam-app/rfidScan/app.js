'use strict';

const { randomUUID } = require('node:crypto');
const { DynamoDB } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocument } = require('@aws-sdk/lib-dynamodb');
const {
  IoTDataPlaneClient,
  PublishCommand: IoTPublishCommand
} = require('@aws-sdk/client-iot-data-plane');
const {
  SNSClient,
  PublishCommand: SNSPublishCommand
} = require('@aws-sdk/client-sns');

const db = DynamoDBDocument.from(new DynamoDB({}));
const sns = new SNSClient({});

const iot = process.env.IOT_ENDPOINT
  ? new IoTDataPlaneClient({
      endpoint: `https://${process.env.IOT_ENDPOINT}`
    })
  : null;

const RIDE_RATES = {
  'ride-001': 12,
  'ride-002': 15,
  'ride-003': 8,
  'ride-004': 10,
  'ride-005': 12,
  'ride-006': 6,
  'ride-007': 10,
  'ride-008': 8,
  'ride-009': 12,
  'ride-010': 5,
  'ride-011': 10,
  'ride-012': 8,
  'ride-013': 6,
  'ride-014': 8,
  'ride-015': 5,
  'ride-016': 10
};

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json'
};

function reply(statusCode, data) {
  return { statusCode, headers, body: JSON.stringify(data) };
}

async function publishRfidEvent(data) {
  if (!iot || !process.env.IOT_TOPIC) {
    console.warn('RFID IoT publishing is not configured.');
    return false;
  }

  try {
    await iot.send(new IoTPublishCommand({
      topic: process.env.IOT_TOPIC,
      qos: 1,
      payload: Buffer.from(JSON.stringify(data))
    }));
    console.log('RFID IoT publish success:', data.eventId);
    return true;
  } catch (error) {
    console.error('RFID IoT publish failed:', error);
    return false;
  }
}

async function getRide(rideId) {
  const result = await db.get({
    TableName: process.env.RIDE_TABLE_NAME,
    Key: { ID: rideId }
  });

  return result.Item || null;
}

async function getActiveVisitors(rideId) {
  const expiryHours = Number(process.env.SESSION_EXPIRY_HOURS || 3);
  const cutoff = Date.now() - expiryHours * 60 * 60 * 1000;
  const visitors = new Set();

  let lastKey;

  do {
    const result = await db.scan({
      TableName: process.env.DDB_TABLE_NAME,
      FilterExpression: '#type = :session AND #status = :open AND rideId = :ride',
      ExpressionAttributeNames: {
        '#type': 'recordType',
        '#status': 'status'
      },
      ExpressionAttributeValues: {
        ':session': 'RIDE_SESSION',
        ':open': 'IN_PROGRESS',
        ':ride': rideId
      },
      ExclusiveStartKey: lastKey
    });

    for (const session of result.Items || []) {
      const entryTime = Date.parse(session.entryAt);

      if (
        Number.isFinite(entryTime) &&
        entryTime >= cutoff &&
        session.visitorId
      ) {
        visitors.add(session.visitorId);
      }
    }

    lastKey = result.LastEvaluatedKey;
  } while (lastKey);

  return visitors.size;
}

async function updateRideWait(rideId) {
  const ride = await getRide(rideId);

  if (!ride) {
    throw new Error(`Ride ${rideId} does not exist.`);
  }

  const activeVisitors = await getActiveVisitors(rideId);
  const visitorsPerMinute =
    Number(ride.visitorsPerMinute) || RIDE_RATES[rideId];

  if (!Number.isFinite(visitorsPerMinute) || visitorsPerMinute <= 0) {
    throw new Error(`No valid visitors-per-minute rate for ${rideId}.`);
  }

  const wait = ride.inService === false
    ? ride.wait
    : Math.ceil(activeVisitors / visitorsPerMinute);

  const now = Date.now();

  await db.update({
    TableName: process.env.RIDE_TABLE_NAME,
    Key: { ID: rideId },
    UpdateExpression:
      'SET activeVisitors = :visitors, #wait = :wait, visitorsPerMinute = :rate, rfidManaged = :managed, lastUpdated = :updated',
    ExpressionAttributeNames: {
      '#wait': 'wait'
    },
    ExpressionAttributeValues: {
      ':visitors': activeVisitors,
      ':wait': wait,
      ':rate': visitorsPerMinute,
      ':managed': true,
      ':updated': now
    }
  });

  const summary = {
    rideId: ride.ID,
    inService: ride.inService,
    wait,
    activeVisitors,
    visitorsPerMinute,
    lastUpdated: now
  };

  await sns.send(new SNSPublishCommand({
    TopicArn: process.env.RIDE_UPDATES_TOPIC_ARN,
    Message: JSON.stringify({
      type: 'summary',
      msg: JSON.stringify([summary])
    })
  }));

  return summary;
}

exports.handler = async (event) => {
  try {
    const body = typeof event.body === 'string'
      ? JSON.parse(event.body)
      : (event.body || {});

    const action = String(body.action || '').toUpperCase();
    const visitorId = String(body.visitorId || 'DEMO-VISITOR-001');
    const rideId = String(body.rideId || '');
    const rideName = String(body.rideName || rideId);
    const readerId = String(body.readerId || `SIM-${action}`);

    if (!['ENTRY', 'EXIT'].includes(action) || !rideId) {
      return reply(400, {
        error: 'Provide action ENTRY or EXIT and a rideId.'
      });
    }

    const table = process.env.DDB_TABLE_NAME;
    const now = new Date().toISOString();
    const eventId = randomUUID();

    const ride = await getRide(rideId);

    if (!ride) {
      return reply(404, {
        error: `Ride ${rideId} does not exist. Scan ignored.`
      });
    }

    if (action === 'ENTRY') {
      const session = {
        partitionKey: `rfid-sessions#${visitorId}`,
        sortKey: `${rideId}#${now}#${eventId}`,
        recordType: 'RIDE_SESSION',
        visitorId,
        rideId,
        rideName: ride.rideName || rideName,
        status: 'IN_PROGRESS',
        entryAt: now,
        entryReaderId: readerId
      };

      await db.put({
        TableName: table,
        Item: session
      });

      await db.put({
        TableName: table,
        Item: {
          partitionKey: `rfid-events#${rideId}`,
          sortKey: `${now}#${eventId}`,
          recordType: 'RFID_EVENT',
          action,
          visitorId,
          rideId,
          rideName: session.rideName,
          readerId,
          timestamp: now,
          sessionKey: session.sortKey
        }
      });

      const iotPublished = await publishRfidEvent({
        eventId,
        recordType: 'RFID_EVENT',
        action,
        visitorId,
        rideId,
        rideName: session.rideName,
        readerId,
        timestamp: now,
        sessionKey: session.sortKey
      });

      const rideSummary = await updateRideWait(rideId);

      return reply(200, {
        message: 'Ride entry recorded and wait time updated.',
        iotPublished,
        action,
        visitorId,
        rideId,
        rideName: session.rideName,
        entryAt: now,
        sessionKey: session.sortKey,
        rideSummary
      });
    }

    const result = await db.query({
      TableName: table,
      KeyConditionExpression:
        'partitionKey = :pk AND begins_with(sortKey, :prefix)',
      ExpressionAttributeValues: {
        ':pk': `rfid-sessions#${visitorId}`,
        ':prefix': `${rideId}#`
      },
      ScanIndexForward: false
    });

    const session = (result.Items || []).find(
      item => item.recordType === 'RIDE_SESSION' &&
              item.status === 'IN_PROGRESS' &&
              Date.parse(item.entryAt) >=
                Date.now() - Number(process.env.SESSION_EXPIRY_HOURS || 3) * 60 * 60 * 1000
    );

    if (!session) {
      return reply(409, {
        error: 'No active entry found for this visitor and ride. Scan ENTRY first.'
      });
    }

    const durationSeconds = Math.max(
      0,
      Math.round((Date.parse(now) - Date.parse(session.entryAt)) / 1000)
    );

    await db.update({
      TableName: table,
      Key: {
        partitionKey: session.partitionKey,
        sortKey: session.sortKey
      },
      UpdateExpression:
        'SET #status = :completed, exitAt = :exitAt, durationSeconds = :duration',
      ConditionExpression: '#status = :open',
      ExpressionAttributeNames: {
        '#status': 'status'
      },
      ExpressionAttributeValues: {
        ':completed': 'COMPLETED',
        ':open': 'IN_PROGRESS',
        ':exitAt': now,
        ':duration': durationSeconds
      }
    });

    await db.put({
      TableName: table,
      Item: {
        partitionKey: `rfid-events#${rideId}`,
        sortKey: `${now}#${eventId}`,
        recordType: 'RFID_EVENT',
        action,
        visitorId,
        rideId,
        rideName: session.rideName,
        readerId,
        timestamp: now,
        durationSeconds,
        sessionKey: session.sortKey
      }
    });

    const iotPublished = await publishRfidEvent({
      eventId,
      recordType: 'RFID_EVENT',
      action,
      visitorId,
      rideId,
      rideName: session.rideName,
      readerId,
      timestamp: now,
      durationSeconds,
      sessionKey: session.sortKey
    });

    const rideSummary = await updateRideWait(rideId);

    return reply(200, {
      message: 'Ride exit recorded and wait time updated.',
      iotPublished,
      action,
      visitorId,
      rideId,
      rideName: session.rideName,
      entryAt: session.entryAt,
      exitAt: now,
      durationSeconds,
      rideSummary
    });
  } catch (error) {
    console.error('RFID scan failed:', error);

    if (error.name === 'ConditionalCheckFailedException') {
      return reply(409, {
        error: 'This ride session has already been closed.'
      });
    }

    return reply(500, {
      error: 'Could not record the RFID scan.'
    });
  }
};