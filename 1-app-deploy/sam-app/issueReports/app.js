const { randomBytes } = require("crypto");

const {
  DynamoDBClient
} = require("@aws-sdk/client-dynamodb");

const {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  UpdateCommand
} = require("@aws-sdk/lib-dynamodb");

const {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand
} = require("@aws-sdk/client-cognito-identity-provider");

const { CognitoJwtVerifier } = require("aws-jwt-verify");

const client = new DynamoDBClient({});
const dynamodb = DynamoDBDocumentClient.from(client);
const cognito = new CognitoIdentityProviderClient({});

const TABLE_NAME = process.env.DDB_TABLE_NAME;
const STAFF_USER_POOL_ID = process.env.STAFF_USER_POOL_ID;
const STAFF_CLIENT_ID = process.env.STAFF_CLIENT_ID;

const HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Allow-Methods": "OPTIONS,GET,POST"
};

const staffVerifier = STAFF_USER_POOL_ID && STAFF_CLIENT_ID
  ? CognitoJwtVerifier.create({
      userPoolId: STAFF_USER_POOL_ID,
      tokenUse: "access",
      clientId: STAFF_CLIENT_ID
    })
  : null;

exports.handler = async (event) => {
  try {
    if (event.httpMethod === "OPTIONS") {
      return { statusCode: 200, headers: HEADERS, body: "" };
    }

    if (!TABLE_NAME) {
      throw new Error("DDB_TABLE_NAME is missing");
    }

    const path = event.path || "";
    const method = event.httpMethod;

    if (method === "POST" && path.endsWith("/Staff/login")) {
      return await staffLogin(event);
    }

    if (
      method === "POST" &&
      path.endsWith("/Staff/complete-new-password")
    ) {
      return await completeNewPassword(event);
    }

    if (path.startsWith("/Prod/Staff/") || path.startsWith("/Staff/")) {
      const staff = await authorizeStaff(event);

      if (!staff) {
        return response(401, { message: "Staff authentication required." });
      }

      if (method === "GET" && path.endsWith("/Staff/reports")) {
        return await listStaffReports(event);
      }

      if (
        method === "POST" &&
        path.endsWith("/Staff/update-status")
      ) {
        return await updateStaffReport(event, staff);
      }

      return response(404, { message: "Staff endpoint not found." });
    }

    if (method !== "POST") {
      return response(405, { message: "Method not allowed." });
    }

    if (path.endsWith("/IssueReports/status")) {
      return await lookupIssueReport(event);
    }

    if (path.endsWith("/IssueReports")) {
      return await submitIssueReport(event);
    }

    return response(404, { message: "Endpoint not found." });

  } catch (error) {
    console.error("Issue Reports request failed:", error.name, error.message);

    if (error instanceof SyntaxError) {
      return response(400, { message: "Invalid JSON request body." });
    }

    if (
      error.name === "NotAuthorizedException" ||
      error.name === "UserNotFoundException" ||
      error.name === "CodeMismatchException"
    ) {
      return response(401, { message: "Invalid login or authentication challenge." });
    }

    if (error.name === "ConditionalCheckFailedException") {
      return response(409, { message: "The report could not be updated." });
    }

    return response(500, {
      message: "Unable to process your request right now."
    });
  }
};

function parseBody(event) {
  return JSON.parse(event.body || "{}");
}

// VISITOR: submit a report.
async function submitIssueReport(event) {
  const body = parseBody(event);

  const category = String(body.category || "").trim();
  const location = String(body.location || "").trim();
  const description = String(body.description || "").trim();
  const isAnonymous = body.isAnonymous !== false;
  const contact = isAnonymous ? "" : String(body.contact || "").trim();

  const allowedCategories = [
    "Safety",
    "Ride or attraction",
    "Cleanliness",
    "Facilities",
    "Staff",
    "Other"
  ];

  if (!allowedCategories.includes(category)) {
    return response(400, { message: "Please select a valid issue category." });
  }

  if (!location || location.length > 150) {
    return response(400, { message: "Please provide a valid issue location." });
  }

  if (description.length < 10 || description.length > 2000) {
    return response(400, {
      message: "Description must be between 10 and 2000 characters."
    });
  }

  if (contact.length > 150) {
    return response(400, { message: "Contact details are too long." });
  }

  const createdAt = new Date().toISOString();
  const datePart = createdAt.slice(0, 10).replace(/-/g, "");

  const ticketId =
    `ISS-${datePart}-${randomBytes(8).toString("hex").toUpperCase()}`;

  const item = {
    partitionKey: "issue-report",
    sortKey: `${createdAt}#${ticketId}`,
    ticketId,
    category,
    location,
    description,
    isAnonymous,
    contact: contact || null,
    status: "OPEN",
    createdAt,
    updatedAt: createdAt
  };

  await dynamodb.send(new PutCommand({
    TableName: TABLE_NAME,
    Item: item,
    ConditionExpression:
      "attribute_not_exists(partitionKey) AND attribute_not_exists(sortKey)"
  }));

  return response(201, {
    success: true,
    message: "Your issue has been submitted successfully.",
    ticketId,
    status: "OPEN",
    createdAt
  });
}

// VISITOR: return exactly five public fields.
async function lookupIssueReport(event) {
  const body = parseBody(event);
  const ticketId = String(body.ticketId || "").trim().toUpperCase();

  const match = ticketId.match(
    /^ISS-(\d{4})(\d{2})(\d{2})-([A-F0-9]{8}|[A-F0-9]{16})$/
  );

  if (!match) {
    return response(404, {
      message: "Report not found. Check your ticket ID."
    });
  }

  const [, year, month, day] = match;
  const date = `${year}-${month}-${day}`;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return response(404, {
      message: "Report not found. Check your ticket ID."
    });
  }

  const item = await findReport(ticketId, date);

  if (!item) {
    return response(404, {
      message: "Report not found. Check your ticket ID."
    });
  }

  return response(200, {
    ticketId: item.ticketId,
    category: item.category,
    status: item.status,
    submitted: item.createdAt,
    lastUpdated: item.updatedAt
  });
}

// STAFF: authenticate with Cognito.
async function staffLogin(event) {
  if (!STAFF_CLIENT_ID || !staffVerifier) {
    return response(503, { message: "Staff authentication is not configured." });
  }

  const body = parseBody(event);
  const username = String(body.username || "").trim();
  const password = String(body.password || "");

  if (!username || !password) {
    return response(400, { message: "Email and password are required." });
  }

  const result = await cognito.send(new InitiateAuthCommand({
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: STAFF_CLIENT_ID,
    AuthParameters: {
      USERNAME: username,
      PASSWORD: password
    }
  }));

  if (result.ChallengeName === "NEW_PASSWORD_REQUIRED") {
    return response(200, {
      challenge: "NEW_PASSWORD_REQUIRED",
      session: result.Session,
      username
    });
  }

  return await staffAuthResponse(result.AuthenticationResult);
}

// STAFF: complete first-login temporary password challenge.
async function completeNewPassword(event) {
  if (!STAFF_CLIENT_ID || !staffVerifier) {
    return response(503, { message: "Staff authentication is not configured." });
  }

  const body = parseBody(event);
  const username = String(body.username || "").trim();
  const newPassword = String(body.newPassword || "");
  const session = String(body.session || "");

  if (!username || !newPassword || !session) {
    return response(400, {
      message: "Username, new password and session are required."
    });
  }

  if (newPassword.length < 12) {
    return response(400, {
      message: "Your new password must contain at least 12 characters."
    });
  }

  const result = await cognito.send(new RespondToAuthChallengeCommand({
    ClientId: STAFF_CLIENT_ID,
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: session,
    ChallengeResponses: {
      USERNAME: username,
      NEW_PASSWORD: newPassword
    }
  }));

  return await staffAuthResponse(result.AuthenticationResult);
}

async function staffAuthResponse(auth) {
  if (!auth || !auth.AccessToken) {
    return response(401, { message: "Authentication was not completed." });
  }

  const claims = await staffVerifier.verify(auth.AccessToken);
  const groups = claims["cognito:groups"] || [];

  if (!groups.includes("STAFF")) {
    return response(403, { message: "This account is not authorized for staff access." });
  }

  return response(200, {
    accessToken: auth.AccessToken,
    idToken: auth.IdToken,
    refreshToken: auth.RefreshToken,
    expiresIn: auth.ExpiresIn,
    tokenType: auth.TokenType
  });
}

// STAFF: verify token and enforce STAFF group membership.
async function authorizeStaff(event) {
  if (!staffVerifier) {
    return null;
  }

  const authorization = event.headers?.Authorization ||
    event.headers?.authorization || "";

  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return null;
  }

  try {
    const claims = await staffVerifier.verify(match[1]);
    const groups = claims["cognito:groups"] || [];

    if (!groups.includes("STAFF")) {
      return null;
    }

    return {
      username: claims.username || claims.sub
    };
  } catch {
    return null;
  }
}

// STAFF: list reports with pagination.
async function listStaffReports(event) {
  const query = event.queryStringParameters || {};
  let exclusiveStartKey;

  if (query.nextToken) {
    try {
      exclusiveStartKey = JSON.parse(
        Buffer.from(query.nextToken, "base64").toString("utf8")
      );
    } catch {
      return response(400, { message: "Invalid pagination token." });
    }
  }

  const result = await dynamodb.send(new QueryCommand({
    TableName: TABLE_NAME,
    KeyConditionExpression: "partitionKey = :pk",
    ExpressionAttributeValues: {
      ":pk": "issue-report"
    },
    ScanIndexForward: false,
    Limit: 100,
    ExclusiveStartKey: exclusiveStartKey
  }));

  const reports = (result.Items || []).map(item => ({
    ticketId: item.ticketId,
    category: item.category,
    location: item.location,
    description: item.description,
    isAnonymous: item.isAnonymous,
    contact: item.contact || null,
    status: item.status,
    submitted: item.createdAt,
    lastUpdated: item.updatedAt,
    staffNotes: item.staffNotes || ""
  }));

  return response(200, {
    reports,
    nextToken: result.LastEvaluatedKey
      ? Buffer.from(JSON.stringify(result.LastEvaluatedKey)).toString("base64")
      : null
  });
}

// STAFF: update status and optional private staff notes.
async function updateStaffReport(event, staff) {
  const body = parseBody(event);
  const ticketId = String(body.ticketId || "").trim().toUpperCase();
  const status = String(body.status || "").trim().toUpperCase();
  const staffNotes = body.staffNotes === undefined
    ? undefined
    : String(body.staffNotes).trim();

  const allowedStatuses = ["OPEN", "IN_PROGRESS", "RESOLVED"];

  if (!ticketId || !allowedStatuses.includes(status)) {
    return response(400, { message: "A valid ticket ID and status are required." });
  }

  if (staffNotes !== undefined && staffNotes.length > 2000) {
    return response(400, { message: "Staff notes cannot exceed 2000 characters." });
  }

  const match = ticketId.match(
    /^ISS-(\d{4})(\d{2})(\d{2})-([A-F0-9]{8}|[A-F0-9]{16})$/
  );

  if (!match) {
    return response(404, { message: "Report not found." });
  }

  const [, year, month, day] = match;
  const date = `${year}-${month}-${day}`;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return response(404, { message: "Report not found." });
  }

  const item = await findReport(ticketId, date);

  if (!item) {
    return response(404, { message: "Report not found." });
  }

  const updatedAt = new Date().toISOString();

  let updateExpression =
    "SET #status = :status, updatedAt = :updatedAt, lastUpdatedBy = :staff";

  const values = {
    ":status": status,
    ":updatedAt": updatedAt,
    ":staff": staff.username
  };

  if (staffNotes !== undefined) {
    updateExpression += ", staffNotes = :staffNotes";
    values[":staffNotes"] = staffNotes;
  }

  const result = await dynamodb.send(new UpdateCommand({
    TableName: TABLE_NAME,
    Key: {
      partitionKey: item.partitionKey,
      sortKey: item.sortKey
    },
    UpdateExpression: updateExpression,
    ExpressionAttributeNames: {
      "#status": "status"
    },
    ExpressionAttributeValues: values,
    ConditionExpression: "attribute_exists(ticketId)",
    ReturnValues: "ALL_NEW"
  }));

  return response(200, {
    success: true,
    ticketId: result.Attributes.ticketId,
    status: result.Attributes.status,
    lastUpdated: result.Attributes.updatedAt
  });
}

// Shared lookup: locate a ticket using its date partition.
async function findReport(ticketId, date) {
  let lastEvaluatedKey;

  do {
    const result = await dynamodb.send(new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression:
        "partitionKey = :pk AND begins_with(sortKey, :date)",
      FilterExpression: "ticketId = :ticket",
      ExpressionAttributeValues: {
        ":pk": "issue-report",
        ":date": date,
        ":ticket": ticketId
      },
      ConsistentRead: true,
      ExclusiveStartKey: lastEvaluatedKey
    }));

    const item = (result.Items || []).find(
      record => record.ticketId === ticketId
    );

    if (item) {
      return item;
    }

    lastEvaluatedKey = result.LastEvaluatedKey;
  } while (lastEvaluatedKey);

  return null;
}

function response(statusCode, data) {
  return {
    statusCode,
    headers: HEADERS,
    body: JSON.stringify(data)
  };
}
