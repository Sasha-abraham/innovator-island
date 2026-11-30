
'use strict';

const { v4: uuidv4 } = require('uuid');

const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand
} = require('@aws-sdk/client-s3');

const {
  getSignedUrl
} = require('@aws-sdk/s3-request-presigner');

const {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand
} = require('@aws-sdk/lib-dynamodb');

const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');

const s3 = new S3Client({ region: process.env.AWS_REGION });

const ddb = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: process.env.AWS_REGION })
);

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json'
};

function response(statusCode, body) {
  return {
    statusCode,
    headers,
    body: JSON.stringify(body)
  };
}

exports.handler = async (event) => {
  try {
    const method = event.httpMethod;
    const path = event.resource || event.path || '';

    // Generate a signed S3 upload URL.
    if (method === 'GET' && path.endsWith('/Upload')) {
      const photoFilename = `${uuidv4()}.jpg`;

      const command = new PutObjectCommand({
        Bucket: process.env.UploadBucket,
        Key: photoFilename,
        ContentType: 'image/jpeg'
      });

      const uploadURL = await getSignedUrl(s3, command, {
        expiresIn: 300
      });

      return response(200, { uploadURL, photoFilename });
    }

    // Save private ride metadata for the moderation pipeline.
    if (method === 'POST' && path.endsWith('/Upload')) {
      const body = JSON.parse(event.body || '{}');
      const { photoFilename, rideId, rideName } = body;

      if (
        typeof photoFilename !== 'string' ||
        !/^[a-f0-9-]+\.jpg$/i.test(photoFilename) ||
        typeof rideId !== 'string' ||
        !rideId.trim() ||
        typeof rideName !== 'string' ||
        !rideName.trim()
      ) {
        return response(400, {
          message: 'A valid photo filename and ride are required.'
        });
      }

      const uploadedAt = new Date().toISOString();

      await ddb.send(new PutCommand({
        TableName: process.env.DDB_TABLE_NAME,
        Item: {
          partitionKey: 'photo-metadata',
          sortKey: photoFilename,
          photoFilename,
          rideId,
          rideName,
          uploadedAt
        },
        ConditionExpression:
          'attribute_not_exists(partitionKey) AND attribute_not_exists(sortKey)'
      }));

      return response(201, {
        message: 'Photo metadata saved.',
        photoFilename,
        rideId,
        rideName,
        uploadedAt
      });
    }

    // Return ONLY Rekognition-approved photos.
    if (method === 'GET' && path.endsWith('/Photos')) {
      const result = await ddb.send(new QueryCommand({
        TableName: process.env.DDB_TABLE_NAME,
        KeyConditionExpression: 'partitionKey = :pk',
        ExpressionAttributeValues: {
          ':pk': 'user-photo'
        },
        ScanIndexForward: false,
        Limit: 50
      }));

      const photos = await Promise.all(
        (result.Items || []).map(async (item) => {
          const command = new GetObjectCommand({
            Bucket: process.env.FinalBucket,
            Key: item.objectKey
          });

          const photoURL = await getSignedUrl(s3, command, {
            expiresIn: 3600
          });

          return {
            photoURL,
            rideId: item.rideId || '',
            rideName: item.rideName || 'Park ride',
            uploadedAt: item.uploadedAt || ''
          };
        })
      );

      return response(200, { photos });
    }

    return response(404, { message: 'Route not found.' });

  } catch (error) {
    console.error('Photo API error:', error);

    return response(500, {
      message: 'Photo operation failed.',
      error: error.message
    });
  }
};
