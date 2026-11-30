const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocument, PutCommand } = require("@aws-sdk/lib-dynamodb");
const {
  IoTDataPlaneClient,
  PublishCommand
} = require("@aws-sdk/client-iot-data-plane");

const client = new DynamoDBClient({
  region: process.env.AWS_REGION
});

const documentClient = DynamoDBDocument.from(client);

const iotClient = new IoTDataPlaneClient({
  region: process.env.AWS_REGION,
  endpoint: `https://${process.env.IOT_DATA_ENDPOINT}`
});

async function saveToDDB(message) {
  console.log("Saving ride summary to DynamoDB");

  await documentClient.send(
    new PutCommand({
      TableName: process.env.DDB_TABLE_NAME,
      Item: {
        partitionKey: "config",
        sortKey: "waittimes",
        message
      }
    })
  );

  console.log("saveToDDB success");
}

async function iotPublish(topic, message) {
  console.log(`Publishing ride update to IoT topic: ${topic}`);

  await iotClient.send(
    new PublishCommand({
      topic,
      qos: 0,
      payload: Buffer.from(JSON.stringify(message))
    })
  );

  console.log("iotPublish success");
}

exports.handler = async (event) => {
  if (!event.Records || event.Records.length === 0) {
    throw new Error("No SNS records found in the event");
  }

  for (const record of event.Records) {
    if (!record.Sns || typeof record.Sns.Message !== "string") {
      throw new Error("Invalid SNS record: missing message");
    }

    const message = JSON.parse(record.Sns.Message);

    console.log("Received SNS message:", JSON.stringify(message));

    if (message.type === "summary") {
      await saveToDDB(message.msg);
    }

    await iotPublish(process.env.IOT_TOPIC, message);
  }

  return {
    statusCode: 200,
    body: JSON.stringify({ message: "Ride updates processed" })
  };
};
