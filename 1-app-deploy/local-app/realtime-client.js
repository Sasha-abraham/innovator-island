const AWS = require("aws-sdk");
const awsIot = require("aws-iot-device-sdk");

const REGION = "us-east-1";
const IDENTITY_POOL_ID =
  "us-east-1:81d5ca2c-4847-4ae3-9f69-9fd3a3ed56d5";
const IOT_ENDPOINT =
  "a1hyxuf9h51ltk-ats.iot.us-east-1.amazonaws.com";
const TOPIC = "theme-park-realtime";

let device = null;
let connecting = false;

window.PlaylandRealtime = {
  connect(onMessage, onStatus) {
    if (connecting || device) return;
    connecting = true;

    const report = (status) => {
      if (typeof onStatus === "function") onStatus(status);
    };

    AWS.config.update({ region: REGION });
    AWS.config.credentials = new AWS.CognitoIdentityCredentials({
      IdentityPoolId: IDENTITY_POOL_ID
    });

    report("Authenticating");

    AWS.config.credentials.get((error) => {
      connecting = false;

      if (error) {
        console.error("Playland Cognito authentication failed:", error);
        report("Authentication failed");
        return;
      }

      device = awsIot.device({
        region: REGION,
        host: IOT_ENDPOINT,
        protocol: "wss",
        clientId: "theme-playland-" +
          Math.random().toString(36).slice(2, 14),
        accessKeyId: AWS.config.credentials.accessKeyId,
        secretKey: AWS.config.credentials.secretAccessKey,
        sessionToken: AWS.config.credentials.sessionToken
      });

      device.on("connect", () => {
        report("Connected");
        device.subscribe(TOPIC, (subscribeError) => {
          if (subscribeError) {
            console.error("Playland topic subscription failed:", subscribeError);
            report("Subscription failed");
          }
        });
      });

      device.on("message", (topic, payload) => {
        if (topic !== TOPIC) return;

        try {
          const message = JSON.parse(payload.toString());
          if (typeof onMessage === "function") onMessage(message);
        } catch (parseError) {
          console.error("Invalid Playland realtime message:", parseError);
        }
      });

      device.on("error", (connectionError) => {
        console.error("Playland IoT connection error:", connectionError);
        report("Connection error");
      });

      device.on("close", () => report("Disconnected"));
      device.on("offline", () => report("Reconnecting"));
    });
  }
};
